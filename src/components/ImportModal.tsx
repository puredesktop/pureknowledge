import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { Button } from '@purescience/platform-ui/components/common/buttons/Button'
import { Modal } from '@purescience/platform-ui/components/common/overlays/Modal'
import { PlatformIcon } from '@purescience/platform-ui/components/chrome/PlatformIcon'
import { Check, FileUp, FolderUp, Upload } from 'lucide-react'
import { styled } from 'styled-components'
import type { KnowledgeSpace } from '../lib/knowledgeTypes'
import { BASES_STATUS_LABELS, formatPropertyValue } from '../lib/knowledgeBases'
import {
  extractZipMarkdownFiles,
  prepareImportPreview,
  type ImportPreviewItem,
  type RawImportFile,
} from '../lib/knowledgeImporter'
import {
  fieldLook,
  pressable,
  sectionLabel,
  segment,
  segmentGroup,
  selectedRow,
  statusMarkColor,
} from '../ui/look'

/** Which fix an error offers: choose other files, write something to paste, or fall back to the current space. */
type ImportErrorKind = 'files' | 'paste' | 'destination'

const StyledImportBody = styled.div`
  display: grid;
  gap: 14px;
  min-width: 0;
  padding: 16px 20px 20px;
  color: var(--n-ink);
  font-family: var(--platform-typography-font-family);

  @media (max-width: 768px) {
    gap: 12px;
    padding: 12px;
  }
`

const StyledTabRow = styled.div`
  ${segmentGroup}
  width: fit-content;

  @media (max-width: 768px) {
    display: flex;
    width: 100%;
  }
`

const StyledTabBtn = styled.button<{ $active: boolean }>`
  ${segment}

  @media (max-width: 768px) {
    flex: 1 1 0;
    min-width: 0;
  }
`

const StyledDropZone = styled.div<{ $dragging: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-width: 0;
  padding: 24px 16px;
  border: 1px dashed ${({ $dragging }) => ($dragging ? 'transparent' : 'var(--n-strong)')};
  border-radius: 3px;
  background: var(--n-panel);
  color: var(--n-soft);
  text-align: center;
  transition: background 100ms ease, box-shadow 100ms ease;

  /* Ready to drop: the shared chosen look. */
  ${({ $dragging }) => ($dragging ? selectedRow : '')}

  @media (max-width: 768px) {
    padding: 18px 12px;
  }
`

const StyledDropTitle = styled.p`
  margin: 0;
  color: var(--n-ink);
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.35;
  overflow-wrap: anywhere;
`

const StyledDropSub = styled.p`
  margin: 0;
  max-width: 48ch;
  color: var(--n-soft);
  font-size: 12.5px;
  line-height: 1.45;
`

const StyledPickerRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;

  @media (max-width: 768px) {
    align-self: stretch;

    > * {
      flex: 1 1 160px;
    }
  }
`

const StyledHiddenInput = styled.input`
  display: none;
`

const StyledPasteWrap = styled.div`
  display: grid;
  gap: 8px;
  min-width: 0;
`

const StyledInput = styled.input`
  ${fieldLook}
  height: 32px;
  padding: 0 10px;
  font-size: 13px;
`

const StyledTextarea = styled.textarea`
  ${fieldLook}
  height: auto;
  min-height: 140px;
  padding: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
  resize: vertical;
`

const StyledPreviewSection = styled.div`
  min-width: 0;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  overflow: hidden;
`

const StyledPreviewHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 4px 6px 4px 12px;
  border-bottom: 1px solid var(--n-line);
  background: var(--n-panel);

  > span {
    ${sectionLabel}
    font-variant-numeric: tabular-nums;
  }
`

const StyledPreviewList = styled.div`
  max-height: 240px;
  overflow: auto;
  overscroll-behavior: contain;

  @media (max-width: 768px) {
    max-height: 40vh;
  }
`

const StyledPreviewRow = styled.label`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 10px;
  min-height: 44px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--n-fence);
  background: var(--n-sheet);
  cursor: pointer;

  &:last-child {
    border-bottom: 0;
  }

  &:hover {
    background: var(--n-hover);
  }

  > input {
    margin-top: 2px;
  }
`

const StyledPreviewInfo = styled.div`
  min-width: 0;

  strong {
    display: block;
    color: var(--n-ink);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.35;
    overflow-wrap: anywhere;
  }

  small {
    display: block;
    margin-top: 2px;
    color: var(--n-faint);
    font-size: 11.5px;
    overflow-wrap: anywhere;
  }
`

const StyledMetaChips = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
`

const StyledMiniChip = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  box-sizing: border-box;
  max-width: 100%;
  height: 20px;
  padding: 0 6px;
  overflow: hidden;
  border: 1px solid var(--n-fence);
  border-radius: 3px;
  background: var(--n-panel);
  color: var(--n-soft);
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
`

const StyledStatusChip = styled(StyledMiniChip)<{ $status: string }>`
  color: var(--n-ink);
  font-weight: 600;

  &::before {
    content: '';
    flex: none;
    width: 6px;
    height: 6px;
    background: ${({ $status }) => statusMarkColor($status)};
  }
`

/* The filename was cleaned: a firmer edge and ink, so the change is seen before it is imported. */
const StyledNotionChip = styled(StyledMiniChip)`
  border-color: var(--n-strong);
  background: var(--n-sheet);
  color: var(--n-ink);
  font-weight: 600;
`

const StyledOptionsRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--n-line);
  border-radius: 3px;
  background: var(--n-panel);
  font-size: 12.5px;

  label {
    ${pressable}
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--n-ink);
    cursor: pointer;
  }

  > input {
    flex: 1 1 180px;
  }

  @media (max-width: 768px) {
    flex-direction: column;
    align-items: stretch;

    > input {
      flex: 0 0 auto;
    }
  }
`

/* A notice: a full outline in its status colour on grey, a small square of it, the plain problem, then its fix. */
const StyledNotice = styled.div<{ $tone: 'error' | 'warn' }>`
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 4px 10px;
  padding: 10px 12px;
  border: 1px solid
    ${({ $tone }) => ($tone === 'error' ? 'var(--p-failed-text)' : 'var(--b-amber)')};
  border-radius: 3px;
  background: var(--n-panel);
  color: var(--n-ink);
  font-size: 12.5px;
  line-height: 1.45;

  &::before {
    content: '';
    width: 8px;
    height: 8px;
    margin-top: 5px;
    background: ${({ $tone }) => ($tone === 'error' ? 'var(--p-failed-text)' : 'var(--b-amber)')};
  }

  > * {
    grid-column: 2;
  }

  strong {
    font-weight: 600;
  }

  ul {
    margin: 0;
    padding-left: 18px;
    color: var(--n-soft);
    overflow-wrap: anywhere;
  }
`

const StyledNoticeActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
`

const StyledFooter = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 4px;

  @media (max-width: 440px) {
    > * {
      flex: 1 1 0;
    }
  }
`

export interface ImportModalProps {
  open: boolean
  activeSpace: KnowledgeSpace
  onClose: () => void
  onImport: (
    items: ImportPreviewItem[],
    options: { createSpaceName?: string; preserveFolders: boolean },
  ) => void | Promise<boolean | void>
}

export function ImportModal({
  open,
  activeSpace,
  onClose,
  onImport,
}: ImportModalProps): React.ReactElement | null {
  const [sourceMode, setSourceMode] = useState<'files' | 'paste'>('files')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setErrorMessage] = useState<string | null>(null)
  const [errorKind, setErrorKind] = useState<ImportErrorKind | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [previewItems, setPreviewItems] = useState<ImportPreviewItem[]>([])
  const [pasteFilename, setPasteFilename] = useState(
    'Lab Protocol 4a8f1b2c3d4e5f60718293a4b5c6d7e8.md',
  )
  const [pasteContent, setPasteContent] = useState('')
  const [destination, setDestination] = useState<'current' | 'new'>('current')
  const [newSpaceName, setNewSpaceName] = useState('')
  const [preserveFolders, setPreserveFolders] = useState(true)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const folderInputRef = useRef<HTMLInputElement>(null)
  const pasteInputRef = useRef<HTMLTextAreaElement>(null)
  const newSpaceInputRef = useRef<HTMLInputElement>(null)
  const sessionRef = useRef(0)
  const nextRowIdRef = useRef(1)

  const selectedCount = previewItems.filter(item => item.selected).length

  const assignUniqueIds = (items: ImportPreviewItem[]): ImportPreviewItem[] =>
    items.map(item => ({
      ...item,
      id: `import-row-${nextRowIdRef.current++}`,
    }))

  const setError = (message: string | null, kind: ImportErrorKind | null = null): void => {
    setErrorMessage(message)
    setErrorKind(message ? kind : null)
  }

  const resetAll = (): void => {
    sessionRef.current += 1
    setBusy(false)
    setPreviewItems([])
    setError(null)
    setWarnings([])
    setPasteContent('')
    setDestination('current')
    setNewSpaceName('')
  }

  useEffect(() => {
    if (!open) {
      sessionRef.current += 1
      setBusy(false)
    }
  }, [open])

  const handleClose = (): void => {
    resetAll()
    onClose()
  }

  const processFileList = async (files: FileList | File[]): Promise<void> => {
    const fileArray = Array.from(files)
    if (fileArray.length === 0) return
    const session = sessionRef.current
    setBusy(true)
    setError(null)
    setWarnings([])
    try {
      const collected: RawImportFile[] = []
      const nextWarnings: string[] = []
      for (const file of fileArray) {
        if (sessionRef.current !== session) return
        const lower = file.name.toLowerCase()
        if (lower.endsWith('.zip')) {
          const buffer = await file.arrayBuffer()
          if (sessionRef.current !== session) return
          const result = await extractZipMarkdownFiles(buffer)
          if (sessionRef.current !== session) return
          collected.push(...result.files)
          nextWarnings.push(...result.warnings)
          if (result.files.length === 0) {
            nextWarnings.push(
              `No Markdown (.md/.txt) files were found inside "${file.name}".`,
            )
          }
        } else if (/\.(md|markdown|txt)$/i.test(lower)) {
          const content = await file.text()
          if (sessionRef.current !== session) return
          const relPath =
            (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
            file.name
          collected.push({ path: relPath, content })
        } else {
          nextWarnings.push(`Skipped non-Markdown file "${file.name}".`)
        }
      }

      if (sessionRef.current !== session) return

      if (collected.length === 0) {
        setError(
          nextWarnings[0] ??
            'No importable .md, .markdown, .txt, or .zip files were found.',
          'files',
        )
        setWarnings(nextWarnings.slice(1))
        return
      }

      const parsed = assignUniqueIds(prepareImportPreview(collected))
      setPreviewItems(current => [...current, ...parsed])
      setWarnings(nextWarnings)
    } catch (cause) {
      if (sessionRef.current !== session) return
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not read the selected files.',
        'files',
      )
    } finally {
      if (sessionRef.current === session) {
        setBusy(false)
      }
    }
  }

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (event.target.files?.length) {
      void processFileList(event.target.files)
    }
    event.target.value = ''
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    setDragging(false)
    if (event.dataTransfer.files?.length) {
      void processFileList(event.dataTransfer.files)
    }
  }

  const handleParsePaste = (): void => {
    setError(null)
    if (!pasteContent.trim()) {
      setError('Paste Markdown content with optional YAML frontmatter first.', 'paste')
      return
    }
    const parsed = assignUniqueIds(
      prepareImportPreview([
        {
          path: pasteFilename.trim() || 'Imported Note.md',
          content: pasteContent,
        },
      ]),
    )
    setPreviewItems(current => [...current, ...parsed])
    setPasteContent('')
  }

  const toggleItem = (id: string): void => {
    setPreviewItems(current =>
      current.map(item =>
        item.id === id ? { ...item, selected: !item.selected } : item,
      ),
    )
  }

  const confirmImport = async (): Promise<void> => {
    if (selectedCount === 0) return
    if (destination === 'new' && !newSpaceName.trim()) {
      setError('Enter a name for the new space or switch back to the current space.', 'destination')
      return
    }
    const outcome = await onImport(previewItems, {
      createSpaceName: destination === 'new' ? newSpaceName.trim() : undefined,
      preserveFolders,
    })
    if (outcome === false) {
      setError(
        'Could not save the imported pages to local storage. Try importing fewer files or freeing browser storage.',
        'files',
      )
      return
    }
    resetAll()
    onClose()
  }

  const renderErrorFix = (): React.ReactNode => {
    if (errorKind === 'files') {
      return (
        <Button
          variant="primary"
          size="sm"
          type="button"
          data-pureknowledge-primary
          disabled={busy}
          onClick={() => {
            setError(null)
            setSourceMode('files')
            fileInputRef.current?.click()
          }}
        >
          <PlatformIcon icon={FileUp} size={14} strokeWidth={1.8} />
          Choose other files
        </Button>
      )
    }
    if (errorKind === 'paste') {
      return (
        <Button
          variant="primary"
          size="sm"
          type="button"
          data-pureknowledge-primary
          onClick={() => {
            setError(null)
            setSourceMode('paste')
            pasteInputRef.current?.focus()
          }}
        >
          Go to the paste box
        </Button>
      )
    }
    if (errorKind === 'destination') {
      return (
        <>
          <Button
            variant="primary"
            size="sm"
            type="button"
            data-pureknowledge-primary
            onClick={() => {
              setError(null)
              newSpaceInputRef.current?.focus()
            }}
          >
            Name the new space
          </Button>
          <Button
            variant="subtle"
            size="sm"
            type="button"
            onClick={() => {
              setError(null)
              setDestination('current')
            }}
          >
            Import into “{activeSpace.name}” instead
          </Button>
        </>
      )
    }
    return null
  }

  if (!open) return null

  const errorTitle =
    errorKind === 'destination'
      ? 'The new space needs a name'
      : errorKind === 'paste'
        ? 'Nothing to preview yet'
        : 'Nothing could be imported'

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Import from Obsidian or Notion"
      size="lg"
      closeOnEscape
      closeOnBackdropClick
    >
      <StyledImportBody data-testid="pk-import-modal">
        <StyledTabRow role="tablist" aria-label="Import source">
          <StyledTabBtn
            type="button"
            role="tab"
            aria-selected={sourceMode === 'files'}
            $active={sourceMode === 'files'}
            data-testid="import-tab-files"
            onClick={() => setSourceMode('files')}
          >
            Files / Folder / .zip
          </StyledTabBtn>
          <StyledTabBtn
            type="button"
            role="tab"
            aria-selected={sourceMode === 'paste'}
            $active={sourceMode === 'paste'}
            data-testid="import-tab-paste"
            onClick={() => setSourceMode('paste')}
          >
            Paste Markdown
          </StyledTabBtn>
        </StyledTabRow>

        {sourceMode === 'files' ? (
          <StyledDropZone
            $dragging={dragging}
            data-testid="import-dropzone"
            onDragOver={event => {
              event.preventDefault()
              setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <PlatformIcon icon={Upload} size={22} strokeWidth={1.6} />
            <StyledDropTitle>
              {dragging
                ? 'Drop to add these files to the preview'
                : 'Drop an Obsidian vault folder, Notion .zip export, or .md files'}
            </StyledDropTitle>
            <StyledDropSub>
              Parses YAML/JSON frontmatter, preserves [[wikilinks]] and #tags,
              and strips Notion 32-char hex UUIDs from filenames automatically.
            </StyledDropSub>
            <StyledPickerRow>
              <Button
                variant="subtle"
                size="sm"
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <PlatformIcon icon={FileUp} size={14} strokeWidth={1.8} />
                {busy ? 'Reading…' : 'Choose .zip or .md files'}
              </Button>
              <Button
                variant="subtle"
                size="sm"
                type="button"
                disabled={busy}
                onClick={() => folderInputRef.current?.click()}
              >
                <PlatformIcon icon={FolderUp} size={14} strokeWidth={1.8} />
                Choose folder
              </Button>
            </StyledPickerRow>
            <StyledHiddenInput
              ref={fileInputRef}
              type="file"
              accept=".zip,.md,.markdown,.txt"
              multiple
              data-testid="import-file-input"
              onChange={handleFileChange}
            />
            <StyledHiddenInput
              ref={folderInputRef}
              type="file"
              multiple
              // eslint-disable-next-line @typescript-eslint/ban-ts-comment
              // @ts-ignore webkitdirectory is supported by Chromium/Safari/Firefox
              webkitdirectory=""
              data-testid="import-folder-input"
              onChange={handleFileChange}
            />
          </StyledDropZone>
        ) : (
          <StyledPasteWrap>
            <StyledInput
              type="text"
              aria-label="Source filename"
              placeholder="Filename (e.g. Lab Notes a1b2c3d4e5f67890abcdef1234567890.md)"
              value={pasteFilename}
              data-testid="import-paste-filename"
              onChange={event => setPasteFilename(event.target.value)}
            />
            <StyledTextarea
              ref={pasteInputRef}
              aria-label="Paste Markdown content"
              placeholder={'---\nstatus: review\nowner: Dr. Ada\ntags: [obsidian, migration]\n---\n\nNotes referencing [[Lab Onboarding Protocol]] and #protocols.'}
              value={pasteContent}
              data-testid="import-paste-input"
              onChange={event => setPasteContent(event.target.value)}
            />
            <div>
              <Button
                variant="subtle"
                size="sm"
                type="button"
                data-testid="import-paste-preview-btn"
                onClick={handleParsePaste}
              >
                Add to preview
              </Button>
            </div>
          </StyledPasteWrap>
        )}

        {error ? (
          <StyledNotice role="alert" $tone="error">
            <strong>{errorTitle}</strong>
            <span>{error}</span>
            {errorKind ? <StyledNoticeActions>{renderErrorFix()}</StyledNoticeActions> : null}
          </StyledNotice>
        ) : null}

        {warnings.length > 0 ? (
          <StyledNotice role="status" $tone="warn">
            <strong>
              {warnings.length} item{warnings.length === 1 ? ' was' : 's were'} left out
            </strong>
            <span>
              {previewItems.length > 0
                ? 'Everything else is in the preview below, ready to import.'
                : 'Only Markdown (.md, .markdown, .txt) files, or .zip exports holding them, can be imported.'}
            </span>
            <ul>
              {warnings.slice(0, 3).map((warning, index) => (
                <li key={`${index}-${warning}`}>{warning}</li>
              ))}
              {warnings.length > 3 ? <li>+{warnings.length - 3} more</li> : null}
            </ul>
            <StyledNoticeActions>
              <Button variant="subtle" size="sm" type="button" onClick={() => setWarnings([])}>
                Dismiss
              </Button>
            </StyledNoticeActions>
          </StyledNotice>
        ) : null}

        {previewItems.length > 0 ? (
          <>
            <StyledPreviewSection>
              <StyledPreviewHeader>
                <span>
                  Preview ({selectedCount} of {previewItems.length} selected)
                </span>
                <Button
                  variant="subtle"
                  size="sm"
                  type="button"
                  onClick={() => setPreviewItems([])}
                >
                  Clear preview
                </Button>
              </StyledPreviewHeader>
              <StyledPreviewList data-testid="import-preview-list">
                {previewItems.map(item => (
                  <StyledPreviewRow key={item.id}>
                    <input
                      type="checkbox"
                      checked={item.selected}
                      onChange={() => toggleItem(item.id)}
                    />
                    <StyledPreviewInfo>
                      <strong>{item.title}</strong>
                      <small>{item.sourcePath}</small>
                      <StyledMetaChips>
                        <StyledStatusChip $status={item.status}>
                          {BASES_STATUS_LABELS[item.status]}
                        </StyledStatusChip>
                        {item.notionUuidStripped ? (
                          <StyledNotionChip title="The 32-character Notion ID was removed from the title">
                            <PlatformIcon icon={Check} size={11} strokeWidth={2.2} />
                            Notion UUID cleaned
                          </StyledNotionChip>
                        ) : null}
                        {item.properties.owner ? (
                          <StyledMiniChip>
                            owner: {formatPropertyValue(item.properties.owner)}
                          </StyledMiniChip>
                        ) : null}
                        {item.tags.slice(0, 4).map(tag => (
                          <StyledMiniChip key={tag}>#{tag}</StyledMiniChip>
                        ))}
                        {item.wikiLinks.length > 0 ? (
                          <StyledMiniChip>
                            {item.wikiLinks.length} link
                            {item.wikiLinks.length === 1 ? '' : 's'}
                          </StyledMiniChip>
                        ) : null}
                      </StyledMetaChips>
                    </StyledPreviewInfo>
                    <StyledMiniChip>{item.kind}</StyledMiniChip>
                  </StyledPreviewRow>
                ))}
              </StyledPreviewList>
            </StyledPreviewSection>

            <StyledOptionsRow>
              <label>
                <input
                  type="radio"
                  name="import-destination"
                  checked={destination === 'current'}
                  onChange={() => setDestination('current')}
                />
                Import into “{activeSpace.name}”
              </label>
              <label>
                <input
                  type="radio"
                  name="import-destination"
                  checked={destination === 'new'}
                  onChange={() => setDestination('new')}
                />
                Create new space
              </label>
              {destination === 'new' ? (
                <StyledInput
                  ref={newSpaceInputRef}
                  type="text"
                  aria-label="New space name"
                  placeholder="Imported Vault"
                  value={newSpaceName}
                  onChange={event => setNewSpaceName(event.target.value)}
                />
              ) : null}
              <label>
                <input
                  type="checkbox"
                  checked={preserveFolders}
                  onChange={event => setPreserveFolders(event.target.checked)}
                />
                Preserve folder hierarchy
              </label>
            </StyledOptionsRow>
          </>
        ) : null}

        <StyledFooter>
          <Button variant="subtle" size="sm" type="button" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="button"
            data-pureknowledge-primary
            data-testid="import-confirm-btn"
            disabled={selectedCount === 0}
            onClick={confirmImport}
          >
            Import {selectedCount > 0 ? `${selectedCount} page${selectedCount === 1 ? '' : 's'}` : 'pages'}
          </Button>
        </StyledFooter>
      </StyledImportBody>
    </Modal>
  )
}
