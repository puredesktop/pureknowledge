import { describe, expect, it } from 'vitest'
import {
  buildStoredZipArchive,
  extractInlineHashtags,
  extractZipMarkdownFiles,
  importPagesIntoStore,
  normalizeImportedMarkdownLinks,
  parseFrontmatterAndBody,
  parseImportedMarkdown,
  prepareImportPreview,
  stripNotionUuid,
} from './knowledgeImporter'
import { createDefaultKnowledgeStore } from './knowledgeStore'

async function buildDeflatedZip(
  entries: Array<{ path: string; content: string }>,
): Promise<ArrayBuffer> {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const cdParts: Uint8Array[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path)
    const rawBytes = encoder.encode(entry.content)
    const stream = new Blob([rawBytes])
      .stream()
      .pipeThrough(new CompressionStream('deflate-raw'))
    const compressedBytes = new Uint8Array(await new Response(stream).arrayBuffer())

    const local = new Uint8Array(30 + nameBytes.length + compressedBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, 0x0800, true)
    lv.setUint16(8, 8, true) // DEFLATE
    lv.setUint32(18, compressedBytes.length, true)
    lv.setUint32(22, rawBytes.length, true)
    lv.setUint16(26, nameBytes.length, true)
    local.set(nameBytes, 30)
    local.set(compressedBytes, 30 + nameBytes.length)
    localParts.push(local)

    const cd = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, 0x0800, true)
    cv.setUint16(10, 8, true) // DEFLATE
    cv.setUint32(20, compressedBytes.length, true)
    cv.setUint32(24, rawBytes.length, true)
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

  const out = new Uint8Array(offset + cdSize + eocd.length)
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

describe('knowledgeImporter (Obsidian / Notion Markdown & ZIP)', () => {
  it('strips Notion 32-char hex UUID and hyphenated UUID suffixes cleanly', () => {
    expect(
      stripNotionUuid('Lab Protocol a1b2c3d4e5f67890abcdef1234567890.md'),
    ).toEqual({ cleaned: 'Lab Protocol', stripped: true })

    expect(
      stripNotionUuid('Sprint-Retro-0123456789abcdef0123456789abcdef.markdown'),
    ).toEqual({ cleaned: 'Sprint-Retro', stripped: true })

    expect(
      stripNotionUuid('Design Spec 12345678-1234-1234-1234-123456789abc.md'),
    ).toEqual({ cleaned: 'Design Spec', stripped: true })

    expect(stripNotionUuid('Regular Obsidian Note.md')).toEqual({
      cleaned: 'Regular Obsidian Note',
      stripped: false,
    })
  })

  it('parses YAML frontmatter (scalars, inline arrays, multiline lists) and JSON frontmatter', () => {
    const yamlDoc = [
      '---',
      'title: "Sequencing Pipeline"',
      'status: in review',
      'owner: Dr. Lin',
      'priority: 1',
      'verified: true',
      'tags:',
      '  - genomics',
      '  - #sop',
      'aliases: [Seq Pipe, Pipeline v2]',
      '---',
      '',
      'References [[Lab Onboarding Protocol]] and #wet-lab.',
    ].join('\n')

    const parsed = parseFrontmatterAndBody(yamlDoc)
    expect(parsed.meta.title).toBe('Sequencing Pipeline')
    expect(parsed.meta.owner).toBe('Dr. Lin')
    expect(parsed.meta.priority).toBe(1)
    expect(parsed.meta.verified).toBe(true)
    expect(parsed.meta.tags).toEqual(['genomics', '#sop'])
    expect(parsed.meta.aliases).toEqual(['Seq Pipe', 'Pipeline v2'])

    const preview = parseImportedMarkdown({
      path: 'Protocols/Sequencing Pipeline a1b2c3d4e5f67890abcdef1234567890.md',
      content: yamlDoc,
    })
    expect(preview.title).toBe('Sequencing Pipeline')
    expect(preview.notionUuidStripped).toBe(true)
    expect(preview.status).toBe('review')
    expect(preview.tags).toEqual(['genomics', 'sop', 'wet-lab'])
    expect(preview.wikiLinks).toEqual(['Lab Onboarding Protocol'])
    expect(preview.properties.owner).toBe('Dr. Lin')
    expect(preview.properties.priority).toBe(1)
  })

  it('extracts inline #hashtags while ignoring headings, code blocks, and hex color codes', () => {
    const body = [
      '# Main Heading',
      'Track #genomics and #sop-v2 here, not #ff00aa or `#code-tag`.',
      '```',
      '#inside-fence',
      '```',
    ].join('\n')
    expect(extractInlineHashtags(body)).toEqual(['genomics', 'sop-v2'])
  })

  it('converts Notion relative .md links into [[wikilinks]] while keeping external URLs', () => {
    const body =
      'Check [Calibration SOP](Calibration%20SOP%20a1b2c3d4e5f67890abcdef1234567890.md) and [Docs](https://pure.science).'
    expect(normalizeImportedMarkdownLinks(body)).toBe(
      'Check [[Calibration SOP]] and [Docs](https://pure.science).',
    )
  })

  it('extracts Markdown files from STORE and DEFLATE ZIP archives while skipping __MACOSX', async () => {
    const sampleFiles = [
      {
        path: 'Vault/SOPs/Sample Prep 0123456789abcdef0123456789abcdef.md',
        content: '---\nstatus: verified\nowner: Maya\n---\n\nSteps linking [[Safety]]. #lab',
      },
      {
        path: '__MACOSX/Vault/._Sample Prep.md',
        content: 'binary junk',
      },
      {
        path: 'Vault/image.png',
        content: 'not markdown',
      },
    ]

    const storedZip = buildStoredZipArchive(sampleFiles)
    const storedResult = await extractZipMarkdownFiles(storedZip)
    expect(storedResult.files).toHaveLength(1)
    expect(storedResult.files[0]!.path).toBe(sampleFiles[0]!.path)
    expect(storedResult.skippedCount).toBe(1)

    const deflatedZip = await buildDeflatedZip([sampleFiles[0]!])
    const deflatedResult = await extractZipMarkdownFiles(deflatedZip)
    expect(deflatedResult.files).toHaveLength(1)
    expect(deflatedResult.files[0]!.content).toContain('[[Safety]]')

    await expect(
      extractZipMarkdownFiles(new Uint8Array([1, 2, 3, 4]).buffer),
    ).rejects.toThrow(/ZIP/i)
  })

  it('imports preview items into PureKnowledge preserving folders, tags, frontmatter, and wikilinks', () => {
    const store = createDefaultKnowledgeStore()
    const preview = prepareImportPreview([
      {
        path: 'Lab SOPs 0123456789abcdef0123456789abcdef/Freeze Thaw a1b2c3d4e5f67890abcdef1234567890.md',
        content:
          '---\nstatus: verified\nowner: Dr. Chen\ntags: [cryo]\n---\n\nFollow [[Safety Rules]] #protocol',
      },
      {
        path: 'Lab SOPs 0123456789abcdef0123456789abcdef/Safety Rules.md',
        content: 'Always wear cryogenic gloves.',
      },
    ])

    const imported = importPagesIntoStore(store, store.activeSpaceId, preview, {
      createSpaceName: 'Imported Obsidian Vault',
      preserveFolders: true,
    })

    expect(imported.importedCount).toBe(2)
    expect(imported.store.spaces.some(s => s.name === 'Imported Obsidian Vault')).toBe(
      true,
    )
    const dirPage = imported.store.pages.find(
      p => p.spaceId === imported.spaceId && p.title === 'Lab SOPs',
    )
    expect(dirPage).toBeDefined()
    expect(dirPage?.tags).toContain('directory')

    const freezeThaw = imported.store.pages.find(
      p => p.spaceId === imported.spaceId && p.title === 'Freeze Thaw',
    )
    expect(freezeThaw).toBeDefined()
    expect(freezeThaw?.parentId).toBe(dirPage?.id)
    expect(freezeThaw?.status).toBe('verified')
    expect(freezeThaw?.properties?.owner).toBe('Dr. Chen')
    expect(freezeThaw?.tags).toEqual(['cryo', 'protocol'])
    expect(freezeThaw?.body).toContain('[[Safety Rules]]')
  })

  it('preserves Markdown when horizontal rules are not frontmatter', () => {
    const doc = '---\n\nImportant introduction.\n\n---\nMore.'
    const parsed = parseFrontmatterAndBody(doc)
    expect(parsed.meta).toEqual({})
    expect(parsed.body).toBe(doc)
  })

  it('resolves relative Markdown links to actual destination titles and keeps code examples intact', () => {
    const preview = prepareImportPreview([
      {
        path: 'docs/A.md',
        content:
          'Link: [label](./B.md)\nInline: `[keep](B.md)`\n```md\n[also keep](B.md)\n```',
      },
      {
        path: 'docs/B.md',
        content: '# Human title\n\nContent here.',
      },
    ])
    const pageA = preview.find(item => item.sourcePath === 'docs/A.md')!
    expect(pageA.body).toContain('Link: [[Human title|label]]')
    expect(pageA.body).toContain('`[keep](B.md)`')
    expect(pageA.body).toContain('[also keep](B.md)')
  })

  it('preserves nested properties from native PureKnowledge JSON frontmatter and bounds ZIP decompression', async () => {
    const nativePage = [
      '---',
      JSON.stringify({
        title: 'Native Page',
        status: 'verified',
        tags: ['core'],
        properties: { owner: 'Dr. Vance', priority: 'high' },
      }),
      '---',
      'Body text.',
    ].join('\n')
    const parsed = parseImportedMarkdown({ path: 'native.md', content: nativePage })
    expect(parsed.properties).toEqual({ owner: 'Dr. Vance', priority: 'high' })

    const bigZip = await buildDeflatedZip([
      { path: 'huge.md', content: 'A'.repeat(20_000) },
      { path: 'small.md', content: '# Small\n\nHello' },
    ])
    const bounded = await extractZipMarkdownFiles(bigZip, {
      maxEntryBytes: 2048,
      maxTotalBytes: 4096,
    })
    expect(bounded.files.map(f => f.path)).toEqual(['small.md'])
    expect(bounded.warnings.some(w => w.includes('huge.md'))).toBe(true)
  })
})
