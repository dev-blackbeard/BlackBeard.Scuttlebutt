// A toilet: a click flushes it, and the cistern then takes in its volume of water and shuts itself.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { advanceWithEvents, advanceWithTotals, createTimeline, engine } from '../../src/shared/sim'
import type { SimState, Solution } from '../../src/shared/sim/types'
import { doc, part } from './helpers'

const { initialState, solve, setControl, settle, flushToilet } = engine
const CISTERN_L = CONFIG.partDefaults.toilet.cisternL

const reading = (s: Solution, id = 'wc') => {
  const r = s.parts[id]
  if (r.type !== 'toilet') throw new Error(`${id} is a ${r.type}`)
  return r
}

/** A mains and a toilet one metre up. */
const house = () => doc([part('mains', 'mains', 0, 0, { pressureKPa: 300 }), part('toilet', 'wc', 10, 1)], [['mains.out', 'wc.in', 'thick', 8]])

describe('a toilet', () => {
  it('is quiet until it is flushed, and a flush gives its cistern its whole volume to take in', () => {
    const d = house()
    const s0 = initialState(d)
    expect(reading(solve(d, s0))).toMatchObject({ filling: false, toGoL: 0, flowLMin: 0 })
    const s1 = flushToilet(d, s0, 'wc')
    expect(s1.cisternToGoL.wc).toBe(CISTERN_L)
    const r = reading(solve(d, s1))
    expect(r).toMatchObject({ filling: true, toGoL: CISTERN_L })
    // About the fill flow at the reference pressure; a little less with this pressure and the climb.
    expect(r.flowLMin).toBeGreaterThan(4)
    expect(r.flowLMin).toBeLessThan(8)
  })

  it('does nothing when it is flushed again while it is still refilling', () => {
    const d = house()
    const s1 = flushToilet(d, initialState(d), 'wc')
    const part = advanceWithEvents(d, s1, 10).state
    expect(part.cisternToGoL.wc).toBeGreaterThan(0)
    expect(part.cisternToGoL.wc).toBeLessThan(CISTERN_L)
    expect(flushToilet(d, part, 'wc')).toBe(part)
  })

  it('takes in exactly its volume, stops there, and shuts', () => {
    const d = house()
    let s = flushToilet(d, initialState(d), 'wc')
    const out = advanceWithTotals(d, s, 600)
    s = out.state
    expect(s.cisternToGoL.wc).toBe(0)
    expect(out.totals.outletsL).toBeCloseTo(CISTERN_L, 6)
    const after = solve(d, s)
    expect(reading(after)).toMatchObject({ filling: false, flowLMin: 0 })
    // It can be flushed again.
    expect(flushToilet(d, s, 'wc').cisternToGoL.wc).toBe(CISTERN_L)
  })

  it('takes in the same litres however the time is cut up', () => {
    const d = house()
    const ready = flushToilet(d, initialState(d), 'wc')
    for (const slice of [0.5, 3.7, 30]) {
      let s = ready
      let litres = 0
      for (let t = 0; t < 300 - 1e-9; t += slice) {
        const r = advanceWithTotals(d, s, Math.min(slice, 300 - t))
        s = r.state
        litres += r.totals.outletsL
      }
      expect(s.cisternToGoL.wc).toBe(0)
      expect(litres).toBeCloseTo(CISTERN_L, 6)
    }
  })

  it('waits with no water, keeps its litres to go, and carries on when water returns', () => {
    const d = house()
    let s = setControl(initialState(d), 'mains', false)
    s = flushToilet(d, s, 'wc')
    const waiting = solve(d, s)
    expect(reading(waiting)).toMatchObject({ filling: true, toGoL: CISTERN_L, flowLMin: 0 })
    expect(waiting.findings.map((f) => f.code)).toContain('toilet-waiting')
    s = advanceWithEvents(d, s, 300).state
    expect(s.cisternToGoL.wc).toBe(CISTERN_L)
    s = setControl(s, 'mains', true)
    s = advanceWithEvents(d, s, 10).state
    expect(s.cisternToGoL.wc).toBeLessThan(CISTERN_L)
    expect(solve(d, s).findings.map((f) => f.code)).not.toContain('toilet-waiting')
    s = advanceWithEvents(d, s, 600).state
    expect(s.cisternToGoL.wc).toBe(0)
  })

  it('travels with the timeline: an earlier moment shows the litres still to go then', () => {
    const d = house()
    let s = flushToilet(d, initialState(d), 'wc')
    const tl = createTimeline(initialState(d))
    tl.record(s)
    s = advanceWithEvents(d, s, 10).state
    tl.record(s)
    s = advanceWithEvents(d, s, 600).state
    tl.record(s)
    expect(tl.stateAt(0).cisternToGoL.wc).toBe(CISTERN_L)
    const ten = tl.stateAt(10)
    expect(ten.cisternToGoL.wc).toBeGreaterThan(0)
    expect(ten.cisternToGoL.wc).toBeLessThan(CISTERN_L)
    expect(tl.stateAt(610).cisternToGoL.wc).toBe(0)
  })

  it('ignores a flush of something that is not a toilet', () => {
    const d = house()
    const s = initialState(d)
    expect(flushToilet(d, s, 'mains')).toBe(s)
    expect(flushToilet(d, s, 'nope')).toBe(s)
  })
})

describe('a toilet on a pump with a controller', () => {
  // A full tank, a pump with a controller, and a toilet a metre up.
  const withPump = () =>
    doc(
      [
        part('tank', 'tank', 0, 0, { capacityL: 1000, heightM: 1, startLevelPct: 100 }),
        { ...part('autoPump', 'pump', 8, 0.5), name: 'Pump' },
        part('toilet', 'wc', 16, 1),
      ],
      [
        ['tank.outlet', 'pump.in', 'thick', 4],
        ['pump.out', 'wc.in', 'thick', 6],
      ],
    )
  const stopDelayS = CONFIG.partDefaults.autoPump.stopDelayS

  it('a flush is a short draw: the pump starts, runs while the cistern fills, and stops after the delay', () => {
    const d = withPump()
    // Let the pump settle: it finds the pipes after it with no pressure, runs, finds no flow, and stops.
    let s: SimState = settle(d, initialState(d)).state
    s = advanceWithEvents(d, s, 60).state
    expect(s.controllers.pump.running).toBe(false)

    // Flush: the pump starts at once, in the same instant.
    const flushed = settle(d, flushToilet(d, s, 'wc'))
    expect(flushed.events.map((e) => e.label)).toEqual(['Pump started by itself'])
    expect(flushed.state.controllers.pump.running).toBe(true)
    const t0 = flushed.state.tS
    const during = solve(d, flushed.state)
    expect(reading(during).filling).toBe(true)
    expect(reading(during).flowLMin).toBeGreaterThan(2)

    // It runs the whole time the cistern fills, then stops the stop delay after the cistern is full.
    const long = advanceWithEvents(d, flushed.state, 600)
    expect(long.events.map((e) => e.label)).toEqual(['Pump stopped: no flow'])
    expect(long.state.cisternToGoL.wc).toBe(0)
    expect(long.state.controllers.pump.running).toBe(false)
    // When did the cistern fill? Find it by stepping the same flush in small slices.
    let t = flushed.state
    let fullAt = NaN
    while (!(t.tS - t0 > 600)) {
      t = advanceWithEvents(d, t, 0.25).state
      if (t.cisternToGoL.wc === 0) {
        fullAt = t.tS
        break
      }
    }
    expect(fullAt).toBeGreaterThan(t0 + 20)
    expect(long.events[0].tS).toBeGreaterThanOrEqual(fullAt)
    expect(long.events[0].tS).toBeLessThan(fullAt + 0.25 + stopDelayS + 1e-6)
    expect(long.events[0].tS).toBeGreaterThan(fullAt + stopDelayS - 0.25 - 1e-6)
    // Between the flush and the stop it never stopped early.
    const midway = advanceWithEvents(d, flushed.state, (fullAt - t0) / 2)
    expect(midway.events).toEqual([])
    expect(midway.state.controllers.pump.running).toBe(true)
  })

  it('stops the delay after the cistern is full, to the moment, whatever the step', () => {
    const d = withPump()
    let s: SimState = settle(d, initialState(d)).state
    s = advanceWithEvents(d, s, 60).state
    const flushed = settle(d, flushToilet(d, s, 'wc')).state
    const stopAt = (slice: number) => {
      let cur = flushed
      let stopped = NaN
      for (let t = 0; t < 300 - 1e-9; t += slice) {
        const r = advanceWithEvents(d, cur, Math.min(slice, 300 - t))
        cur = r.state
        for (const e of r.events) if (e.label.endsWith('stopped: no flow')) stopped = e.tS
      }
      return stopped
    }
    const a = stopAt(300)
    expect(a).toBeGreaterThan(flushed.tS + stopDelayS)
    for (const slice of [1, 0.37, 7.3]) expect(stopAt(slice)).toBeCloseTo(a, 6)
  })
})
