/**
 * Backlinks & Wiki Gardener audit engine for PureKnowledge.
 *
 * Computes:
 *   1. Incoming [[wikilink]] backlinks with surrounding context snippets
 *   2. Unlinked mentions of page titles/aliases with 1-click "Link mention" fix
 *   3. Broken [[wikilinks]] with 1-click "Create page" and "Remove broken link" fixes
 *   4. Orphan pages with 1-click "Insert link in Hub/Index" fix
 */
import type { KnowledgePage, KnowledgePageStatus, KnowledgeStore } from './knowledgeTypes'
import {
  createKnowledgePage,
  extractWikiLinks,
  findPageByWikiTitle,
  isKnowledgeDirectoryPage,
  normalizeWikiLinkEscapes,
  reviewKnowledgeStore,
  updateKnowledgePage,
  type KnowledgeMutationActor,
  type KnowledgeReviewFinding,
} from './knowledgeStore'
import { resolvePageStatus } from './knowledgeBases'

export interface BacklinkContextItem {
  sourcePageId: string
  sourceTitle: string
  sourceStatus: KnowledgePageStatus
  updatedAt: string
  snippets: string[]
}

export interface UnlinkedMentionFinding {
  id: string
  sourcePageId: string
  sourcePageTitle: string
  targetPageId: string
  targetPageTitle: string
  /** Canonical wikilink target verified to resolve to `targetPageId`. */
  linkTargetTitle: string
  matchedText: string
  matchIndex: number
  snippet: string
}

export interface BrokenLinkFinding {
  id: string
  sourcePageId: string
  sourcePageTitle: string
  targetTitle: string
  snippet: string
}

export interface OrphanPageFinding {
  id: string
  pageId: string
  pageTitle: string
  updatedAt: string
  reason: string
  /** Whether a wikilink in the Hub can uniquely resolve to this page's ID. */
  canAutoLinkInHub: boolean
}

export interface WikiGardenerReport {
  unlinkedMentions: UnlinkedMentionFinding[]
  brokenLinks: BrokenLinkFinding[]
  orphans: OrphanPageFinding[]
  stalePages: KnowledgeReviewFinding[]
  duplicateTitles: KnowledgeReviewFinding[]
  totalCount: number
}

interface TextSpan {
  start: number
  end: number
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Detect a leading valid YAML/JSON frontmatter block and return its end offset, or 0 if absent. */
function findLeadingFrontmatterEnd(body: string): number {
  const openMatch = /^---[ \t]*\r?\n/.exec(body)
  if (!openMatch) return 0
  const afterOpen = openMatch[0].length
  const closeMatch = /\r?\n---[ \t]*(?:\r?\n|$)/.exec(body.slice(afterOpen))
  if (!closeMatch) return 0
  const block = body.slice(afterOpen, afterOpen + closeMatch.index)
  const trimmed = block.trim()
  if (!trimmed) return 0
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return afterOpen + closeMatch.index + closeMatch[0].length
      }
    } catch {
      return 0
    }
  }
  let keys = 0
  let inList = false
  for (const rawLine of block.split(/\r?\n/)) {
    const t = rawLine.trim()
    if (!t || t.startsWith('#')) continue
    if (/^-\s+.+$/.test(t) && inList) continue
    const kv = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(rawLine)
    if (!kv) return 0
    keys += 1
    inList = !kv[2]!.trim()
  }
  return keys > 0 ? afterOpen + closeMatch.index + closeMatch[0].length : 0
}

/**
 * Compute character ranges in `body` that should NOT be searched or rewritten
 * for unlinked mentions: leading frontmatter, fenced code blocks, inline code
 * spans, existing [[wikilinks]], markdown links/images [text](url), and
 * markdown heading lines.
 */
function findExcludedSpans(body: string): TextSpan[] {
  const spans: TextSpan[] = []
  const fmEnd = findLeadingFrontmatterEnd(body)
  if (fmEnd > 0) {
    spans.push({ start: 0, end: fmEnd })
  }
  const lines = body.split('\n')
  let offset = 0
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]!
    const lineLen = rawLine.length
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    const lineStart = offset
    const lineEnd = offset + lineLen
    offset = lineEnd + 1

    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
      spans.push({ start: lineStart, end: lineEnd })
      if (!fenceChar) {
        fenceChar = marker[0] as '`' | '~'
        fenceLen = marker.length
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`).test(line)
      ) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }

    if (fenceChar) {
      spans.push({ start: lineStart, end: lineEnd })
      continue
    }

    // Skip markdown heading lines so we don't mutate # Titles into # [[Titles]].
    if (/^[ \t]{0,3}#{1,6}[ \t]+/.test(line)) {
      spans.push({ start: lineStart, end: lineEnd })
      continue
    }

    // Inline code spans
    let idx = 0
    while (idx < line.length) {
      if (line[idx] === '`') {
        let tickEnd = idx
        while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1
        const ticks = line.slice(idx, tickEnd)
        const close = line.indexOf(ticks, tickEnd)
        if (close !== -1) {
          spans.push({
            start: lineStart + idx,
            end: lineStart + close + ticks.length,
          })
          idx = close + ticks.length
          continue
        }
        idx = tickEnd
        continue
      }
      idx += 1
    }

    // Existing [[wikilinks]] (raw or escaped)
    const wikiPattern = /(?:\\\[\\\[|\[\[)[^\]]+?(?:\\\]\\\]|\]\])/g
    let match = wikiPattern.exec(line)
    while (match) {
      spans.push({
        start: lineStart + match.index,
        end: lineStart + match.index + match[0].length,
      })
      match = wikiPattern.exec(line)
    }

    // Markdown links and images: ![alt](url) or [text](url)
    const mdLinkPattern = /!?\[[^\]]*\]\([^)]*\)/g
    match = mdLinkPattern.exec(line)
    while (match) {
      spans.push({
        start: lineStart + match.index,
        end: lineStart + match.index + match[0].length,
      })
      match = mdLinkPattern.exec(line)
    }
  }

  return spans
}

function overlapsExcluded(
  start: number,
  end: number,
  excluded: readonly TextSpan[],
): boolean {
  for (const span of excluded) {
    if (start < span.end && end > span.start) return true
  }
  return false
}

function isWordBoundaryChar(char: string | undefined): boolean {
  if (!char) return true
  return !/[A-Za-z0-9_]/.test(char)
}

function extractContextSnippet(body: string, matchIndex: number, matchLen: number): string {
  const lineStart = body.lastIndexOf('\n', Math.max(0, matchIndex - 1)) + 1
  const nextNewline = body.indexOf('\n', matchIndex + matchLen)
  const lineEnd = nextNewline === -1 ? body.length : nextNewline
  const rawLine = body.slice(lineStart, lineEnd).replace(/\s+/g, ' ').trim()
  if (rawLine.length <= 180) return rawLine
  const relIdx = Math.max(0, matchIndex - lineStart)
  const start = Math.max(0, relIdx - 60)
  const end = Math.min(rawLine.length, relIdx + matchLen + 80)
  return `${start > 0 ? '…' : ''}${rawLine.slice(start, end).trim()}${end < rawLine.length ? '…' : ''}`
}

/** Find all incoming [[wikilink]] backlinks to `targetPage` with context snippets. */
export function findBacklinksWithContext(
  store: KnowledgeStore,
  targetPage: KnowledgePage,
): BacklinkContextItem[] {
  const results: BacklinkContextItem[] = []
  for (const candidate of store.pages) {
    if (
      candidate.id === targetPage.id ||
      candidate.spaceId !== targetPage.spaceId
    ) {
      continue
    }
    const normalizedBody = normalizeWikiLinkEscapes(candidate.body)
    const excludedCodeOnly = findCodeOnlySpans(normalizedBody)
    const pattern = /\[\[([^\]]+)\]\]/g
    const snippets: string[] = []
    let matched = false
    let m = pattern.exec(normalizedBody)
    while (m) {
      const start = m.index
      const end = start + m[0].length
      if (!overlapsExcluded(start, end, excludedCodeOnly)) {
        const rawInner = m[1] ?? ''
        const pipeIdx = rawInner.indexOf('|')
        const targetText = (pipeIdx === -1 ? rawInner : rawInner.slice(0, pipeIdx)).trim()
        const resolved = findPageByWikiTitle(store, candidate.spaceId, targetText)
        if (resolved?.id === targetPage.id) {
          matched = true
          const snippet = extractContextSnippet(normalizedBody, start, m[0].length)
          if (snippet && !snippets.includes(snippet)) {
            snippets.push(snippet)
          }
        }
      }
      m = pattern.exec(normalizedBody)
    }
    if (matched) {
      results.push({
        sourcePageId: candidate.id,
        sourceTitle: candidate.title,
        sourceStatus: resolvePageStatus(candidate),
        updatedAt: candidate.updatedAt,
        snippets: snippets.slice(0, 3),
      })
    }
  }
  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

function findCodeOnlySpans(body: string): TextSpan[] {
  const spans: TextSpan[] = []
  const lines = body.split('\n')
  let offset = 0
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  for (const rawLine of lines) {
    const lineStart = offset
    const lineEnd = offset + rawLine.length
    offset = lineEnd + 1
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
      spans.push({ start: lineStart, end: lineEnd })
      if (!fenceChar) {
        fenceChar = marker[0] as '`' | '~'
        fenceLen = marker.length
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`).test(line)
      ) {
        fenceChar = null
        fenceLen = 0
      }
      continue
    }
    if (fenceChar) {
      spans.push({ start: lineStart, end: lineEnd })
      continue
    }
    let idx = 0
    while (idx < line.length) {
      if (line[idx] === '`') {
        let tickEnd = idx
        while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1
        const ticks = line.slice(idx, tickEnd)
        const close = line.indexOf(ticks, tickEnd)
        if (close !== -1) {
          spans.push({
            start: lineStart + idx,
            end: lineStart + close + ticks.length,
          })
          idx = close + ticks.length
          continue
        }
        idx = tickEnd
        continue
      }
      idx += 1
    }
  }
  return spans
}

/**
 * Return a title or alias that uniquely resolves to `page.id` via
 * `findPageByWikiTitle`. Returns null when another page with the same
 * title/alias wins resolution so Gardener never writes a link to the wrong page.
 */
export function resolveUniqueWikiLinkTarget(
  store: KnowledgeStore,
  spaceId: string,
  page: KnowledgePage,
): string | null {
  const candidates = [page.title, ...(page.aliases ?? [])]
  for (const raw of candidates) {
    const label = raw.trim()
    if (!label) continue
    if (findPageByWikiTitle(store, spaceId, label)?.id === page.id) {
      return label
    }
  }
  return null
}

function extractWordTokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9_]+/g) ?? []
}

/**
 * Find unlinked mentions of page titles/aliases across a space (or pointing to
 * a single `forTargetPageId`). Skips code blocks, inline code, headings, and
 * text already inside [[wikilinks]] or Markdown links.
 *
 * Uses a rarest-token inverted index so large libraries scan in near-linear time.
 */
export function findUnlinkedMentions(
  store: KnowledgeStore,
  spaceId: string,
  forTargetPageId?: string,
): UnlinkedMentionFinding[] {
  const spacePages = store.pages.filter(
    page =>
      page.spaceId === spaceId &&
      page.guidanceStatus !== 'retired' &&
      !page.governance?.archived,
  )
  const targetPages = forTargetPageId
    ? spacePages.filter(page => page.id === forTargetPageId)
    : spacePages

  interface IndexedTargetTerm {
    page: KnowledgePage
    term: string
    termLower: string
    linkTargetTitle: string
    tokens: string[]
    order: number
  }

  // Build searchable terms per target page (longest first so specific titles match before shorter aliases).
  const targetTerms: IndexedTargetTerm[] = []
  for (const target of targetPages) {
    if (target.title === '_index') continue
    const linkTargetTitle = resolveUniqueWikiLinkTarget(store, spaceId, target)
    if (!linkTargetTitle) continue
    const candidates = [target.title, ...(target.aliases ?? [])]
    const seen = new Set<string>()
    for (const rawTerm of candidates) {
      const term = rawTerm.trim()
      if (term.length < 3) continue
      const key = term.toLowerCase()
      if (key === 'start here' || seen.has(key)) continue
      seen.add(key)
      targetTerms.push({
        page: target,
        term,
        termLower: key,
        linkTargetTitle,
        tokens: Array.from(new Set(extractWordTokens(key))),
        order: 0,
      })
    }
  }
  targetTerms.sort((a, b) => b.term.length - a.term.length)
  targetTerms.forEach((entry, idx) => {
    entry.order = idx
  })

  // Count token frequency across target terms and bucket each term under its rarest token.
  const tokenFreq = new Map<string, number>()
  for (const entry of targetTerms) {
    for (const tok of entry.tokens) {
      tokenFreq.set(tok, (tokenFreq.get(tok) ?? 0) + 1)
    }
  }
  const byRarestToken = new Map<string, IndexedTargetTerm[]>()
  const fallbackTerms: IndexedTargetTerm[] = []
  for (const entry of targetTerms) {
    if (entry.tokens.length === 0) {
      fallbackTerms.push(entry)
      continue
    }
    let rarest = entry.tokens[0]!
    let minCount = tokenFreq.get(rarest) ?? Number.MAX_SAFE_INTEGER
    for (let i = 1; i < entry.tokens.length; i += 1) {
      const tok = entry.tokens[i]!
      const count = tokenFreq.get(tok) ?? Number.MAX_SAFE_INTEGER
      if (count < minCount) {
        minCount = count
        rarest = tok
      }
    }
    const bucket = byRarestToken.get(rarest)
    if (bucket) bucket.push(entry)
    else byRarestToken.set(rarest, [entry])
  }

  const findings: UnlinkedMentionFinding[] = []
  for (const source of spacePages) {
    if (!source.body.trim()) continue
    const bodyLower = source.body.toLowerCase()
    const bodyTokens = new Set(extractWordTokens(bodyLower))

    const candidateSet = new Set<IndexedTargetTerm>(fallbackTerms)
    for (const tok of bodyTokens) {
      const bucket = byRarestToken.get(tok)
      if (!bucket) continue
      for (const entry of bucket) {
        if (entry.page.id === source.id) continue
        if (bodyLower.includes(entry.termLower)) {
          candidateSet.add(entry)
        }
      }
    }
    if (candidateSet.size === 0) continue

    const candidates = [...candidateSet].sort((a, b) => a.order - b.order)
    const excluded = findExcludedSpans(source.body)
    const claimedSpans: TextSpan[] = []
    const matchedTargetsForSource = new Set<string>()

    for (const { page: target, term, linkTargetTitle } of candidates) {
      if (target.id === source.id) continue
      if (matchedTargetsForSource.has(target.id)) continue

      const regex = new RegExp(escapeRegex(term), 'gi')
      let match = regex.exec(source.body)
      while (match) {
        const start = match.index
        const end = start + match[0].length
        const beforeChar = start > 0 ? source.body[start - 1] : undefined
        const afterChar = end < source.body.length ? source.body[end] : undefined
        if (
          isWordBoundaryChar(beforeChar) &&
          isWordBoundaryChar(afterChar) &&
          !overlapsExcluded(start, end, excluded) &&
          !overlapsExcluded(start, end, claimedSpans)
        ) {
          matchedTargetsForSource.add(target.id)
          claimedSpans.push({ start, end })
          findings.push({
            id: `unlinked:${source.id}:${target.id}:${start}`,
            sourcePageId: source.id,
            sourcePageTitle: source.title,
            targetPageId: target.id,
            targetPageTitle: target.title,
            linkTargetTitle,
            matchedText: match[0],
            matchIndex: start,
            snippet: extractContextSnippet(source.body, start, match[0].length),
          })
          break
        }
        match = regex.exec(source.body)
      }
    }
  }

  return findings
}

/** 1-click fix: wrap an unlinked mention in [[Target Page Title]] (preserving alias label if different). */
export function linkUnlinkedMention(
  store: KnowledgeStore,
  finding: UnlinkedMentionFinding,
  options?: { actor?: KnowledgeMutationActor },
): KnowledgeStore {
  const source = store.pages.find(page => page.id === finding.sourcePageId)
  if (!source) return store
  const target = store.pages.find(page => page.id === finding.targetPageId)
  if (!target) return store

  const resolvedTargetLabel =
    findPageByWikiTitle(store, source.spaceId, finding.linkTargetTitle || finding.targetPageTitle)?.id === target.id
      ? (finding.linkTargetTitle || finding.targetPageTitle)
      : resolveUniqueWikiLinkTarget(store, source.spaceId, target)
  if (!resolvedTargetLabel) return store

  const replacement =
    finding.matchedText.toLowerCase() === resolvedTargetLabel.toLowerCase()
      ? `[[${resolvedTargetLabel}]]`
      : `[[${resolvedTargetLabel}|${finding.matchedText}]]`

  const excluded = findExcludedSpans(source.body)
  let replaceAt = -1
  let replaceLen = finding.matchedText.length

  // First verify exact recorded matchIndex
  const sliceAtRecorded = source.body.slice(
    finding.matchIndex,
    finding.matchIndex + finding.matchedText.length,
  )
  if (
    sliceAtRecorded.toLowerCase() === finding.matchedText.toLowerCase() &&
    !overlapsExcluded(
      finding.matchIndex,
      finding.matchIndex + finding.matchedText.length,
      excluded,
    )
  ) {
    replaceAt = finding.matchIndex
  } else {
    // Fallback: locate the first valid unlinked occurrence in case earlier edits shifted offsets
    const regex = new RegExp(escapeRegex(finding.matchedText), 'gi')
    let match = regex.exec(source.body)
    while (match) {
      const start = match.index
      const end = start + match[0].length
      if (
        isWordBoundaryChar(start > 0 ? source.body[start - 1] : undefined) &&
        isWordBoundaryChar(end < source.body.length ? source.body[end] : undefined) &&
        !overlapsExcluded(start, end, excluded)
      ) {
        replaceAt = start
        replaceLen = match[0].length
        break
      }
      match = regex.exec(source.body)
    }
  }

  if (replaceAt === -1) return store
  const nextBody =
    source.body.slice(0, replaceAt) +
    replacement +
    source.body.slice(replaceAt + replaceLen)

  return updateKnowledgePage(store, source.id, { body: nextBody }, options)
}

/** Find all broken [[wikilinks]] in a space with surrounding context snippets. */
export function findBrokenWikiLinks(
  store: KnowledgeStore,
  spaceId: string,
): BrokenLinkFinding[] {
  const findings: BrokenLinkFinding[] = []
  const pages = store.pages.filter(
    page =>
      page.spaceId === spaceId &&
      page.guidanceStatus !== 'retired' &&
      !page.governance?.archived,
  )

  for (const page of pages) {
    const normalizedBody = normalizeWikiLinkEscapes(page.body)
    const codeSpans = findCodeOnlySpans(normalizedBody)
    const seenTargets = new Set<string>()
    const pattern = /\[\[([^\]]+)\]\]/g
    let m = pattern.exec(normalizedBody)
    while (m) {
      const start = m.index
      const end = start + m[0].length
      if (!overlapsExcluded(start, end, codeSpans)) {
        const rawInner = m[1] ?? ''
        const pipeIdx = rawInner.indexOf('|')
        const targetTitle = (pipeIdx === -1 ? rawInner : rawInner.slice(0, pipeIdx)).trim()
        const key = targetTitle.toLowerCase()
        if (targetTitle && !seenTargets.has(key)) {
          const resolved = findPageByWikiTitle(store, spaceId, targetTitle)
          if (!resolved) {
            seenTargets.add(key)
            findings.push({
              id: `broken:${page.id}:${key}`,
              sourcePageId: page.id,
              sourcePageTitle: page.title,
              targetTitle,
              snippet: extractContextSnippet(normalizedBody, start, m[0].length),
            })
          }
        }
      }
      m = pattern.exec(normalizedBody)
    }
  }
  return findings
}

/**
 * 1-click fix: remove a broken [[Missing Target]] wikilink from `sourcePageId`,
 * keeping its readable plain text (or piped display label) outside code spans.
 */
export function removeBrokenWikiLink(
  store: KnowledgeStore,
  sourcePageId: string,
  targetTitle: string,
  options?: { actor?: KnowledgeMutationActor },
): KnowledgeStore {
  const page = store.pages.find(candidate => candidate.id === sourcePageId)
  if (!page) return store
  const needle = targetTitle.trim().toLowerCase()
  if (!needle) return store

  const replaceSegment = (segment: string): string =>
    segment.replace(
      /(?:\\\[\\\[|\[\[)([^\]]+?)(?:\\\]\\\]|\]\])/g,
      (whole, raw: string) => {
        const pipeIdx = raw.indexOf('|')
        const target = (pipeIdx === -1 ? raw : raw.slice(0, pipeIdx)).trim()
        if (target.toLowerCase() !== needle) return whole
        const display = pipeIdx === -1 ? target : raw.slice(pipeIdx + 1).trim()
        return display || target
      },
    )

  const lines = page.body.split('\n')
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  const nextBody = lines
    .map(rawLine => {
      const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
      const eol = rawLine.endsWith('\r') ? '\r' : ''
      const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
      if (fenceMatch) {
        const marker = fenceMatch[1]!
        if (!fenceChar) {
          fenceChar = marker[0] as '`' | '~'
          fenceLen = marker.length
          return rawLine
        }
        if (
          marker[0] === fenceChar &&
          marker.length >= fenceLen &&
          new RegExp(`^[ \\t]{0,3}${fenceChar}{${fenceLen},}[ \\t]*$`).test(line)
        ) {
          fenceChar = null
          fenceLen = 0
          return rawLine
        }
      }
      if (fenceChar) return rawLine

      let out = ''
      let i = 0
      let plainStart = 0
      while (i < line.length) {
        if (line[i] === '`') {
          let tickEnd = i
          while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1
          const ticks = line.slice(i, tickEnd)
          const close = line.indexOf(ticks, tickEnd)
          if (close !== -1) {
            out += replaceSegment(line.slice(plainStart, i))
            out += line.slice(i, close + ticks.length)
            i = close + ticks.length
            plainStart = i
            continue
          }
          i = tickEnd
          continue
        }
        i += 1
      }
      out += replaceSegment(line.slice(plainStart))
      return out + eol
    })
    .join('\n')

  if (nextBody === page.body) return store
  return updateKnowledgePage(store, page.id, { body: nextBody }, options)
}

/** 1-click fix: create a missing page referenced by a broken wikilink. */
export function createMissingPageForBrokenLink(
  store: KnowledgeStore,
  sourcePageId: string,
  missingTitle: string,
  options?: { actor?: KnowledgeMutationActor },
): KnowledgeStore {
  const trimmed = missingTitle.trim()
  if (!trimmed) return store
  const source = store.pages.find(candidate => candidate.id === sourcePageId)
  const spaceId = source?.spaceId ?? store.activeSpaceId
  const existing = findPageByWikiTitle(store, spaceId, trimmed)
  if (existing) {
    return { ...store, activeSpaceId: spaceId, activePageId: existing.id }
  }
  const space = store.spaces.find(candidate => candidate.id === spaceId)
  return createKnowledgePage(
    store,
    {
      spaceId,
      parentId: space?.rootPageId ?? null,
      kind: 'wiki',
      title: trimmed,
      status: 'draft',
      body: source
        ? `Drafted from broken link in [[${source.title}]].\n`
        : '',
    },
    options,
  )
}

/** Find orphan pages (non-root wiki pages with zero incoming [[wikilinks]] and no children). */
export function findOrphanPages(
  store: KnowledgeStore,
  spaceId: string,
): OrphanPageFinding[] {
  const space = store.spaces.find(candidate => candidate.id === spaceId)
  const rootId = space?.rootPageId ?? null
  const pages = store.pages.filter(
    page =>
      page.spaceId === spaceId &&
      page.guidanceStatus !== 'retired' &&
      !page.governance?.archived,
  )

  const incomingIds = new Set<string>()
  const childCount = new Map<string, number>()

  for (const page of pages) {
    if (page.parentId) {
      childCount.set(page.parentId, (childCount.get(page.parentId) ?? 0) + 1)
    }
    for (const link of extractWikiLinks(page.body)) {
      const target = findPageByWikiTitle(store, spaceId, link)
      if (target && target.id !== page.id) {
        incomingIds.add(target.id)
      }
    }
  }

  const findings: OrphanPageFinding[] = []
  for (const page of pages) {
    if (page.kind !== 'wiki') continue
    if (page.id === rootId) continue
    if (isKnowledgeDirectoryPage(page)) continue
    if (childCount.get(page.id)) continue
    if (!incomingIds.has(page.id)) {
      const canAutoLinkInHub = resolveUniqueWikiLinkTarget(store, spaceId, page) !== null
      findings.push({
        id: `orphan:${page.id}`,
        pageId: page.id,
        pageTitle: page.title,
        updatedAt: page.updatedAt,
        reason: canAutoLinkInHub
          ? 'Zero incoming wikilinks and no child pages point here yet.'
          : 'Zero incoming wikilinks, and another page shares this title — rename or add a unique alias before linking from the Hub.',
        canAutoLinkInHub,
      })
    }
  }

  return findings
}

/** 1-click fix: insert a [[Page Title]] link into the space's Hub/_index page so the orphan is connected. */
export function insertOrphanLinkInHub(
  store: KnowledgeStore,
  spaceId: string,
  orphanPageId: string,
  options?: { actor?: KnowledgeMutationActor },
): KnowledgeStore {
  const orphan = store.pages.find(page => page.id === orphanPageId)
  if (!orphan) return store
  const linkTarget = resolveUniqueWikiLinkTarget(store, spaceId, orphan)
  if (!linkTarget) return store
  const space = store.spaces.find(candidate => candidate.id === spaceId)
  const hub =
    (space?.rootPageId
      ? store.pages.find(page => page.id === space.rootPageId)
      : undefined) ??
    store.pages.find(page => page.spaceId === spaceId && page.title === '_index') ??
    store.pages.find(page => page.spaceId === spaceId && page.id !== orphan.id)
  if (!hub || hub.id === orphan.id) return store

  // Already linked?
  const alreadyLinked = extractWikiLinks(hub.body).some(
    link => findPageByWikiTitle(store, spaceId, link)?.id === orphan.id,
  )
  if (alreadyLinked) return store

  const trimmed = hub.body.trimEnd()
  const entry =
    linkTarget.toLowerCase() === orphan.title.toLowerCase()
      ? `- [[${linkTarget}]]`
      : `- [[${linkTarget}|${orphan.title}]]`
  const nextBody = trimmed ? `${trimmed}\n${entry}` : entry
  return updateKnowledgePage(store, hub.id, { body: nextBody }, options)
}

/** Run the complete Wiki Gardener audit for a space. */
export function auditWikiGardener(
  store: KnowledgeStore,
  spaceId: string,
  nowMs: number = Date.now(),
): WikiGardenerReport {
  const unlinkedMentions = findUnlinkedMentions(store, spaceId)
  const brokenLinks = findBrokenWikiLinks(store, spaceId)
  const orphans = findOrphanPages(store, spaceId)
  const legacy = reviewKnowledgeStore(store, spaceId, nowMs)
  const stalePages = legacy.filter(item => item.kind === 'stale')
  const duplicateTitles = legacy.filter(item => item.kind === 'duplicateTitle')
  return {
    unlinkedMentions,
    brokenLinks,
    orphans,
    stalePages,
    duplicateTitles,
    totalCount:
      unlinkedMentions.length +
      brokenLinks.length +
      orphans.length +
      stalePages.length +
      duplicateTitles.length,
  }
}
