import { PlatformIcon } from '@purescience/platform-ui/components/chrome/PlatformIcon'
import { FileText, Image as ImageIcon } from 'lucide-react'
import { styled } from 'styled-components'
import type {
  KnowledgeModalityFilter,
  KnowledgeMultimodalHit,
} from '../lib/knowledgeMultimodal'
import { segment, segmentGroup } from '../ui/look'

const MODALITY_OPTIONS: ReadonlyArray<{ id: KnowledgeModalityFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'notes', label: 'Notes' },
  { id: 'visual', label: 'Figures & Pages' },
]

/*
 * The modality row reuses the shared segment look: every chip is 600 whether chosen or not and the chosen look is the
 * inset --p-chosen-edge, so switching never moves a thing. In the sidebar (compact) the chips share the full width
 * equally; in the Bases filter bar they sit inline at field height (28px) beside the search and menus.
 */
const StyledModalityRow = styled.div<{ $compact: boolean }>`
  display: flex;
  align-items: center;
  box-sizing: border-box;
  min-width: 0;
  max-width: 100%;
  margin-top: ${({ $compact }) => ($compact ? '6px' : '0')};
  flex: ${({ $compact }) => ($compact ? '0 0 auto' : '0 1 auto')};

  /* Narrow: the chips take their own full row (in Bases, rather than half of one). */
  @media (max-width: 768px) {
    && {
      flex: 1 1 100%;
      width: 100%;
    }
  }
`

const StyledModalityGroup = styled.div<{ $compact: boolean }>`
  ${segmentGroup}
  display: flex;
  width: ${({ $compact }) => ($compact ? '100%' : 'auto')};
  min-width: 0;

  @media (max-width: 768px) {
    width: 100%;
  }
`

const StyledModalityButton = styled.button<{ $active: boolean; $compact: boolean }>`
  ${segment}
  flex: ${({ $compact }) => ($compact ? '1 1 0' : '0 0 auto')};
  min-width: 0;
  height: ${({ $compact }) => ($compact ? '24px' : '26px')};
  padding: 0 ${({ $compact }) => ($compact ? '6px' : '10px')};
  font-size: ${({ $compact }) => ($compact ? '11.5px' : '12.5px')};
  font-weight: 600;

  > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Tabular count digits so a changing count never nudges the neighbouring chips. */
  > span > em {
    font-style: normal;
    font-variant-numeric: tabular-nums;
    color: var(--n-faint);
  }

  /* Touch and narrow windows keep the shared 44px target; chips split the row evenly. */
  @media (pointer: coarse), (max-width: 768px) {
    flex: 1 1 0;
    height: auto;
    min-height: 44px;
    padding-inline: 8px;
  }
`

/* Modality tag: a quiet hairline label, never the selected look (accent is interaction, not a label). */
const StyledVisualBadge = styled.span`
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 16px;
  padding: 0 5px;
  box-sizing: border-box;
  border: 1px solid var(--n-line);
  border-radius: 0;
  background: transparent;
  color: var(--n-faint);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  white-space: nowrap;
`

const StyledFigureCard = styled.button<{ $active?: boolean }>`
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  align-items: start;
  gap: 10px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  margin: 0;
  padding: 8px;
  border: 1px solid ${({ $active }) => ($active ? 'transparent' : 'var(--n-line)')};
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-sheet)')};
  /* The only shadow is the straight-edge selected outline; cards never float. */
  box-shadow: ${({ $active }) => ($active ? 'var(--p-chosen-edge)' : 'none')};
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);
  text-align: left;
  cursor: pointer;
  transition: background-color 0.1s ease, border-color 0.1s ease;

  &:hover {
    border-color: ${({ $active }) => ($active ? 'transparent' : 'var(--n-strong)')};
    background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-hover)')};
  }

  &:focus-visible {
    outline: 2px solid var(--p-text);
    outline-offset: -2px;
  }

  @media (max-width: 390px) {
    grid-template-columns: 72px minmax(0, 1fr);
    gap: 8px;
  }
`

/*
 * 4:3 preview well with a hairline frame. Figures are authored on white, so a raster sits on a near-white mat
 * (blended slightly toward the sheet so it is not a glaring patch in Dark/Sepia) and is contained, never cropped.
 * An inset ink hairline keeps the edge crisp when a pale figure meets a pale theme.
 */
const StyledThumbFrame = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  border: 1px solid var(--n-line);
  border-radius: 0;
  background: var(--n-panel);

  img {
    display: block;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 2px;
    object-fit: contain;
    background: color-mix(in srgb, #ffffff 92%, var(--n-sheet));
  }

  &::after {
    content: '';
    position: absolute;
    inset: 0;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--n-ink) 8%, transparent);
    pointer-events: none;
  }
`

const StyledPdfPreview = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 100%;
  height: 100%;
  color: var(--n-faint);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  line-height: 1;
  text-transform: uppercase;
  white-space: nowrap;
`

const StyledFigureBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  padding-top: 1px;
`

const StyledFigureHead = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
`

const StyledFigureLabel = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--n-ink);
  font-size: 12.5px;
  font-weight: 600;
  line-height: 16px;
`

const StyledParentTitle = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--n-soft);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
`

const StyledCaption = styled.p`
  display: -webkit-box;
  margin: 0;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--n-faint);
  font-family: var(--platform-typography-font-family-content, var(--platform-typography-font-family));
  font-size: 12px;
  font-weight: 400;
  line-height: 1.4;
  overflow-wrap: anywhere;
`

const StyledBasesGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
  gap: 8px;
  min-width: 0;
  margin-bottom: 16px;
`

const StyledBasesVisualHeader = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 12px;
  min-width: 0;
  margin-bottom: 8px;
`

const StyledBasesVisualTitle = styled.span`
  color: var(--n-soft);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  white-space: nowrap;
`

/* Machine detail: secondary, recedes, and truncates rather than widening the row. */
const StyledBasesVisualMeta = styled.span`
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--n-faint);
  font-size: 11px;
  font-weight: 400;
`

export function ModalityFilterChips({
  value,
  onChange,
  visualCount,
  compact = false,
}: {
  value: KnowledgeModalityFilter
  onChange: (next: KnowledgeModalityFilter) => void
  visualCount?: number
  compact?: boolean
}) {
  return (
    <StyledModalityRow
      $compact={compact}
      data-testid={compact ? 'pk-modality-filter' : 'bases-modality-filter'}
    >
      <StyledModalityGroup $compact={compact} role="group" aria-label="Search modality filter">
        {MODALITY_OPTIONS.map(opt => (
          <StyledModalityButton
            key={opt.id}
            type="button"
            $active={value === opt.id}
            $compact={compact}
            aria-pressed={value === opt.id}
            data-testid={`modality-chip-${opt.id}`}
            onClick={() => onChange(opt.id)}
          >
            <span>
              {opt.label}
              {opt.id === 'visual' && typeof visualCount === 'number' && visualCount > 0 ? (
                <em>{` (${visualCount})`}</em>
              ) : null}
            </span>
          </StyledModalityButton>
        ))}
      </StyledModalityGroup>
    </StyledModalityRow>
  )
}

export function MultimodalFigureCard({
  hit,
  active,
  onSelect,
}: {
  hit: KnowledgeMultimodalHit
  active?: boolean
  onSelect: (hit: KnowledgeMultimodalHit) => void
}) {
  const isPdf = hit.modality === 'pdf_page'
  return (
    <StyledFigureCard
      type="button"
      $active={active}
      data-testid={`multimodal-hit-${hit.modality}`}
      onClick={() => onSelect(hit)}
      title={`Jump to ${hit.figureLabel ?? 'figure'} in ${hit.page.title}`}
    >
      <StyledThumbFrame>
        {hit.previewSrc ? (
          <img src={hit.previewSrc} alt={hit.caption ?? hit.figureLabel ?? hit.page.title} loading="lazy" />
        ) : (
          <StyledPdfPreview aria-hidden="true">
            <PlatformIcon icon={isPdf ? FileText : ImageIcon} size={18} strokeWidth={1.6} />
            <span>{isPdf ? `PDF p.${hit.pageNumber ?? 1}` : 'FIGURE'}</span>
          </StyledPdfPreview>
        )}
      </StyledThumbFrame>
      <StyledFigureBody>
        <StyledFigureHead>
          <StyledFigureLabel>{hit.figureLabel ?? (isPdf ? `PDF p. ${hit.pageNumber ?? 1}` : 'Figure')}</StyledFigureLabel>
          <StyledVisualBadge>{isPdf ? 'PDF Page' : 'Figure'}</StyledVisualBadge>
        </StyledFigureHead>
        <StyledParentTitle>{hit.page.title}</StyledParentTitle>
        <StyledCaption>{hit.caption ?? hit.snippet}</StyledCaption>
      </StyledFigureBody>
    </StyledFigureCard>
  )
}

export function BasesMultimodalVisualStrip({
  hits,
  onSelect,
}: {
  hits: readonly KnowledgeMultimodalHit[]
  onSelect: (hit: KnowledgeMultimodalHit) => void
}) {
  if (hits.length === 0) return null
  return (
    <section aria-label="Cited figures and PDF pages" data-testid="bases-multimodal-strip">
      <StyledBasesVisualHeader>
        <StyledBasesVisualTitle>Cited Figures &amp; PDF Pages ({hits.length})</StyledBasesVisualTitle>
        <StyledBasesVisualMeta>Local Multimodal Vector · Clipstral / Nemotron 3.5 Ready</StyledBasesVisualMeta>
      </StyledBasesVisualHeader>
      <StyledBasesGrid>
        {hits.map(hit => (
          <MultimodalFigureCard key={hit.id} hit={hit} onSelect={onSelect} />
        ))}
      </StyledBasesGrid>
    </section>
  )
}
