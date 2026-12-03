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
        links: [],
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
        links: [],
        createdAt: '2026-11-15T15:10:00.000Z',
        updatedAt: '2026-12-01T10:12:00.000Z',
        body: [
          'Draft targets for high-throughput library prep and flow-cell scheduling in Q4.',
          '',
          '## Milestones',
          '- Onboard two visiting fellows via [[Lab Onboarding Protocol]].',
          '- Validate automated QC exports against the Reproducibility Checklist before freezing pipeline v2.4.',
          '- Expand overnight batch runs from 24 to 48 multiplexed samples.',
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
