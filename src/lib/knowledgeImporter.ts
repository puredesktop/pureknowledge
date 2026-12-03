/**
 * 1-Click Obsidian / Notion Markdown & ZIP Importer for PureKnowledge.
 *
 * - Zero-dependency ZIP reader supporting STORE (method 0) and DEFLATE (method 8)
 *   via standard Web Streams `DecompressionStream('deflate-raw')`
 * - Parses YAML and JSON frontmatter into structured PureKnowledge properties
 * - Preserves [[wikilinks]], converts Notion relative .md links to [[wikilinks]]
 * - Merges frontmatter tags and inline #hashtags
 * - Strips Notion's 32-character hex UUID suffixes from file and folder names
 */
import type {
  KnowledgePageKind,
  KnowledgePageStatus,
  KnowledgePropertyValue,
  KnowledgeStore,
} from './knowledgeTypes'
import {
  createKnowledgePage,
  createKnowledgeSpace,
  extractWikiLinks,
  isKnowledgeDirectoryPage,
  type KnowledgeMutationActor,
} from './knowledgeStore'
import { normalizeStatusValue, sanitizePropertyRecord } from './knowledgeBases'

export interface RawImportFile {
  path: string
  content: string
}

export interface ImportPreviewItem {
  id: string
  sourcePath: string
  folderSegments: string[]
  title: string
  notionUuidStripped: boolean
  kind: KnowledgePageKind
  status: KnowledgePageStatus
  tags: string[]
  aliases: string[]
  properties: Record<string, KnowledgePropertyValue>
  wikiLinks: string[]
  body: string
  selected: boolean
}

export interface ZipExtractionResult {
  files: RawImportFile[]
  skippedCount: number
  warnings: string[]
}

const NOTION_HEX_UUID_SUFFIX = /(?:[\s_-]+)([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i
const IMPORTABLE_TEXT_EXT = /\.(md|markdown|txt)$/i

/**
 * Strip Notion's trailing 32-char hex UUID (or standard hyphenated UUID)
 * from a filename or folder name.
 */
export function stripNotionUuid(rawName: string): {
  cleaned: string
  stripped: boolean
} {
  const withoutExt = rawName.replace(IMPORTABLE_TEXT_EXT, '').trim()
  const match = NOTION_HEX_UUID_SUFFIX.exec(withoutExt)
  if (!match) {
    return { cleaned: withoutExt || 'Untitled', stripped: false }
  }
  const cleaned = withoutExt.slice(0, match.index).trim()
  return {
    cleaned: cleaned || withoutExt,
    stripped: Boolean(cleaned),
  }
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim()
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1)
  }
  return trimmed
}

function parseYamlScalarValue(raw: string): string | number | boolean | string[] {
  const trimmed = raw.trim()
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    return trimmed
      .slice(1, -1)
      .split(',')
      .map(item => unquoteYamlScalar(item))
      .filter(Boolean)
  }
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed)
  return unquoteYamlScalar(trimmed)
}

/**
 * Parse YAML or JSON frontmatter from the start of a Markdown document.
 * Handles scalar strings, quoted values, numbers, booleans, inline arrays,
 * and multi-line `- item` YAML lists.
 *
 * Only strips the delimited block after validating it is real frontmatter;
 * Markdown starting with a horizontal rule `---` is preserved intact.
 */
export function parseFrontmatterAndBody(raw: string): {
  meta: Record<string, unknown>
  body: string
} {
  const normalized = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) {
    return { meta: {}, body: normalized }
  }
  const closeMatch = /\n---[ \t]*(?:\n|$)/.exec(normalized.slice(4))
  if (!closeMatch) {
    return { meta: {}, body: normalized }
  }
  const block = normalized.slice(4, 4 + closeMatch.index)
  const body = normalized.slice(4 + closeMatch.index + closeMatch[0].length)
  const trimmedBlock = block.trim()
  if (!trimmedBlock) {
    return { meta: {}, body: normalized }
  }

  // JSON frontmatter (PureKnowledge native format)
  if (trimmedBlock.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmedBlock) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { meta: parsed as Record<string, unknown>, body }
      }
    } catch {
      return { meta: {}, body: normalized }
    }
  }

  // Lightweight YAML frontmatter parser — validate every non-blank line before stripping
  const meta: Record<string, unknown> = {}
  const lines = block.split('\n')
  let activeArrayKey: string | null = null
  let keyCount = 0

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) continue

    const listItemMatch = /^-\s+(.+)$/.exec(trimmed)
    if (listItemMatch && activeArrayKey) {
      const existing = Array.isArray(meta[activeArrayKey])
        ? (meta[activeArrayKey] as string[])
        : []
      existing.push(unquoteYamlScalar(listItemMatch[1]!))
      meta[activeArrayKey] = existing
      continue
    }

    const kvMatch = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(rawLine)
    if (!kvMatch) {
      // Contains non-YAML prose (e.g. a paragraph between two horizontal rules): keep whole document.
      return { meta: {}, body: normalized }
    }

    const key = kvMatch[1]!.trim()
    const rest = kvMatch[2]!.trim()
    keyCount += 1
    if (!rest) {
      meta[key] = []
      activeArrayKey = key
    } else {
      activeArrayKey = null
      meta[key] = parseYamlScalarValue(rest)
    }
  }

  if (keyCount === 0) {
    return { meta: {}, body: normalized }
  }

  return { meta, body }
}

/** Extract inline #tags from Markdown prose while skipping code blocks and headings. */
export function extractInlineHashtags(body: string): string[] {
  const tags = new Set<string>()
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0

  for (const line of lines) {
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMatch) {
      const marker = fenceMatch[1]!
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
    if (fenceChar) continue
    if (/^[ \t]{0,3}#{1,6}[ \t]+/.test(line)) continue

    // Remove inline code spans before scanning for #tags
    const withoutCode = line.replace(/`[^`]*`/g, ' ')
    const tagRegex = /(?:^|[\s(,;])#([A-Za-z][A-Za-z0-9/_-]{0,48})\b/g
    let m = tagRegex.exec(withoutCode)
    while (m) {
      const tag = m[1]!.toLowerCase()
      if (!/^[0-9a-f]{3,6}$/i.test(tag)) {
        tags.add(tag)
      }
      m = tagRegex.exec(withoutCode)
    }
  }

  return [...tags]
}

function normalizeImportPath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/')
  const resolved: string[] = []
  for (const part of parts) {
    if (!part || part === '.') continue
    if (part === '..') {
      resolved.pop()
    } else {
      resolved.push(part)
    }
  }
  return resolved.join('/')
}

function resolveRelativeImportPath(sourcePath: string, hrefPath: string): string {
  const cleanHref = hrefPath.replace(/\\/g, '/')
  if (cleanHref.startsWith('/')) {
    return normalizeImportPath(cleanHref.slice(1))
  }
  const sourceNorm = normalizeImportPath(sourcePath)
  const dirParts = sourceNorm.split('/').slice(0, -1)
  return normalizeImportPath([...dirParts, cleanHref].join('/'))
}

/**
 * Convert Notion/Obsidian relative markdown links like
 * `[Other Note](Other%20Note%200123456789abcdef0123456789abcdef.md)` into `[[Other Note]]`
 * while preserving external URLs, existing `[[wikilinks]]`, fenced code blocks,
 * and inline code spans. When `targetTitleByPath` is provided, resolves relative
 * paths against the actual imported page titles.
 */
export function normalizeImportedMarkdownLinks(
  body: string,
  options: {
    sourcePath?: string
    targetTitleByPath?: ReadonlyMap<string, string>
  } = {},
): string {
  const replaceSegment = (segment: string): string => {
    // 1. Convert relative Markdown links (skipping links with #section fragments so section anchors are preserved)
    const afterMdLinks = segment.replace(
      /(?<!!)\[([^\]]+)\]\(([^)]+)\)/g,
      (whole, label: string, rawHref: string) => {
        const href = rawHref.trim()
        if (/^(?:https?:|mailto:|tel:|#)/i.test(href)) return whole
        if (href.includes('#')) return whole
        const pathOnly = href.split('?')[0] ?? ''
        if (!IMPORTABLE_TEXT_EXT.test(pathOnly)) return whole
        let decoded = pathOnly
        try {
          decoded = decodeURIComponent(decoded)
        } catch {
          // Keep raw href if percent-encoding is malformed
        }
        let targetTitle: string | undefined
        if (options.targetTitleByPath && options.targetTitleByPath.size > 0) {
          const resolvedRel = resolveRelativeImportPath(
            options.sourcePath ?? '',
            decoded,
          ).toLowerCase()
          targetTitle =
            options.targetTitleByPath.get(resolvedRel) ??
            options.targetTitleByPath.get(resolvedRel.replace(IMPORTABLE_TEXT_EXT, ''))
        }
        if (!targetTitle) {
          const fileName = decoded.split('/').pop() ?? decoded
          targetTitle = stripNotionUuid(fileName).cleaned
        }
        const cleanLabel = label.trim()
        if (!targetTitle) return whole
        if (cleanLabel && cleanLabel.toLowerCase() !== targetTitle.toLowerCase()) {
          return `[[${targetTitle}|${cleanLabel}]]`
        }
        return `[[${targetTitle}]]`
      },
    )

    // 2. Normalize path-qualified Obsidian wikilinks like [[folder/Page]] when the batch resolves them
    if (!options.targetTitleByPath || options.targetTitleByPath.size === 0) {
      return afterMdLinks
    }
    return afterMdLinks.replace(
      /\[\[([^\]]+)\]\]/g,
      (whole, rawInner: string) => {
        const pipeIdx = rawInner.indexOf('|')
        const rawTarget = (pipeIdx === -1 ? rawInner : rawInner.slice(0, pipeIdx)).trim()
        if (!rawTarget.includes('/') || rawTarget.includes('#')) return whole
        const cleanNorm = normalizeImportPath(rawTarget).toLowerCase()
        const withoutExt = cleanNorm.replace(IMPORTABLE_TEXT_EXT, '')
        const resolved =
          options.targetTitleByPath!.get(cleanNorm) ??
          options.targetTitleByPath!.get(`${withoutExt}.md`) ??
          options.targetTitleByPath!.get(withoutExt)
        if (!resolved || resolved.toLowerCase() === rawTarget.toLowerCase()) {
          return whole
        }
        const display =
          pipeIdx === -1
            ? rawTarget.split('/').pop()?.replace(IMPORTABLE_TEXT_EXT, '').trim() ?? rawTarget
            : rawInner.slice(pipeIdx + 1).trim()
        if (display && display.toLowerCase() !== resolved.toLowerCase()) {
          return `[[${resolved}|${display}]]`
        }
        return `[[${resolved}]]`
      },
    )
  }

  const lines = body.split('\n')
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  return lines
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

      // Preserve inline code spans while rewriting Markdown links outside them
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
}

function normalizeTagList(raw: unknown): string[] {
  const list: string[] = []
  if (typeof raw === 'string') {
    for (const part of raw.split(/[,\s]+/)) {
      const cleaned = part.trim().replace(/^#/, '').toLowerCase()
      if (cleaned) list.push(cleaned)
    }
  } else if (Array.isArray(raw)) {
    for (const item of raw) {
      const cleaned = String(item ?? '').trim().replace(/^#/, '').toLowerCase()
      if (cleaned) list.push(cleaned)
    }
  }
  return list
}

function extractFirstHeading(body: string): string | null {
  const match = /^[ \t]*#\s+(.+?)\s*$/m.exec(body)
  return match?.[1]?.trim() || null
}

/** Parse a single Markdown file into a previewable PureKnowledge import record. */
export function parseImportedMarkdown(
  file: RawImportFile,
  index = 0,
  targetTitleByPath?: ReadonlyMap<string, string>,
): ImportPreviewItem {
  const normalizedPath = normalizeImportPath(file.path)
  const segments = normalizedPath.split('/').filter(Boolean)
  const rawFileName = segments.pop() ?? `Imported Note ${index + 1}.md`
  const folderSegments = segments.map(seg => stripNotionUuid(seg).cleaned)
  const fileTitleInfo = stripNotionUuid(rawFileName)

  const { meta, body: rawBody } = parseFrontmatterAndBody(file.content)
  const body = normalizeImportedMarkdownLinks(rawBody, {
    sourcePath: normalizedPath,
    targetTitleByPath,
  }).trim()

  const metaTitle =
    typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : null
  const headingTitle = !metaTitle ? extractFirstHeading(body) : null
  const title = metaTitle ?? headingTitle ?? fileTitleInfo.cleaned

  const status =
    normalizeStatusValue(meta.status) ??
    normalizeStatusValue(meta.state) ??
    'draft'

  const kind: KnowledgePageKind =
    meta.kind === 'note' || meta.type === 'note' ? 'note' : 'wiki'

  const mergedTags = Array.from(
    new Set([
      ...normalizeTagList(meta.tags),
      ...normalizeTagList(meta.tag),
      ...extractInlineHashtags(body),
    ]),
  )

  const aliases = Array.isArray(meta.aliases)
    ? meta.aliases.map(a => String(a ?? '').trim()).filter(Boolean)
    : typeof meta.alias === 'string' && meta.alias.trim()
      ? [meta.alias.trim()]
      : []

  const nestedProps =
    meta.properties &&
    typeof meta.properties === 'object' &&
    !Array.isArray(meta.properties)
      ? sanitizePropertyRecord(meta.properties as Record<string, unknown>)
      : {}
  const properties = {
    ...nestedProps,
    ...sanitizePropertyRecord(meta),
  }
  const wikiLinks = extractWikiLinks(body)

  return {
    id: `import-${index}-${normalizedPath || title}`,
    sourcePath: normalizedPath || `${title}.md`,
    folderSegments,
    title,
    notionUuidStripped: fileTitleInfo.stripped,
    kind,
    status,
    tags: mergedTags,
    aliases,
    properties,
    wikiLinks,
    body,
    selected: true,
  }
}

export function prepareImportPreview(
  files: readonly RawImportFile[],
): ImportPreviewItem[] {
  const validFiles = files.filter(
    file => Boolean(file.content.trim()) || IMPORTABLE_TEXT_EXT.test(file.path),
  )
  // Pass 1: discover each file's title and detect title collisions across folders
  const entries = validFiles.map((file, i) => {
    const normalizedPath = normalizeImportPath(file.path)
    const parts = normalizedPath.split('/').filter(Boolean)
    const rawFileName = parts.pop() ?? `Imported Note ${i + 1}.md`
    const folderSegments = parts.map(seg => stripNotionUuid(seg).cleaned)
    const cleanedStem = stripNotionUuid(rawFileName).cleaned
    const { meta, body: rawBody } = parseFrontmatterAndBody(file.content)
    const metaTitle =
      typeof meta.title === 'string' && meta.title.trim() ? meta.title.trim() : null
    const headingTitle = !metaTitle ? extractFirstHeading(rawBody) : null
    const finalTitle = metaTitle ?? headingTitle ?? cleanedStem
    const pathQualifiedKey = [...folderSegments, cleanedStem].filter(Boolean).join('/')
    return {
      file,
      normalizedPath,
      finalTitle,
      pathQualifiedKey: pathQualifiedKey || finalTitle,
    }
  })

  const titleCounts = new Map<string, number>()
  for (const entry of entries) {
    const k = entry.finalTitle.toLowerCase()
    titleCounts.set(k, (titleCounts.get(k) ?? 0) + 1)
  }

  const targetTitleByPath = new Map<string, string>()
  const extraAliasByIndex = new Map<number, string>()
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!
    const hasCollision = (titleCounts.get(entry.finalTitle.toLowerCase()) ?? 0) > 1
    const linkTarget = hasCollision ? entry.pathQualifiedKey : entry.finalTitle
    if (hasCollision && entry.pathQualifiedKey.toLowerCase() !== entry.finalTitle.toLowerCase()) {
      extraAliasByIndex.set(i, entry.pathQualifiedKey)
    }
    if (entry.normalizedPath) {
      const lowerPath = entry.normalizedPath.toLowerCase()
      targetTitleByPath.set(lowerPath, linkTarget)
      targetTitleByPath.set(lowerPath.replace(IMPORTABLE_TEXT_EXT, ''), linkTarget)
      const lowerQualified = entry.pathQualifiedKey.toLowerCase()
      targetTitleByPath.set(lowerQualified, linkTarget)
    }
  }

  // Pass 2: parse full preview resolving relative .md and path-qualified [[wikilinks]]
  return entries.map((entry, index) => {
    const item = parseImportedMarkdown(entry.file, index, targetTitleByPath)
    const extraAlias = extraAliasByIndex.get(index)
    if (
      extraAlias &&
      !item.aliases.some(a => a.toLowerCase() === extraAlias.toLowerCase())
    ) {
      return { ...item, aliases: [...item.aliases, extraAlias] }
    }
    return item
  })
}

export const ZIP_MAX_ENTRY_BYTES = 2 * 1024 * 1024 // 2 MiB per Markdown entry
export const ZIP_MAX_TOTAL_BYTES = 20 * 1024 * 1024 // 20 MiB total decoded text per archive

export interface ZipExtractionLimits {
  maxEntryBytes?: number
  maxTotalBytes?: number
}

async function inflateRawBytesBounded(
  compressed: Uint8Array,
  maxBytes: number,
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'This browser does not support DecompressionStream("deflate-raw") for compressed ZIP entries.',
    )
  }
  const stream = new Blob([compressed as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        throw new Error(
          `Decoded size exceeds the ${Math.round(maxBytes / 1024)} KB safety limit.`,
        )
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

function shouldSkipArchivePath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/')
  if (!normalized || normalized.endsWith('/')) return true
  if (normalized.startsWith('__MACOSX/') || normalized.includes('/__MACOSX/')) {
    return true
  }
  const baseName = normalized.split('/').pop() ?? ''
  if (baseName.startsWith('.') || baseName === 'Thumbs.db') return true
  return false
}

/**
 * Zero-dependency ZIP reader supporting STORE (0) and DEFLATE (8) entries.
 * Uses the Central Directory so entries written with data descriptors (bit 3)
 * extract accurately, while bounding per-entry and total decompressed memory.
 */
export async function extractZipMarkdownFiles(
  buffer: ArrayBuffer,
  limits: ZipExtractionLimits = {},
): Promise<ZipExtractionResult> {
  const maxEntryBytes = limits.maxEntryBytes ?? ZIP_MAX_ENTRY_BYTES
  const maxTotalBytes = limits.maxTotalBytes ?? ZIP_MAX_TOTAL_BYTES
  const bytes = new Uint8Array(buffer)
  const view = new DataView(buffer)
  if (bytes.byteLength < 22) {
    throw new Error('ZIP archive is too small or corrupted.')
  }

  // Locate End of Central Directory (signature 0x06054b50) scanning backwards (max 64KB comment)
  const minPos = Math.max(0, bytes.byteLength - 65557)
  let eocdOffset = -1
  for (let pos = bytes.byteLength - 22; pos >= minPos; pos -= 1) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      eocdOffset = pos
      break
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Not a valid ZIP archive (End of Central Directory not found).')
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true)
  const cdOffset = view.getUint32(eocdOffset + 16, true)

  const decoder = new TextDecoder('utf-8', { fatal: false })
  const files: RawImportFile[] = []
  const warnings: string[] = []
  let skippedCount = 0
  let totalDecodedBytes = 0

  let cursor = cdOffset
  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > bytes.byteLength) {
      warnings.push('ZIP central directory ended unexpectedly.')
      break
    }
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      warnings.push('Encountered invalid central directory header in ZIP.')
      break
    }
    const flags = view.getUint16(cursor + 8, true)
    const compressionMethod = view.getUint16(cursor + 10, true)
    const compressedSize = view.getUint32(cursor + 20, true)
    const uncompressedSize = view.getUint32(cursor + 24, true)
    const fileNameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const localHeaderOffset = view.getUint32(cursor + 42, true)

    const nameStart = cursor + 46
    const rawPath = decoder.decode(bytes.subarray(nameStart, nameStart + fileNameLen))
    cursor = nameStart + fileNameLen + extraLen + commentLen

    if (shouldSkipArchivePath(rawPath)) {
      continue
    }
    if (!IMPORTABLE_TEXT_EXT.test(rawPath)) {
      skippedCount += 1
      continue
    }
    if ((flags & 1) !== 0) {
      warnings.push(`Skipped encrypted file "${rawPath}".`)
      skippedCount += 1
      continue
    }

    const remainingBudget = maxTotalBytes - totalDecodedBytes
    if (remainingBudget <= 0) {
      warnings.push(
        `Stopped importing after reaching the ${Math.round(maxTotalBytes / (1024 * 1024))} MB archive size limit; skipped "${rawPath}".`,
      )
      skippedCount += 1
      continue
    }
    const entryBudget = Math.min(maxEntryBytes, remainingBudget)
    if (uncompressedSize > entryBudget) {
      warnings.push(
        `Skipped "${rawPath}" (size ${Math.round(uncompressedSize / 1024)} KB exceeds the ${Math.round(entryBudget / 1024)} KB limit).`,
      )
      skippedCount += 1
      continue
    }

    if (localHeaderOffset + 30 > bytes.byteLength) {
      warnings.push(`Skipped truncated entry "${rawPath}".`)
      skippedCount += 1
      continue
    }
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      warnings.push(`Skipped malformed entry "${rawPath}".`)
      skippedCount += 1
      continue
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true)
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true)
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen
    const dataEnd = dataStart + compressedSize
    if (dataEnd > bytes.byteLength) {
      warnings.push(`Skipped entry "${rawPath}" (compressed payload out of bounds).`)
      skippedCount += 1
      continue
    }

    const payload = bytes.subarray(dataStart, dataEnd)
    try {
      let uncompressed: Uint8Array
      if (compressionMethod === 0) {
        if (payload.byteLength > entryBudget) {
          warnings.push(
            `Skipped "${rawPath}" (exceeds the ${Math.round(entryBudget / 1024)} KB limit).`,
          )
          skippedCount += 1
          continue
        }
        uncompressed = payload
      } else if (compressionMethod === 8) {
        uncompressed = await inflateRawBytesBounded(payload, entryBudget)
      } else {
        warnings.push(
          `Skipped "${rawPath}" (unsupported ZIP compression method ${compressionMethod}).`,
        )
        skippedCount += 1
        continue
      }
      totalDecodedBytes += uncompressed.byteLength
      files.push({
        path: rawPath,
        content: decoder.decode(uncompressed),
      })
    } catch (error) {
      warnings.push(
        `Failed to decompress "${rawPath}": ${error instanceof Error ? error.message : String(error)}`,
      )
      skippedCount += 1
    }
  }

  return { files, skippedCount, warnings }
}

/**
 * Helper to create a valid uncompressed (STORE) ZIP ArrayBuffer in memory —
 * useful for tests and lightweight exports.
 */
export function buildStoredZipArchive(entries: readonly RawImportFile[]): ArrayBuffer {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const cdParts: Uint8Array[] = []
  let offset = 0

  const crcTable = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    crcTable[n] = c >>> 0
  }
  const crc32 = (data: Uint8Array): number => {
    let crc = 0xffffffff
    for (let i = 0; i < data.length; i += 1) {
      crc = crcTable[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8)
    }
    return (crc ^ 0xffffffff) >>> 0
  }

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path)
    const contentBytes = encoder.encode(entry.content)
    const checksum = crc32(contentBytes)

    const local = new Uint8Array(30 + nameBytes.length + contentBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true) // UTF-8
    lv.setUint16(8, 0, true) // STORE
    lv.setUint32(14, checksum, true)
    lv.setUint32(18, contentBytes.length, true)
    lv.setUint32(22, contentBytes.length, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    local.set(contentBytes, 30 + nameBytes.length)
    localParts.push(local)

    const cd = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 0, true)
    cv.setUint32(16, checksum, true)
    cv.setUint32(20, contentBytes.length, true)
    cv.setUint32(24, contentBytes.length, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    cd.set(nameBytes, 46)
    cdParts.push(cd)

    offset += local.length
  }

  const cdSize = cdParts.reduce((sum, part) => sum + part.length, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)

  const totalSize = offset + cdSize + eocd.length
  const out = new Uint8Array(totalSize)
  let pos = 0
  for (const part of localParts) {
    out.set(part, pos)
    pos += part.length
  }
  for (const part of cdParts) {
    out.set(part, pos)
    pos += part.length
  }
  out.set(eocd, pos)
  return out.buffer
}

/**
 * Import selected preview items into the PureKnowledge store, optionally
 * creating a dedicated new space and preserving folder hierarchy as directory pages.
 */
export function importPagesIntoStore(
  store: KnowledgeStore,
  targetSpaceId: string,
  items: readonly ImportPreviewItem[],
  options: {
    createSpaceName?: string
    preserveFolders?: boolean
    actor?: KnowledgeMutationActor
  } = {},
): {
  store: KnowledgeStore
  importedCount: number
  spaceId: string
  firstImportedPageId: string | null
} {
  const selected = items.filter(item => item.selected)
  if (selected.length === 0) {
    return {
      store,
      importedCount: 0,
      spaceId: targetSpaceId,
      firstImportedPageId: null,
    }
  }

  let nextStore = store
  let destinationSpaceId = targetSpaceId
  const spaceName = options.createSpaceName?.trim()
  if (spaceName) {
    nextStore = createKnowledgeSpace(
      nextStore,
      {
        name: spaceName,
        description: `Imported ${selected.length} page${selected.length === 1 ? '' : 's'} from Obsidian/Notion.`,
      },
      { actor: options.actor },
    )
    destinationSpaceId = nextStore.activeSpaceId
  }

  const space = nextStore.spaces.find(s => s.id === destinationSpaceId)
  const rootPageId = space?.rootPageId ?? null
  const folderPageMap = new Map<string, string>()

  const ensureFolderParent = (segments: readonly string[]): string | null => {
    if (!options.preserveFolders || segments.length === 0) return rootPageId
    let parentId = rootPageId
    let pathKey = ''
    for (const seg of segments) {
      const cleanSeg = seg.trim()
      if (!cleanSeg) continue
      pathKey = pathKey ? `${pathKey}/${cleanSeg.toLowerCase()}` : cleanSeg.toLowerCase()
      const cached = folderPageMap.get(pathKey)
      if (cached) {
        parentId = cached
        continue
      }
      const existingDir = nextStore.pages.find(
        page =>
          page.spaceId === destinationSpaceId &&
          page.parentId === parentId &&
          isKnowledgeDirectoryPage(page) &&
          page.title.toLowerCase() === cleanSeg.toLowerCase(),
      )
      if (existingDir) {
        folderPageMap.set(pathKey, existingDir.id)
        parentId = existingDir.id
        continue
      }
      nextStore = createKnowledgePage(
        nextStore,
        {
          spaceId: destinationSpaceId,
          parentId,
          kind: 'wiki',
          title: cleanSeg,
          tags: ['directory'],
          status: 'verified',
          body: `Imported directory for ${cleanSeg}.`,
        },
        { actor: options.actor },
      )
      if (nextStore.activePageId) {
        folderPageMap.set(pathKey, nextStore.activePageId)
        parentId = nextStore.activePageId
      }
    }
    return parentId
  }

  let firstImportedPageId: string | null = null
  for (const item of selected) {
    const parentId = ensureFolderParent(item.folderSegments)
    nextStore = createKnowledgePage(
      nextStore,
      {
        spaceId: destinationSpaceId,
        parentId,
        kind: item.kind,
        title: item.title,
        body: item.body,
        tags: item.tags,
        aliases: item.aliases,
        status: item.status,
        properties: item.properties,
      },
      { actor: options.actor },
    )
    if (!firstImportedPageId && nextStore.activePageId) {
      firstImportedPageId = nextStore.activePageId
    }
  }

  return {
    store: {
      ...nextStore,
      activeSpaceId: destinationSpaceId,
      activePageId: firstImportedPageId ?? nextStore.activePageId,
    },
    importedCount: selected.length,
    spaceId: destinationSpaceId,
    firstImportedPageId,
  }
}
