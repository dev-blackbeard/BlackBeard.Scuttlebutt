// Loading, saving, undo and redo for one open project. The pure parts are in history.ts.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ConflictResponse, ProjectResponse } from '../../shared/api'
import { CONFIG } from '../../shared/config'
import type { Project, ProjectDoc } from '../../shared/model'
import { api, ApiError } from '../api'
import * as H from './history'

export type LoadState = { kind: 'loading' } | { kind: 'notfound' } | { kind: 'error'; message: string } | { kind: 'ready' }

interface Store {
  history: H.History<ProjectDoc>
  saves: H.SaveState
  name: string
  description: string
  /** The name or description was changed here and is not stored yet. */
  metaDirty: boolean
  /** What the other side stored, when a save was refused. */
  theirs: Project | null
}

export function useProject(projectId: string) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' })
  const store = useRef<Store | null>(null)
  const [, bump] = useState(0)
  const render = () => bump((n) => n + 1)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const loadProject = useCallback(async () => {
    setLoad({ kind: 'loading' })
    try {
      const { project } = await api<ProjectResponse>('GET', `/projects/${encodeURIComponent(projectId)}`)
      store.current = { history: H.startHistory(project.doc), saves: H.startSaves(project.version, project.doc), name: project.name, description: project.description, metaDirty: false, theirs: null }
      setLoad({ kind: 'ready' })
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setLoad({ kind: 'notfound' })
      else setLoad({ kind: 'error', message: e instanceof Error ? e.message : 'Could not load the project.' })
    }
  }, [projectId])

  useEffect(() => {
    void loadProject()
  }, [loadProject])

  /** Sends the latest document (and name, if it changed). One at a time: a newer change waits. */
  const flush = useCallback(async (keepalive = false) => {
    const s = store.current
    if (!s) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (!H.shouldSave(s.saves, s.history.present, s.metaDirty)) return
    const sent = s.history.present
    const sentMeta = s.metaDirty ? { name: s.name, description: s.description } : null
    const body = { version: s.saves.baseVersion, ...(sent !== s.saves.savedDoc ? { doc: sent } : {}), ...sentMeta }
    s.saves = H.saveStarted(s.saves)
    render()
    try {
      let res: ProjectResponse
      try {
        res = await api<ProjectResponse>('PUT', `/projects/${encodeURIComponent(projectId)}`, body, { keepalive })
      } catch (e) {
        // Too big for a leaving-the-page send: send it the ordinary way.
        if (keepalive && !(e instanceof ApiError)) res = await api<ProjectResponse>('PUT', `/projects/${encodeURIComponent(projectId)}`, body)
        else throw e
      }
      const metaStillDirty = s.metaDirty && (sentMeta === null || sentMeta.name !== s.name || sentMeta.description !== s.description)
      s.metaDirty = metaStillDirty
      s.saves = H.saveSucceeded(s.saves, sent, res.project.version, s.history.present, s.metaDirty)
      render()
      if (H.shouldSave(s.saves, s.history.present, s.metaDirty)) void flush()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && e.body && 'project' in e.body) {
        s.theirs = (e.body as ConflictResponse).project
        s.saves = H.saveConflicted(s.saves)
      } else {
        s.saves = H.saveFailed(s.saves, e instanceof Error ? e.message : 'The save did not go through.')
      }
      render()
    }
  }, [projectId])

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), CONFIG.autosaveDelayMs)
  }, [flush])

  const afterEdit = useCallback(() => {
    const s = store.current!
    s.saves = H.changed(s.saves, s.history.present)
    render()
    schedule()
  }, [schedule])

  const onChange = useCallback(
    (next: ProjectDoc) => {
      const s = store.current
      if (!s || s.saves.status === 'conflict') return
      s.history = H.pushChange(s.history, next, CONFIG.undoDepth)
      afterEdit()
    },
    [afterEdit],
  )
  const undo = useCallback(() => {
    const s = store.current
    if (!s || s.saves.status === 'conflict') return
    s.history = H.undo(s.history)
    afterEdit()
  }, [afterEdit])
  const redo = useCallback(() => {
    const s = store.current
    if (!s || s.saves.status === 'conflict') return
    s.history = H.redo(s.history)
    afterEdit()
  }, [afterEdit])

  /** Name and description are saved at once and are not Undo steps. */
  const rename = useCallback(
    (name: string, description?: string) => {
      const s = store.current
      if (!s || s.saves.status === 'conflict') return
      s.name = name
      if (description !== undefined) s.description = description
      s.metaDirty = true
      s.saves = H.markDirty(s.saves)
      render()
      void flush()
    },
    [flush],
  )

  const retry = useCallback(() => {
    const s = store.current
    if (!s || s.saves.status !== 'failed') return
    s.saves = { ...s.saves, status: 'dirty' }
    void flush()
  }, [flush])

  /** Drop what was done here and take what is stored now. */
  const loadTheirs = useCallback(() => {
    const s = store.current
    const p = s?.theirs
    if (!s || !p) return
    store.current = { history: H.resetHistory(p.doc), saves: H.startSaves(p.version, p.doc), name: p.name, description: p.description, metaDirty: false, theirs: null }
    render()
  }, [])

  // Leaving with something unsaved: send it now, in a way the browser lets finish.
  useEffect(() => {
    const leave = () => void flush(true)
    const onHide = () => document.visibilityState === 'hidden' && leave()
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', leave)
    window.addEventListener('beforeunload', leave)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('beforeunload', leave)
      // Moving to another screen inside the app: save what is waiting.
      void flush(true)
    }
  }, [flush])

  const s = store.current
  return {
    load,
    reload: loadProject,
    name: s?.name ?? '',
    description: s?.description ?? '',
    doc: s?.history.present,
    status: s?.saves.status ?? 'saved',
    reason: s?.saves.reason ?? '',
    onChange,
    undo,
    redo,
    canUndo: !!s && s.history.past.length > 0 && s.saves.status !== 'conflict',
    canRedo: !!s && s.history.future.length > 0 && s.saves.status !== 'conflict',
    rename,
    retry,
    loadTheirs,
  }
}
