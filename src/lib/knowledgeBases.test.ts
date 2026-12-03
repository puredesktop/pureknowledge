import { describe, expect, it } from 'vitest'
import {
  collectCustomPropertyKeys,
  extractPageProperties,
  groupBasesByStatus,
  queryBasesPages,
  resolvePageStatus,
  updatePageFrontmatterProperty,
  updatePageFrontmatterStatus,
} from './knowledgeBases'
import {
  createDefaultKnowledgeStore,
  createKnowledgePage,
} from './knowledgeStore'
import type { KnowledgePage } from './knowledgeTypes'
import { createStandaloneDemoStore } from './standaloneDemo'

function makePage(overrides: Partial<KnowledgePage>): KnowledgePage {
  return {
    id: 'page-1',
    spaceId: 'space-1',
    parentId: null,
    kind: 'wiki',
    slug: 'sample',
    title: 'Sample',
    body: 'Body text',
    tags: [],
    links: [],
    aliases: [],
    createdAt: '2026-11-01T10:00:00.000Z',
    updatedAt: '2026-11-10T10:00:00.000Z',
    ...overrides,
  }
}

describe('knowledgeBases engine', () => {
  it('resolves workflow status from explicit frontmatter, guidanceStatus, and governance', () => {
    expect(resolvePageStatus(makePage({ status: 'review' }))).toBe('review')
    expect(resolvePageStatus(makePage({ guidanceStatus: 'current' }))).toBe('verified')
    expect(resolvePageStatus(makePage({ guidanceStatus: 'retired' }))).toBe('archived')
    expect(
      resolvePageStatus(makePage({ governance: { category: 'policy', archived: true } })),
    ).toBe('archived')
    expect(resolvePageStatus(makePage({ properties: { status: 'In Review' } }))).toBe('review')
    expect(resolvePageStatus(makePage({}))).toBe('draft')
  })

  it('extracts custom frontmatter properties from page.properties, governance, and inline YAML', () => {
    const page = makePage({
      properties: { owner: 'Dr. Ada', priority: 'high', score: 92 },
      body: '---\nteam: Genomics\nverifiedAt: 2026-11-20\n---\n\nContent here.',
    })
    const props = extractPageProperties(page)
    expect(props).toEqual({
      team: 'Genomics',
      verifiedAt: '2026-11-20',
      owner: 'Dr. Ada',
      priority: 'high',
      score: 92,
    })

    const keys = collectCustomPropertyKeys([page])
    expect(keys.slice(0, 3)).toEqual(['owner', 'priority', 'verifiedAt'])
    expect(keys).toContain('score')
    expect(keys).toContain('team')
  })

  it('filters pages by status, kind, tag, and full-text query across frontmatter properties', () => {
    const store = createStandaloneDemoStore()
    const spacePages = store.pages

    const verifiedOnly = queryBasesPages(spacePages, { status: 'verified' })
    expect(verifiedOnly.length).toBeGreaterThan(0)
    expect(verifiedOnly.every(row => row.status === 'verified')).toBe(true)

    const notesOnly = queryBasesPages(spacePages, { kind: 'note' })
    expect(notesOnly.map(row => row.page.title)).toEqual(['Grant Data Archive 2025'])

    const sopTagged = queryBasesPages(spacePages, { tag: 'sop' })
    expect(sopTagged.map(row => row.page.title).sort()).toEqual([
      'Lab Onboarding Protocol',
      'Reproducibility Checklist',
      'Spectroscopy Calibration SOP',
    ])

    const byOwner = queryBasesPages(spacePages, { query: 'Marcus Chen' })
    expect(byOwner.map(row => row.page.title).sort()).toEqual([
      'Q4 Sequencing Roadmap',
      'Spectroscopy Calibration SOP',
    ])
  })

  it('sorts by title, updatedAt, status workflow order, and custom properties with empties last', () => {
    const pages = [
      makePage({
        id: 'p1',
        title: 'Zebra',
        status: 'archived',
        updatedAt: '2026-11-01T00:00:00.000Z',
        properties: { owner: 'Charlie', rank: 10 },
      }),
      makePage({
        id: 'p2',
        title: 'Alpha',
        status: 'draft',
        updatedAt: '2026-12-01T00:00:00.000Z',
        properties: { owner: 'Alice', rank: 2 },
      }),
      makePage({
        id: 'p3',
        title: 'Middle',
        status: 'review',
        updatedAt: '2026-11-15T00:00:00.000Z',
        properties: {},
      }),
    ]

    expect(queryBasesPages(pages, {}, 'title', 'asc').map(r => r.page.title)).toEqual([
      'Alpha',
      'Middle',
      'Zebra',
    ])
    expect(queryBasesPages(pages, {}, 'status', 'asc').map(r => r.status)).toEqual([
      'draft',
      'review',
      'archived',
    ])
    expect(queryBasesPages(pages, {}, 'updatedAt', 'desc').map(r => r.page.id)).toEqual([
      'p2',
      'p3',
      'p1',
    ])
    // Numeric custom sort puts 2 before 10, and missing values last
    expect(queryBasesPages(pages, {}, 'rank', 'asc').map(r => r.page.id)).toEqual([
      'p2',
      'p1',
      'p3',
    ])
    expect(queryBasesPages(pages, {}, 'rank', 'desc').map(r => r.page.id)).toEqual([
      'p1',
      'p2',
      'p3',
    ])
  })

  it('groups rows cleanly into Kanban columns and updates frontmatter status & properties', () => {
    let store = createDefaultKnowledgeStore()
    const spaceId = store.activeSpaceId
    store = createKnowledgePage(store, {
      spaceId,
      kind: 'wiki',
      title: 'Assay Protocol',
      status: 'draft',
      properties: { owner: 'Sam' },
    })
    const pageId = store.activePageId!

    const groupedBefore = groupBasesByStatus(queryBasesPages(store.pages))
    expect(groupedBefore.draft.some(row => row.page.id === pageId)).toBe(true)

    store = updatePageFrontmatterStatus(store, pageId, 'verified')
    const updated = store.pages.find(p => p.id === pageId)!
    expect(updated.status).toBe('verified')
    expect(updated.properties?.owner).toBe('Sam')
    expect(typeof updated.properties?.verifiedAt).toBe('string')

    const groupedAfter = groupBasesByStatus(queryBasesPages(store.pages))
    expect(groupedAfter.verified.some(row => row.page.id === pageId)).toBe(true)

    store = updatePageFrontmatterProperty(store, pageId, 'priority', 'high')
    expect(store.pages.find(p => p.id === pageId)?.properties?.priority).toBe('high')

    store = updatePageFrontmatterProperty(store, pageId, 'priority', undefined)
    expect(store.pages.find(p => p.id === pageId)?.properties?.priority).toBeUndefined()
  })

  it('forceRefreshVerification refreshes verifiedAt, lastChecked, and updatedAt for an already-verified stale page', () => {
    let store = createDefaultKnowledgeStore()
    store = createKnowledgePage(store, {
      spaceId: store.activeSpaceId,
      kind: 'wiki',
      title: 'Old Verified SOP',
      status: 'verified',
      properties: { verifiedAt: '2020-01-01' },
    })
    const pageId = store.activePageId!
    store = {
      ...store,
      pages: store.pages.map(p =>
        p.id === pageId ? { ...p, updatedAt: '2020-01-01T00:00:00.000Z' } : p,
      ),
    }

    const refreshed = updatePageFrontmatterStatus(store, pageId, 'verified', {
      forceRefreshVerification: true,
    })
    expect(refreshed).not.toBe(store)
    const updated = refreshed.pages.find(p => p.id === pageId)!
    expect(updated.updatedAt).not.toBe('2020-01-01T00:00:00.000Z')
    expect(updated.lastChecked?.at).toBeTruthy()
    expect(updated.properties?.verifiedAt).not.toBe('2020-01-01')
  })
})
