import { describe, expect, it } from 'vitest'
import {
  countMultimodalAssets,
  extractPageMultimodalAssets,
  searchKnowledgeMultimodal,
} from './knowledgeMultimodal'
import { createStandaloneDemoStore } from './standaloneDemo'

describe('knowledgeMultimodal — PureKnowledge multimodal extraction & unified search', () => {
  it('extracts embedded Markdown figures and attached PDF pages while blocking unsafe image URLs', () => {
    const store = createStandaloneDemoStore()
    const stats = countMultimodalAssets(store.pages)
    expect(stats.figures).toBe(3)
    expect(stats.pdfPages).toBe(2)
    expect(stats.total).toBe(5)

    const sopPage = store.pages.find(p => p.id === 'page-demo-spectroscopy-sop')!
    const assets = extractPageMultimodalAssets(sopPage)
    const fig = assets.find(a => a.modality === 'figure')
    const pdf = assets.find(a => a.modality === 'pdf_page')
    expect(fig?.figureLabel).toBe('Figure 1')
    expect(fig?.previewSrc).toMatch(/^data:image\/png;base64,/)
    expect(pdf?.pageNumber).toBe(3)
    expect(pdf?.assetRef).toContain('spectrometer-calibration-standard-2026.pdf#page=3')

    // Unsafe javascript: or data:image/svg+xml image URLs must never become previewSrc
    const unsafePage = {
      ...sopPage,
      id: 'unsafe-page',
      links: [],
      body: '![Bad figure](javascript:alert(1))\n![Svg figure](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)\n```\n![Inside code fence](data:image/png;base64,AAAA)\n```',
    }
    const unsafeAssets = extractPageMultimodalAssets(unsafePage)
    expect(unsafeAssets).toHaveLength(2)
    expect(unsafeAssets.every(a => a.previewSrc === undefined)).toBe(true)
  })

  it('retrieves both markdown pages and visual figure/PDF citations in unified All mode and filters cleanly by Notes vs Figures & Pages', () => {
    const store = createStandaloneDemoStore()

    const allHits = searchKnowledgeMultimodal(store, 'deuterium lamp calibration curve', {
      spaceId: store.activeSpaceId,
      modalityFilter: 'all',
    })
    expect(allHits.some(h => h.modality === 'figure')).toBe(true)
    expect(allHits.some(h => h.modality === 'text')).toBe(true)

    const notesOnly = searchKnowledgeMultimodal(store, 'deuterium lamp calibration curve', {
      spaceId: store.activeSpaceId,
      modalityFilter: 'notes',
    })
    expect(notesOnly.length).toBeGreaterThan(0)
    expect(notesOnly.every(h => h.modality === 'text')).toBe(true)

    const visualOnly = searchKnowledgeMultimodal(store, 'deuterium lamp calibration curve', {
      spaceId: store.activeSpaceId,
      modalityFilter: 'visual',
    })
    expect(visualOnly.length).toBeGreaterThan(0)
    expect(visualOnly.every(h => h.modality === 'figure' || h.modality === 'pdf_page')).toBe(true)
    expect(visualOnly[0]?.page.id).toBe('page-demo-spectroscopy-sop')
    expect(visualOnly[0]?.figureLabel).toBe('Figure 1')

    // Querying PDF spec hits attached PDF page
    const pdfHits = searchKnowledgeMultimodal(store, 'flow-cell multiplexing spec pdf', {
      spaceId: store.activeSpaceId,
      modalityFilter: 'visual',
    })
    expect(pdfHits.some(h => h.modality === 'pdf_page' && h.pageNumber === 2)).toBe(true)

    // Empty query in visual mode lists all figures & PDF pages in the space
    const browseVisual = searchKnowledgeMultimodal(store, '', {
      spaceId: store.activeSpaceId,
      modalityFilter: 'visual',
    })
    expect(browseVisual).toHaveLength(5)
  })

  it('prevents unrelated hash collisions, deduplicates distinct PDF pages, retains single-digit numbers, and ignores inline code examples', () => {
    const store = createStandaloneDemoStore()

    // Unrelated queries must not return false visual hits via hash parity collisions
    expect(
      searchKnowledgeMultimodal(store, 'cryptocurrency', {
        spaceId: store.activeSpaceId,
        modalityFilter: 'visual',
      }),
    ).toHaveLength(0)

    // Single-digit figure/page numbers remain searchable
    const page3Hits = searchKnowledgeMultimodal(store, '3', {
      spaceId: store.activeSpaceId,
      modalityFilter: 'visual',
    })
    expect(page3Hits.some(h => h.pageNumber === 3 || h.figureLabel === 'Figure 3')).toBe(true)

    // Distinct PDF pages on the same target file are kept separate, and inline code/indented code examples are ignored
    const basePage = store.pages[0]!
    const multiPdfPage = {
      ...basePage,
      id: 'multi-pdf',
      links: [],
      body: [
        'See [manual page 2](docs/manual.pdf) and [manual page 8](docs/manual.pdf).',
        'Do not index inline code `![fake](assets/fake.png)` or escaped \\![esc](assets/esc.png).',
        '    ![indented](assets/indented.png)',
      ].join('\n'),
    }
    const assets = extractPageMultimodalAssets(multiPdfPage)
    expect(assets.filter(a => a.modality === 'pdf_page').map(a => a.pageNumber)).toEqual([2, 8])
    expect(assets.filter(a => a.modality === 'figure')).toHaveLength(0)
  })
})
