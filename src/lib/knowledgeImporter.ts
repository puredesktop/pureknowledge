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
    return { meta: {}, body }
  }

  // JSON frontmatter (PureKnowledge native format)
  if (trimmedBlock.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmedBlock) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { meta: parsed as Record<string, unknown>, body }
      }
    } catch {
      // Fall through to YAML parser
    }
  }

  // Lightweight YAML frontmatter parser
  const meta: Record<string, unknown> = {}
  const lines = block.split('\n')
  let activeArrayKey: string | null = null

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
      activeArrayKey = null
      continue
    }

    const key = kvMatch[1]!.trim()
    const rest = kvMatch[2]!.trim()
    if (!rest) {
      meta[key] = []
      activeArrayKey = key
    } else {
      activeArrayKey = null
      meta[key] = parseYamlScalarValue(rest)
    }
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

/**
 * Convert Notion-exported relative markdown links like
 * `[Other Note](Other%20Note%200123456789abcdef0123456789abcdef.md)` into `[[Other Note]]`
 * while preserving external URLs and existing `[[wikilinks]]`.
 */
export function normalizeImportedMarkdownLinks(body: string): string {
  return body.replace(
    /(?<!!)\[([^\]]+)\]\(([^)]+)\)/g,
    (whole, label: string, rawHref: string) => {
      const href = rawHref.trim()
      if (/^(?:https?:|mailto:|tel:|#)/i.test(href)) return whole
      if (!IMPORTABLE_TEXT_EXT.test(href.split('#')[0] ?? '')) return whole
      let decoded = href.split('#')[0] ?? href
      try {
        decoded = decodeURIComponent(decoded)
      } catch {
        // Keep raw href if percent-encoding is malformed
      }
      const fileName = decoded.split('/').pop() ?? decoded
      const { cleaned } = stripNotionUuid(fileName)
      const cleanLabel = label.trim()
      if (!cleaned) return whole
      if (cleanLabel && cleanLabel.toLowerCase() !== cleaned.toLowerCase()) {
        return `[[${cleaned}|${cleanLabel}]]`
      }
      return `[[${cleaned}]]`
    },
  )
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
): ImportPreviewItem {
  const normalizedPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '')
  const segments = normalizedPath.split('/').filter(Boolean)
  const rawFileName = segments.pop() ?? `Imported Note ${index + 1}.md`
  const folderSegments = segments.map(seg => stripNotionUuid(seg).cleaned)
  const fileTitleInfo = stripNotionUuid(rawFileName)

  const { meta, body: rawBody } = parseFrontmatterAndBody(file.content)
  const body = normalizeImportedMarkdownLinks(rawBody).trim()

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

  const properties = sanitizePropertyRecord(meta)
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
  return files
    .filter(file => Boolean(file.content.trim()) || IMPORTABLE_TEXT_EXT.test(file.path))
    .map((file, index) => parseImportedMarkdown(file, index))
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'This browser does not support DecompressionStream("deflate-raw") for compressed ZIP entries.',
    )
  }
  const stream = new Blob([compressed as unknown as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  const ab = await new Response(stream).arrayBuffer()
  return new Uint8Array(ab)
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
 * extract accurately.
 */
export async function extractZipMarkdownFiles(
  buffer: ArrayBuffer,
): Promise<ZipExtractionResult> {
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
        uncompressed = payload
      } else if (compressionMethod === 8) {
        uncompressed = await inflateRawBytes(payload)
      } else {
        warnings.push(
          `Skipped "${rawPath}" (unsupported ZIP compression method ${compressionMethod}).`,
        )
        skippedCount += 1
        continue
      }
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
