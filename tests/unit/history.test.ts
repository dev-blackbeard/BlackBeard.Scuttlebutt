// The undo stack and the save queue.
import { describe, expect, it } from 'vitest'
import * as H from '../../src/app/project/history'

describe('undo and redo', () => {
  it('steps back and forward', () => {
    let h = H.startHistory('a')
    h = H.pushChange(h, 'b', 10)
    h = H.pushChange(h, 'c', 10)
    expect(h.present).toBe('c')
    h = H.undo(h)
    expect(h.present).toBe('b')
    h = H.undo(h)
    expect(h.present).toBe('a')
    expect(H.undo(h)).toBe(h)
    h = H.redo(h)
    h = H.redo(h)
    expect(h.present).toBe('c')
    expect(H.redo(h)).toBe(h)
  })
  it('loses what was undone when a new change comes', () => {
    let h = H.pushChange(H.pushChange(H.startHistory('a'), 'b', 10), 'c', 10)
    h = H.pushChange(H.undo(h), 'd', 10)
    expect(h.future).toEqual([])
    expect(h.present).toBe('d')
    expect(H.undo(h).present).toBe('b')
  })
  it('keeps only the allowed number of steps, dropping the oldest', () => {
    let h = H.startHistory(0)
    for (let i = 1; i <= 5; i++) h = H.pushChange(h, i, 3)
    expect(h.past).toEqual([2, 3, 4])
    let back = h
    for (let i = 0; i < 10; i++) back = H.undo(back)
    expect(back.present).toBe(2)
  })
  it('ignores a change to the same document', () => {
    const doc = {}
    const h = H.startHistory(doc)
    expect(H.pushChange(h, doc, 10)).toBe(h)
  })
})

describe('saving', () => {
  const a = { n: 'a' }
  const b = { n: 'b' }
  const c = { n: 'c' }

  it('goes from saved to dirty to saving to saved', () => {
    let s = H.startSaves(1, a)
    expect(H.shouldSave(s, a)).toBe(false)
    s = H.changed(s, b)
    expect(s.status).toBe('dirty')
    expect(H.shouldSave(s, b)).toBe(true)
    s = H.saveStarted(s)
    expect(s.status).toBe('saving')
    s = H.saveSucceeded(s, b, 2, b)
    expect(s).toMatchObject({ status: 'saved', baseVersion: 2, savedDoc: b })
  })
  it('never overlaps: a change during a save waits, then the latest document is sent', () => {
    let s = H.saveStarted(H.changed(H.startSaves(1, a), b))
    s = H.changed(s, c)
    expect(s.status).toBe('saving')
    expect(H.shouldSave(s, c)).toBe(false)
    s = H.saveSucceeded(s, b, 2, c)
    expect(s.status).toBe('dirty')
    expect(H.shouldSave(s, c)).toBe(true)
    s = H.saveSucceeded(H.saveStarted(s), c, 3, c)
    expect(s).toMatchObject({ status: 'saved', baseVersion: 3 })
  })
  it('is saved again once an undo returns to the stored document', () => {
    let s = H.changed(H.startSaves(1, a), b)
    s = H.changed(s, a)
    expect(s.status).toBe('saved')
    expect(H.shouldSave(s, a)).toBe(false)
  })
  it('keeps the reason after a failure and tries again on request', () => {
    let s = H.saveStarted(H.changed(H.startSaves(1, a), b))
    s = H.saveFailed(s, 'No connection')
    expect(s).toMatchObject({ status: 'failed', reason: 'No connection', inFlight: false })
    expect(H.changed(s, c).status).toBe('failed')
    expect(H.shouldSave(s, c)).toBe(true)
    expect(H.saveStarted(s).reason).toBe('')
  })
  it('stops saving after a conflict', () => {
    const s = H.saveConflicted(H.saveStarted(H.changed(H.startSaves(1, a), b)))
    expect(s.status).toBe('conflict')
    expect(H.shouldSave(s, c, true)).toBe(false)
    expect(H.changed(s, c)).toBe(s)
    expect(H.markDirty(s)).toBe(s)
  })
  it('saves a name change on its own', () => {
    let s = H.markDirty(H.startSaves(1, a))
    expect(s.status).toBe('dirty')
    expect(H.shouldSave(s, a, true)).toBe(true)
    s = H.saveSucceeded(H.saveStarted(s), a, 2, a)
    expect(s.status).toBe('saved')
    expect(H.saveSucceeded(H.saveStarted(s), a, 3, a, true).status).toBe('dirty')
  })
})
