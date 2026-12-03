/**
 * Frontmatter-backed Bases engine for PureKnowledge.
 *
 * Turns local Markdown pages (and their JSON/YAML frontmatter properties)
 * into live List, Table, Cards, and Kanban views with instant sorting,
 * filtering, custom property columns, and direct status updates — zero
 * database lock-in.
 */
import type {
  KnowledgePage,
  KnowledgePageKind,
  KnowledgePageStatus,
  KnowledgePropertyValue,
  KnowledgeStore,
} from './knowledgeTypes'
import { updateKnowledgePage, type KnowledgeMutationActor } from './knowledgeStore'

export type BasesViewMode = 'list' | 'table' | 'cards' | 'kanban'
export type BasesSortDirection = 'asc' | 'desc'
export type BasesBuiltInSortField = 'title' | 'updatedAt' | 'status' | 'kind'
export type BasesSortField = BasesBuiltInSortField | (string & {})

export const BASES_STATUS_COLUMNS: readonly KnowledgePageStatus[] = [
  'draft',
  'review',
  'verified',
  'archived',
] as const

export const BASES_STATUS_LABELS: Record<KnowledgePageStatus, string> = {
  draft: 'Draft',
  review: 'In review',
  verified: 'Verified',
  archived: 'Archived',
}

const STATUS_ORDER: Record<KnowledgePageStatus, number> = {
  draft: 0,
  review: 1,
  verified: 2,
  archived: 3,
}

const PRIORITY_CUSTOM_KEYS = ['owner', 'priority', 'verifiedAt'] as const

const RESERVED_KEYS = new Set([
  'id',
  'spaceId',
  'parentId',
  'kind',
  'slug',
  'title',
  'body',
  'tags',
  'links',
  'aliases',
  'createdAt',
  'updatedAt',
  'status',
  'guidanceStatus',
])

export interface BasesFilter {
  query?: string
  status?: KnowledgePageStatus | 'all'
  kind?: KnowledgePageKind | 'all'
  tag?: string | 'all'
}

export interface BasesRow {
  page: KnowledgePage
  status: KnowledgePageStatus
  properties: Record<string, KnowledgePropertyValue>
  excerpt: string
}

export function isKnowledgePageStatus(value: unknown): value is KnowledgePageStatus {
  return (
    value === 'draft' ||
    value === 'review' ||
    value === 'verified' ||
    value === 'archived'
  )
}

export function normalizeStatusValue(raw: unknown): KnowledgePageStatus | null {
  if (typeof raw !== 'string') return null
  const normalized = raw.trim().toLowerCase().replace(/[\s_-]+/g, ' ')
  if (normalized === 'draft' || normalized === 'todo' || normalized === 'wip') {
    return 'draft'
  }
  if (
    normalized === 'review' ||
    normalized === 'in review' ||
    normalized === 'in progress' ||
    normalized === 'pending'
  ) {
    return 'review'
  }
  if (
    normalized === 'verified' ||
    normalized === 'current' ||
    normalized === 'published' ||
    normalized === 'done' ||
    normalized === 'approved'
  ) {
    return 'verified'
  }
  if (
    normalized === 'archived' ||
    normalized === 'retired' ||
    normalized === 'deprecated'
  ) {
    return 'archived'
  }
  return null
}

/** Resolve canonical workflow status for a page from frontmatter / governance. */
export function resolvePageStatus(page: KnowledgePage): KnowledgePageStatus {
  if (isKnowledgePageStatus(page.status)) return page.status
  const fromProp = normalizeStatusValue(page.properties?.status)
  if (fromProp) return fromProp
  const fromInline = normalizeStatusValue(parseInlineFrontmatterRaw(page.body).status)
  if (fromInline) return fromInline
  if (page.governance?.archived || page.guidanceStatus === 'retired') {
    return 'archived'
  }
  if (page.guidanceStatus === 'current' || page.governance?.publication) {
    return 'verified'
  }
  return 'draft'
}

/** Parse a lightweight inline YAML/JSON frontmatter block if present at the top of body (including reserved keys like status). */
function parseInlineFrontmatterRaw(body: string): Record<string, unknown> {
  const normalized = body.replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return {}
  const closeIdx = normalized.indexOf('\n---\n', 4)
  if (closeIdx === -1) return {}
  const rawBlock = normalized.slice(4, closeIdx).trim()
  if (!rawBlock) return {}
  if (rawBlock.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawBlock) as unknown
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }
  const result: Record<string, unknown> = {}
  for (const line of rawBlock.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const match = /^([A-Za-z0-9_.-]+)\s*:\s*(.+)$/.exec(line)
    if (!match) return {}
    const key = match[1]!
    const rawVal = match[2]!.trim()
    if (!rawVal) continue
    if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
      result[key] = rawVal
        .slice(1, -1)
        .split(',')
        .map(item => item.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean)
    } else if (rawVal === 'true' || rawVal === 'false') {
      result[key] = rawVal === 'true'
    } else if (/^-?\d+(\.\d+)?$/.test(rawVal)) {
      result[key] = Number(rawVal)
    } else {
      result[key] = rawVal.replace(/^["']|["']$/g, '')
    }
  }
  return result
}

function parseInlineBodyFrontmatter(body: string): Record<string, KnowledgePropertyValue> {
  return sanitizePropertyRecord(parseInlineFrontmatterRaw(body))
}

export function sanitizePropertyRecord(
  input: Record<string, unknown>,
): Record<string, KnowledgePropertyValue> {
  const out: Record<string, KnowledgePropertyValue> = {}
  for (const [key, value] of Object.entries(input)) {
    const cleanKey = key.trim()
    if (!cleanKey || RESERVED_KEYS.has(cleanKey)) continue
    if (
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      if (typeof value === 'string' && !value.trim()) continue
      out[cleanKey] = value
    } else if (Array.isArray(value)) {
      const strings = value
        .map(item => String(item ?? '').trim())
        .filter(Boolean)
      if (strings.length > 0) out[cleanKey] = strings
    }
  }
  return out
}

/** Extract merged custom frontmatter properties for display, sorting, and filtering. */
export function extractPageProperties(
  page: KnowledgePage,
): Record<string, KnowledgePropertyValue> {
  const inline = parseInlineBodyFrontmatter(page.body)
  const merged: Record<string, KnowledgePropertyValue> = {
    ...sanitizePropertyRecord(inline),
    ...(page.properties ? sanitizePropertyRecord(page.properties) : {}),
  }
  if (!merged.owner && page.governance?.owner?.trim()) {
    merged.owner = page.governance.owner.trim()
  }
  if (!merged.verifiedAt) {
    const verifiedDate = page.lastChecked?.at ?? page.governance?.publication?.at
    if (verifiedDate) merged.verifiedAt = verifiedDate.slice(0, 10)
  }
  return merged
}

/** Collect all custom frontmatter property keys present across a list of pages. */
export function collectCustomPropertyKeys(
  pages: readonly KnowledgePage[],
): string[] {
  const keys = new Set<string>()
  for (const page of pages) {
    for (const key of Object.keys(extractPageProperties(page))) {
      keys.add(key)
    }
  }
  const ordered: string[] = []
  for (const preferred of PRIORITY_CUSTOM_KEYS) {
    if (keys.has(preferred)) {
      ordered.push(preferred)
      keys.delete(preferred)
    }
  }
  return [...ordered, ...[...keys].sort((a, b) => a.localeCompare(b))]
}

export function formatPropertyValue(value: KnowledgePropertyValue | undefined): string {
  if (value === undefined) return ''
  if (Array.isArray(value)) return value.join(', ')
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}

export function formatPropertyLabel(key: string): string {
  if (key === 'verifiedAt') return 'Verified'
  if (key === 'updatedAt') return 'Updated'
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, char => char.toUpperCase())
}

function excerptFromBody(body: string): string {
  const cleaned = body
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/[*_`>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length <= 140) return cleaned
  return `${cleaned.slice(0, 137).trimEnd()}…`
}

function compareValues(
  a: KnowledgePropertyValue | undefined,
  b: KnowledgePropertyValue | undefined,
  direction: BasesSortDirection,
): number {
  const aEmpty = a === undefined || a === '' || (Array.isArray(a) && a.length === 0)
  const bEmpty = b === undefined || b === '' || (Array.isArray(b) && b.length === 0)
  if (aEmpty && bEmpty) return 0
  // Keep empty values at the bottom regardless of sort direction.
  if (aEmpty) return 1
  if (bEmpty) return -1

  const factor = direction === 'asc' ? 1 : -1
  if (typeof a === 'number' && typeof b === 'number') {
    return (a - b) * factor
  }
  const aStr = formatPropertyValue(a)
  const bStr = formatPropertyValue(b)
  return aStr.localeCompare(bStr, undefined, { numeric: true, sensitivity: 'base' }) * factor
}

/** Query, filter, and sort pages for Bases views. */
export function queryBasesPages(
  pages: readonly KnowledgePage[],
  filter: BasesFilter = {},
  sortField: BasesSortField = 'updatedAt',
  sortDirection: BasesSortDirection = 'desc',
): BasesRow[] {
  const queryNeedle = filter.query?.trim().toLowerCase() ?? ''
  const rows: BasesRow[] = []

  for (const page of pages) {
    const status = resolvePageStatus(page)
    if (filter.status && filter.status !== 'all' && status !== filter.status) {
      continue
    }
    if (filter.kind && filter.kind !== 'all' && page.kind !== filter.kind) {
      continue
    }
    if (filter.tag && filter.tag !== 'all' && !page.tags.includes(filter.tag)) {
      continue
    }
    const properties = extractPageProperties(page)
    if (queryNeedle) {
      const propText = Object.entries(properties)
        .map(([k, v]) => `${k} ${formatPropertyValue(v)}`)
        .join(' ')
      const haystack = [
        page.title,
        ...(page.aliases ?? []),
        ...page.tags,
        status,
        page.kind,
        propText,
        page.body,
      ]
        .join(' ')
        .toLowerCase()
      if (!haystack.includes(queryNeedle)) continue
    }
    rows.push({
      page,
      status,
      properties,
      excerpt: excerptFromBody(page.body),
    })
  }

  const factor = sortDirection === 'asc' ? 1 : -1
  rows.sort((a, b) => {
    let diff = 0
    if (sortField === 'title') {
      diff = a.page.title.localeCompare(b.page.title, undefined, { sensitivity: 'base' }) * factor
    } else if (sortField === 'updatedAt') {
      const ta = Date.parse(a.page.updatedAt) || 0
      const tb = Date.parse(b.page.updatedAt) || 0
      diff = (ta - tb) * factor
    } else if (sortField === 'status') {
      diff = (STATUS_ORDER[a.status] - STATUS_ORDER[b.status]) * factor
    } else if (sortField === 'kind') {
      diff = a.page.kind.localeCompare(b.page.kind) * factor
    } else {
      diff = compareValues(a.properties[sortField], b.properties[sortField], sortDirection)
    }
    if (diff !== 0) return diff
    return a.page.title.localeCompare(b.page.title, undefined, { sensitivity: 'base' })
  })

  return rows
}

/** Group Bases rows into Kanban status columns. */
export function groupBasesByStatus(
  rows: readonly BasesRow[],
): Record<KnowledgePageStatus, BasesRow[]> {
  const groups: Record<KnowledgePageStatus, BasesRow[]> = {
    draft: [],
    review: [],
    verified: [],
    archived: [],
  }
  for (const row of rows) {
    groups[row.status].push(row)
  }
  return groups
}

/** Update a page's frontmatter status cleanly (e.g. from Kanban or Table view). */
export function updatePageFrontmatterStatus(
  store: KnowledgeStore,
  pageId: string,
  nextStatus: KnowledgePageStatus,
  options?: { actor?: KnowledgeMutationActor; forceRefreshVerification?: boolean },
): KnowledgeStore {
  const page = store.pages.find(candidate => candidate.id === pageId)
  if (!page) return store
  const nextProperties = { ...(page.properties ?? {}) }
  const nowIso = new Date().toISOString()
  if (nextStatus === 'verified' && (!nextProperties.verifiedAt || options?.forceRefreshVerification)) {
    nextProperties.verifiedAt = nowIso.slice(0, 10)
  }
  return updateKnowledgePage(
    store,
    pageId,
    {
      status: nextStatus,
      ...(Object.keys(nextProperties).length > 0 ? { properties: nextProperties } : {}),
      ...(options?.forceRefreshVerification
        ? {
            lastChecked: {
              actorType: options.actor?.type === 'agent' ? 'agent' : 'human',
              actorName: options.actor?.name ?? 'You',
              at: nowIso,
            },
          }
        : {}),
    },
    options,
  )
}

/** Set or remove a custom frontmatter property on a page. */
export function updatePageFrontmatterProperty(
  store: KnowledgeStore,
  pageId: string,
  key: string,
  value: KnowledgePropertyValue | undefined,
  options?: { actor?: KnowledgeMutationActor },
): KnowledgeStore {
  const cleanKey = key.trim()
  if (!cleanKey || RESERVED_KEYS.has(cleanKey)) return store
  const page = store.pages.find(candidate => candidate.id === pageId)
  if (!page) return store
  const nextProps: Record<string, KnowledgePropertyValue> = {
    ...(page.properties ?? {}),
  }
  if (
    value === undefined ||
    (typeof value === 'string' && !value.trim()) ||
    (Array.isArray(value) && value.length === 0)
  ) {
    delete nextProps[cleanKey]
  } else {
    nextProps[cleanKey] = value
  }
  return updateKnowledgePage(store, pageId, { properties: nextProps }, options)
}
