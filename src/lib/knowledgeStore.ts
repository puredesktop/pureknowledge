import { validateGuidancePatch, type GuidancePatch, type GuidanceFilter, guidancePriority, matchesGuidanceFilter } from './knowledgeGuidance'
/*
 * Note on the `activity` arrays written throughout this store:
 * DEPRECATED(operations-ledger) — as a CROSS-APP FEED source only. They stay
 * as in-app knowledge history, but the assistant's ledger no longer scrapes
 * them; interactions worth surfacing suite-wide must also go through
 * `recordOperation` (see bridge/platformBridge.ts).
 */
import type {
  CreatePageInput,
  CreateSpaceInput,
  KnowledgeActivity,
  KnowledgeAgentChange,
  KnowledgeAgentChangePatch,
  KnowledgeAgentChangeSeverity,
  KnowledgeAgentChangeType,
  KnowledgeLink,
  KnowledgePage,
  KnowledgeSpace,
  KnowledgeStore,
} from './knowledgeTypes'

const SCHEMA_VERSION = 1
const DIRECTORY_TAG = 'directory'

export interface KnowledgeMutationActor {
  type: NonNullable<KnowledgeActivity['actorType']>
  name?: string
}

interface KnowledgeMutationOptions {
  actor?: KnowledgeMutationActor
}

export interface ProposeKnowledgeAgentChangeInput {
  expectedPage?: string
  spaceId: string
  pageId?: string
  agentName: string
  agentId?: string
  sourceAppSlug?: string
  severity?: KnowledgeAgentChangeSeverity
  changeType: KnowledgeAgentChangeType
  title: string
  summary: string
  before?: string
  after?: string
  patch: KnowledgeAgentChangePatch
}

function createId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2)
  return `${prefix}-${random}`
}

function now(): string {
  return new Date().toISOString()
}

export function slugifyPageTitle(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'untitled'
}

/**
 * The rich editor's markdown serializer escapes literal brackets, so a
 * typed [[Page]] round-trips as \[\[Page\]\]. Wikilink syntax is OURS —
 * normalize the escaped form back before extraction or rendering.
 */
export function normalizeWikiLinkEscapes(text: string): string {
  return text.replace(/\\\[\\\[([^\]]*?)\\\]\\\]/g, '[[$1]]')
}

function stripInlineCode(line: string): string {
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] === '`') {
      let tickEnd = i
      while (tickEnd < line.length && line[tickEnd] === '`') tickEnd += 1
      const ticks = line.slice(i, tickEnd)
      const close = line.indexOf(ticks, tickEnd)
      if (close !== -1) {
        out += ' '
        i = close + ticks.length
        continue
      }
      out += ticks
      i = tickEnd
      continue
    }
    out += line[i]
    i += 1
  }
  return out
}

function stripCodeBlocksAndInlineCode(body: string): string {
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  const kept: string[] = []
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  for (const line of lines) {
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
    if (!fenceChar) {
      kept.push(stripInlineCode(line))
    }
  }
  return kept.join('\n')
}

export function extractWikiLinks(body: string): string[] {
  const links = new Set<string>()
  const pattern = /\[\[([^\]]+)\]\]/g
  const searchable = normalizeWikiLinkEscapes(stripCodeBlocksAndInlineCode(body))
  let match = pattern.exec(searchable)
  while (match) {
    const raw = match[1] ?? ''
    const pipeIdx = raw.indexOf('|')
    const title = (pipeIdx === -1 ? raw : raw.slice(0, pipeIdx)).trim()
    if (title) links.add(title)
    match = pattern.exec(searchable)
  }
  return [...links]
}

export interface MarkdownHeadingItem {
  text: string
  level: number
  id: string
}

/** Extract markdown headings while skipping fenced code blocks. */
export function extractMarkdownHeadings(body: string): MarkdownHeadingItem[] {
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  const headings: MarkdownHeadingItem[] = []
  const seen = new Map<string, number>()
  let fenceChar: '`' | '~' | null = null
  let fenceLen = 0
  for (const line of lines) {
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
    const match = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line)
    if (!match) continue
    const text = match[2]!.trim()
    if (!text) continue
    const base =
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'section'
    const count = seen.get(base) ?? 0
    seen.set(base, count + 1)
    headings.push({
      text,
      level: match[1]!.length,
      id: count === 0 ? `heading-${base}` : `heading-${base}-${count}`,
    })
  }
  return headings
}

/** Rewrite wikilinks targeting `oldTitle` to `newTitle`, preserving piped display labels and skipping code. */
export function rewriteWikiLinksForRename(
  body: string,
  oldTitle: string,
  newTitle: string,
): string {
  const oldNeedle = oldTitle.trim().toLowerCase()
  const nextTitle = newTitle.trim()
  if (!oldNeedle || !nextTitle || oldNeedle === nextTitle.toLowerCase()) {
    return body
  }
  const replaceSegment = (segment: string): string =>
    segment.replace(
      /(?:\\\[\\\[|\[\[)([^\]]+?)(?:\\\]\\\]|\]\])/g,
      (whole, raw: string) => {
        const pipeIdx = raw.indexOf('|')
        const target = (pipeIdx === -1 ? raw : raw.slice(0, pipeIdx)).trim()
        if (target.toLowerCase() !== oldNeedle) return whole
        if (pipeIdx === -1) return `[[${nextTitle}]]`
        const display = raw.slice(pipeIdx + 1)
        return `[[${nextTitle}|${display}]]`
      },
    )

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
      // Preserve inline code spans while rewriting text around them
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

/**
 * Would filing `pageId` under `parentId` make the page an ancestor of itself?
 * True for the page itself, any of its descendants, and a parent whose own
 * chain already loops.
 */
export function wouldCreateParentCycle(
  store: KnowledgeStore,
  pageId: string,
  parentId: string | null,
): boolean {
  if (!parentId) return false
  const pageById = new Map(store.pages.map(page => [page.id, page]))
  const seen = new Set<string>()
  let cursor: string | null = parentId
  while (cursor) {
    if (cursor === pageId || seen.has(cursor)) return true
    seen.add(cursor)
    cursor = pageById.get(cursor)?.parentId ?? null
  }
  return false
}

export function isKnowledgeDirectoryPage(page: KnowledgePage): boolean {
  return page.kind === 'wiki' && page.tags.includes(DIRECTORY_TAG)
}

export function createDirectoryIndexBody(title: string): string {
  return `Index for ${
    title.trim() || 'this directory'
  }.\n\nAgents maintain this page with a short note about what exists in each file in this directory.`
}

function activity(
  type: KnowledgeActivity['type'],
  text: string,
  pageId?: string,
  actor?: KnowledgeMutationActor,
): KnowledgeActivity {
  return {
    id: createId('activity'),
    pageId,
    at: now(),
    actorType: actor?.type,
    actorName: actor?.name,
    type,
    text,
  }
}

export function createDefaultKnowledgeStore(): KnowledgeStore {
  const at = now()
  const spaceId = createId('space')
  const pageId = createId('page')
  return {
    schemaVersion: SCHEMA_VERSION,
    spaces: [
      {
        id: spaceId,
        name: 'Knowledge Base',
        description: 'Durable context for PureScience work.',
        rootPageId: pageId,
        createdAt: at,
        updatedAt: at,
      },
    ],
    pages: [
      {
        id: pageId,
        spaceId,
        parentId: null,
        kind: 'wiki',
        slug: 'index',
        title: '_index',
        body: 'This is the root index for the wiki. Agents maintain this page with a short note about what exists in each top-level file and directory.',
        tags: ['start'],
        links: [],
        aliases: ['Start here'],
        createdAt: at,
        updatedAt: at,
      },
    ],
    activity: [
      {
        id: createId('activity'),
        pageId,
        at,
        type: 'page.created',
        text: 'Created starter wiki page',
      },
    ],
    agentChanges: [],
    activeSpaceId: spaceId,
    activePageId: pageId,
  }
}

export function parseKnowledgeStore(text: string): KnowledgeStore {
  const parsed = JSON.parse(text) as Partial<KnowledgeStore>
  return migrateKnowledgeStore(parsed)
}

export function serializeKnowledgeStore(store: KnowledgeStore): string {
  return `${JSON.stringify(store, null, 2)}\n`
}

export function migrateKnowledgeStore(
  input: Partial<KnowledgeStore> | null | undefined,
): KnowledgeStore {
  if (!input || input.schemaVersion !== SCHEMA_VERSION) {
    return createDefaultKnowledgeStore()
  }

  const fallback = createDefaultKnowledgeStore()
  const rawSpaces = Array.isArray(input.spaces) ? input.spaces : fallback.spaces
  const rawPages = Array.isArray(input.pages) ? input.pages : fallback.pages
  const pages: KnowledgePage[] = rawPages.map(rawPage => {
    const page = rawPage as KnowledgePage
    const tags = Array.isArray(page.tags) ? page.tags : []
    const body = typeof page.body === 'string' ? page.body : ''
    return {
      ...page,
      parentId:
        typeof page.parentId === 'string' || page.parentId === null
          ? page.parentId
          : null,
      slug: page.slug || slugifyPageTitle(page.title),
      aliases: Array.isArray(page.aliases) ? page.aliases : [],
      body:
        tags.includes(DIRECTORY_TAG) && !body.trim()
          ? createDirectoryIndexBody(page.title)
          : body,
      tags,
      links: Array.isArray(page.links) ? page.links : [],
    }
  })
  const spaces = rawSpaces.map(rawSpace => {
    const space = rawSpace as KnowledgeSpace
    const wikiPages = pages.filter(
      page => page.spaceId === space.id && page.kind === 'wiki',
    )
    const rootPage =
      wikiPages.find(page => page.id === space.rootPageId) ??
      wikiPages.find(page => page.title === '_index') ??
      wikiPages.find(page => page.slug === 'index') ??
      wikiPages.find(page => page.slug === 'home') ??
      wikiPages.find(page => page.title.toLowerCase() === 'start here') ??
      wikiPages[0] ??
      null

    return {
      ...space,
      rootPageId: rootPage?.id ?? null,
    }
  })
  const activeSpaceId =
    input.activeSpaceId &&
    spaces.some(space => space.id === input.activeSpaceId)
      ? input.activeSpaceId
      : spaces[0]?.id ?? fallback.activeSpaceId
  const activePageId =
    input.activePageId && pages.some(page => page.id === input.activePageId)
      ? input.activePageId
      : pages.find(page => page.spaceId === activeSpaceId)?.id ?? null
  const agentChanges = Array.isArray(input.agentChanges)
    ? input.agentChanges.map(rawChange => {
        const change = rawChange as KnowledgeAgentChange
        return {
          ...change,
          status: change.status ?? 'pending',
          severity: change.severity ?? 'normal',
          patch: change.patch ?? {},
        }
      })
    : []

  return {
    schemaVersion: SCHEMA_VERSION,
    ...(typeof input.organisationId === 'string' ? { organisationId: input.organisationId } : {}),
    spaces,
    pages,
    activity: Array.isArray(input.activity) ? input.activity : [],
    agentChanges,
    activeSpaceId,
    activePageId,
  }
}

export function createKnowledgeSpace(
  store: KnowledgeStore,
  input: CreateSpaceInput,
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const name = input.name.trim()
  if (!name) return store

  const at = now()
  const rootPageId = createId('page')
  const space = {
    id: createId('space'),
    name,
    description: input.description?.trim() ?? '',
    rootPageId,
    createdAt: at,
    updatedAt: at,
  }
  const rootPage: KnowledgePage = {
    id: rootPageId,
    spaceId: space.id,
    parentId: null,
    kind: 'wiki',
    slug: 'index',
    title: '_index',
    body: createDirectoryIndexBody(name),
    tags: [],
    links: [],
    aliases: [],
    createdAt: at,
    updatedAt: at,
  }

  return {
    ...store,
    spaces: [...store.spaces, space],
    pages: [rootPage, ...store.pages],
    activeSpaceId: space.id,
    activePageId: rootPage.id,
    activity: [
      activity(
        'space.created',
        `Created space ${space.name}`,
        undefined,
        options.actor,
      ),
      activity(
        'page.created',
        `Created root page _index`,
        rootPage.id,
        options.actor,
      ),
      ...store.activity,
    ],
  }
}

export function renameKnowledgeSpace(
  store: KnowledgeStore,
  spaceId: string,
  nextName: string,
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const name = nextName.trim()
  if (!name) return store
  const existing = store.spaces.find(space => space.id === spaceId)
  if (!existing || existing.name === name) return store
  const at = now()
  return {
    ...store,
    spaces: store.spaces.map(space =>
      space.id === spaceId ? { ...space, name, updatedAt: at } : space,
    ),
    activity: [
      activity(
        'page.updated',
        `Renamed space ${existing.name} to ${name}`,
        existing.rootPageId ?? undefined,
        options.actor,
      ),
      ...store.activity,
    ],
  }
}

export function createKnowledgePage(
  store: KnowledgeStore,
  input: CreatePageInput,
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const title = input.title.trim()
  if (!title) return store

  const at = now()
  const page: KnowledgePage = {
    ...(input.tags?.includes('policy') || store.pages.find(p => p.id === input.parentId)?.tags.includes('policy-directory') ? { governance: { category: 'policy' as const } } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.properties && Object.keys(input.properties).length > 0
      ? { properties: { ...input.properties } }
      : {}),
    id: createId('page'),
    spaceId: input.spaceId,
    parentId: input.parentId ?? null,
    kind: input.kind,
    slug: slugifyPageTitle(title),
    title,
    body: input.body?.trim() ?? '',
    tags: input.tags ?? [],
    links: [],
    aliases: input.aliases ? [...input.aliases] : [],
    createdAt: at,
    updatedAt: at,
  }

  return {
    ...store,
    pages: [page, ...store.pages],
    activeSpaceId: page.spaceId,
    activePageId: page.id,
    activity: [
      activity(
        'page.created',
        `Created ${page.kind === 'wiki' ? 'wiki page' : 'note'} ${page.title}`,
        page.id,
        options.actor,
      ),
      ...store.activity,
    ],
  }
}

export function updateKnowledgePage(
  store: KnowledgeStore,
  pageId: string,
  patch: Partial<
    Pick<
      KnowledgePage,
      'title' | 'body' | 'tags' | 'kind' | 'parentId' | 'governance' | 'aliases' | 'links' | 'status' | 'properties'
    >
  > & GuidancePatch,
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const page = store.pages.find(candidate => candidate.id === pageId)
  if (!page) return store
  validateGuidancePatch(store, page, patch)
  const title = patch.title?.trim() || page.title
  const body = patch.body ?? page.body
  const tags = patch.tags ?? page.tags
  const aliases = patch.aliases ?? page.aliases
  const links = patch.links ?? page.links
  const kind = patch.kind ?? page.kind
  const status = patch.status === undefined ? page.status : patch.status
  const properties = patch.properties === undefined ? page.properties : patch.properties
  const parentId = patch.parentId === undefined ? page.parentId : patch.parentId
  const governance = patch.governance ?? page.governance ?? (store.pages.find(p=>p.id===parentId)?.tags.includes('policy-directory') ? {category:'policy' as const} : undefined)
  const isSpaceRoot = store.spaces.some(space => space.rootPageId === pageId)
  if (parentId !== page.parentId && wouldCreateParentCycle(store, pageId, parentId)) {
    throw new Error(`"${page.title}" cannot be filed under itself or one of its own pages.`)
  }
  if (isSpaceRoot && (kind !== 'wiki' || parentId !== null)) {
    throw new Error(`"${page.title}" is a space root and must remain a top-level wiki page.`)
  }
  if (parentId) {
    const parent = store.pages.find(candidate => candidate.id === parentId)
    if (parent && parent.spaceId !== page.spaceId) {
      throw new Error(`"${page.title}" cannot be filed under a page from another space.`)
    }
  }

  const sameAliases =
    (aliases ?? []).length === (page.aliases ?? []).length &&
    (aliases ?? []).every((alias, index) => alias === (page.aliases ?? [])[index])
  const sameLinks =
    links === page.links || JSON.stringify(links) === JSON.stringify(page.links)
  const sameProperties =
    properties === page.properties ||
    JSON.stringify(properties ?? {}) === JSON.stringify(page.properties ?? {})

  if (
    (patch.guidanceStatus === undefined || (patch.guidanceStatus ?? undefined) === page.guidanceStatus) &&
    (patch.replacementPageId === undefined || patch.replacementPageId === page.replacementPageId) &&
    (patch.lastChecked === undefined || JSON.stringify(patch.lastChecked ?? undefined) === JSON.stringify(page.lastChecked)) &&
    status === page.status &&
    sameProperties &&
    title === page.title &&
    body === page.body &&
    kind === page.kind &&
    parentId === page.parentId &&
    tags.length === page.tags.length &&
    tags.every((tag, index) => tag === page.tags[index]) &&
    sameAliases &&
    sameLinks &&
    JSON.stringify(governance) === JSON.stringify(page.governance)
  ) {
    return store
  }

  const { guidanceStatus, lastChecked, replacementPageId, ...contentPatch } = patch
  const nextPage: KnowledgePage = {
    ...page,
    ...contentPatch,
    ...(guidanceStatus === undefined ? {} : { guidanceStatus: guidanceStatus ?? undefined }),
    ...(lastChecked === undefined ? {} : { lastChecked: lastChecked ?? undefined }),
    ...(replacementPageId === undefined ? {} : { replacementPageId }),
    ...(governance ? {governance} : {}),
    ...(status !== undefined ? { status } : {}),
    ...(properties !== undefined ? { properties } : {}),
    title,
    body,
    tags,
    ...(aliases !== undefined ? { aliases } : {}),
    links,
    kind,
    parentId,
    slug: title === page.title ? page.slug : slugifyPageTitle(title),
    updatedAt: now(),
    promotedAt:
      page.kind === 'note' && patch.kind === 'wiki' ? now() : page.promotedAt,
  }

  if (guidanceStatus === null) delete nextPage.guidanceStatus
  if (lastChecked === null) delete nextPage.lastChecked
  const promoted = page.kind === 'note' && nextPage.kind === 'wiki'

  return {
    ...store,
    pages: store.pages.map(candidate =>
      candidate.id === pageId ? nextPage : candidate,
    ),
    activity: [
      activity(
        promoted ? 'page.promoted' : 'page.updated',
        promoted
          ? `Promoted ${nextPage.title} to wiki`
          : patch.governance?.publication?.at && patch.governance.publication.at!==page.governance?.publication?.at ? `Published policy ${nextPage.title}` : `Updated ${nextPage.title}`,
        nextPage.id,
        options.actor,
      ),
      ...store.activity,
    ],
  }
}

export function deleteKnowledgePage(
  store: KnowledgeStore,
  pageId: string,
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const page = store.pages.find(candidate => candidate.id === pageId)
  if (!page) return store
  if (store.spaces.some(space => space.rootPageId === pageId)) return store

  const pageIdsToDelete = new Set<string>([pageId])
  let changed = true
  while (changed) {
    changed = false
    for (const candidate of store.pages) {
      if (
        candidate.parentId &&
        pageIdsToDelete.has(candidate.parentId) &&
        !pageIdsToDelete.has(candidate.id)
      ) {
        pageIdsToDelete.add(candidate.id)
        changed = true
      }
    }
  }

  const remainingPages = store.pages.filter(
    candidate => !pageIdsToDelete.has(candidate.id),
  )
  const fallbackPage =
    remainingPages.find(candidate => candidate.id === page.parentId) ??
    remainingPages.find(candidate => candidate.spaceId === page.spaceId) ??
    null

  return {
    ...store,
    pages: remainingPages,
    activePageId: pageIdsToDelete.has(store.activePageId ?? '')
      ? fallbackPage?.id ?? null
      : store.activePageId,
    activity: [
      activity(
        'page.deleted',
        `Deleted wiki page ${page.title}`,
        undefined,
        options.actor,
      ),
      ...store.activity,
    ],
  }
}

export function normalizeKnowledgeLink(
  input: Partial<KnowledgeLink>,
): KnowledgeLink | null {
  const title =
    input.title?.trim() ||
    input.path?.split('/').filter(Boolean).at(-1) ||
    input.url ||
    input.resourceId ||
    ''
  if (!title) return null

  const type =
    input.type ?? (input.url ? 'url' : input.path ? 'file' : 'resource')
  return {
    id: input.id ?? createId('link'),
    type,
    title,
    path: input.path?.trim() || undefined,
    appSlug: input.appSlug?.trim() || undefined,
    resourceId: input.resourceId?.trim() || undefined,
    url: input.url?.trim() || undefined,
  }
}

const WEB_SCHEME = /^https?:\/\//i

function isValidWebUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      Boolean(url.hostname)
    )
  } catch {
    return false
  }
}

/**
 * The link the page's "Link" form adds: a target is required (a title alone
 * points nowhere), and web URLs are recognized by scheme, case-insensitively.
 * A target with a web scheme that does not parse is refused, not kept as a
 * file path.
 */
export function manualKnowledgeLinkInput(
  title: string,
  target: string,
): Partial<KnowledgeLink> | null {
  const trimmed = target.trim()
  if (!trimmed) return null
  if (!WEB_SCHEME.test(trimmed)) return { type: 'file', title, path: trimmed }
  return isValidWebUrl(trimmed) ? { type: 'url', title, url: trimmed } : null
}

/** Whether "Open" can act on a link: only paths and valid web URLs are openable here. */
export function canOpenKnowledgeLink(link: KnowledgeLink): boolean {
  if (link.path?.trim()) return true
  const url = link.url?.trim()
  return Boolean(url && isValidWebUrl(url))
}

export function addKnowledgeLink(
  store: KnowledgeStore,
  pageId: string,
  linkInput: Partial<KnowledgeLink>,
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const link = normalizeKnowledgeLink(linkInput)
  if (!link) return store

  const page = store.pages.find(candidate => candidate.id === pageId)
  if (!page) return store

  return {
    ...store,
    pages: store.pages.map(candidate =>
      candidate.id === pageId
        ? { ...candidate, links: [...candidate.links, link], updatedAt: now() }
        : candidate,
    ),
    activity: [
      activity(
        'link.created',
        `Linked ${link.title} to ${page.title}`,
        pageId,
        options.actor,
      ),
      ...store.activity,
    ],
  }
}

export function removeKnowledgeLink(
  store: KnowledgeStore,
  pageId: string,
  linkId: string,
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const page = store.pages.find(candidate => candidate.id === pageId)
  if (!page) return store
  const link = page.links.find(candidate => candidate.id === linkId)
  if (!link) return store
  return {
    ...store,
    pages: store.pages.map(candidate =>
      candidate.id === pageId
        ? {
            ...candidate,
            links: candidate.links.filter(item => item.id !== linkId),
            updatedAt: now(),
          }
        : candidate,
    ),
    activity: [
      activity(
        'page.updated',
        `Removed link ${link.title} from ${page.title}`,
        pageId,
        options.actor,
      ),
      ...store.activity,
    ],
  }
}

export function renameKnowledgePageWithBacklinks(
  store: KnowledgeStore,
  pageId: string,
  oldTitle: string,
  newTitle: string,
  strategy: 'update-links' | 'add-alias',
  options: KnowledgeMutationOptions = {},
): KnowledgeStore {
  const page = store.pages.find(candidate => candidate.id === pageId)
  if (!page) return store
  const trimmedOld = oldTitle.trim()
  const trimmedNew = newTitle.trim() || page.title
  if (!trimmedOld || trimmedOld.toLowerCase() === trimmedNew.toLowerCase()) {
    return store
  }

  if (strategy === 'add-alias') {
    const existing = page.aliases ?? []
    if (existing.some(alias => alias.trim().toLowerCase() === trimmedOld.toLowerCase())) {
      return store
    }
    return updateKnowledgePage(
      store,
      pageId,
      { aliases: [...existing, trimmedOld] },
      options,
    )
  }

  let next = store
  for (const candidate of store.pages) {
    if (candidate.id === pageId || candidate.spaceId !== page.spaceId) continue
    const rewritten = rewriteWikiLinksForRename(
      candidate.body,
      trimmedOld,
      trimmedNew,
    )
    if (rewritten !== candidate.body) {
      next = updateKnowledgePage(next, candidate.id, { body: rewritten }, options)
    }
  }
  return next
}

export interface KnowledgePageSearchHit {
  page: KnowledgePage
  score: number
  snippet: string
}

/**
 * Rank pages for a query across title, aliases, tags, body, slug,
 * wikilink targets, and attached resource links. An empty query returns
 * the most recently updated pages — "what's in here". This is the one
 * search implementation: the sidebar SearchField and the searchKnowledge
 * agent tool both go through it.
 */
export function rankKnowledgePages(
  store: KnowledgeStore,
  query: string,
  limit = 10,
  status: GuidanceFilter = 'all',
): KnowledgePageSearchHit[] {
  store = { ...store, pages: store.pages.filter(page => matchesGuidanceFilter(page, status)) }
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  const snippetFor = (page: KnowledgePage): string => {
    const body = page.body.replace(/\s+/g, ' ').trim()
    if (!terms.length) return body.slice(0, 160)
    const lowered = body.toLowerCase()
    const index = terms
      .map(term => lowered.indexOf(term))
      .filter(position => position !== -1)
      .sort((a, b) => a - b)[0]
    if (index === undefined) return body.slice(0, 160)
    const start = Math.max(0, index - 60)
    return `${start > 0 ? '…' : ''}${body.slice(start, start + 180)}`
  }
  if (!terms.length) {
    return [...store.pages]
      .sort((a, b) => guidancePriority(a) - guidancePriority(b) || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map(page => ({ page, score: 0, snippet: snippetFor(page) }))
  }
  const needle = query.trim().toLowerCase()
  const hits: Array<KnowledgePageSearchHit & { exact: boolean }> = []
  for (const page of store.pages) {
    const title = page.title.toLowerCase()
    const aliasList = (page.aliases ?? []).map(alias => alias.trim().toLowerCase())
    const aliases = aliasList.join(' ')
    const tags = page.tags.join(' ').toLowerCase()
    const body = page.body.toLowerCase()
    // Everything else the page is reachable by: slug, wikilink targets,
    // and the attached resource links (titles, paths, urls).
    const related = [
      page.slug,
      ...extractWikiLinks(page.body),
      ...page.links.flatMap(link => [
        link.title,
        link.path,
        link.appSlug,
        link.resourceId,
        link.url,
      ]),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    const exact = title === needle || aliasList.includes(needle)
    let score = exact ? 10 : 0
    for (const term of terms) {
      if (title.includes(term)) score += 3
      if (aliases.includes(term)) score += 2
      if (tags.includes(term)) score += 2
      if (body.includes(term)) score += 1
      if (related.includes(term)) score += 1
    }
    if (score > 0) hits.push({ page, score, snippet: snippetFor(page), exact })
  }
  const lead = (hit: { exact: boolean; page: KnowledgePage }) =>
    hit.exact && hit.page.guidanceStatus !== 'retired'
      ? -1
      : guidancePriority(hit.page)
  return hits
    .sort((a, b) => lead(a) - lead(b) || b.score - a.score)
    .slice(0, limit)
    .map(({ page, score, snippet }) => ({ page, score, snippet }))
}

/**
 * Organisation curation uses reviewed proposals; personal libraries retain
 * their existing direct-write agent model. Both share the same page mutations.
 */
export function proposeKnowledgeAgentChange(
  store: KnowledgeStore,
  input: ProposeKnowledgeAgentChangeInput,
): KnowledgeStore {
  const title = input.title.trim()
  const summary = input.summary.trim()
  if (!title || !summary) return store

  const at = now()
  const change: KnowledgeAgentChange = {
    ...(input.expectedPage ? {expectedPage:input.expectedPage} : {}),
    id: createId('agent-change'),
    spaceId: input.spaceId,
    pageId: input.pageId,
    agentName: input.agentName.trim() || 'Agent',
    agentId: input.agentId?.trim() || undefined,
    sourceAppSlug: input.sourceAppSlug?.trim() || undefined,
    proposedAt: at,
    status: 'pending',
    severity: input.severity ?? 'normal',
    changeType: input.changeType,
    title,
    summary,
    before: input.before,
    after: input.after,
    patch: input.patch,
  }

  return {
    ...store,
    agentChanges: [change, ...(store.agentChanges ?? [])],
    activity: [
      activity(
        'agentChange.proposed',
        `${change.agentName} proposed ${change.title}`,
        input.pageId,
        { type: 'agent', name: change.agentName },
      ),
      ...store.activity,
    ],
  }
}

/**
 * Apply one agent change's patch to the store — shared by the legacy
 * accept path and the direct-write path.
 */
function applyAgentChangeToPages(
  store: KnowledgeStore,
  change: Pick<KnowledgeAgentChange, 'changeType' | 'pageId' | 'patch' | 'spaceId' | 'title' | 'agentName'>,
): KnowledgeStore {
  let nextStore = store
  const actor = { type: 'agent' as const, name: change.agentName }
  const applyLinks = (target: KnowledgeStore, pageId: string): KnowledgeStore =>
    (change.patch.links ?? []).reduce(
      (acc, link) => addKnowledgeLink(acc, pageId, link, { actor }),
      target,
    )

  if (change.changeType === 'page.create') {
    nextStore = createKnowledgePage(
      nextStore,
      {
        spaceId: change.spaceId,
        parentId: change.patch.parentId ?? null,
        kind: change.patch.kind ?? 'wiki',
        title: change.patch.title ?? change.title,
        body: change.patch.body,
        tags: change.patch.tags,
      },
      { actor },
    )
    // createKnowledgePage focuses the page it made.
    if (nextStore.activePageId) {
      nextStore = applyLinks(nextStore, nextStore.activePageId)
    }
  } else if (change.changeType === 'page.update' && change.pageId) {
    nextStore = updateKnowledgePage(
      nextStore,
      change.pageId,
      {
        title: change.patch.title,
        body: change.patch.body,
        tags: change.patch.tags,
        kind: change.patch.kind,
        parentId: change.patch.parentId,
        guidanceStatus: change.patch.guidanceStatus,
        lastChecked: change.patch.lastChecked,
        replacementPageId: change.patch.replacementPageId,
      },
      { actor },
    )
    nextStore = applyLinks(nextStore, change.pageId)
  } else if (change.changeType === 'page.link' && change.pageId) {
    nextStore = change.patch.link
      ? addKnowledgeLink(nextStore, change.pageId, change.patch.link, { actor })
      : nextStore
  } else if (change.changeType === 'page.rename' && change.pageId) {
    nextStore = change.patch.title
      ? updateKnowledgePage(
          nextStore,
          change.pageId,
          { title: change.patch.title },
          { actor },
        )
      : nextStore
  } else if (change.changeType === 'page.promote' && change.pageId) {
    nextStore = updateKnowledgePage(
      nextStore,
      change.pageId,
      { kind: 'wiki' },
      { actor },
    )
  } else if (change.changeType === 'page.delete' && change.pageId) {
    nextStore = deleteKnowledgePage(nextStore, change.pageId, { actor })
  } else if (
    change.changeType === 'page.merge' &&
    change.pageId &&
    change.patch.mergeIntoPageId
  ) {
    if (wouldCreateParentCycle(store, change.pageId, change.patch.mergeIntoPageId)) {
      throw new Error('A page cannot merge into its own descendant because that would delete the surviving page.')
    }
    const sourcePage = nextStore.pages.find(p => p.id === change.pageId)
    const targetPage = nextStore.pages.find(p => p.id === change.patch.mergeIntoPageId)
    if (sourcePage && targetPage && sourcePage.spaceId !== targetPage.spaceId) {
      throw new Error(`Cannot merge "${sourcePage.title}" into "${targetPage.title}" across different spaces.`)
    }
    if (sourcePage && targetPage) {
      // Reparent direct children of the merged source page onto the survivor
      // before deleting the source so children are preserved instead of cascade-deleted.
      for (const child of nextStore.pages) {
        if (child.parentId === sourcePage.id && child.id !== targetPage.id) {
          nextStore = updateKnowledgePage(
            nextStore,
            child.id,
            { parentId: targetPage.id },
            { actor },
          )
        }
      }
      const mergedTags = Array.from(
        new Set([...targetPage.tags, ...sourcePage.tags]),
      )
      const seenAliases = new Set([targetPage.title.trim().toLowerCase()])
      const mergedAliases: string[] = []
      for (const candidate of [
        ...(targetPage.aliases ?? []),
        ...(sourcePage.aliases ?? []),
        sourcePage.title,
      ]) {
        const trimmed = candidate.trim()
        const key = trimmed.toLowerCase()
        if (trimmed && !seenAliases.has(key)) {
          seenAliases.add(key)
          mergedAliases.push(trimmed)
        }
      }
      const seenLinks = new Set<string>()
      const mergedLinks: KnowledgeLink[] = []
      for (const link of [...targetPage.links, ...sourcePage.links]) {
        const key = link.path || link.url || link.resourceId || link.id
        if (!seenLinks.has(key)) {
          seenLinks.add(key)
          mergedLinks.push(link)
        }
      }
      // The merged body was proposed against the surviving page; preserve
      // source tags, links, aliases, and children before deleting the source.
      nextStore = updateKnowledgePage(
        nextStore,
        targetPage.id,
        {
          body: change.patch.body,
          tags: mergedTags,
          aliases: mergedAliases,
          links: mergedLinks,
        },
        { actor },
      )
    } else {
      nextStore = updateKnowledgePage(
        nextStore,
        change.patch.mergeIntoPageId,
        { body: change.patch.body },
        { actor },
      )
    }
    nextStore = deleteKnowledgePage(nextStore, change.pageId, { actor })
  }

  return nextStore
}

export function acceptKnowledgeAgentChange(
  store: KnowledgeStore,
  changeId: string,
): KnowledgeStore {
  const change = (store.agentChanges ?? []).find(
    candidate => candidate.id === changeId,
  )
  if (!change || change.status !== 'pending') return store

  if(change.expectedPage && JSON.stringify(store.pages.find(p=>p.id===change.pageId))!==change.expectedPage) throw Error('This page changed after the proposal. Ask for an updated proposal; current wording was preserved.')
  if(change.changeType==='page.create' && store.pages.some(p=>p.spaceId===change.spaceId && p.title.trim().toLocaleLowerCase()===(change.patch.title??change.title).trim().toLocaleLowerCase())) throw Error('A page with that title now exists. Update it instead of accepting a duplicate.')

  const nextStore = applyAgentChangeToPages(store, change)

  const reviewedAt = now()
  return {
    ...nextStore,
    agentChanges: (nextStore.agentChanges ?? store.agentChanges ?? []).map(
      candidate =>
        candidate.id === changeId
          ? { ...candidate, status: 'accepted', reviewedAt }
          : candidate,
    ),
    activity: [
      activity(
        'agentChange.accepted',
        `Accepted ${change.agentName} proposal: ${change.title}`,
        change.pageId,
        { type: 'human', name: 'You' },
      ),
      ...nextStore.activity,
    ],
  }
}

/**
 * Direct-write path: apply an agent change to the wiki immediately and
 * record it in the agent log with status 'applied'. The log entry keeps
 * before/after so the change is auditable and revertable by hand.
 */
export function applyKnowledgeAgentChange(
  store: KnowledgeStore,
  input: ProposeKnowledgeAgentChangeInput,
): KnowledgeStore {
  const title = input.title.trim()
  const summary = input.summary.trim()
  if (!title || !summary) return store

  const at = now()
  const draft: Pick<
    KnowledgeAgentChange,
    'changeType' | 'pageId' | 'patch' | 'spaceId' | 'title' | 'agentName'
  > = {
    spaceId: input.spaceId,
    pageId: input.pageId,
    agentName: input.agentName.trim() || 'Agent',
    changeType: input.changeType,
    title,
    patch: input.patch,
  }
  const nextStore = applyAgentChangeToPages(store, draft)
  const pageId =
    input.changeType === 'page.create'
      ? nextStore.activePageId ?? undefined
      : input.pageId

  const change: KnowledgeAgentChange = {
    id: createId('agent-change'),
    spaceId: input.spaceId,
    pageId,
    agentName: draft.agentName,
    agentId: input.agentId?.trim() || undefined,
    sourceAppSlug: input.sourceAppSlug?.trim() || undefined,
    proposedAt: at,
    reviewedAt: at,
    status: 'applied',
    severity: input.severity ?? 'normal',
    changeType: input.changeType,
    title,
    summary,
    before: input.before,
    after: input.after,
    patch: input.patch,
  }

  return {
    ...nextStore,
    agentChanges: [change, ...(nextStore.agentChanges ?? [])],
    activity: [
      activity(
        'agentChange.applied',
        `${change.agentName} wrote ${change.title}`,
        pageId,
        { type: 'agent', name: change.agentName },
      ),
      ...nextStore.activity,
    ],
  }
}

export function rejectKnowledgeAgentChange(
  store: KnowledgeStore,
  changeId: string,
): KnowledgeStore {
  const change = (store.agentChanges ?? []).find(
    candidate => candidate.id === changeId,
  )
  if (!change || change.status !== 'pending') return store

  const reviewedAt = now()
  return {
    ...store,
    agentChanges: (store.agentChanges ?? []).map(candidate =>
      candidate.id === changeId
        ? { ...candidate, status: 'rejected', reviewedAt }
        : candidate,
    ),
    activity: [
      activity(
        'agentChange.rejected',
        `Rejected ${change.agentName} proposal: ${change.title}`,
        change.pageId,
        { type: 'human', name: 'You' },
      ),
      ...store.activity,
    ],
  }
}

export function getWikiPagesForSpace(
  store: KnowledgeStore,
  spaceId: string,
): KnowledgePage[] {
  return store.pages.filter(
    page => page.spaceId === spaceId && page.kind === 'wiki',
  )
}

export function getChildWikiPages(
  store: KnowledgeStore,
  parentId: string,
): KnowledgePage[] {
  return store.pages
    .filter(page => page.kind === 'wiki' && page.parentId === parentId)
    .sort((a, b) => a.title.localeCompare(b.title))
}

interface WikiTitleIndex {
  titles: Map<string, KnowledgePage[]>
  aliases: Map<string, KnowledgePage[]>
  slugs: Map<string, KnowledgePage[]>
}

const wikiTitleIndexes = new WeakMap<KnowledgeStore, WikiTitleIndex>()

function addWikiTitleIndexEntry(
  index: Map<string, KnowledgePage[]>,
  key: string,
  page: KnowledgePage,
): void {
  index.set(key, [...(index.get(key) ?? []), page])
}

function wikiTitleIndex(store: KnowledgeStore): WikiTitleIndex {
  const cached = wikiTitleIndexes.get(store)
  if (cached) return cached
  const index: WikiTitleIndex = {
    titles: new Map(),
    aliases: new Map(),
    slugs: new Map(),
  }
  for (const page of store.pages) {
    addWikiTitleIndexEntry(
      index.titles,
      `${page.spaceId}\u0000${page.title.trim().toLowerCase()}`,
      page,
    )
    for (const alias of page.aliases ?? []) {
      addWikiTitleIndexEntry(
        index.aliases,
        `${page.spaceId}\u0000${alias.trim().toLowerCase()}`,
        page,
      )
    }
    addWikiTitleIndexEntry(index.slugs, `${page.spaceId}\u0000${page.slug}`, page)
  }
  for (const pages of [
    ...index.titles.values(),
    ...index.aliases.values(),
    ...index.slugs.values(),
  ]) {
    pages.sort(
      (a, b) =>
        Number(a.kind !== 'wiki') - Number(b.kind !== 'wiki') ||
        a.createdAt.localeCompare(b.createdAt) ||
        a.id.localeCompare(b.id),
    )
  }
  wikiTitleIndexes.set(store, index)
  return index
}

function resolveWikiTitle(
  index: WikiTitleIndex,
  spaceId: string,
  title: string,
): KnowledgePage | null {
  const lowered = title.trim().toLowerCase()
  const slug = slugifyPageTitle(title)
  return (
    index.titles.get(`${spaceId}\u0000${lowered}`)?.[0] ??
    index.aliases.get(`${spaceId}\u0000${lowered}`)?.[0] ??
    index.slugs.get(`${spaceId}\u0000${slug}`)?.[0] ??
    null
  )
}

export function findPageByWikiTitle(
  store: KnowledgeStore,
  spaceId: string,
  title: string,
): KnowledgePage | null {
  return resolveWikiTitle(wikiTitleIndex(store), spaceId, title)
}

export function findPagePath(
  store: KnowledgeStore,
  pageId: string,
): KnowledgePage[] {
  const pageById = new Map(store.pages.map(page => [page.id, page]))
  const path: KnowledgePage[] = []
  const seen = new Set<string>()
  let cursor = pageById.get(pageId) ?? null
  while (cursor && !seen.has(cursor.id)) {
    path.unshift(cursor)
    seen.add(cursor.id)
    cursor = cursor.parentId ? pageById.get(cursor.parentId) ?? null : null
  }
  return path
}

export function findWikiBacklinks(
  store: KnowledgeStore,
  targetPage: KnowledgePage,
): KnowledgePage[] {
  const index = wikiTitleIndex(store)
  return store.pages.filter(page => {
    if (page.id === targetPage.id || page.spaceId !== targetPage.spaceId) {
      return false
    }
    return extractWikiLinks(page.body).some(
      link => resolveWikiTitle(index, page.spaceId, link)?.id === targetPage.id,
    )
  })
}

export interface KnowledgeReviewFinding {
  kind: 'brokenLink' | 'orphan' | 'stale' | 'duplicateTitle'
  pageId: string
  pageTitle: string
  detail: string
}

export const KNOWLEDGE_STALE_AFTER_DAYS = 90

/**
 * Curation sweep over one space: broken wikilinks, orphan wiki pages,
 * stale pages, and near-duplicate titles. Read-only — findings are meant
 * to become proposals the user reviews, never silent fixes.
 */
export function reviewKnowledgeStore(
  store: KnowledgeStore,
  spaceId: string,
  nowMs: number,
): KnowledgeReviewFinding[] {
  const findings: KnowledgeReviewFinding[] = []
  const pages = store.pages.filter(
    page =>
      page.spaceId === spaceId &&
      page.guidanceStatus !== 'retired' &&
      !page.governance?.archived,
  )
  const rootIds = new Set(
    store.spaces.map(space => space.rootPageId).filter(Boolean) as string[],
  )

  const index = wikiTitleIndex(store)
  const linkedPageIds = new Set<string>()
  for (const page of pages) {
    for (const link of extractWikiLinks(page.body)) {
      const linkedPage = resolveWikiTitle(index, spaceId, link)
      if (!linkedPage) {
        findings.push({
          kind: 'brokenLink',
          pageId: page.id,
          pageTitle: page.title,
          detail: `[[${link}]] resolves to no page`,
        })
      } else if (linkedPage.id !== page.id) {
        linkedPageIds.add(linkedPage.id)
      }
    }
  }

  const childCount = new Map<string, number>()
  for (const page of pages) {
    if (page.parentId) {
      childCount.set(page.parentId, (childCount.get(page.parentId) ?? 0) + 1)
    }
  }
  for (const page of pages) {
    if (page.kind !== 'wiki') continue
    if (rootIds.has(page.id)) continue
    if (isKnowledgeDirectoryPage(page)) continue
    if (childCount.get(page.id)) continue
    if (!linkedPageIds.has(page.id)) {
      findings.push({
        kind: 'orphan',
        pageId: page.id,
        pageTitle: page.title,
        detail: 'No page links here and it has no children',
      })
    }
  }

  const staleBefore = nowMs - KNOWLEDGE_STALE_AFTER_DAYS * 24 * 60 * 60 * 1000
  for (const page of pages) {
    const updated = Date.parse(page.updatedAt)
    if (Number.isFinite(updated) && updated < staleBefore) {
      findings.push({
        kind: 'stale',
        pageId: page.id,
        pageTitle: page.title,
        detail: `Not updated since ${page.updatedAt.slice(0, 10)}`,
      })
    }
  }

  const bySlug = new Map<string, KnowledgePage[]>()
  for (const page of pages) {
    const key = slugifyPageTitle(page.title)
    bySlug.set(key, [...(bySlug.get(key) ?? []), page])
  }
  for (const group of bySlug.values()) {
    if (group.length < 2) continue
    for (const page of group) {
      findings.push({
        kind: 'duplicateTitle',
        pageId: page.id,
        pageTitle: page.title,
        detail: `${group.length} pages share this title`,
      })
    }
  }

  return findings
}
