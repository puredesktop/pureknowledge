import { Badge } from '@purescience/platform-ui/components/common/feedback/Badge'
import { Button } from '@purescience/platform-ui/components/common/buttons/Button'
import { EmptyState } from '@purescience/platform-ui/components/common/feedback/EmptyState'
import { Heading } from '@purescience/platform-ui/components/common/typography/Heading'
import { styled } from 'styled-components'
import type { KnowledgeSpace } from '../lib/knowledgeTypes'
import type {
  BrokenLinkFinding,
  UnlinkedMentionFinding,
  WikiGardenerReport,
} from '../lib/wikiGardener'
import { pressable, sectionLabel } from '../ui/look'

const StyledHealthPane = styled.section`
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

const StyledHealthHeader = styled.header`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--pureknowledge-space-md);
  padding: var(--pureknowledge-space-lg) var(--pureknowledge-space-xl);
  border-bottom: 1px solid var(--n-line);
  background: var(--n-sheet);

  > div {
    min-width: 0;
  }

  @media (max-width: 768px) {
    padding: 12px;
  }
`

const StyledHealthSubtitle = styled.p`
  margin: 4px 0 0;
  color: var(--n-soft);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
`

/* What the sweep found, one count per kind; each count with findings jumps to its group. */
const StyledSummaryBar = styled.nav`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px var(--pureknowledge-space-xl);
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);

  @media (max-width: 768px) {
    padding: 10px 12px;
  }
`

const StyledSummaryPill = styled.button<{ $warn?: boolean }>`
  ${pressable}
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  height: 26px;
  margin: 0;
  padding: 0 9px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  color: ${({ $warn }) => ($warn ? 'var(--n-ink)' : 'var(--n-faint)')};
  font-family: var(--platform-typography-font-family);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: ${({ $warn }) => ($warn ? 'pointer' : 'default')};

  &::before {
    content: '';
    flex: none;
    width: 7px;
    height: 7px;
    background: ${({ $warn }) => ($warn ? 'var(--b-amber)' : 'var(--p-done-mark)')};
  }

  &:hover:not(:disabled) {
    border-color: var(--n-strong);
    background: var(--n-hover);
  }

  &:disabled {
    opacity: 1;
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 2px;
  }
`

const StyledHealthBody = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: var(--pureknowledge-space-xl);
  display: grid;
  align-content: start;
  gap: var(--pureknowledge-space-lg);

  @media (max-width: 768px) {
    padding: 12px 12px 24px;
    gap: 12px;
  }
`

const StyledHealthGroup = styled.section`
  min-width: 0;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  overflow: hidden;
  scroll-margin-top: 12px;
`

const StyledHealthGroupHeader = styled.div`
  display: grid;
  gap: 4px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);

  @media (max-width: 768px) {
    padding: 10px 12px;
  }
`

const StyledGroupTitle = styled.div`
  ${sectionLabel}
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  > span:first-child {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }

  /* Needs you: a small amber square, the same mark as everywhere else. */
  > span:first-child::before {
    content: '';
    flex: none;
    width: 7px;
    height: 7px;
    background: var(--b-amber);
  }
`

const StyledGroupHint = styled.p`
  margin: 0;
  color: var(--n-soft);
  font-size: 12px;
  line-height: 1.45;

  strong {
    color: var(--n-ink);
    font-weight: 600;
  }
`

const StyledHealthRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px var(--pureknowledge-space-md);
  padding: 12px 16px;
  border-bottom: 1px solid var(--n-fence);
  background: var(--n-sheet);

  &:last-child {
    border-bottom: 0;
  }

  @media (max-width: 768px) {
    padding: 12px;
  }
`

const StyledHealthRowInfo = styled.div`
  min-width: 0;
  flex: 1 1 240px;

  strong {
    display: block;
    overflow: hidden;
    color: var(--n-ink);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  small {
    display: block;
    margin-top: 3px;
    color: var(--n-soft);
    font-size: 12px;
    line-height: 1.45;
  }

  small em {
    color: var(--n-ink);
    font-style: normal;
    font-weight: 600;
  }
`

/* The line in question, quoted in the page's own face. A hairline box, no edge stripe. */
const StyledSnippetQuote = styled.blockquote`
  margin: 8px 0 0;
  padding: 6px 10px;
  border: 1px solid var(--n-fence);
  border-radius: 3px;
  background: var(--n-panel);
  color: var(--n-soft);
  font-family: var(--platform-typography-font-family-content);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
`

const StyledHealthActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
`

const GROUP_IDS = {
  unlinked: 'gardener-group-unlinked',
  broken: 'gardener-group-broken',
  orphans: 'gardener-group-orphans',
  stale: 'gardener-group-stale',
  duplicates: 'gardener-group-duplicates',
} as const

function scrollToGroup(testId: string): void {
  const el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
  el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
}

export function WikiHealthPanel({
  activeSpace,
  report,
  onJumpToPage,
  onLinkMention,
  onCreateMissingPage,
  onRemoveBrokenLink,
  onLinkOrphanInHub,
  onVerifyStalePage,
  onClose,
}: {
  activeSpace: KnowledgeSpace
  report: WikiGardenerReport
  onJumpToPage: (pageId: string) => void
  onLinkMention: (finding: UnlinkedMentionFinding) => void
  onCreateMissingPage: (sourcePageId: string, missingTitle: string) => void
  onRemoveBrokenLink: (finding: BrokenLinkFinding) => void
  onLinkOrphanInHub: (orphanPageId: string) => void
  onVerifyStalePage: (pageId: string) => void
  onClose: () => void
}): React.ReactElement {
  const summary: Array<{ label: string; count: number; group: string }> = [
    { label: 'Unlinked mentions', count: report.unlinkedMentions.length, group: GROUP_IDS.unlinked },
    { label: 'Broken wikilinks', count: report.brokenLinks.length, group: GROUP_IDS.broken },
    { label: 'Orphan pages', count: report.orphans.length, group: GROUP_IDS.orphans },
    { label: 'Stale pages', count: report.stalePages.length, group: GROUP_IDS.stale },
    { label: 'Duplicate titles', count: report.duplicateTitles.length, group: GROUP_IDS.duplicates },
  ]

  return (
    <StyledHealthPane data-testid="pk-gardener-drawer">
      <StyledHealthHeader>
        <div>
          <Heading level={1}>Wiki Gardener</Heading>
          <StyledHealthSubtitle>
            {report.totalCount
              ? `${report.totalCount} actionable item${report.totalCount === 1 ? '' : 's'} in ${activeSpace.name}`
              : `No issues found in ${activeSpace.name}`}
          </StyledHealthSubtitle>
        </div>
        <Button variant="subtle" size="sm" onClick={onClose} data-testid="pk-gardener-close">
          Close
        </Button>
      </StyledHealthHeader>
      <StyledSummaryBar aria-label="Findings by kind">
        {summary.map(item => (
          <StyledSummaryPill
            key={item.group}
            type="button"
            $warn={item.count > 0}
            disabled={item.count === 0}
            aria-label={`${item.label}: ${item.count}${item.count > 0 ? ' — show' : ''}`}
            onClick={() => scrollToGroup(item.group)}
          >
            {item.label}: {item.count}
          </StyledSummaryPill>
        ))}
      </StyledSummaryBar>
      <StyledHealthBody>
        {report.totalCount === 0 ? (
          <EmptyState
            title="Wiki looks healthy"
            message="No unlinked mentions, broken wikilinks, orphan pages, stale pages, or duplicate titles were found in this space."
          />
        ) : (
          <>
            {report.unlinkedMentions.length > 0 ? (
              <StyledHealthGroup data-testid={GROUP_IDS.unlinked}>
                <StyledHealthGroupHeader>
                  <StyledGroupTitle>
                    <span>Unlinked mentions</span>
                    <Badge tone="neutral">{report.unlinkedMentions.length}</Badge>
                  </StyledGroupTitle>
                  <StyledGroupHint>
                    A page names another page in plain text, so readers can’t follow it.{' '}
                    <strong>Link mention</strong> turns the words into a [[wikilink]].
                  </StyledGroupHint>
                </StyledHealthGroupHeader>
                {report.unlinkedMentions.map(finding => (
                  <StyledHealthRow key={finding.id}>
                    <StyledHealthRowInfo>
                      <strong title={`${finding.sourcePageTitle} → [[${finding.targetPageTitle}]]`}>
                        {finding.sourcePageTitle} → [[{finding.targetPageTitle}]]
                      </strong>
                      <small>
                        Mentions “{finding.matchedText}” in plain text without a wikilink.
                      </small>
                      <StyledSnippetQuote>{finding.snippet}</StyledSnippetQuote>
                    </StyledHealthRowInfo>
                    <StyledHealthActions>
                      <Button
                        variant="primary"
                        size="sm"
                        data-pureknowledge-primary
                        data-testid="gardener-fix-link-mention"
                        onClick={() => onLinkMention(finding)}
                      >
                        Link mention
                      </Button>
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={() => onJumpToPage(finding.sourcePageId)}
                      >
                        Open page
                      </Button>
                    </StyledHealthActions>
                  </StyledHealthRow>
                ))}
              </StyledHealthGroup>
            ) : null}

            {report.brokenLinks.length > 0 ? (
              <StyledHealthGroup data-testid={GROUP_IDS.broken}>
                <StyledHealthGroupHeader>
                  <StyledGroupTitle>
                    <span>Broken wikilinks</span>
                    <Badge tone="neutral">{report.brokenLinks.length}</Badge>
                  </StyledGroupTitle>
                  <StyledGroupHint>
                    A [[wikilink]] points at a page that doesn’t exist.{' '}
                    <strong>Create page</strong> drafts it; <strong>Remove broken link</strong>{' '}
                    keeps the words as plain text.
                  </StyledGroupHint>
                </StyledHealthGroupHeader>
                {report.brokenLinks.map(finding => (
                  <StyledHealthRow key={finding.id}>
                    <StyledHealthRowInfo>
                      <strong title={`${finding.sourcePageTitle} · [[${finding.targetTitle}]]`}>
                        {finding.sourcePageTitle} · [[{finding.targetTitle}]]
                      </strong>
                      <small>
                        [[{finding.targetTitle}]] does not match any page or alias in this space.
                      </small>
                      <StyledSnippetQuote>{finding.snippet}</StyledSnippetQuote>
                    </StyledHealthRowInfo>
                    <StyledHealthActions>
                      <Button
                        variant="primary"
                        size="sm"
                        data-pureknowledge-primary
                        data-testid="gardener-fix-create-page"
                        onClick={() =>
                          onCreateMissingPage(finding.sourcePageId, finding.targetTitle)
                        }
                      >
                        Create page
                      </Button>
                      <Button
                        variant="subtle"
                        size="sm"
                        data-testid="gardener-fix-remove-link"
                        onClick={() => onRemoveBrokenLink(finding)}
                      >
                        Remove broken link
                      </Button>
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={() => onJumpToPage(finding.sourcePageId)}
                      >
                        Open page
                      </Button>
                    </StyledHealthActions>
                  </StyledHealthRow>
                ))}
              </StyledHealthGroup>
            ) : null}

            {report.orphans.length > 0 ? (
              <StyledHealthGroup data-testid={GROUP_IDS.orphans}>
                <StyledHealthGroupHeader>
                  <StyledGroupTitle>
                    <span>Orphan pages</span>
                    <Badge tone="neutral">{report.orphans.length}</Badge>
                  </StyledGroupTitle>
                  <StyledGroupHint>
                    Nothing links to these pages, so they’re only found by search.{' '}
                    <strong>Insert link in Hub</strong> lists the page on the space’s index page.
                  </StyledGroupHint>
                </StyledHealthGroupHeader>
                {report.orphans.map(orphan => (
                  <StyledHealthRow key={orphan.id}>
                    <StyledHealthRowInfo>
                      <strong title={orphan.pageTitle}>{orphan.pageTitle}</strong>
                      <small>{orphan.reason}</small>
                    </StyledHealthRowInfo>
                    <StyledHealthActions>
                      {orphan.canAutoLinkInHub ? (
                        <Button
                          variant="primary"
                          size="sm"
                          data-pureknowledge-primary
                          data-testid="gardener-fix-link-hub"
                          onClick={() => onLinkOrphanInHub(orphan.pageId)}
                        >
                          Insert link in Hub
                        </Button>
                      ) : null}
                      <Button
                        variant={orphan.canAutoLinkInHub ? 'subtle' : 'primary'}
                        size="sm"
                        {...(orphan.canAutoLinkInHub ? {} : { 'data-pureknowledge-primary': true })}
                        onClick={() => onJumpToPage(orphan.pageId)}
                      >
                        {orphan.canAutoLinkInHub ? 'Open page' : 'Open to rename'}
                      </Button>
                    </StyledHealthActions>
                  </StyledHealthRow>
                ))}
              </StyledHealthGroup>
            ) : null}

            {report.stalePages.length > 0 ? (
              <StyledHealthGroup data-testid={GROUP_IDS.stale}>
                <StyledHealthGroupHeader>
                  <StyledGroupTitle>
                    <span>Stale pages</span>
                    <Badge tone="neutral">{report.stalePages.length}</Badge>
                  </StyledGroupTitle>
                  <StyledGroupHint>
                    These haven’t been touched in a long while and may no longer be true.
                    Read each one, then <strong>Mark verified</strong> if it still holds.
                  </StyledGroupHint>
                </StyledHealthGroupHeader>
                {report.stalePages.map((finding, index) => (
                  <StyledHealthRow key={`stale-${finding.pageId}-${index}`}>
                    <StyledHealthRowInfo>
                      <strong title={finding.pageTitle}>{finding.pageTitle}</strong>
                      <small>{finding.detail}</small>
                    </StyledHealthRowInfo>
                    <StyledHealthActions>
                      <Button
                        variant="primary"
                        size="sm"
                        data-pureknowledge-primary
                        data-testid="gardener-fix-verify-stale"
                        onClick={() => onVerifyStalePage(finding.pageId)}
                      >
                        Mark verified
                      </Button>
                      <Button
                        variant="subtle"
                        size="sm"
                        onClick={() => onJumpToPage(finding.pageId)}
                      >
                        Open page
                      </Button>
                    </StyledHealthActions>
                  </StyledHealthRow>
                ))}
              </StyledHealthGroup>
            ) : null}

            {report.duplicateTitles.length > 0 ? (
              <StyledHealthGroup data-testid={GROUP_IDS.duplicates}>
                <StyledHealthGroupHeader>
                  <StyledGroupTitle>
                    <span>Duplicate titles</span>
                    <Badge tone="neutral">{report.duplicateTitles.length}</Badge>
                  </StyledGroupTitle>
                  <StyledGroupHint>
                    Two pages share a title, so [[wikilinks]] to it are ambiguous.{' '}
                    <strong>Open to rename</strong> one of them, or merge them.
                  </StyledGroupHint>
                </StyledHealthGroupHeader>
                {report.duplicateTitles.map((finding, index) => (
                  <StyledHealthRow key={`dup-${finding.pageId}-${index}`}>
                    <StyledHealthRowInfo>
                      <strong title={finding.pageTitle}>{finding.pageTitle}</strong>
                      <small>
                        {finding.detail} — open this page to rename or consolidate it.
                      </small>
                    </StyledHealthRowInfo>
                    <StyledHealthActions>
                      <Button
                        variant="primary"
                        size="sm"
                        data-pureknowledge-primary
                        onClick={() => onJumpToPage(finding.pageId)}
                      >
                        Open to rename
                      </Button>
                    </StyledHealthActions>
                  </StyledHealthRow>
                ))}
              </StyledHealthGroup>
            ) : null}
          </>
        )}
      </StyledHealthBody>
    </StyledHealthPane>
  )
}
