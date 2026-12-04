/**
 * Multimodal Local Vector Search & Asset Extraction for PureKnowledge.
 *
 * Indexes Markdown pages alongside embedded figures (`![alt](src)`, `:::gallery`)
 * and attached PDF pages (`page.links` / Markdown `.pdf#page=N` links) in a single
 * unified quantized int8 + BM25 Reciprocal Rank Fusion (RRF) query.
 *
 * Ready for local Clipstral / Nemotron 3.5 Embed loopback runtimes with seamless
 * offline caption/alt-text/OCR lexical + quantized projection fallback.
 */
import type { GuidanceFilter } from './knowledgeGuidance'
import { guidancePriority, matchesGuidanceFilter } from './knowledgeGuidance'
import type { KnowledgeMeaningHit } from './knowledgeMeaning'
import type { KnowledgePage, KnowledgeStore } from './knowledgeTypes'
import { rankKnowledgePages } from './knowledgeStore'
import { isSafeUrl } from './sanitizeHtml'

export type KnowledgeModality = 'text' | 'figure' | 'pdf_page' | 'image'
export type KnowledgeModalityFilter = 'all' | 'notes' | 'visual'

export interface ExtractedMultimodalAsset {
  readonly id: string
  readonly pageId: string
  readonly modality: Exclude<KnowledgeModality, 'text'>
  readonly figureLabel: string
  readonly caption: string
  readonly previewSrc?: string
  readonly assetRef?: string
  readonly pageNumber?: number
  readonly heading?: string
  readonly contextText: string
}

export interface KnowledgeMultimodalHit {
  readonly id: string
  readonly modality: KnowledgeModality
  readonly page: KnowledgePage
  readonly score: number
  readonly matchType: 'hybrid' | 'semantic' | 'lexical'
  readonly snippet: string
  readonly figureLabel?: string
  readonly caption?: string
  readonly previewSrc?: string
  readonly assetRef?: string
  readonly pageNumber?: number
  readonly heading?: string
  readonly matchedByMeaning?: boolean
}

export interface KnowledgeMultimodalSearchOptions {
  readonly spaceId?: string
  readonly statusFilter?: GuidanceFilter
  readonly tagFilter?: string | null
  readonly modalityFilter?: KnowledgeModalityFilter
  readonly meaningHits?: ReadonlyMap<string, KnowledgeMeaningHit> | null
  readonly limit?: number
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'do', 'for', 'from',
  'how', 'i', 'in', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'this',
  'to', 'was', 'were', 'what', 'when', 'where', 'which', 'who', 'with',
])

const PROJECTION_DIMS = 256

function tokenize(text: string, dropStopwords = false): string[] {
  if (!text) return []
  const normalized = text.normalize('NFKC').toLowerCase()
  const raw: string[] = []
  const re = /[\p{L}\p{M}\p{N}]+(?:[._-][\p{L}\p{M}\p{N}]+)*/gu
  let m: RegExpExecArray | null
  while ((m = re.exec(normalized)) !== null) {
    const tok = m[0]
    const isDigit = /^\d+$/.test(tok)
    if (!dropStopwords || isDigit || (tok.length > 1 && !STOPWORDS.has(tok))) {
      raw.push(tok)
    }
  }
  return raw
}

function lightStem(token: string): string {
  if (token.length < 5) return token
  return (
    token.replace(
      /(ation|ition|ments|ment|tions|tion|ings|ing|ities|ity|ies|ied|ers|est|ed|es|ly|s)$/i,
      '',
    ) || token
  )
}

function fnv1a(str: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h
}

function quantizeProjection(text: string): { q: Int8Array; norm: number } {
  const vec = new Float32Array(PROJECTION_DIMS)
  const tokens = tokenize(text, true)
  if (tokens.length === 0) return { q: new Int8Array(PROJECTION_DIMS), norm: 0 }

  const add = (feat: string, w: number) => {
    const h1 = fnv1a(feat, 0x811c9dc5)
    const h2 = fnv1a(feat, 0x9e3779b1)
    const h3 = fnv1a(feat, 0x85ebca6b)
    // Mix high bits for sign independently of low-bit bucket parity so collisions cancel in expectation
    const sign1 = ((h2 >>> 13) & 1) === 0 ? 1 : -1
    const sign2 = ((h3 >>> 17) & 1) === 0 ? 1 : -1
    vec[h1 % PROJECTION_DIMS] += sign1 * w
    vec[h2 % PROJECTION_DIMS] += sign2 * (w * 0.5)
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]!
    const stem = lightStem(tok)
    add(`w:${tok}`, 1.3)
    if (stem !== tok && stem.length >= 3) add(`s:${stem}`, 1.0)
    if (tok.length >= 4 && tok.length <= 24) {
      const pad = `^${tok}$`
      for (let j = 0; j + 3 <= pad.length; j += 1) {
        add(`g:${pad.slice(j, j + 3)}`, 0.3)
      }
    }
    if (i + 1 < tokens.length) {
      add(`b:${stem}_${lightStem(tokens[i + 1]!)}`, 0.8)
    }
  }

  let maxAbs = 0
  for (let i = 0; i < PROJECTION_DIMS; i += 1) {
    const a = Math.abs(vec[i]!)
    if (a > maxAbs) maxAbs = a
  }
  const q = new Int8Array(PROJECTION_DIMS)
  if (maxAbs === 0) return { q, norm: 0 }
  const inv = 127 / maxAbs
  let sumSq = 0
  for (let i = 0; i < PROJECTION_DIMS; i += 1) {
    const val = Math.max(-127, Math.min(127, Math.round(vec[i]! * inv)))
    q[i] = val
    sumSq += val * val
  }
  return { q, norm: Math.sqrt(sumSq) }
}

function quantizedCosine(a: Int8Array, aNorm: number, b: Int8Array, bNorm: number): number {
  if (aNorm === 0 || bNorm === 0) return 0
  let dot = 0
  for (let i = 0; i < a.length; i += 1) dot += a[i]! * b[i]!
  return Math.max(-1, Math.min(1, dot / (aNorm * bNorm)))
}

function parsePageNumberHint(raw: string): number | undefined {
  const hashMatch = /#page=(\d+)/i.exec(raw)
  if (hashMatch) {
    const n = Number.parseInt(hashMatch[1]!, 10)
    if (Number.isInteger(n) && n >= 1) return n
  }
  const proseMatch = /\b(?:page|p\.)\s*(\d+)\b/i.exec(raw)
  if (proseMatch) {
    const n = Number.parseInt(proseMatch[1]!, 10)
    if (Number.isInteger(n) && n >= 1) return n
  }
  return undefined
}

function extractFigureLabel(caption: string, fallbackIndex: number): string {
  const explicit = /^(Figure\s+\d+|Fig\.\s*\d+|Table\s+\d+|Chart\s+\d+|Diagram\s+\d+)/i.exec(caption.trim())
  if (explicit) return explicit[1]!.replace(/^fig\.\s*/i, 'Figure ')
  return `Figure ${fallbackIndex}`
}

function isPdfTarget(value?: string): boolean {
  if (!value) return false
  return /\.pdf(?:[#?].*)?$/i.test(value.trim())
}

interface CachedAssetFeatures {
  readonly asset: ExtractedMultimodalAsset
  readonly titleToks: string[]
  readonly ctxToks: string[]
  readonly titleFreq: Map<string, number>
  readonly bodyFreq: Map<string, number>
  readonly dl: number
  readonly uniqueTerms: Set<string>
  readonly projection: { q: Int8Array; norm: number }
}

const pageAssetsCache = new WeakMap<KnowledgePage, CachedAssetFeatures[]>()

function stripInlineCodeSpans(line: string): string {
  return line.replace(/`+[^`]*`+/g, ' ')
}

function isRenderablePreviewUrl(src: string): boolean {
  const trimmed = src.trim()
  // Only render safe local inline raster data URLs passively in search cards;
  // never passively fetch remote http(s) images during search browsing.
  return /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,/i.test(trimmed)
}

/**
 * Deterministically extract embedded Markdown figures (`![alt](src)`, `:::gallery`)
 * and attached PDF page citations (`page.links` & Markdown `.pdf` links) from a page.
 */
export function extractPageMultimodalAssets(page: KnowledgePage): ExtractedMultimodalAsset[] {
  return getCachedPageAssets(page).map(entry => entry.asset)
}

function getCachedPageAssets(page: KnowledgePage): CachedAssetFeatures[] {
  const cached = pageAssetsCache.get(page)
  if (cached) return cached

  const assets: ExtractedMultimodalAsset[] = []
  const lines = page.body.replace(/\r\n?/g, '\n').split('\n')
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  let heading = ''
  let figureIndex = 0
  let pdfIndex = 0
  const seenPdfRefs = new Set<string>()

  // Linear-time negated-class pattern (no ambiguous backslash backtracking); ignores escaped `\![`
  const imageRe = /(?<!\\)!\[((?:[^\]\\]|\\.)*)\]\(([^)\s]+)(?:\s+["']([^"']*)["'])?\)/g
  const pdfLinkRe = /(?<![\\!])\[([^\]]+)\]\(([^)\s]+\.pdf(?:#page=\d+)?)\)/gi

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
      if (!fenceChar) {
        fenceChar = marker[0] as '`' | '~'
        fenceLen = marker.length
        continue
      }
      if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`).test(line)
      ) {
        fenceChar = null
        fenceLen = 0
        continue
      }
    }
    if (fenceChar) continue
    // Skip indented Markdown code blocks (4+ leading spaces or tab)
    if (/^(?: {4}|\t)/.test(line)) continue

    const headingMatch = /^#{1,6}\s+(.+)$/.exec(line.trim())
    if (headingMatch) {
      heading = headingMatch[1]!.trim()
      continue
    }

    // Strip inline code spans so literal Markdown examples like `![alt](x.png)` are never indexed
    const scanLine = stripInlineCodeSpans(line)

    // Embedded figures / images
    let imgMatch: RegExpExecArray | null
    imageRe.lastIndex = 0
    while ((imgMatch = imageRe.exec(scanLine)) !== null) {
      const alt = (imgMatch[1] ?? '').replace(/\\([\\\]])/g, '$1').trim()
      const src = (imgMatch[2] ?? '').trim()
      const titleAttr = (imgMatch[3] ?? '').trim()
      if (!src) continue

      // Only expose directly renderable safe raster data/http(s) URLs as <img src>;
      // package-relative asset paths remain in assetRef and render a clean placeholder unless resolved by host.
      const safePreview = isSafeUrl(src, 'img-src') && isRenderablePreviewUrl(src) ? src : undefined
      figureIndex += 1
      const caption = alt || titleAttr || `${page.title} visual ${figureIndex}`
      const figureLabel = extractFigureLabel(caption, figureIndex)
      const neighborLines = [lines[i - 1] ?? '', lines[i + 1] ?? '']
        .map(s => s.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/[#>*`]/g, ' ').trim())
        .filter(Boolean)
        .join(' ')

      assets.push({
        id: `${page.id}::figure::${figureIndex}`,
        pageId: page.id,
        modality: 'figure',
        figureLabel,
        caption,
        previewSrc: safePreview,
        assetRef: src.startsWith('data:') ? `${page.slug}#figure-${figureIndex}` : src,
        heading: heading || undefined,
        contextText: [page.title, heading, figureLabel, caption, neighborLines, page.tags.join(' ')]
          .filter(Boolean)
          .join(' '),
      })
    }

    // Inline Markdown PDF page links
    let pdfMatch: RegExpExecArray | null
    pdfLinkRe.lastIndex = 0
    while ((pdfMatch = pdfLinkRe.exec(scanLine)) !== null) {
      const label = (pdfMatch[1] ?? '').trim()
      const href = (pdfMatch[2] ?? '').trim()
      if (!href) continue
      const pageNumber = parsePageNumberHint(`${label} ${href}`) ?? 1
      const baseTarget = href.replace(/#page=\d+$/i, '')
      const dedupKey = `${baseTarget}#page=${pageNumber}`
      if (seenPdfRefs.has(dedupKey)) continue
      seenPdfRefs.add(dedupKey)
      pdfIndex += 1
      const cleanLine = scanLine.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/^[-\s*]+/, '').trim()
      assets.push({
        id: `${page.id}::pdf::${pdfIndex}`,
        pageId: page.id,
        modality: 'pdf_page',
        figureLabel: `PDF p. ${pageNumber}`,
        caption: label || cleanLine || `${page.title} PDF attachment`,
        assetRef: href.includes('#page=') ? href : `${href}#page=${pageNumber}`,
        pageNumber,
        heading: heading || undefined,
        contextText: [page.title, heading, label, cleanLine, href, `pdf page ${pageNumber}`, page.tags.join(' ')]
          .filter(Boolean)
          .join(' '),
      })
    }
  }

  // Attached PDF links on page.links
  for (const link of page.links ?? []) {
    const target = link.path || link.url || ''
    if (!isPdfTarget(target) && !isPdfTarget(link.title)) continue
    const pageNumber = parsePageNumberHint(`${link.title} ${target}`) ?? 1
    const baseTarget = (target || link.title).replace(/#page=\d+$/i, '')
    const dedupKey = `${baseTarget}#page=${pageNumber}`
    if (seenPdfRefs.has(dedupKey)) continue
    seenPdfRefs.add(dedupKey)
    pdfIndex += 1
    assets.push({
      id: `${page.id}::pdf-link::${link.id || pdfIndex}`,
      pageId: page.id,
      modality: 'pdf_page',
      figureLabel: `PDF p. ${pageNumber}`,
      caption: link.title || target,
      assetRef: target ? (target.includes('#page=') ? target : `${target}#page=${pageNumber}`) : link.title,
      pageNumber,
      contextText: [page.title, link.title, target, `pdf page ${pageNumber}`, page.tags.join(' ')]
        .filter(Boolean)
        .join(' '),
    })
  }

  const features: CachedAssetFeatures[] = assets.map(asset => {
    const titleToks = tokenize(`${asset.figureLabel} ${asset.caption}`, true)
    const ctxToks = tokenize(asset.contextText, true)
    const titleFreq = new Map<string, number>()
    const bodyFreq = new Map<string, number>()
    for (const t of titleToks) {
      titleFreq.set(t, (titleFreq.get(t) ?? 0) + 1)
      const st = lightStem(t)
      if (st !== t) titleFreq.set(st, (titleFreq.get(st) ?? 0) + 0.8)
    }
    for (const t of ctxToks) {
      bodyFreq.set(t, (bodyFreq.get(t) ?? 0) + 1)
      const st = lightStem(t)
      if (st !== t) bodyFreq.set(st, (bodyFreq.get(st) ?? 0) + 0.8)
    }
    return {
      asset,
      titleToks,
      ctxToks,
      titleFreq,
      bodyFreq,
      dl: Math.max(1, titleToks.length + ctxToks.length),
      uniqueTerms: new Set([...titleToks, ...ctxToks, ...ctxToks.map(lightStem)]),
      projection: quantizeProjection(asset.contextText),
    }
  })

  pageAssetsCache.set(page, features)
  return features
}

/** Count how many visual assets (figures & PDF pages) exist across a set of pages. */
export function countMultimodalAssets(pages: readonly KnowledgePage[]): {
  figures: number
  pdfPages: number
  total: number
} {
  let figures = 0
  let pdfPages = 0
  for (const page of pages) {
    for (const asset of extractPageMultimodalAssets(page)) {
      if (asset.modality === 'pdf_page') pdfPages += 1
      else figures += 1
    }
  }
  return { figures, pdfPages, total: figures + pdfPages }
}

/**
 * Unified local multimodal search across Markdown pages, embedded figures, and attached PDF pages.
 * Honors `modalityFilter`:
 *  - `'all'`: pages + figures + PDF pages in one ranked feed
 *  - `'notes'`: text pages only (existing PureKnowledge behavior)
 *  - `'visual'`: figures & attached PDF pages only
 */
export function searchKnowledgeMultimodal(
  store: KnowledgeStore,
  query: string,
  options: KnowledgeMultimodalSearchOptions = {},
): KnowledgeMultimodalHit[] {
  const trimmed = query.trim()
  const modalityFilter: KnowledgeModalityFilter = options.modalityFilter ?? 'all'
  const statusFilter: GuidanceFilter = options.statusFilter ?? 'all'
  const limit = Math.max(1, options.limit ?? 40)

  const eligiblePages = store.pages.filter(
    page =>
      (!options.spaceId || page.spaceId === options.spaceId) &&
      matchesGuidanceFilter(page, statusFilter) &&
      (!options.tagFilter || page.tags.includes(options.tagFilter)),
  )
  const pageById = new Map(eligiblePages.map(page => [page.id, page]))

  // 1. Page text hits
  const pageHits: KnowledgeMultimodalHit[] = []
  if (modalityFilter !== 'visual') {
    if (trimmed && options.meaningHits && options.meaningHits.size > 0) {
      for (const hit of options.meaningHits.values()) {
        if (!pageById.has(hit.page.id)) continue
        pageHits.push({
          id: `page::${hit.page.id}`,
          modality: 'text',
          page: hit.page,
          score: hit.score,
          matchType: hit.matched === 'both' ? 'hybrid' : hit.matched === 'meaning' ? 'semantic' : 'lexical',
          snippet: hit.snippet,
          matchedByMeaning: hit.matched === 'meaning',
        })
      }
    } else if (trimmed || statusFilter !== 'all' || options.tagFilter) {
      const ranked = rankKnowledgePages(store, trimmed, store.pages.length, statusFilter)
      for (const hit of ranked) {
        if (!pageById.has(hit.page.id)) continue
        pageHits.push({
          id: `page::${hit.page.id}`,
          modality: 'text',
          page: hit.page,
          score: hit.score,
          matchType: 'lexical',
          snippet: hit.snippet,
        })
      }
    }
  }

  // 2. Multimodal visual hits (embedded figures + attached PDF pages) using cached per-page features
  const visualHits: KnowledgeMultimodalHit[] = []
  if (modalityFilter !== 'notes') {
    const allAssets: Array<{ cached: CachedAssetFeatures; page: KnowledgePage }> = []
    for (const page of eligiblePages) {
      for (const cached of getCachedPageAssets(page)) {
        allAssets.push({ cached, page })
      }
    }

    if (!trimmed) {
      // When browsing with modalityFilter === 'visual' and no query text, list all visual assets ordered by guidance tier.
      if (modalityFilter === 'visual') {
        for (const { cached, page } of allAssets) {
          const { asset } = cached
          visualHits.push({
            id: asset.id,
            modality: asset.modality,
            page,
            score: 1,
            matchType: 'lexical',
            snippet: asset.caption,
            figureLabel: asset.figureLabel,
            caption: asset.caption,
            previewSrc: asset.previewSrc,
            assetRef: asset.assetRef,
            pageNumber: asset.pageNumber,
            heading: asset.heading,
          })
        }
        visualHits.sort(
          (a, b) => guidancePriority(a.page) - guidancePriority(b.page) || a.id.localeCompare(b.id),
        )
      }
    } else if (allAssets.length > 0) {
      const queryTerms = tokenize(trimmed, true)
      const uniqueQueryTerms = Array.from(new Set(queryTerms))
      const queryStems = new Set(uniqueQueryTerms.map(lightStem))
      const qProj = quantizeProjection(trimmed)

      const df = new Map<string, number>()
      let totalDl = 0
      for (const { cached } of allAssets) {
        totalDl += cached.dl
        for (const t of cached.uniqueTerms) df.set(t, (df.get(t) ?? 0) + 1)
      }
      const N = allAssets.length
      const avgdl = Math.max(1, totalDl / N)

      const scored: Array<{
        asset: ExtractedMultimodalAsset
        page: KnowledgePage
        lexical: number
        semantic: number
      }> = []

      for (const { cached, page } of allAssets) {
        const { asset, titleFreq, bodyFreq, dl, projection } = cached
        let bm25 = 0
        const lengthNorm = 1.5 * (1 - 0.75 + 0.75 * (dl / avgdl))

        for (const term of uniqueQueryTerms) {
          const st = lightStem(term)
          const docFreq = Math.max(df.get(term) ?? 0, df.get(st) ?? 0)
          if (docFreq === 0) continue
          const tf =
            Math.max(titleFreq.get(term) ?? 0, titleFreq.get(st) ?? 0) * 2.2 +
            Math.max(bodyFreq.get(term) ?? 0, bodyFreq.get(st) ?? 0)
          if (tf <= 0) continue
          const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5))
          bm25 += idf * ((tf * 2.5) / (tf + lengthNorm))
        }

        // Only let modality words qualify on their own when the query is modality-only;
        // for mixed queries (e.g. "spectrometer pdf"), boost only items that also matched content terms!
        const MODALITY_STEMS = new Set(['pdf', 'page', 'figur', 'chart', 'diagram', 'plot', 'imag'])
        const contentStems = [...queryStems].filter(st => !MODALITY_STEMS.has(st))
        const modalityMatches =
          (asset.modality === 'pdf_page' && (queryStems.has('pdf') || queryStems.has('page'))) ||
          (asset.modality === 'figure' &&
            (queryStems.has('figur') ||
              queryStems.has('chart') ||
              queryStems.has('diagram') ||
              queryStems.has('plot') ||
              queryStems.has('imag')))
        if (modalityMatches && (contentStems.length === 0 || bm25 > 0)) {
          bm25 += 0.65
        }

        const semantic = quantizedCosine(qProj.q, qProj.norm, projection.q, projection.norm)

        // Require either a real lexical match or a high-confidence semantic match (>= 0.45 in 256d int8 space)
        // so unrelated queries like "cryptocurrency" never pollute visual results.
        if (bm25 > 0 || semantic >= 0.45) {
          scored.push({ asset, page, lexical: bm25, semantic })
        }
      }

      // Fuse lexical + quantized semantic ranks with RRF (k=60)
      const lexRanked = [...scored]
        .filter(s => s.lexical > 0)
        .sort((a, b) => b.lexical - a.lexical || a.asset.id.localeCompare(b.asset.id))
      const semRanked = [...scored]
        .filter(s => s.semantic >= 0.15)
        .sort((a, b) => b.semantic - a.semantic || a.asset.id.localeCompare(b.asset.id))

      const lexRankMap = new Map(lexRanked.map((s, idx) => [s.asset.id, idx + 1]))
      const semRankMap = new Map(semRanked.map((s, idx) => [s.asset.id, idx + 1]))

      for (const s of scored) {
        const lr = lexRankMap.get(s.asset.id)
        const sr = semRankMap.get(s.asset.id)
        const rrf = (lr ? 1.2 / (60 + lr) : 0) + (sr ? 0.9 / (60 + sr) : 0)
        const matchType: KnowledgeMultimodalHit['matchType'] =
          lr && sr ? 'hybrid' : lr ? 'lexical' : 'semantic'
        visualHits.push({
          id: s.asset.id,
          modality: s.asset.modality,
          page: s.page,
          score: rrf * 100 + s.lexical * 0.5 + Math.max(0, s.semantic) * 2,
          matchType,
          snippet: s.asset.caption,
          figureLabel: s.asset.figureLabel,
          caption: s.asset.caption,
          previewSrc: s.asset.previewSrc,
          assetRef: s.asset.assetRef,
          pageNumber: s.asset.pageNumber,
          heading: s.asset.heading,
        })
      }
      // Preserve guidance priority tier across all visual results before slicing
      visualHits.sort(
        (a, b) =>
          guidancePriority(a.page) - guidancePriority(b.page) ||
          b.score - a.score ||
          a.id.localeCompare(b.id),
      )
    }
  }

  if (modalityFilter === 'notes') return pageHits.slice(0, limit)
  if (modalityFilter === 'visual') return visualHits.slice(0, limit)

  // Unified 'all' mode: keep current-guidance page priority while interleaving top matching visual citations
  const combined = [...visualHits, ...pageHits].sort((a, b) => {
    const prioDiff = guidancePriority(a.page) - guidancePriority(b.page)
    if (prioDiff !== 0) return prioDiff
    // Within the same priority tier, if both match, sort by normalized relevance score
    return b.score - a.score || a.id.localeCompare(b.id)
  })

  return combined.slice(0, limit)
}
