/**
 * Standalone browser seed store for PureKnowledge.
 *
 * When PureKnowledge runs directly in a browser (outside the PureDesktop iframe),
 * this seeds a realistic PureScience Research Wiki with rich frontmatter
 * (`status`, `tags`, `kind`, `owner`, `priority`, `verifiedAt`), bidirectional
 * `[[wikilinks]]`, an intentional broken wikilink, intentional unlinked mentions,
 * and an intentional orphan page so Bases Views and Wiki Gardener are immediately
 * rich and verifiable out of the box.
 */
import type { KnowledgeStore } from './knowledgeTypes'

export const STANDALONE_STORAGE_KEY = 'pureknowledge.standalone.store.v1'

// Crisp local raster PNG scientific plots (0 external network calls, sanitizer-safe data:image/png)
const DEMO_FIG_SPECTRUM =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANwAAAB4CAYAAACZ15x5AAAEgklEQVR42u3cMY7bMBBG4b1ArpDTpd4q1ZY5XQ6SIkVOkARI4AUEGIa1lswZSuR8xSsMOFnJnmf+HIp8+f3n7z8AfXjxIQCEAwgHgHAA4QAQDiAcQDgAhAMIB4BwAOEAwgEYWrgvr28+YIBwwKTC/fj5C5gSIxwgUvqAAcIBhAMIRziAcADhCAcQDiAcQDjCAYQ7PZ/evr6joEC4Dnz/9vkd0oFwnUa3CxfpFBUIlzy6iZYgXMfRbYmUtwIChEsa3ZbXRjgQLnGEM6KBcAd1KY1yIFzH0W15TTgQLkG4tSYJ4UC4JOHuRUqFhUOEm/3kpotca68vQjrdyqldRriE0e3RewDCBQm3FikJB8IlN0zM30C4zk+bAITrvPBtHgfCdWiY3L4mHAiX0DDZ+t4KewJJRbhU4aovfF9vT1qeIyUe4bptz6ko2+2ud40kwh3WpZz51/7eaCZeEi41Tj6KlLMW3rVU15HScROE69YwqbRz4KPFf3M5wqU2TKoVzVaZSEe4rgvf1Z4ltTeQcLqUyaPbWqQ0yhHusGcpZyq4Z+6FcIQLLZpHkXKWglsbrT6KlIQjXFrDZPaC2/oZmMsRLnUNrlJ38oh/SzhzuHJdyi2R+tGD3KQjnC5l8AhvLnegcBVOb7o9uWuNkU/xWkaniP/HqV1GuOb5x5ZIOfKv+9b7r7ZEQrgTxKkZC+3R/G1rpCQc4cILTmfSCEc4XcpUQfZEyurSEa5jl3LEQtsyf9sTKQlHuNCCm6nQsq6XcIQLiVSzNU62Xu/eSFlZOsIFd+gqzt/2RkrCES51e47uJOEIp0sZJsQzkbKqdITr/CzlKEW2Z/72TKQkHOFC5jAzFFmva6y4g4BwgV26Wdbi9l7js5Gy4ihHuOBF31mPUciIlIQjXJcu5ZmL7IhrqyQd4QK7dDM0Tp65tpZISTjCNS36jlxgz8rWEikJR7imtrjFbrGScBa+U4u+NVISjnBpC99nLbAW2VojZaU1OcIFNExm+EU/w/UQrlG4kU+p2nty13J614ineLWeynUdKc9wOphTu4o0TEadv7WMLFGRssooR7iAx5pGj3FnKnLCES6tSznLvCmiS1lFOsIFNkxGW/CNGN2iIyXhCgkX8aSFxWbbdgjXaeF3pFEusqijI+XM0hEusGEy0s6BSNmiIyXhCggX9aTFCNFulGKeUTrCBa1FtTxL2bOoMoo4I1LOKh3hGr7UqIXvXkW1/J3Iv5UVKQk3uXA9d3wfMcplyCZaEu6wtajW7TmZRZUtW2aknE260sK1fonRz1JmFFUP2TIj5b37GFm8ssJFfXkZ85WogpqhQGeTrqRw0V9a5I7v1mu7LcoehdkjUn50fyPJV0a4jC8pa3vOnqJae29P2XpEyrPd92mFe/TBHEVWwfUqqJ73OErEHKFuSgo3yiFCo0jWM1IeLR/hDizE3ju+zziKHRUpjxLQHO5kBQcQrlOkqirgGSIl4V7fUJCLdFXu9VTCASAcQDiAcAAIBxAOAOEAwgGEA0A4gHAACAcQDgDhAMIB8/MfRZ4b3Of9kXMAAAAASUVORK5CYII='

const DEMO_FIG_THROUGHPUT =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANwAAAB4CAYAAACZ15x5AAACD0lEQVR42u3csRGDMAxAUS+QDVNSp0rFCNSMmCIFE5DcwRIYW/Irfu/j9E5UKvvvf0i6p+IjSMBJwEkCTgJOEnAScBJwkoCTgJMEnAScBJyk0OCm1+wDS8BJScF9vpuUMhtO8kvpA+uaHvO7SsBJwAEn4IATcMABJ+CAE3DAScABJ+CAE3DAASfggFO2QQcOOOCAA07AASfggANOwAEn4IADDjjggBNwwAEHHHDACbjs4Fx3il+tQY/6Dle7ZMPZcMABBxxwAg44AQcccAIOOAEHHHDAAQdc7J7LWiXggBNwwAEHHHDAAQcccMABBxxwwAEHnIADDjjggAMOOOCAAw444IADDjjgwAEOOOCAAw44AQecq12tqgXO1S5Xu2TD2XCjgutl0IEDDjjggAMOOOCAAw444IADDjjggAMOOOCAAw444IADDjjggAMOOOCAAw444IADDjjggAMOOOCAAy4+OIMOHHDAAQcccMABBxxwwAEHHHDAAWfQgQOu7dWuXq5UeYerXUNc7bJZbDgbDjjggAMOOOCAAw444IADDjjgDDpwwAHnHcABBxxwwAEHHHDAAQcccAYdOOCA8w7ggDPowAEHHHDAAQcccMABBxxwwHkHcMAZdOCAA847gAMOOOCAAw444DoCJ2WuK3CSgJOAk4CTBJwEnCTgJOAk4CQBJwEnCTgJOEnAScBJ+TsBq0qDEik84UcAAAAASUVORK5CYII='

const DEMO_FIG_FREEZER =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANwAAAB4CAYAAACZ15x5AAACAklEQVR42u3cTWoCQRCAUc/iGeYC3sW1B3DtyVx4EhcuPIEKyggN4s8I4hTdNW/xIEpIQpuPKhPo2el8uQIxZg4BBAeCAwQHggMEB4IDwQGCA8EBggPBgeCApoNbrtYOGAQHSYPbH46QkgkHVkoHDIIDwYHgBAeCA8EJDgQHggPBCQ4EB4ITHAgOBAcIDgQHghMcCA4EJzgQHAiOUNtF5xwyB+d2p3r0sRXOw61dBEy3wnlYKQmI7fljBEfAezfBCY6A6Tb0HIJjxL9MCk5wCE5wggPB8Yd/dJtygkNwghOc4BAcCE5wIDjrpLVScAhOcIITHIIDwQkOBGed7Eb9fASH4ATngAWH4CBncG53wq1dJpx10lqZd6XcbeZ35XmP63xcgnMew4+9h8OEM+EEB4Iz3Uw5wSE4wQlOcAgOBCc4EJx10lopOAQnOMEJTnCCA8EJLu90M+UEh+AEJzjBITixiU5wCA7BCU5wgqOuKEQnOAQnuE/Bud1pXH0QLX99t3aZcKabKWel5DWCyOBEJzjBCU5wgssZgOgEJ7YJfW/BCS78F/3RlH8OwX0J7t0Lxe9qi9/5C86LLTrB0W5k4msoOEBwIDgQnOBAcCA4wYHgQHAgOMGB4EBwggPBwVSDg8yqCg4QHAgOBAcIDgQHCA4EB4IDBAeCAwQHggMEB4KD/G5fs5PkYnCYqwAAAABJRU5ErkJggg=='

export function createStandaloneDemoStore(): KnowledgeStore {
  const spaceId = 'space-demo-research-wiki'
  const rootId = 'page-demo-root-index'
  const onboardingId = 'page-demo-lab-onboarding'
  const calibrationId = 'page-demo-spectroscopy-sop'
  const reproducibilityId = 'page-demo-reproducibility-checklist'
  const roadmapId = 'page-demo-q4-sequencing-roadmap'
  const archiveId = 'page-demo-grant-archive'
  const orphanId = 'page-demo-cold-storage-audit'

  return {
    schemaVersion: 1,
    spaces: [
      {
        id: spaceId,
        name: 'Research Lab Wiki',
        description: 'Protocols, instrumentation SOPs, and active study notes.',
        rootPageId: rootId,
        createdAt: '2026-10-01T09:00:00.000Z',
        updatedAt: '2026-12-01T16:30:00.000Z',
      },
    ],
    pages: [
      {
        id: rootId,
        spaceId,
        parentId: null,
        kind: 'wiki',
        slug: 'index',
        title: '_index',
        aliases: ['Start here', 'Lab Hub'],
        status: 'verified',
        properties: {
          owner: 'Dr. Elena Vance',
          priority: 'high',
          verifiedAt: '2026-12-01',
          team: 'Core Wet Lab',
        },
        tags: ['start', 'hub'],
        links: [],
        createdAt: '2026-10-01T09:00:00.000Z',
        updatedAt: '2026-12-01T16:30:00.000Z',
        body: [
          'Welcome to the **Research Lab Wiki**. Every page is stored as portable Markdown with structured frontmatter.',
          '',
          '## Core Protocols',
          '- [[Lab Onboarding Protocol]] — safety sign-offs, badge access, and starter reading',
          '- [[Spectroscopy Calibration SOP]] — daily baseline checks before imaging runs',
          '- [[Reproducibility Checklist]] — required metadata before manuscript submission',
          '',
          '## Planning & Records',
          '- [[Q4 Sequencing Roadmap]] — upcoming throughput milestones and reagent orders',
          '- [[Grant Data Archive 2025]] — frozen submission tables and DOI references',
        ].join('\n'),
      },
      {
        id: onboardingId,
        spaceId,
        parentId: rootId,
        kind: 'wiki',
        slug: 'lab-onboarding-protocol',
        title: 'Lab Onboarding Protocol',
        aliases: ['Onboarding Guide'],
        status: 'verified',
        properties: {
          owner: 'Dr. Elena Vance',
          priority: 'high',
          verifiedAt: '2026-11-28',
          team: 'Core Wet Lab',
        },
        tags: ['sop', 'onboarding'],
        links: [],
        createdAt: '2026-10-05T10:15:00.000Z',
        updatedAt: '2026-11-28T14:20:00.000Z',
        body: [
          'New researchers complete this checklist during their first week in the lab.',
          '',
          '## Week 1 Training',
          '1. Review biosafety level-2 signage and complete the [[Reproducibility Checklist]] walkthrough.',
          '2. Shadow a senior analyst through the Spectroscopy Calibration SOP before booking independent instrument time.',
          '3. Prepare grid trays following [[Cryo-EM Sample Prep]] guidelines before requesting microscope access.',
          '',
          '## Sign-Off',
          'Once all three items are logged, ask your bench lead to update your instrument permissions.',
        ].join('\n'),
      },
      {
        id: calibrationId,
        spaceId,
        parentId: rootId,
        kind: 'wiki',
        slug: 'spectroscopy-calibration-sop',
        title: 'Spectroscopy Calibration SOP',
        aliases: ['Calibration SOP'],
        status: 'review',
        properties: {
          owner: 'Marcus Chen',
          priority: 'high',
          verifiedAt: '2026-11-10',
          team: 'Instrumentation',
        },
        tags: ['sop', 'instruments'],
        links: [
          {
            id: 'link-demo-calibration-pdf',
            type: 'file',
            title: 'Spectrometer Calibration Standard 2026 (p. 3)',
            path: 'attachments/spectrometer-calibration-standard-2026.pdf#page=3',
          },
        ],
        createdAt: '2026-10-12T08:45:00.000Z',
        updatedAt: '2026-11-29T11:05:00.000Z',
        body: [
          'Run a two-point wavelength verification prior to every morning batch.',
          '',
          '## Calibration Sequence',
          '- Allow the deuterium lamp 20 minutes to thermally stabilize.',
          '- Log baseline drift and attach raw CSV output per the [[Reproducibility Checklist]].',
          '- First-time operators must complete [[Lab Onboarding Protocol]] before running unattended queues.',
          '',
          `![Figure 1: Deuterium lamp spectral calibration curve at 486.1 nm and 656.3 nm reference peaks](${DEMO_FIG_SPECTRUM})`,
          '',
          '## Acceptance Threshold',
          'Peak drift must remain within `±0.2 nm` across three consecutive control standards.',
        ].join('\n'),
      },
      {
        id: reproducibilityId,
        spaceId,
        parentId: rootId,
        kind: 'wiki',
        slug: 'reproducibility-checklist',
        title: 'Reproducibility Checklist',
        aliases: ['Repro Checklist'],
        status: 'verified',
        properties: {
          owner: 'Priya Nair',
          priority: 'medium',
          verifiedAt: '2026-11-22',
          team: 'Data Integrity',
        },
        tags: ['quality', 'sop'],
        links: [],
        createdAt: '2026-10-18T13:00:00.000Z',
        updatedAt: '2026-11-22T09:40:00.000Z',
        body: [
          'Every published figure and deposited dataset must pass these local verification checks.',
          '',
          '## Required Artifacts',
          '- Instrument calibration logs generated by [[Spectroscopy Calibration SOP]].',
          '- Exact reagent lot numbers and pinned container digest.',
          '- Raw uncropped gels and original acquisition timestamps.',
        ].join('\n'),
      },
      {
        id: roadmapId,
        spaceId,
        parentId: rootId,
        kind: 'wiki',
        slug: 'q4-sequencing-roadmap',
        title: 'Q4 Sequencing Roadmap',
        aliases: ['Sequencing Roadmap'],
        status: 'draft',
        properties: {
          owner: 'Marcus Chen',
          priority: 'high',
          team: 'Genomics',
        },
        tags: ['roadmap', 'genomics'],
        links: [
          {
            id: 'link-demo-flowcell-pdf',
            type: 'file',
            title: 'Flow-Cell Multiplexing Spec Sheet (p. 2)',
            path: 'attachments/flowcell-multiplexing-spec.pdf#page=2',
          },
        ],
        createdAt: '2026-11-15T15:10:00.000Z',
        updatedAt: '2026-12-01T10:12:00.000Z',
        body: [
          'Draft targets for high-throughput library prep and flow-cell scheduling in Q4.',
          '',
          '## Milestones',
          '- Onboard two visiting fellows via [[Lab Onboarding Protocol]].',
          '- Validate automated QC exports against the Reproducibility Checklist before freezing pipeline v2.4.',
          '- Expand overnight batch runs from 24 to 48 multiplexed samples.',
          '',
          `![Figure 2: Q4 multiplexed sequencing throughput ramp from 24 to 48 overnight samples](${DEMO_FIG_THROUGHPUT})`,
        ].join('\n'),
      },
      {
        id: archiveId,
        spaceId,
        parentId: rootId,
        kind: 'note',
        slug: 'grant-data-archive-2025',
        title: 'Grant Data Archive 2025',
        aliases: [],
        status: 'archived',
        properties: {
          owner: 'Dr. Elena Vance',
          priority: 'low',
          verifiedAt: '2025-12-18',
          team: 'Data Integrity',
        },
        tags: ['archive', 'grants'],
        links: [],
        createdAt: '2025-12-10T11:00:00.000Z',
        updatedAt: '2025-12-18T17:45:00.000Z',
        body: [
          'Frozen metadata snapshot for the 2025 renewal package.',
          '',
          'All checksums were audited against [[Reproducibility Checklist]] prior to repository deposition.',
        ].join('\n'),
      },
      {
        id: orphanId,
        spaceId,
        parentId: rootId,
        kind: 'wiki',
        slug: 'field-notes-cold-storage-audit',
        title: 'Field Notes — Cold Storage Audit',
        aliases: ['Cold Storage Audit'],
        status: 'draft',
        properties: {
          owner: 'Priya Nair',
          priority: 'medium',
          team: 'Facilities',
        },
        tags: ['audit', 'facilities'],
        links: [],
        createdAt: '2026-11-26T16:00:00.000Z',
        updatedAt: '2026-11-30T08:50:00.000Z',
        body: [
          'Freezer -80C Rack B2 alarm sensor showed a 3-minute door-open spike on Tuesday.',
          '',
          `![Figure 3: Freezer -80C Rack B2 thermal excursion trace with alarm threshold](${DEMO_FIG_FREEZER})`,
          '',
          '## Follow-Up',
          '- Replace gasket seal on Shelf 3.',
          '- Verify backup CO2 cylinder pressure gauge during Friday rounds.',
        ].join('\n'),
      },
    ],
    activity: [
      {
        id: 'activity-demo-1',
        pageId: onboardingId,
        at: '2026-12-01T16:30:00.000Z',
        actorType: 'human',
        actorName: 'Dr. Elena Vance',
        type: 'page.updated',
        text: 'Updated Lab Onboarding Protocol',
      },
      {
        id: 'activity-demo-2',
        pageId: calibrationId,
        at: '2026-11-29T11:05:00.000Z',
        actorType: 'human',
        actorName: 'Marcus Chen',
        type: 'page.updated',
        text: 'Updated Spectroscopy Calibration SOP',
      },
    ],
    agentChanges: [],
    activeSpaceId: spaceId,
    activePageId: onboardingId,
  }
}

export function readPersistedStandaloneStore(): KnowledgeStore | null {
  try {
    const raw = window.localStorage.getItem(STANDALONE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as KnowledgeStore
    if (
      parsed &&
      parsed.schemaVersion === 1 &&
      Array.isArray(parsed.pages) &&
      parsed.pages.length > 0
    ) {
      return parsed
    }
  } catch {
    return null
  }
  return null
}

export function loadStandaloneStore(): KnowledgeStore {
  return readPersistedStandaloneStore() ?? createStandaloneDemoStore()
}

export function saveStandaloneStore(store: KnowledgeStore): void {
  window.localStorage.setItem(STANDALONE_STORAGE_KEY, JSON.stringify(store))
}
