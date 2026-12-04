import { useMemo, useState, type DragEvent } from 'react'
import { Button } from '@purescience/platform-ui/components/common/buttons/Button'
import { EmptyState } from '@purescience/platform-ui/components/common/feedback/EmptyState'
import { PlatformIcon } from '@purescience/platform-ui/components/chrome/PlatformIcon'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns3,
  LayoutGrid,
  List,
  Table2,
  X,
} from 'lucide-react'
import { styled } from 'styled-components'
import type {
  KnowledgePage,
  KnowledgePageKind,
  KnowledgePageStatus,
  KnowledgeSpace,
} from '../lib/knowledgeTypes'
import {
  BASES_STATUS_COLUMNS,
  BASES_STATUS_LABELS,
  collectCustomPropertyKeys,
  formatPropertyLabel,
  formatPropertyValue,
  groupBasesByStatus,
  queryBasesPages,
  resolvePageStatus,
  type BasesSortDirection,
  type BasesSortField,
  type BasesViewMode,
} from '../lib/knowledgeBases'
import {
  countMultimodalAssets,
  searchKnowledgeMultimodal,
  type KnowledgeModalityFilter,
  type KnowledgeMultimodalHit,
} from '../lib/knowledgeMultimodal'
import {
  BasesMultimodalVisualStrip,
  ModalityFilterChips,
} from './MultimodalSearchBar'
import {
  fieldLook,
  pressable,
  sectionLabel,
  segment,
  segmentGroup,
  selectedRow,
  statusLabel,
} from '../ui/look'

/* The sheet: white (or the warm paper in Sepia), parts told apart by hairlines and one shade of grey. */
const StyledBasesPane = styled.section`
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
`

const StyledBasesToolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);

  @media (max-width: 768px) {
    padding: 10px 12px;
  }
`

const StyledToolbarLeft = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-width: 0;
`

const StyledBasesHeading = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  min-width: 0;

  h1 {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--n-ink);
    font-family: var(--platform-typography-font-family);
    font-size: 16px;
    font-weight: 700;
    line-height: 1.25;
  }

  span {
    color: var(--n-faint);
    font-size: 12px;
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
`

const StyledModeGroup = styled.div`
  ${segmentGroup}

  /* Narrow: the four layouts share the full width, so none is cut off. */
  @media (max-width: 768px) {
    display: flex;
    width: 100%;
  }
`

const StyledModeButton = styled.button<{ $active: boolean }>`
  ${segment}

  @media (max-width: 768px) {
    flex: 1 1 0;
    min-width: 0;
    padding-inline: 6px;
  }

  /* A phone: the words alone, so all four fit at 390px and below. */
  @media (max-width: 440px) {
    svg {
      display: none;
    }
  }
`

const StyledFilterBar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-sheet);

  /* Narrow: the search runs full width, the menus two to a row, the buttons share the last. */
  @media (max-width: 768px) {
    padding: 10px 12px;

    > * {
      flex: 1 1 calc(50% - 4px);
      min-width: 0;
    }
  }
`

const StyledFilterInput = styled.input`
  ${fieldLook}
  flex: 1 1 220px;
  min-width: 180px;
  max-width: 320px;
  padding: 0 10px;

  @media (max-width: 768px) {
    && {
      flex: 1 1 100%;
      min-width: 0;
      max-width: none;
    }
  }
`

const StyledFilterSelect = styled.select`
  ${fieldLook}
  max-width: 100%;
  cursor: pointer;
`

const StyledBasesContent = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 16px 20px 32px;
  /* The board and cards fit the space they are given, not the window: the sidebar takes its share first. */
  container-type: inline-size;
  container-name: bases-content;

  @media (max-width: 768px) {
    padding: 12px 12px 24px;
  }
`

const StyledStatusPill = styled.span<{ $status: KnowledgePageStatus }>`
  ${statusLabel}
`

const StyledTagChip = styled.span`
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  max-width: 100%;
  height: 20px;
  padding: 0 6px;
  overflow: hidden;
  border: 1px solid var(--n-fence);
  border-radius: 3px;
  background: var(--n-panel);
  color: var(--n-soft);
  font-family: var(--platform-typography-font-family);
  font-size: 11.5px;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const StyledTagList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
`

/* LIST VIEW */
const StyledListTable = styled.div`
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  overflow: hidden;
`

const StyledListRow = styled.button`
  display: grid;
  grid-template-columns: minmax(180px, 2fr) auto auto minmax(110px, 1fr) auto;
  align-items: center;
  gap: 12px;
  box-sizing: border-box;
  width: 100%;
  min-height: 48px;
  margin: 0;
  padding: 8px 14px;
  border: 0;
  border-bottom: 1px solid var(--n-fence);
  border-radius: 0;
  background: transparent;
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  font-size: 13px;
  text-align: left;
  cursor: pointer;

  &:nth-child(even) {
    background-image: linear-gradient(var(--n-zebra), var(--n-zebra));
  }

  &:last-child {
    border-bottom: 0;
  }

  &:hover {
    background: var(--n-hover);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: -2px;
  }

  /* Narrow: the title takes the first line; status, kind and tags follow, the date at the end. */
  @media (max-width: 768px) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    padding: 10px 12px;

    > :first-child {
      flex: 1 1 100%;
    }

    > :last-child {
      margin-left: auto;
    }
  }
`

const StyledListTitle = styled.div`
  min-width: 0;

  strong {
    display: block;
    overflow: hidden;
    color: var(--n-ink);
    font-size: 13px;
    font-weight: 600;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    display: block;
    margin-top: 2px;
    overflow: hidden;
    color: var(--n-faint);
    font-size: 12px;
    font-weight: 400;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`

/* TABLE VIEW: scrolls sideways inside its own frame, never the page. */
const StyledTableWrap = styled.div`
  width: 100%;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
`

const StyledTable = styled.table`
  width: 100%;
  min-width: 640px;
  border-collapse: collapse;
  font-family: var(--platform-typography-font-family);
  font-size: 13px;

  th,
  td {
    padding: 8px 12px;
    border-bottom: 1px solid var(--n-fence);
    text-align: left;
    vertical-align: middle;
  }

  th {
    ${sectionLabel}
    height: 34px;
    padding-block: 0;
    border-bottom-color: var(--n-line);
    background: var(--n-panel);
    white-space: nowrap;
  }

  td {
    color: var(--n-ink);
  }

  td:first-child {
    min-width: 180px;
  }

  tbody tr:nth-child(even) td {
    background-image: linear-gradient(var(--n-zebra), var(--n-zebra));
  }

  tbody tr:last-child td {
    border-bottom: 0;
  }

  tbody tr:hover td {
    background: var(--n-hover);
  }
`

const StyledSortHeaderButton = styled.button<{ $sorted?: boolean }>`
  ${pressable}
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 34px;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: ${({ $sorted }) => ($sorted ? 'var(--n-ink)' : 'inherit')};
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  cursor: pointer;

  &:hover {
    color: var(--n-ink);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 2px;
  }
`

const StyledTitleLinkButton = styled.button<{ $content?: boolean }>`
  ${pressable}
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--n-ink);
  /* Cards and the board show a page as a page: its title in the content face. Rows stay in the sans. */
  font-family: ${({ $content }) =>
    $content
      ? 'var(--platform-typography-font-family-content)'
      : 'var(--platform-typography-font-family)'};
  font-size: ${({ $content }) => ($content ? '14px' : '13px')};
  font-weight: 600;
  line-height: 1.3;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
    text-decoration-color: var(--n-strong);
    text-underline-offset: 2px;
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 2px;
  }
`

const StyledInlineStatusSelect = styled.select`
  ${fieldLook}
  height: 26px;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
`

/* CARDS VIEW */
const StyledCardsGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
  gap: 12px;
`

const StyledCard = styled.article`
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  padding: 14px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  transition: border-color 120ms ease, background 120ms ease;

  &:hover {
    border-color: var(--n-strong);
  }
`

const StyledCardHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;

  > :last-child {
    flex: none;
  }
`

const StyledCardExcerpt = styled.p`
  margin: 0;
  color: var(--n-soft);
  font-family: var(--platform-typography-font-family-content);
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
`

const StyledCardProps = styled.dl`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 12px;
  margin: auto 0 0;
  padding-top: 8px;
  border-top: 1px solid var(--n-fence);
  font-size: 12px;

  dt {
    color: var(--n-faint);
    font-weight: 400;
  }

  dd {
    margin: 0;
    overflow: hidden;
    color: var(--n-ink);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`

/* KANBAN VIEW: four columns where they fit, two in a middling space, one stacked on a phone. */
const StyledKanbanBoard = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  align-items: start;

  @container bases-content (max-width: 960px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @container bases-content (max-width: 520px) {
    grid-template-columns: minmax(0, 1fr);
  }
`

const StyledKanbanColumn = styled.section<{ $dropTarget: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 220px;
  padding: 10px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
  transition: background 100ms ease, box-shadow 100ms ease;

  /* Where a card will land: the shared chosen look, edge to edge. */
  ${({ $dropTarget }) => ($dropTarget ? selectedRow : '')}

  @container bases-content (max-width: 520px) {
    min-height: 0;
  }
`

const StyledKanbanHeader = styled.header`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 0 8px;
  border-bottom: 1px solid var(--n-fence);
`

const StyledKanbanCount = styled.span`
  color: var(--n-faint);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
`

const StyledKanbanEmpty = styled.p`
  margin: 0;
  padding: 14px 4px;
  color: var(--n-faint);
  font-size: 12px;
  text-align: center;
`

const StyledKanbanCard = styled.div<{ $dragging: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--n-line);
  border-bottom-color: var(--n-btn-foot);
  border-radius: 3px;
  background: var(--n-sheet);
  opacity: ${({ $dragging }) => ($dragging ? 0.45 : 1)};
  cursor: grab;
  transition: opacity 100ms ease, border-color 100ms ease;

  &:hover {
    border-color: var(--n-strong);
  }

  &:active {
    cursor: grabbing;
  }
`

const StyledKanbanMeta = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  color: var(--n-faint);
  font-size: 11.5px;
`

const StyledKanbanFooter = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--n-fence);

  > select {
    flex: 1 1 auto;
    max-width: 160px;
  }
`

const StyledKanbanStepButtons = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 4px;
`

const StyledSmallStepButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 26px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--n-btn-line);
  border-bottom-color: var(--n-btn-foot);
  border-radius: 3px;
  background: var(--n-sheet);
  color: var(--n-ink);
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--n-hover);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 2px;
  }

  &:disabled {
    border-color: var(--n-fence);
    background: var(--n-panel);
    color: var(--n-disabled);
    cursor: default;
  }

  @media (pointer: coarse), (max-width: 768px) {
    width: 44px;
    height: 44px;
  }
`

const StyledDateCell = styled.span`
  color: var(--n-faint);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`

function formatShortDate(iso: string): string {
  const parsed = Date.parse(iso)
  if (!Number.isFinite(parsed)) return iso.slice(0, 10)
  return new Date(parsed).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export interface BasesViewPanelProps {
  activeSpace: KnowledgeSpace
  pages: KnowledgePage[]
  onOpenPage: (pageId: string) => void
  onUpdateStatus: (pageId: string, status: KnowledgePageStatus) => void
  onCreatePage?: () => void
}

export function BasesViewPanel({
  activeSpace,
  pages,
  onOpenPage,
  onUpdateStatus,
}: BasesViewPanelProps): React.ReactElement {
  const [viewMode, setViewMode] = useState<BasesViewMode>('table')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<KnowledgePageStatus | 'all'>('all')
  const [kindFilter, setKindFilter] = useState<KnowledgePageKind | 'all'>('all')
  const [tagFilter, setTagFilter] = useState<string>('all')
  const [modalityFilter, setModalityFilter] = useState<KnowledgeModalityFilter>('all')
  const [visualLimit, setVisualLimit] = useState<number>(24)
  const [sortField, setSortField] = useState<BasesSortField>('updatedAt')
  const [sortDirection, setSortDirection] = useState<BasesSortDirection>('desc')
  const [draggedPageId, setDraggedPageId] = useState<string | null>(null)
  const [dropColumn, setDropColumn] = useState<KnowledgePageStatus | null>(null)

  const customKeys = useMemo(() => collectCustomPropertyKeys(pages), [pages])
  const visibleCustomKeys = useMemo(() => customKeys.slice(0, 4), [customKeys])

  const allTags = useMemo(() => {
    const tags = new Set<string>()
    for (const page of pages) {
      for (const tag of page.tags) {
        if (tag && tag !== 'directory') tags.add(tag)
      }
    }
    return [...tags].sort((a, b) => a.localeCompare(b))
  }, [pages])

  const rows = useMemo(
    () =>
      queryBasesPages(
        pages,
        {
          query,
          status: statusFilter,
          kind: kindFilter,
          tag: tagFilter,
        },
        sortField,
        sortDirection,
      ),
    [pages, query, statusFilter, kindFilter, tagFilter, sortField, sortDirection],
  )

  const kanbanGroups = useMemo(() => groupBasesByStatus(rows), [rows])

  const visualAssetStats = useMemo(() => countMultimodalAssets(pages), [pages])

  const basesVisualHits = useMemo<KnowledgeMultimodalHit[]>(() => {
    if (modalityFilter === 'notes') return []
    if (!query.trim() && modalityFilter !== 'visual') return []
    const scopedPages = pages.filter(
      page =>
        (statusFilter === 'all' || resolvePageStatus(page) === statusFilter) &&
        (kindFilter === 'all' || page.kind === kindFilter) &&
        (tagFilter === 'all' || page.tags.includes(tagFilter)),
    )
    return searchKnowledgeMultimodal(
      {
        schemaVersion: 1,
        spaces: [activeSpace],
        pages: scopedPages,
        activity: [],
        activeSpaceId: activeSpace.id,
        activePageId: null,
      },
      query,
      {
        spaceId: activeSpace.id,
        modalityFilter: 'visual',
        limit: Math.max(visualLimit, scopedPages.length * 4, 100),
      },
    )
  }, [activeSpace, kindFilter, modalityFilter, pages, query, statusFilter, tagFilter, visualLimit])

  const shownBasesVisualHits = useMemo(
    () => basesVisualHits.slice(0, visualLimit),
    [basesVisualHits, visualLimit],
  )

  const hasFilters = Boolean(
    query.trim() ||
      statusFilter !== 'all' ||
      kindFilter !== 'all' ||
      tagFilter !== 'all' ||
      modalityFilter !== 'all',
  )

  const resetFilters = (): void => {
    setQuery('')
    setStatusFilter('all')
    setKindFilter('all')
    setTagFilter('all')
    setModalityFilter('all')
  }

  const displayTitle = (page: KnowledgePage): string =>
    page.title === '_index' ? `${activeSpace.name} (Index)` : page.title

  const toggleSort = (field: BasesSortField): void => {
    if (sortField === field) {
      setSortDirection(dir => (dir === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDirection(field === 'updatedAt' ? 'desc' : 'asc')
    }
  }

  const handleDragStart = (event: DragEvent, pageId: string): void => {
    setDraggedPageId(pageId)
    event.dataTransfer.setData('text/plain', pageId)
    event.dataTransfer.effectAllowed = 'move'
  }

  const handleDropOnColumn = (
    event: DragEvent,
    targetStatus: KnowledgePageStatus,
  ): void => {
    event.preventDefault()
    const droppedId = event.dataTransfer.getData('text/plain') || draggedPageId
    setDraggedPageId(null)
    setDropColumn(null)
    if (droppedId) {
      onUpdateStatus(droppedId, targetStatus)
    }
  }

  const renderSortIcon = (field: BasesSortField) => {
    if (sortField !== field) return null
    return (
      <PlatformIcon
        icon={sortDirection === 'asc' ? ArrowUp : ArrowDown}
        size={12}
        strokeWidth={2}
      />
    )
  }

  const ariaSort = (field: BasesSortField): 'ascending' | 'descending' | undefined =>
    sortField === field ? (sortDirection === 'asc' ? 'ascending' : 'descending') : undefined

  return (
    <StyledBasesPane data-testid="pk-bases-panel" aria-label="Bases structured views">
      <StyledBasesToolbar>
        <StyledToolbarLeft>
          <StyledBasesHeading>
            <h1>Bases · {activeSpace.name}</h1>
            <span data-testid="bases-result-count">
              {rows.length} of {pages.length} page{pages.length === 1 ? '' : 's'}
            </span>
          </StyledBasesHeading>
        </StyledToolbarLeft>
        <StyledModeGroup role="tablist" aria-label="Bases layout">
          <StyledModeButton
            type="button"
            role="tab"
            aria-selected={viewMode === 'list'}
            $active={viewMode === 'list'}
            data-testid="bases-mode-list"
            onClick={() => setViewMode('list')}
          >
            <PlatformIcon icon={List} size={14} strokeWidth={1.8} />
            List
          </StyledModeButton>
          <StyledModeButton
            type="button"
            role="tab"
            aria-selected={viewMode === 'table'}
            $active={viewMode === 'table'}
            data-testid="bases-mode-table"
            onClick={() => setViewMode('table')}
          >
            <PlatformIcon icon={Table2} size={14} strokeWidth={1.8} />
            Table
          </StyledModeButton>
          <StyledModeButton
            type="button"
            role="tab"
            aria-selected={viewMode === 'cards'}
            $active={viewMode === 'cards'}
            data-testid="bases-mode-cards"
            onClick={() => setViewMode('cards')}
          >
            <PlatformIcon icon={LayoutGrid} size={14} strokeWidth={1.8} />
            Cards
          </StyledModeButton>
          <StyledModeButton
            type="button"
            role="tab"
            aria-selected={viewMode === 'kanban'}
            $active={viewMode === 'kanban'}
            data-testid="bases-mode-kanban"
            onClick={() => setViewMode('kanban')}
          >
            <PlatformIcon icon={Columns3} size={14} strokeWidth={1.8} />
            Kanban
          </StyledModeButton>
        </StyledModeGroup>
      </StyledBasesToolbar>

      <StyledFilterBar>
        <StyledFilterInput
          type="search"
          aria-label="Filter pages in Bases"
          placeholder="Filter pages, figures, PDF pages, tags, or properties…"
          value={query}
          data-testid="bases-filter-query"
          onChange={event => setQuery(event.target.value)}
        />
        <ModalityFilterChips
          value={modalityFilter}
          onChange={setModalityFilter}
          visualCount={visualAssetStats.total}
        />
        <StyledFilterSelect
          aria-label="Filter by status"
          value={statusFilter}
          data-testid="bases-filter-status"
          onChange={event =>
            setStatusFilter(event.target.value as KnowledgePageStatus | 'all')
          }
        >
          <option value="all">All statuses</option>
          {BASES_STATUS_COLUMNS.map(status => (
            <option key={status} value={status}>
              {BASES_STATUS_LABELS[status]}
            </option>
          ))}
        </StyledFilterSelect>
        <StyledFilterSelect
          aria-label="Filter by kind"
          value={kindFilter}
          data-testid="bases-filter-kind"
          onChange={event =>
            setKindFilter(event.target.value as KnowledgePageKind | 'all')
          }
        >
          <option value="all">All kinds</option>
          <option value="wiki">Wiki</option>
          <option value="note">Note</option>
        </StyledFilterSelect>
        <StyledFilterSelect
          aria-label="Filter by tag"
          value={tagFilter}
          data-testid="bases-filter-tag"
          onChange={event => setTagFilter(event.target.value)}
        >
          <option value="all">All tags</option>
          {allTags.map(tag => (
            <option key={tag} value={tag}>
              #{tag}
            </option>
          ))}
        </StyledFilterSelect>
        <StyledFilterSelect
          aria-label="Sort by field"
          value={sortField}
          data-testid="bases-sort-field"
          onChange={event => setSortField(event.target.value)}
        >
          <option value="updatedAt">Sort: Updated</option>
          <option value="title">Sort: Title</option>
          <option value="status">Sort: Status</option>
          <option value="kind">Sort: Kind</option>
          {customKeys.map(key => (
            <option key={key} value={key}>
              Sort: {formatPropertyLabel(key)}
            </option>
          ))}
        </StyledFilterSelect>
        <Button
          variant="subtle"
          size="sm"
          type="button"
          data-testid="bases-sort-dir"
          aria-label={
            sortDirection === 'asc' ? 'Sort ascending' : 'Sort descending'
          }
          onClick={() =>
            setSortDirection(current => (current === 'asc' ? 'desc' : 'asc'))
          }
        >
          <PlatformIcon
            icon={sortDirection === 'asc' ? ArrowUp : ArrowDown}
            size={13}
            strokeWidth={2}
          />
          {sortDirection === 'asc' ? 'Asc' : 'Desc'}
        </Button>
        {hasFilters ? (
          <Button
            variant="subtle"
            size="sm"
            type="button"
            data-testid="bases-clear-filters"
            onClick={resetFilters}
          >
            <PlatformIcon icon={X} size={13} strokeWidth={2} />
            Reset
          </Button>
        ) : null}
      </StyledFilterBar>

      <StyledBasesContent>
        {shownBasesVisualHits.length > 0 ? (
          <>
            <BasesMultimodalVisualStrip
              hits={shownBasesVisualHits}
              onSelect={hit => onOpenPage(hit.page.id)}
            />
            {basesVisualHits.length > shownBasesVisualHits.length ? (
              <div style={{ marginBottom: '12px' }}>
                <Button
                  variant="subtle"
                  size="sm"
                  type="button"
                  onClick={() => setVisualLimit(n => n + 24)}
                >
                  Show more figures &amp; pages ({shownBasesVisualHits.length} of {basesVisualHits.length})
                </Button>
              </div>
            ) : null}
          </>
        ) : null}
        {modalityFilter === 'visual' ? (
          basesVisualHits.length === 0 ? (
            <EmptyState
              title="No figures or PDF pages match these filters"
              message="Clear or widen your search query to browse all embedded figures and attached PDF pages in this space."
              action={
                hasFilters
                  ? {
                      label: 'Reset filters',
                      onClick: resetFilters,
                    }
                  : undefined
              }
            />
          ) : null
        ) : rows.length === 0 && basesVisualHits.length === 0 ? (
          <EmptyState
            title="No matching pages"
            message={
              hasFilters
                ? 'No pages match your current Bases filters. Reset filters to see all pages in this space.'
                : 'This space has no pages yet.'
            }
            action={
              hasFilters
                ? {
                    label: 'Reset filters',
                    onClick: resetFilters,
                  }
                : undefined
            }
          />
        ) : viewMode === 'list' ? (
          <StyledListTable data-testid="bases-view-list">
            {rows.map(row => (
              <StyledListRow
                key={row.page.id}
                type="button"
                data-testid={`bases-list-row-${row.page.id}`}
                onClick={() => onOpenPage(row.page.id)}
              >
                <StyledListTitle>
                  <strong>{displayTitle(row.page)}</strong>
                  {row.excerpt ? <small>{row.excerpt}</small> : null}
                </StyledListTitle>
                <StyledStatusPill $status={row.status}>
                  {BASES_STATUS_LABELS[row.status]}
                </StyledStatusPill>
                <StyledTagChip>{row.page.kind}</StyledTagChip>
                <StyledTagList>
                  {row.properties.owner ? (
                    <StyledTagChip>
                      {formatPropertyValue(row.properties.owner)}
                    </StyledTagChip>
                  ) : null}
                  {row.page.tags.slice(0, 3).map(tag => (
                    <StyledTagChip key={tag}>#{tag}</StyledTagChip>
                  ))}
                </StyledTagList>
                <StyledDateCell>{formatShortDate(row.page.updatedAt)}</StyledDateCell>
              </StyledListRow>
            ))}
          </StyledListTable>
        ) : viewMode === 'table' ? (
          <StyledTableWrap data-testid="bases-view-table">
            <StyledTable>
              <thead>
                <tr>
                  <th aria-sort={ariaSort('title')}>
                    <StyledSortHeaderButton
                      type="button"
                      $sorted={sortField === 'title'}
                      onClick={() => toggleSort('title')}
                    >
                      Title {renderSortIcon('title')}
                    </StyledSortHeaderButton>
                  </th>
                  <th aria-sort={ariaSort('status')}>
                    <StyledSortHeaderButton
                      type="button"
                      $sorted={sortField === 'status'}
                      onClick={() => toggleSort('status')}
                    >
                      Status {renderSortIcon('status')}
                    </StyledSortHeaderButton>
                  </th>
                  <th aria-sort={ariaSort('kind')}>
                    <StyledSortHeaderButton
                      type="button"
                      $sorted={sortField === 'kind'}
                      onClick={() => toggleSort('kind')}
                    >
                      Kind {renderSortIcon('kind')}
                    </StyledSortHeaderButton>
                  </th>
                  <th>Tags</th>
                  {visibleCustomKeys.map(key => (
                    <th key={key} aria-sort={ariaSort(key)}>
                      <StyledSortHeaderButton
                        type="button"
                        $sorted={sortField === key}
                        onClick={() => toggleSort(key)}
                      >
                        {formatPropertyLabel(key)} {renderSortIcon(key)}
                      </StyledSortHeaderButton>
                    </th>
                  ))}
                  <th aria-sort={ariaSort('updatedAt')}>
                    <StyledSortHeaderButton
                      type="button"
                      $sorted={sortField === 'updatedAt'}
                      onClick={() => toggleSort('updatedAt')}
                    >
                      Updated {renderSortIcon('updatedAt')}
                    </StyledSortHeaderButton>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => (
                  <tr key={row.page.id} data-testid={`bases-table-row-${row.page.id}`}>
                    <td>
                      <StyledTitleLinkButton
                        type="button"
                        onClick={() => onOpenPage(row.page.id)}
                      >
                        {displayTitle(row.page)}
                      </StyledTitleLinkButton>
                    </td>
                    <td>
                      <StyledInlineStatusSelect
                        aria-label={`Status for ${row.page.title}`}
                        value={row.status}
                        onChange={event =>
                          onUpdateStatus(
                            row.page.id,
                            event.target.value as KnowledgePageStatus,
                          )
                        }
                      >
                        {BASES_STATUS_COLUMNS.map(status => (
                          <option key={status} value={status}>
                            {BASES_STATUS_LABELS[status]}
                          </option>
                        ))}
                      </StyledInlineStatusSelect>
                    </td>
                    <td>
                      <StyledTagChip>{row.page.kind}</StyledTagChip>
                    </td>
                    <td>
                      <StyledTagList>
                        {row.page.tags.length > 0 ? (
                          row.page.tags.map(tag => (
                            <StyledTagChip key={tag}>#{tag}</StyledTagChip>
                          ))
                        ) : (
                          <StyledDateCell>—</StyledDateCell>
                        )}
                      </StyledTagList>
                    </td>
                    {visibleCustomKeys.map(key => (
                      <td key={key}>
                        {formatPropertyValue(row.properties[key]) || (
                          <StyledDateCell>—</StyledDateCell>
                        )}
                      </td>
                    ))}
                    <td>
                      <StyledDateCell>{formatShortDate(row.page.updatedAt)}</StyledDateCell>
                    </td>
                  </tr>
                ))}
              </tbody>
            </StyledTable>
          </StyledTableWrap>
        ) : viewMode === 'cards' ? (
          <StyledCardsGrid data-testid="bases-view-cards">
            {rows.map(row => (
              <StyledCard key={row.page.id} data-testid={`bases-card-${row.page.id}`}>
                <StyledCardHeader>
                  <StyledTitleLinkButton
                    type="button"
                    $content
                    onClick={() => onOpenPage(row.page.id)}
                  >
                    {displayTitle(row.page)}
                  </StyledTitleLinkButton>
                  <StyledStatusPill $status={row.status}>
                    {BASES_STATUS_LABELS[row.status]}
                  </StyledStatusPill>
                </StyledCardHeader>
                {row.excerpt ? (
                  <StyledCardExcerpt>{row.excerpt}</StyledCardExcerpt>
                ) : null}
                {row.page.tags.length > 0 ? (
                  <StyledTagList>
                    {row.page.tags.map(tag => (
                      <StyledTagChip key={tag}>#{tag}</StyledTagChip>
                    ))}
                  </StyledTagList>
                ) : null}
                <StyledCardProps>
                  <dt>Kind</dt>
                  <dd>{row.page.kind}</dd>
                  {visibleCustomKeys.map(key => {
                    const formatted = formatPropertyValue(row.properties[key])
                    if (!formatted) return null
                    return (
                      <span key={key} style={{ display: 'contents' }}>
                        <dt>{formatPropertyLabel(key)}</dt>
                        <dd title={formatted}>{formatted}</dd>
                      </span>
                    )
                  })}
                  <dt>Updated</dt>
                  <dd>{formatShortDate(row.page.updatedAt)}</dd>
                </StyledCardProps>
              </StyledCard>
            ))}
          </StyledCardsGrid>
        ) : (
          <StyledKanbanBoard data-testid="bases-view-kanban">
            {BASES_STATUS_COLUMNS.map((columnStatus, colIndex) => {
              const items = kanbanGroups[columnStatus]
              const prevStatus =
                colIndex > 0 ? BASES_STATUS_COLUMNS[colIndex - 1] : null
              const nextStatus =
                colIndex < BASES_STATUS_COLUMNS.length - 1
                  ? BASES_STATUS_COLUMNS[colIndex + 1]
                  : null
              return (
                <StyledKanbanColumn
                  key={columnStatus}
                  $dropTarget={dropColumn === columnStatus}
                  data-testid={`bases-kanban-col-${columnStatus}`}
                  onDragOver={event => {
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'move'
                    if (dropColumn !== columnStatus) setDropColumn(columnStatus)
                  }}
                  onDragLeave={() => {
                    if (dropColumn === columnStatus) setDropColumn(null)
                  }}
                  onDrop={event => handleDropOnColumn(event, columnStatus)}
                >
                  <StyledKanbanHeader>
                    <StyledStatusPill $status={columnStatus}>
                      {BASES_STATUS_LABELS[columnStatus]}
                    </StyledStatusPill>
                    <StyledKanbanCount>{items.length}</StyledKanbanCount>
                  </StyledKanbanHeader>
                  {items.length === 0 ? (
                    <StyledKanbanEmpty>
                      {dropColumn === columnStatus
                        ? `Drop to mark ${BASES_STATUS_LABELS[columnStatus].toLowerCase()}`
                        : `No ${BASES_STATUS_LABELS[columnStatus].toLowerCase()} pages`}
                    </StyledKanbanEmpty>
                  ) : (
                    items.map(row => (
                      <StyledKanbanCard
                        key={row.page.id}
                        draggable
                        $dragging={draggedPageId === row.page.id}
                        data-testid={`bases-kanban-card-${row.page.id}`}
                        onDragStart={event => handleDragStart(event, row.page.id)}
                        onDragEnd={() => {
                          setDraggedPageId(null)
                          setDropColumn(null)
                        }}
                      >
                        <StyledTitleLinkButton
                          type="button"
                          $content
                          onClick={() => onOpenPage(row.page.id)}
                        >
                          {displayTitle(row.page)}
                        </StyledTitleLinkButton>
                        <StyledKanbanMeta>
                          <span>{row.page.kind}</span>
                          {row.properties.owner ? (
                            <span>· {formatPropertyValue(row.properties.owner)}</span>
                          ) : null}
                          {row.properties.priority ? (
                            <span>
                              · {formatPropertyValue(row.properties.priority)}
                            </span>
                          ) : null}
                        </StyledKanbanMeta>
                        {row.page.tags.length > 0 ? (
                          <StyledTagList>
                            {row.page.tags.slice(0, 3).map(tag => (
                              <StyledTagChip key={tag}>#{tag}</StyledTagChip>
                            ))}
                          </StyledTagList>
                        ) : null}
                        <StyledKanbanFooter>
                          <StyledInlineStatusSelect
                            aria-label={`Move ${row.page.title} to status`}
                            data-testid={`bases-kanban-status-${row.page.id}`}
                            value={row.status}
                            onChange={event =>
                              onUpdateStatus(
                                row.page.id,
                                event.target.value as KnowledgePageStatus,
                              )
                            }
                          >
                            {BASES_STATUS_COLUMNS.map(status => (
                              <option key={status} value={status}>
                                {BASES_STATUS_LABELS[status]}
                              </option>
                            ))}
                          </StyledInlineStatusSelect>
                          <StyledKanbanStepButtons>
                            <StyledSmallStepButton
                              type="button"
                              aria-label={
                                prevStatus
                                  ? `Move ${row.page.title} back to ${BASES_STATUS_LABELS[prevStatus]}`
                                  : 'At first column'
                              }
                              title={
                                prevStatus
                                  ? `Move to ${BASES_STATUS_LABELS[prevStatus]}`
                                  : undefined
                              }
                              disabled={!prevStatus}
                              onClick={() =>
                                prevStatus && onUpdateStatus(row.page.id, prevStatus)
                              }
                            >
                              <PlatformIcon icon={ArrowLeft} size={13} strokeWidth={2} />
                            </StyledSmallStepButton>
                            <StyledSmallStepButton
                              type="button"
                              aria-label={
                                nextStatus
                                  ? `Move ${row.page.title} forward to ${BASES_STATUS_LABELS[nextStatus]}`
                                  : 'At last column'
                              }
                              title={
                                nextStatus
                                  ? `Move to ${BASES_STATUS_LABELS[nextStatus]}`
                                  : undefined
                              }
                              disabled={!nextStatus}
                              onClick={() =>
                                nextStatus && onUpdateStatus(row.page.id, nextStatus)
                              }
                            >
                              <PlatformIcon icon={ArrowRight} size={13} strokeWidth={2} />
                            </StyledSmallStepButton>
                          </StyledKanbanStepButtons>
                        </StyledKanbanFooter>
                      </StyledKanbanCard>
                    ))
                  )}
                </StyledKanbanColumn>
              )
            })}
          </StyledKanbanBoard>
        )}
      </StyledBasesContent>
    </StyledBasesPane>
  )
}
