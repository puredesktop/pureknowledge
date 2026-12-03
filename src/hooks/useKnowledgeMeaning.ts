import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { embedTexts, getEmbeddingStatus, setupEmbeddings, type EmbeddingStatus } from '@purescience/platform-ui/bridge/embeddings'
import { readTextFile, writeTextFile } from '../bridge/platformBridge'
import { KNOWLEDGE_SEARCH_INDEX_FILE } from '../lib/organisationKnowledge.mjs'
import {
  MEANING_MIN_QUERY,
  parseKnowledgeSearchIndex,
  planKnowledgeSearchUpdate,
  serializeKnowledgeSearchIndex,
  updateKnowledgeSearchIndex,
  type KnowledgeMeaning,
  type KnowledgeMeaningReadiness,
  type KnowledgeSearchIndex,
} from '../lib/knowledgeMeaning'
import type { KnowledgeStore } from '../lib/knowledgeTypes'

const DOWNLOAD_POLL_MS = 1_000
const STATUS_POLL_MS = 30_000
const UPDATE_DELAY_MS = 1_500
const SAVE_EVERY_MS = 5_000
const CACHED_QUESTIONS = 50
/** How often a held copy looks at the saved index, which the app's normal tab keeps current. */
const HELD_INDEX_LOOK_MS = 60_000

export interface UseKnowledgeMeaningResult extends KnowledgeMeaning {
  state: KnowledgeMeaningReadiness
  /** Asks the person, in the shell's own dialog, to download the model. */
  setUp: () => Promise<void>
  /** After a failure, read the pages again. */
  retry: () => void
}

function readinessFrom(status: EmbeddingStatus): KnowledgeMeaningReadiness {
  const sizes = { totalBytes: status.model?.totalBytes, receivedBytes: status.model?.receivedBytes }
  switch (status.state) {
    case 'ready':
      return { state: 'indexing', ...sizes }
    case 'downloading':
      return { state: 'downloading', ...sizes }
    case 'unsupported':
      return { state: 'unsupported', error: status.error }
    case 'failed':
      return { state: 'failed', error: status.error, ...sizes }
    default:
      return { state: 'absent', ...sizes }
  }
}

/**
 * Keeps this library's search index current and answers questions against it. Nothing runs until the model is on the
 * computer and the person agreed to it; until then search stays by words, and `state` lets the app say so.
 *
 * A held copy (one shown inside a page, beside any normal tab) reads the saved index and never embeds a page or writes
 * the file: two copies reading the same pages would do the work twice and overwrite each other's index. It still asks the
 * model about a question, since a search is not background work. Pages the index does not cover yet are matched by words.
 */
export function useKnowledgeMeaning(store: KnowledgeStore | null, storePath: string, options: { heldCopy?: boolean; disabled?: boolean } = {}): UseKnowledgeMeaningResult {
  const heldCopy = options.heldCopy === true
  const disabled = options.disabled === true
  const [status, setStatus] = useState<EmbeddingStatus | null>(null)
  const [progress, setProgress] = useState<{ indexed: number; total: number; settled: boolean } | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const indexRef = useRef<{ path: string; index: KnowledgeSearchIndex } | null>(null)
  const questions = useRef(new Map<string, Promise<number[] | null>>())
  const pagesRef = useRef(store?.pages ?? [])
  pagesRef.current = store?.pages ?? []

  const checkStatus = useCallback(async () => {
    if (disabled) return null
    const next = await getEmbeddingStatus()
    setStatus(next)
    return next
  }, [disabled])
  const downloading = status?.state === 'downloading'
  useEffect(() => {
    if (disabled) return
    void checkStatus()
    const timer = setInterval(() => void checkStatus(), downloading ? DOWNLOAD_POLL_MS : STATUS_POLL_MS)
    const onFocus = () => void checkStatus()
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [checkStatus, disabled, downloading])

  const modelId = status?.available ? status.model?.id : undefined
  const dimensions = status?.model?.dimensions
  const filePath = `${storePath.replace(/\/+$/, '')}/${KNOWLEDGE_SEARCH_INDEX_FILE}`

  // What to index now. A removed model loses nothing: the saved index works again when it returns.
  const target = useRef<{ filePath: string; modelId: string; dimensions: number } | null>(null)
  target.current = modelId && dimensions ? { filePath, modelId, dimensions } : null
  const running = useRef(false)
  const again = useRef(false)
  const savedText = useRef<string | null>(null)
  const refresh = useCallback(async () => {
    if (running.current) {
      again.current = true
      return
    }
    running.current = true
    try {
      do {
        again.current = false
        const goal = target.current
        if (!goal) return
        if (heldCopy) {
          const raw = await readTextFile(goal.filePath).catch(() => null)
          if (raw !== savedText.current || indexRef.current?.path !== goal.filePath || indexRef.current.index.modelId !== goal.modelId) {
            savedText.current = raw
            indexRef.current = { path: goal.filePath, index: parseKnowledgeSearchIndex(raw, goal.modelId, goal.dimensions) }
          }
          const plan = planKnowledgeSearchUpdate(indexRef.current.index, pagesRef.current)
          setProgress({ indexed: plan.totalPassages - plan.missingPassages, total: plan.totalPassages, settled: true })
          setFailure(null)
          continue
        }
        if (indexRef.current?.path !== goal.filePath || indexRef.current.index.modelId !== goal.modelId) {
          const raw = await readTextFile(goal.filePath).catch(() => null)
          indexRef.current = { path: goal.filePath, index: parseKnowledgeSearchIndex(raw, goal.modelId, goal.dimensions) }
        }
        const latest = pagesRef.current
        const plan = planKnowledgeSearchUpdate(indexRef.current.index, latest)
        const indexed = plan.totalPassages - plan.missingPassages
        if (!plan.work.length && !plan.removed.length) {
          setProgress({ indexed, total: plan.totalPassages, settled: true })
          setFailure(null)
          continue
        }
        setProgress({ indexed, total: plan.totalPassages, settled: false })
        let savedAt = Date.now()
        const result = await updateKnowledgeSearchIndex(
          indexRef.current.index,
          latest,
          async texts => (await embedTexts({ texts, purpose: 'passage' })).vectors,
          {
            shouldStop: () => target.current?.filePath !== goal.filePath || target.current.modelId !== goal.modelId,
            onProgress: async (index, done) => {
              indexRef.current = { path: goal.filePath, index }
              setProgress({ indexed: indexed + done.embedded, total: plan.totalPassages, settled: false })
              if (Date.now() - savedAt > SAVE_EVERY_MS) {
                savedAt = Date.now()
                await writeTextFile(goal.filePath, serializeKnowledgeSearchIndex(index))
              }
            },
          },
        )
        indexRef.current = { path: goal.filePath, index: result.index }
        await writeTextFile(goal.filePath, serializeKnowledgeSearchIndex(result.index))
        if (
          result.stopped ||
          target.current?.filePath !== goal.filePath ||
          target.current?.modelId !== goal.modelId
        ) {
          again.current = true
          continue
        }
        if (pagesRef.current !== latest || again.current) {
          again.current = true
          continue
        }
        setProgress({ indexed: plan.totalPassages, total: plan.totalPassages, settled: true })
        setFailure(null)
      } while (again.current)
    } catch (cause) {
      // Finished pages stay in the index; the rest are matched by words, and the app says search stopped.
      console.error('[pureknowledge] search index update failed:', cause instanceof Error ? cause.message.slice(0, 300) : '')
      setFailure(cause instanceof Error ? cause.message : String(cause))
    } finally {
      running.current = false
    }
  }, [heldCopy])
  useEffect(() => {
    setProgress(null)
    setFailure(null)
  }, [filePath])
  const pages = store?.pages
  useEffect(() => {
    if (!modelId || !dimensions || !pages) return
    const timer = setTimeout(() => void refresh(), indexRef.current?.path === filePath ? UPDATE_DELAY_MS : 0)
    return () => clearTimeout(timer)
  }, [attempt, dimensions, filePath, modelId, pages, refresh])
  useEffect(() => () => { target.current = null }, [])
  useEffect(() => {
    if (!heldCopy || !modelId || !dimensions) return
    const timer = setInterval(() => void refresh(), HELD_INDEX_LOOK_MS)
    return () => clearInterval(timer)
  }, [dimensions, heldCopy, modelId, refresh])

  const state = useMemo<KnowledgeMeaningReadiness>(() => {
    if (!status) return { state: 'checking' }
    const base = readinessFrom(status)
    if (base.state !== 'indexing') return base
    if (failure) return { ...base, state: 'failed', error: 'It could not read every page.', indexed: progress?.indexed, total: progress?.total }
    if (!progress) return { ...base, indexed: 0, total: 0 }
    return { ...base, state: progress.settled ? 'ready' : 'indexing', indexed: progress.indexed, total: progress.total }
  }, [failure, progress, status])
  const stateRef = useRef(state)
  stateRef.current = state

  const vector = useCallback(async (query: string): Promise<number[] | null> => {
    const text = query.trim()
    if (text.length < MEANING_MIN_QUERY || !modelId) return null
    const known = questions.current.get(text)
    if (known) return known
    const asked = embedTexts({ texts: [text], purpose: 'query' }).then(result => result.vectors[0] ?? null).catch(() => {
      questions.current.delete(text)
      return null
    })
    questions.current.set(text, asked)
    if (questions.current.size > CACHED_QUESTIONS) questions.current.delete(questions.current.keys().next().value as string)
    return asked
  }, [modelId])

  const setUp = useCallback(async () => {
    setStatus(await setupEmbeddings())
  }, [])
  const retry = useCallback(() => {
    setFailure(null)
    setAttempt(value => value + 1)
  }, [])
  return {
    state,
    setUp,
    retry,
    vector,
    readiness: useCallback(() => stateRef.current, []),
    index: useCallback(() => (indexRef.current?.path === filePath ? indexRef.current.index : null), [filePath]),
  }
}
