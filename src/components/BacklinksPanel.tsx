import { Button } from '@purescience/platform-ui/components/common/buttons/Button'
import { PlatformIcon } from '@purescience/platform-ui/components/chrome/PlatformIcon'
import { Link2, Sparkles } from 'lucide-react'
import { styled } from 'styled-components'
import { BASES_STATUS_LABELS } from '../lib/knowledgeBases'
import type {
  BacklinkContextItem,
  UnlinkedMentionFinding,
} from '../lib/wikiGardener'
import { pressable, sectionLabel, statusLabel } from '../ui/look'

/* A ruled sheet under the page: hairlines between parts, one shade of grey for the heads. */
const StyledBacklinksSection = styled.section`
  margin-top: 24px;
  min-width: 0;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  overflow: hidden;
`

const StyledBacklinksHeader = styled.header`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 6px 8px 6px 14px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);

  @media (max-width: 768px) {
    padding: 8px 12px;
  }
`

const StyledHeaderTitle = styled.div`
  ${sectionLabel}
  display: inline-flex;
  align-items: center;
  gap: 8px;
`

const StyledCountBadge = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: 20px;
  height: 18px;
  padding: 0 5px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-sheet);
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0;
  font-variant-numeric: tabular-nums;
  text-transform: none;
`

const StyledBacklinksBody = styled.div`
  display: grid;
  gap: 0;
`

const StyledSubGroupHeader = styled.div`
  ${sectionLabel}
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 32px;
  padding: 0 14px;
  border-bottom: 1px solid var(--n-fence);
  background: var(--n-panel);

  &:not(:first-child) {
    border-top: 1px solid var(--n-line);
  }

  @media (max-width: 768px) {
    padding: 0 12px;
  }
`

const StyledBacklinkItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 12px 14px;
  border-bottom: 1px solid var(--n-fence);
  background: var(--n-sheet);

  &:last-child {
    border-bottom: 0;
  }

  @media (max-width: 768px) {
    padding: 12px;
  }
`

const StyledItemRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  min-width: 0;
`

const StyledItemText = styled.div`
  flex: 1 1 220px;
  min-width: 0;
`

const StyledPageLink = styled.button`
  ${pressable}
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  font-size: 13px;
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

const StyledStatusLabel = styled.span<{ $status: string }>`
  ${statusLabel}
`

const StyledMetaLine = styled.span`
  display: block;
  margin-top: 2px;
  color: var(--n-soft);
  font-size: 12px;
  line-height: 1.45;

  strong {
    color: var(--n-ink);
    font-weight: 600;
  }
`

/* A quoted line from the other page: its own words, in the content face, on the neutral panel; press it to go there. */
const StyledSnippetButton = styled.button`
  ${pressable}
  display: block;
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  padding: 7px 10px;
  border: 1px solid var(--n-fence);
  border-radius: 3px;
  background: var(--n-panel);
  color: var(--n-soft);
  font-family: var(--platform-typography-font-family-content);
  font-size: 13px;
  line-height: 1.5;
  text-align: left;
  overflow-wrap: anywhere;
  cursor: pointer;

  &:hover {
    border-color: var(--n-line);
    background: var(--n-hover);
    color: var(--n-ink);
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: 2px;
  }
`

const StyledEmptyLine = styled.p`
  margin: 0;
  padding: 12px 14px;
  background: var(--n-sheet);
  color: var(--n-faint);
  font-size: 12.5px;
  line-height: 1.45;

  code {
    padding: 0 3px;
    border-radius: 2px;
    background: var(--n-panel);
    color: var(--n-soft);
    font-size: 12px;
  }

  @media (max-width: 768px) {
    padding: 12px;
  }
`

const StyledActions = styled.div`
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
`

export interface BacklinksPanelProps {
  backlinks: BacklinkContextItem[]
  unlinkedMentions: UnlinkedMentionFinding[]
  onOpenPage: (pageId: string) => void
  onLinkMention: (finding: UnlinkedMentionFinding) => void
  onOpenGardener?: () => void
}

export function BacklinksPanel({
  backlinks,
  unlinkedMentions,
  onOpenPage,
  onLinkMention,
  onOpenGardener,
}: BacklinksPanelProps): React.ReactElement {
  return (
    <StyledBacklinksSection
      data-testid="pk-backlinks-panel"
      aria-label="Backlinks and unlinked mentions"
    >
      <StyledBacklinksHeader>
        <StyledHeaderTitle>
          <PlatformIcon icon={Link2} size={14} strokeWidth={1.8} />
          <span>Backlinks &amp; mentions</span>
          <StyledCountBadge>
            {backlinks.length + unlinkedMentions.length}
          </StyledCountBadge>
        </StyledHeaderTitle>
        {onOpenGardener ? (
          <Button
            variant="subtle"
            size="sm"
            type="button"
            onClick={onOpenGardener}
          >
            <PlatformIcon icon={Sparkles} size={13} strokeWidth={1.8} />
            Open Wiki Gardener
          </Button>
        ) : null}
      </StyledBacklinksHeader>

      <StyledBacklinksBody>
        <StyledSubGroupHeader>
          <span>Incoming backlinks</span>
          <StyledCountBadge data-testid="pk-backlinks-count">
            {backlinks.length}
          </StyledCountBadge>
        </StyledSubGroupHeader>
        {backlinks.length === 0 ? (
          <StyledEmptyLine>
            No pages link here with <code>[[wikilinks]]</code> yet.
          </StyledEmptyLine>
        ) : (
          <div data-testid="pk-backlinks-list">
            {backlinks.map(item => (
              <StyledBacklinkItem
                key={item.sourcePageId}
                data-testid={`pk-backlink-${item.sourcePageId}`}
              >
                <StyledItemRow>
                  <StyledPageLink
                    type="button"
                    onClick={() => onOpenPage(item.sourcePageId)}
                  >
                    {item.sourceTitle === '_index'
                      ? 'Space Index (_index)'
                      : item.sourceTitle}
                  </StyledPageLink>
                  <StyledStatusLabel $status={item.sourceStatus}>
                    {BASES_STATUS_LABELS[item.sourceStatus]}
                  </StyledStatusLabel>
                </StyledItemRow>
                {item.snippets.map((snippet, idx) => (
                  <StyledSnippetButton
                    key={`${item.sourcePageId}-snip-${idx}`}
                    type="button"
                    onClick={() => onOpenPage(item.sourcePageId)}
                    title={`Jump to ${item.sourceTitle}`}
                  >
                    {snippet}
                  </StyledSnippetButton>
                ))}
              </StyledBacklinkItem>
            ))}
          </div>
        )}

        <StyledSubGroupHeader>
          <span>Unlinked mentions of this page</span>
          <StyledCountBadge data-testid="pk-page-unlinked-count">
            {unlinkedMentions.length}
          </StyledCountBadge>
        </StyledSubGroupHeader>
        {unlinkedMentions.length === 0 ? (
          <StyledEmptyLine>
            No unlinked mentions found across other pages in this space.
          </StyledEmptyLine>
        ) : (
          <div data-testid="pk-page-unlinked-mentions">
            {unlinkedMentions.map(finding => (
              <StyledBacklinkItem
                key={finding.id}
                data-testid={`pk-page-unlinked-${finding.sourcePageId}`}
              >
                <StyledItemRow>
                  <StyledItemText>
                    <StyledPageLink
                      type="button"
                      onClick={() => onOpenPage(finding.sourcePageId)}
                    >
                      {finding.sourcePageTitle}
                    </StyledPageLink>
                    <StyledMetaLine>
                      {' '}
                      mentions “{finding.matchedText}” without a wikilink.
                      Link mention turns it into{' '}
                      <strong>[[{finding.targetPageTitle}]]</strong>.
                    </StyledMetaLine>
                  </StyledItemText>
                  <StyledActions>
                    <Button
                      variant="primary"
                      size="sm"
                      type="button"
                      data-pureknowledge-primary
                      data-testid="pk-link-mention-btn"
                      title={`Wrap “${finding.matchedText}” in ${finding.sourcePageTitle} as [[${finding.targetPageTitle}]]`}
                      onClick={() => onLinkMention(finding)}
                    >
                      <PlatformIcon icon={Link2} size={13} strokeWidth={1.8} />
                      Link mention
                    </Button>
                    <Button
                      variant="subtle"
                      size="sm"
                      type="button"
                      onClick={() => onOpenPage(finding.sourcePageId)}
                    >
                      Open page
                    </Button>
                  </StyledActions>
                </StyledItemRow>
                <StyledSnippetButton
                  type="button"
                  title={`Jump to ${finding.sourcePageTitle}`}
                  onClick={() => onOpenPage(finding.sourcePageId)}
                >
                  {finding.snippet}
                </StyledSnippetButton>
              </StyledBacklinkItem>
            ))}
          </div>
        )}
      </StyledBacklinksBody>
    </StyledBacklinksSection>
  )
}
