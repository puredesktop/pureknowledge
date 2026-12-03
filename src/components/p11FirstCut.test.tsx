// @vitest-environment happy-dom
import { act, forwardRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentEditorHandle } from '@purescience/platform-editor'

vi.mock('@purescience/platform-ui/bridge/fs', () => ({
  readPlatformFilePreviewUrl: vi.fn(async () => ({ url: 'purescience-fs://asset/test' })),
  readPlatformFileBinary: vi.fn(),
}))
vi.mock('../hooks/useKnowledgeWorkspace', () => ({ useKnowledgeWorkspace: vi.fn() }))
vi.mock('../hooks/useKnowledgeAgentTools', () => ({ useKnowledgeAgentTools: vi.fn() }))
vi.mock('../hooks/useKnowledgeDrop', () => ({ useKnowledgeDrop: () => '' }))
vi.mock('../lib/knowledgeDrop', () => ({ embedKnowledgeVideos: (html: string) => html }))
vi.mock('../bridge/knowledgeAssets', () => ({ saveKnowledgeImage: vi.fn() }))
vi.mock('../bridge/platformBridge', async importOriginal => ({
  ...await importOriginal<typeof import('../bridge/platformBridge')>(),
  recordOperation: vi.fn(async () => undefined),
}))
vi.mock('@purescience/platform-ui/components/common/containers/AppChrome', () => {
  const component = forwardRef((props: any, ref: any) => {
    const Element = props.as || 'div'
    const { as: _as, ...rest } = props
    return <Element ref={ref} {...rest} />
  })
  return {
    AppSidebar: component,
    EditorToolbar: component,
    MetaText: component,
    ReadingSurface: component,
    SidebarSectionLabel: component,
    ToolbarSelect: component,
  }
})
vi.mock('@purescience/platform-ui/editor', () => ({
  useEditorExtensions: () => [],
  DocumentEditor: forwardRef<DocumentEditorHandle, { onChange: (html: string) => void }>(
    function MockDocumentEditor({ onChange }, _ref) {
      return (
        <button type="button" onClick={() => onChange('<p>Updated</p>')}>
          Write body
        </button>
      )
    },
  ),
}))

import { KnowledgeWorkspace } from '../App'
import { useKnowledgeWorkspace } from '../hooks/useKnowledgeWorkspace'
import { createStandaloneDemoStore } from '../lib/standaloneDemo'
import type { KnowledgeStore } from '../lib/knowledgeTypes'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let container: HTMLDivElement
let store: KnowledgeStore

const saveStore = vi.fn(
  async (update: KnowledgeStore | ((current: KnowledgeStore) => KnowledgeStore)) => {
    store = typeof update === 'function' ? update(store) : update
    renderWorkspace()
  },
)

function renderWorkspace() {
  vi.mocked(useKnowledgeWorkspace).mockReturnValue({
    store,
    storePath: '/standalone/research-lab.knowledge',
    loading: false,
    saving: false,
    error: null,
    saveFailed: false,
    externalNotice: null,
    saveStore,
  } as never)
  root.render(
    <KnowledgeWorkspace
      boot={{
        standalone: true,
        prefs: { workingDirectory: '/standalone', theme: 'light' },
        appSettings: {},
      }}
      resourcePath={null}
      onResourceHandled={() => undefined}
    />,
  )
}

function byTestId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.querySelector<T>(`[data-testid="${id}"]`)
  if (!el) throw new Error(`Missing data-testid="${id}"`)
  return el
}

async function setInputValue(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
  await act(async () => {
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

beforeEach(() => {
  store = createStandaloneDemoStore()
  container = document.createElement('div')
  const portal = document.createElement('div')
  portal.id = 'platform-menu-portal'
  document.body.append(container, portal)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  document.body.innerHTML = ''
  vi.clearAllMocks()
})

describe('Phase 11 First Cut UI integration', () => {
  it('switches Bases views (List/Table/Cards/Kanban) and updates frontmatter status in Kanban', async () => {
    await act(async () => renderWorkspace())

    await act(async () => {
      byTestId('pk-nav-bases').click()
    })
    expect(byTestId('pk-bases-panel')).toBeTruthy()
    expect(byTestId('bases-view-table')).toBeTruthy()

    await act(async () => {
      byTestId('bases-mode-list').click()
    })
    expect(byTestId('bases-view-list')).toBeTruthy()

    await act(async () => {
      byTestId('bases-mode-cards').click()
    })
    expect(byTestId('bases-view-cards')).toBeTruthy()

    await act(async () => {
      byTestId('bases-mode-kanban').click()
    })
    expect(byTestId('bases-view-kanban')).toBeTruthy()

    const roadmapSelect = byTestId<HTMLSelectElement>(
      'bases-kanban-status-page-demo-q4-sequencing-roadmap',
    )
    expect(roadmapSelect.value).toBe('draft')
    await setInputValue(roadmapSelect, 'verified')

    const updated = store.pages.find(p => p.id === 'page-demo-q4-sequencing-roadmap')
    expect(updated?.status).toBe('verified')
  })

  it('renders live Backlinks & Wiki Gardener drawer with working 1-click fixes', async () => {
    await act(async () => renderWorkspace())

    // Active page is Lab Onboarding Protocol, which has incoming backlinks
    expect(byTestId('pk-backlinks-panel')).toBeTruthy()
    expect(Number(byTestId('pk-backlinks-count').textContent)).toBeGreaterThanOrEqual(2)

    // Open Wiki Gardener drawer
    await act(async () => {
      byTestId('pk-nav-gardener').click()
    })
    expect(byTestId('pk-gardener-drawer')).toBeTruthy()
    expect(byTestId('gardener-group-unlinked')).toBeTruthy()
    expect(byTestId('gardener-group-broken')).toBeTruthy()
    expect(byTestId('gardener-group-orphans')).toBeTruthy()

    // 1-click Link mention
    await act(async () => {
      byTestId('gardener-fix-link-mention').click()
    })
    const linkedBody =
      store.pages.find(p => p.id === 'page-demo-lab-onboarding')?.body ?? ''
    const roadmapBody =
      store.pages.find(p => p.id === 'page-demo-q4-sequencing-roadmap')?.body ?? ''
    expect(
      linkedBody.includes('[[Spectroscopy Calibration SOP]]') ||
        roadmapBody.includes('[[Reproducibility Checklist]]'),
    ).toBe(true)

    // 1-click Remove broken link
    await act(async () => {
      byTestId('gardener-fix-remove-link').click()
    })
    expect(
      store.pages.find(p => p.id === 'page-demo-lab-onboarding')?.body,
    ).not.toContain('[[Cryo-EM Sample Prep]]')

    // 1-click Insert link in Hub for orphan
    await act(async () => {
      byTestId('gardener-fix-link-hub').click()
    })
    expect(store.pages.find(p => p.title === '_index')?.body).toContain(
      '[[Field Notes — Cold Storage Audit]]',
    )
  })

  it('previews and imports Obsidian/Notion Markdown with YAML frontmatter and UUID cleanup', async () => {
    await act(async () => renderWorkspace())

    await act(async () => {
      byTestId('pk-nav-import').click()
    })
    expect(byTestId('pk-import-modal')).toBeTruthy()

    await act(async () => {
      byTestId('import-tab-paste').click()
    })
    await setInputValue(
      byTestId<HTMLInputElement>('import-paste-filename'),
      'Cryo Assay a1b2c3d4e5f67890abcdef1234567890.md',
    )
    await setInputValue(
      byTestId<HTMLTextAreaElement>('import-paste-input'),
      '---\nstatus: review\nowner: Dr. Patel\ntags: [cryo, sop]\n---\n\nSee [[Lab Onboarding Protocol]] #imaging',
    )
    await act(async () => {
      byTestId('import-paste-preview-btn').click()
    })

    const previewList = byTestId('import-preview-list')
    expect(previewList.textContent).toContain('Cryo Assay')
    expect(previewList.textContent).toContain('Notion UUID cleaned')

    await act(async () => {
      byTestId('import-confirm-btn').click()
    })

    const imported = store.pages.find(p => p.title === 'Cryo Assay')
    expect(imported).toBeDefined()
    expect(imported?.status).toBe('review')
    expect(imported?.properties?.owner).toBe('Dr. Patel')
    expect(imported?.tags).toEqual(['cryo', 'sop', 'imaging'])
    expect(imported?.body).toContain('[[Lab Onboarding Protocol]]')
  })
})
