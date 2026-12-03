import { describe, expect, it } from 'vitest'
import {
  auditWikiGardener,
  createMissingPageForBrokenLink,
  findBacklinksWithContext,
  findBrokenWikiLinks,
  findOrphanPages,
  findUnlinkedMentions,
  insertOrphanLinkInHub,
  linkUnlinkedMention,
  removeBrokenWikiLink,
} from './wikiGardener'
import {
  createDefaultKnowledgeStore,
  createKnowledgePage,
  updateKnowledgePage,
} from './knowledgeStore'
import { createStandaloneDemoStore } from './standaloneDemo'

describe('wikiGardener & backlinks engine', () => {
  it('computes incoming backlinks with surrounding context snippets and ignores code spans', () => {
    let store = createDefaultKnowledgeStore()
    const spaceId = store.activeSpaceId
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Polymerase Assay',
      aliases: ['PCR Assay'],
      body: 'Core protocol details.',
    })
    const target = store.pages.find(p => p.id === store.activePageId)!

    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Weekly Bench Log',
      body: 'Ran [[Polymerase Assay]] at 9am.\nAlso verified [[PCR Assay|morning run]].',
    })
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Code Notes',
      body: 'Example syntax: `[[Polymerase Assay]]`\n```\n[[Polymerase Assay]]\n```',
    })

    const backlinks = findBacklinksWithContext(store, target)
    expect(backlinks).toHaveLength(1)
    expect(backlinks[0]!.sourceTitle).toBe('Weekly Bench Log')
    expect(backlinks[0]!.snippets).toHaveLength(2)
    expect(backlinks[0]!.snippets[0]).toContain('[[Polymerase Assay]]')
  })

  it('detects unlinked mentions (title and alias), skips code/links/headings, and applies 1-click link fix', () => {
    let store = createDefaultKnowledgeStore()
    const spaceId = store.activeSpaceId
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Calibration Guide',
      aliases: ['Cal Guide'],
      body: 'Step-by-step instrument calibration.',
    })
    const targetId = store.activePageId!

    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Operator Notes',
      body: [
        '# Calibration Guide Overview',
        'Before starting, read the Calibration Guide carefully.',
        'Ignore `Calibration Guide` in inline code and [[Calibration Guide]] already linked.',
        'Also skip [Calibration Guide](https://example.com).',
      ].join('\n'),
    })
    const sourceId = store.activePageId!

    const mentions = findUnlinkedMentions(store, spaceId, targetId)
    expect(mentions).toHaveLength(1)
    expect(mentions[0]!.sourcePageId).toBe(sourceId)
    expect(mentions[0]!.matchedText).toBe('Calibration Guide')
    expect(mentions[0]!.snippet).toContain('read the Calibration Guide carefully')

    // Apply 1-click Link mention
    store = linkUnlinkedMention(store, mentions[0]!)
    const updatedSource = store.pages.find(p => p.id === sourceId)!
    expect(updatedSource.body).toContain('read the [[Calibration Guide]] carefully.')
    expect(updatedSource.body).toContain('# Calibration Guide Overview')
    expect(updatedSource.body).toContain('`Calibration Guide`')

    // Re-running should find 0 unlinked mentions
    expect(findUnlinkedMentions(store, spaceId, targetId)).toHaveLength(0)

    // Test alias mention -> wraps with piped display label [[Title|Alias]]
    store = updateKnowledgePage(store, sourceId, {
      body: 'Quick reminder to follow Cal Guide steps.',
    })
    const aliasMentions = findUnlinkedMentions(store, spaceId, targetId)
    expect(aliasMentions).toHaveLength(1)
    store = linkUnlinkedMention(store, aliasMentions[0]!)
    expect(store.pages.find(p => p.id === sourceId)?.body).toBe(
      'Quick reminder to follow [[Calibration Guide|Cal Guide]] steps.',
    )
  })

  it('detects broken wikilinks and supports both 1-click Create page and Remove broken link fixes', () => {
    let store = createDefaultKnowledgeStore()
    const spaceId = store.activeSpaceId
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Protocol Index',
      body: 'See [[Missing Assay]] and [[Missing Buffer|buffer prep]]. Keep `[[Missing Assay]]`.',
    })
    const sourceId = store.activePageId!

    const broken = findBrokenWikiLinks(store, spaceId)
    expect(broken.map(b => b.targetTitle)).toEqual(['Missing Assay', 'Missing Buffer'])

    // 1-click remove broken link preserves display text and skips code span
    store = removeBrokenWikiLink(store, sourceId, 'Missing Buffer')
    expect(store.pages.find(p => p.id === sourceId)?.body).toBe(
      'See [[Missing Assay]] and buffer prep. Keep `[[Missing Assay]]`.',
    )
    expect(findBrokenWikiLinks(store, spaceId).map(b => b.targetTitle)).toEqual([
      'Missing Assay',
    ])

    // 1-click create missing page resolves the remaining broken link
    store = createMissingPageForBrokenLink(store, sourceId, 'Missing Assay')
    expect(store.pages.some(p => p.title === 'Missing Assay')).toBe(true)
    expect(findBrokenWikiLinks(store, spaceId)).toHaveLength(0)
  })

  it('detects orphan pages and links them into the space Hub/_index with 1 click', () => {
    let store = createDefaultKnowledgeStore()
    const spaceId = store.activeSpaceId
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Isolated Field Note',
      body: 'Observations from cold room.',
    })
    const orphanId = store.activePageId!

    const orphans = findOrphanPages(store, spaceId)
    expect(orphans.map(o => o.pageId)).toEqual([orphanId])

    store = insertOrphanLinkInHub(store, spaceId, orphanId)
    const hub = store.pages.find(p => p.title === '_index')!
    expect(hub.body).toContain('- [[Isolated Field Note]]')
    expect(findOrphanPages(store, spaceId)).toHaveLength(0)

    // Idempotent second call does not duplicate the bullet
    const afterSecond = insertOrphanLinkInHub(store, spaceId, orphanId)
    expect(afterSecond).toBe(store)
  })

  it('audits the standalone demo store with rich actionable findings that all resolve cleanly', () => {
    let store = createStandaloneDemoStore()
    const spaceId = store.activeSpaceId

    const initial = auditWikiGardener(store, spaceId, Date.parse('2026-12-02T00:00:00.000Z'))
    expect(initial.unlinkedMentions.length).toBeGreaterThanOrEqual(2)
    expect(initial.brokenLinks.length).toBe(1)
    expect(initial.brokenLinks[0]!.targetTitle).toBe('Cryo-EM Sample Prep')
    expect(initial.orphans.length).toBe(1)
    expect(initial.orphans[0]!.pageTitle).toBe('Field Notes — Cold Storage Audit')

    // Resolve all unlinked mentions, broken links, and orphans
    for (const mention of initial.unlinkedMentions) {
      store = linkUnlinkedMention(store, mention)
    }
    for (const broken of initial.brokenLinks) {
      store = createMissingPageForBrokenLink(store, broken.sourcePageId, broken.targetTitle)
    }
    for (const orphan of initial.orphans) {
      store = insertOrphanLinkInHub(store, spaceId, orphan.pageId)
    }

    const after = auditWikiGardener(store, spaceId, Date.parse('2026-12-02T00:00:00.000Z'))
    expect(after.unlinkedMentions).toHaveLength(0)
    expect(after.brokenLinks).toHaveLength(0)
    expect(after.orphans).toHaveLength(0)
  })

  it('verifies target resolution for duplicate titles and does not mislink to the wrong sibling', () => {
    let store = createDefaultKnowledgeStore()
    const spaceId = store.activeSpaceId
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Shared Protocol',
      body: 'First version.',
    })
    const firstId = store.activePageId!
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Shared Protocol',
      body: 'Second version.',
    })
    const secondId = store.activePageId!
    // Ensure deterministic creation order (firstId older than secondId)
    store = {
      ...store,
      pages: store.pages.map(p =>
        p.id === firstId
          ? { ...p, createdAt: '2026-01-01T00:00:00.000Z' }
          : p.id === secondId
            ? { ...p, createdAt: '2026-06-01T00:00:00.000Z' }
            : p,
      ),
    }
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Notes',
      body: 'Refer to Shared Protocol during setup.',
    })

    // Mentions for the shadowed duplicate page should not offer a misdirected auto-link
    expect(findUnlinkedMentions(store, spaceId, secondId)).toHaveLength(0)
    // Orphan finding for the shadowed duplicate page marks canAutoLinkInHub=false and insertOrphanLinkInHub is a safe no-op
    const secondOrphan = findOrphanPages(store, spaceId).find(o => o.pageId === secondId)
    expect(secondOrphan?.canAutoLinkInHub).toBe(false)
    expect(insertOrphanLinkInHub(store, spaceId, secondId)).toBe(store)
  })

  it('audits large libraries quickly using the rarest-token mention index', () => {
    const base = createDefaultKnowledgeStore()
    const root = base.pages[0]!
    const pages = [
      root,
      ...Array.from({ length: 600 }, (_, i) => ({
        ...root,
        id: `page-perf-${i}`,
        parentId: root.id,
        title: `Unique page name ${i}`,
        slug: `unique-page-name-${i}`,
        aliases: [],
        body: 'Unrelated prose spanning a few paragraphs. '.repeat(25),
      })),
    ]
    const bigStore = { ...base, pages }
    const start = performance.now()
    const report = auditWikiGardener(bigStore, bigStore.activeSpaceId)
    const elapsed = performance.now() - start
    expect(report.unlinkedMentions).toHaveLength(0)
    expect(elapsed).toBeLessThan(1000)
  })
})
