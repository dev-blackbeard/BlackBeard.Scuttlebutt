// The history the scrubber reads.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { sampleDoc } from '../../src/shared/sample'
import { advance, createTimeline, engine } from '../../src/shared/sim'

const EVERY = CONFIG.sim.snapshotEveryS

describe('the timeline', () => {
  const doc = sampleDoc()
  /** Play for `seconds` in steps of `stepS`, recording every step, as the Test tab would. */
  const play = (tl: ReturnType<typeof createTimeline>, from: ReturnType<typeof engine.initialState>, seconds: number, stepS: number) => {
    let s = from
    for (let t = 0; t < seconds - 1e-9; t += stepS) {
      s = advance(doc, s, stepS)
      tl.record(s)
    }
    return s
  }

  it('records, keeping a snapshot at most every few seconds', () => {
    const start = engine.initialState(doc)
    const tl = createTimeline(start)
    expect(tl.endS).toBe(0)
    expect(tl.stateAt(0)).toBe(start)
    const end = play(tl, start, 60, 0.5)
    expect(tl.endS).toBeCloseTo(60, 9)
    // The latest moment is always there exactly.
    expect(tl.stateAt(60)).toBe(end)
    // Between snapshots, the one at or just before.
    const at = tl.stateAt(12.7)
    expect(at.tS).toBeLessThanOrEqual(12.7)
    expect(at.tS).toBeGreaterThan(12.7 - EVERY - 0.5)
    // Before the start, the start.
    expect(tl.stateAt(-5)).toBe(start)
    // At most one snapshot per EVERY seconds: count the distinct states between 0 and 60.
    const seen = new Set<number>()
    for (let t = 0; t <= 60; t += 0.25) seen.add(tl.stateAt(t).tS)
    expect(seen.size).toBeLessThanOrEqual(60 / EVERY + 2)
    expect(seen.size).toBeGreaterThanOrEqual(60 / EVERY)
  })

  it('keeps the state at every mark, so a switch flipped between snapshots is not lost', () => {
    const start = engine.initialState(doc)
    const tl = createTimeline(start)
    let s = play(tl, start, 7.5, 0.5)
    s = engine.setControl(s, 'mains', false)
    tl.record(s)
    tl.mark({ tS: s.tS, label: 'Mains off', partId: 'mains' })
    expect(tl.events).toEqual([{ tS: 7.5, label: 'Mains off', partId: 'mains' }])
    s = play(tl, s, 1, 0.5)
    // Mark first, then record: the order the Test tab uses should not matter.
    s = engine.setControl(s, 'pump', true)
    tl.mark({ tS: s.tS, label: 'Pump on', partId: 'pump' })
    tl.record(s)
    play(tl, s, 20, 0.5)
    expect(tl.stateAt(7.5).controls.mains).toBe(false)
    expect(tl.stateAt(7.4).controls.mains).toBe(true)
    expect(tl.stateAt(8.5).controls.pump).toBe(true)
    expect(tl.stateAt(8.4).controls.pump).toBe(false)
  })

  it('forgets what came after a moment when the person continues from there', () => {
    const start = engine.initialState(doc)
    const tl = createTimeline(start)
    let s = play(tl, start, 30, 1)
    s = engine.setControl(s, 'tap-kitchen', true)
    tl.record(s)
    tl.mark({ tS: 30, label: 'Kitchen cold tap open', partId: 'tap-kitchen' })
    play(tl, s, 30, 1)
    expect(tl.endS).toBeCloseTo(60, 9)

    tl.truncateAfter(22)
    expect(tl.events).toEqual([])
    expect(tl.endS).toBeLessThanOrEqual(22)
    const from = tl.stateAt(22)
    expect(from.controls['tap-kitchen']).toBe(false)
    expect(tl.stateAt(50)).toBe(from)

    // Carry on from there: the new history replaces the old.
    const again = play(tl, from, 10, 1)
    expect(tl.endS).toBeCloseTo(again.tS, 9)
    expect(tl.stateAt(again.tS)).toBe(again)
    expect(tl.stateAt(25).tS).toBeGreaterThanOrEqual(from.tS)
  })

  it('ignores a state from before the latest one', () => {
    const start = engine.initialState(doc)
    const tl = createTimeline(start)
    const later = advance(doc, start, 20)
    tl.record(later)
    tl.record(advance(doc, start, 10))
    expect(tl.endS).toBe(20)
    expect(tl.stateAt(20)).toBe(later)
  })
})
