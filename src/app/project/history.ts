// The undo stack and the save queue as plain logic: no screen, no timers, no network. The project
// screen drives them; tests drive them directly.

export interface History<T> {
  past: T[]
  present: T
  future: T[]
}

export const startHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] })

/** One finished action: it becomes the present and one Undo step. Anything that was undone is lost. */
export function pushChange<T>(h: History<T>, next: T, depth: number): History<T> {
  if (next === h.present) return h
  const past = [...h.past, h.present]
  return { past: past.length > depth ? past.slice(past.length - depth) : past, present: next, future: [] }
}

export function undo<T>(h: History<T>): History<T> {
  if (h.past.length === 0) return h
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] }
}

export function redo<T>(h: History<T>): History<T> {
  if (h.future.length === 0) return h
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) }
}

/** Put a document in without making an Undo step, for when the stored version replaces ours. */
export const resetHistory = startHistory

// ---- Saving ----------------------------------------------------------------------------------

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed' | 'conflict'

/**
 * Tracks what has been stored. `baseVersion` is the version the next save is based on.
 * `dirty` is true while the present document differs from the one last stored.
 * Saves never overlap: while one is out, a newer change waits and is sent as the latest document.
 */
export interface SaveState {
  status: SaveStatus
  baseVersion: number
  /** The document the last successful save stored. */
  savedDoc: unknown
  inFlight: boolean
  /** Why the last save failed, in plain words. */
  reason: string
}

export function startSaves(version: number, doc: unknown): SaveState {
  return { status: 'saved', baseVersion: version, savedDoc: doc, inFlight: false, reason: '' }
}

/** The present document changed. A failed save stays "failed" until the next try starts. */
export function changed(s: SaveState, present: unknown): SaveState {
  if (s.status === 'conflict' || s.status === 'failed') return s
  if (s.inFlight) return { ...s, status: 'saving' }
  return { ...s, status: present === s.savedDoc ? 'saved' : 'dirty' }
}

/** Something other than the document (the name) needs saving. */
export function markDirty(s: SaveState): SaveState {
  if (s.status === 'conflict' || s.status === 'failed' || s.inFlight) return s
  return { ...s, status: 'dirty' }
}

/** True when a save should start now: something is unsaved and nothing is out. */
export function shouldSave(s: SaveState, present: unknown, otherPending = false): boolean {
  return !s.inFlight && s.status !== 'conflict' && (present !== s.savedDoc || otherPending)
}

export function saveStarted(s: SaveState): SaveState {
  return { ...s, inFlight: true, status: 'saving', reason: '' }
}

/** A save finished. `sent` is the document it carried; `present` is the document now. */
export function saveSucceeded(s: SaveState, sent: unknown, version: number, present: unknown, otherPending = false): SaveState {
  const next = { ...s, inFlight: false, savedDoc: sent, baseVersion: version, reason: '' }
  return { ...next, status: present === sent && !otherPending ? 'saved' : 'dirty' }
}

export function saveFailed(s: SaveState, reason: string): SaveState {
  return { ...s, inFlight: false, status: 'failed', reason }
}

export function saveConflicted(s: SaveState): SaveState {
  return { ...s, inFlight: false, status: 'conflict' }
}
