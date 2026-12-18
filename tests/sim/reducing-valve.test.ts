// The pressure reducing valve: it holds the pressure after it at its setting, passes freely when
// the pressure before it is lower, and shuts when the pressure after it is higher.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import type { ProjectDoc } from '../../src/shared/model'
import * as R from '../../src/app/test/run'
import { advanceWithEvents, advanceWithTotals, engine } from '../../src/shared/sim'
import type { SimState, Solution } from '../../src/shared/sim/types'
import { doc, part } from './helpers'

const { initialState, solve, setControl, settle } = engine
const ATM = CONFIG.sim.vessel.atmosphereKPa
const boyleL = (volumeL: number, prechargeKPa: number, pressureKPa: number) =>
  pressureKPa <= prechargeKPa ? 0 : volumeL * (1 - (prechargeKPa + ATM) / (pressureKPa + ATM))
const prv = (s: Solution, id = 'prv') => {
  const r = s.parts[id]
  if (r.type !== 'reducingValve') throw new Error(`${id} is a ${r.type}`)
  return r
}
const pump = (s: Solution) => {
  const r = s.parts.pump
  if (r.type !== 'autoPump') throw new Error('not a pump')
  return r
}
const vessel = (s: Solution, id = 'vessel') => {
  const r = s.parts[id]
  if (r.type !== 'bladderTank') throw new Error('not a vessel')
  return r
}
const flowOf = (s: Solution, id: string) => (s.parts[id] as { flowLMin: number }).flowLMin
const START_KPA = CONFIG.partDefaults.autoPump.startKPa
const MAINS_KPA = 375
const SET_KPA = 300
const start = (d: ProjectDoc) => settle(d, initialState(d)).state

/** Tank, pump with controller, a stretch (with a bladder tank on it if asked), the valve, the riser
 *  with a tap, and the mains coming into the riser through a check valve. Mains off at the start. */
function house(opts: { before?: boolean; after?: boolean; mains?: boolean } = {}): ProjectDoc {
  const mains = opts.mains !== false
  return doc(
    [
      part('tank', 'tank', 0, 0, { capacityL: 2500, startLevelPct: 100 }),
      part('autoPump', 'pump', 6, 0),
      part('junction', 'jp', 10, 0),
      ...(opts.before ? [part('bladderTank', 'vessel', 10, 0, { volumeL: 24 })] : []),
      part('reducingValve', 'prv', 14, 0, { setKPa: SET_KPA }),
      part('junction', 'jr', 18, 0),
      ...(opts.after ? [part('bladderTank', 'vesselAfter', 18, 0, { volumeL: 24 })] : []),
      part('tap', 'tap', 22, 0, { openAtStart: false }),
      ...(mains ? [part('checkValve', 'cv', 26, 0), part('mains', 'mains', 30, 0, { pressureKPa: MAINS_KPA, onAtStart: false })] : []),
    ],
    [
      ['tank.outlet', 'pump.in', 'thick', 3],
      ['pump.out', 'jp.j', 'thick', 3],
      ['jp.j', 'prv.in', 'thick', 3],
      ['prv.out', 'jr.j', 'thick', 3],
      ['jr.j', 'tap.in', 'thick', 3],
      ...(opts.before ? ([['jp.j', 'vessel.port', 'thick', 1]] as [string, string, 'thick', number][]) : []),
      ...(opts.after ? ([['jr.j', 'vesselAfter.port', 'thick', 1]] as [string, string, 'thick', number][]) : []),
      ...(mains
        ? ([
            ['mains.out', 'cv.in', 'thick', 3],
            ['cv.out', 'jr.j', 'thick', 3],
          ] as [string, string, 'thick', number][])
        : []),
    ],
  )
}
const flip = (d: ProjectDoc, s: SimState, id: string, v: boolean) => settle(d, setControl(s, id, v))

describe('the three states', () => {
  const direct = (mainsKPa: number, flowLMin: number) =>
    doc(
      [part('mains', 'mains', 0, 0, { pressureKPa: mainsKPa }), part('reducingValve', 'prv', 6, 0, { setKPa: SET_KPA }), part('tap', 'tap', 12, 0, { flowAtRefLMin: flowLMin, openAtStart: true })],
      [
        ['mains.out', 'prv.in', 'thick', 3],
        ['prv.out', 'tap.in', 'thick', 3],
      ],
    )

  it.each([2, 12, 60])('holds the setting within 1 kPa from a 400 kPa mains at %i L/min', (flow) => {
    const d = direct(400, flow)
    const s = solve(d, start(d))
    expect(prv(s).state).toBe('reducing')
    expect(Math.abs(prv(s).afterKPa! - SET_KPA)).toBeLessThan(1)
    expect(prv(s).flowLMin).toBeGreaterThan(flow * 0.9)
    expect(s.findings.find((f) => f.code === 'reducing-valve-holding')?.text).toMatch(/holding the pipes after it at 300 kPa; \d+ kPa before it/)
  })

  it('holds the setting from a pump too, and with nothing drawing the stretch after it sits at the setting, not above', () => {
    const d = doc(
      [part('tank', 'tank', 0, 0, { startLevelPct: 100 }), part('pump', 'pump', 6, 0, { onAtStart: true }), part('reducingValve', 'prv', 12, 0, { setKPa: SET_KPA }), part('tap', 'tap', 18, 0, { flowAtRefLMin: 30, openAtStart: false })],
      [
        ['tank.outlet', 'pump.in', 'thick', 3],
        ['pump.out', 'prv.in', 'thick', 3],
        ['prv.out', 'tap.in', 'thick', 3],
      ],
    )
    let s = start(d)
    expect(Math.abs(prv(solve(d, s)).afterKPa! - SET_KPA)).toBeLessThan(1)
    s = flip(d, s, 'tap', true).state
    const open = solve(d, s)
    expect(prv(open).state).toBe('reducing')
    expect(Math.abs(prv(open).afterKPa! - SET_KPA)).toBeLessThan(1)
  })

  it('is fully open when the pressure before it is below the setting, and the pressure after is then lower', () => {
    for (const flow of [2, 12, 60]) {
      const d = direct(250, flow)
      const s = solve(d, start(d))
      expect(prv(s).state).toBe('open')
      expect(prv(s).afterKPa!).toBeLessThanOrEqual(prv(s).beforeKPa!)
      expect(prv(s).afterKPa!).toBeLessThan(SET_KPA)
      expect(prv(s).afterKPa!).toBeGreaterThan(prv(s).beforeKPa! - 40)
    }
  })

  it('shuts, with no flow backwards, when the pressure after it is higher from another source', () => {
    const d = doc(
      [
        part('mains', 'low', 0, 0, { pressureKPa: 350 }),
        part('reducingValve', 'prv', 6, 0, { setKPa: SET_KPA }),
        part('junction', 'j', 12, 0),
        part('checkValve', 'cv', 16, 0),
        part('mains', 'high', 22, 0, { pressureKPa: 450 }),
      ],
      [
        ['low.out', 'prv.in', 'thick', 3],
        ['prv.out', 'j.j', 'thick', 3],
        ['j.j', 'cv.out', 'thick', 3],
        ['cv.in', 'high.out', 'thick', 3],
      ],
    )
    const s = solve(d, start(d))
    expect(prv(s).state).toBe('shut')
    expect(prv(s).flowLMin).toBe(0)
    expect(prv(s).afterKPa!).toBeGreaterThan(400)
    expect(s.findings.find((f) => f.code === 'reducing-valve-shut')?.text).toMatch(/already above its setting of 300 kPa/)
  })

  it('does not chatter: the same answer however a solve is reached', () => {
    const d = direct(400, 20)
    const a = solve(d, start(d))
    const dOther = direct(250, 20)
    solve(dOther, start(dOther))
    const b = solve(d, start(d))
    expect(prv(b)).toEqual(prv(a))
  })
})

describe('with the pump and the controller', () => {
  it('starts the pump when a tap opens after the valve, with no bladder tank', () => {
    const d = house({ mains: false })
    let s = start(d)
    s = advanceWithEvents(d, s, 60).state
    expect(pump(solve(d, s)).running).toBe(false)
    const r = flip(d, s, 'tap', true)
    expect(r.events.map((e) => e.label)).toEqual(['Pump with controller started by itself'])
    expect(flowOf(solve(d, r.state), 'tap')).toBeGreaterThan(5)
  })

  it.each([false, true])('stops the pump by itself when the mains comes back (bladder tank before the valve: %s)', (before) => {
    const d = house({ before })
    let s = flip(d, start(d), 'tap', true).state
    s = advanceWithEvents(d, s, 60).state
    expect(pump(solve(d, s)).running).toBe(true)
    expect(prv(solve(d, s)).state).toBe('reducing')
    s = flip(d, s, 'mains', true).state
    expect(prv(solve(d, s)).state).toBe('shut')
    const r = advanceWithEvents(d, s, 60)
    expect(r.events.map((e) => e.label)).toEqual(['Pump with controller stopped: no flow'])
    expect(r.events[0].tS - s.tS).toBeLessThan(CONFIG.partDefaults.autoPump.stopDelayS + (before ? 30 : 1))
    expect(pump(solve(d, r.state)).running).toBe(false)
    // The house runs on the mains from here on, and an hour of taps never starts the pump.
    let t = r.state
    let open = true
    for (let i = 0; i < 120; i++) {
      if (i % 3 === 0) {
        open = !open
        t = flip(d, t, 'tap', open).state
      }
      const a = advanceWithEvents(d, t, 30)
      expect(a.events).toEqual([])
      t = a.state
    }
    expect(pump(solve(d, t)).running).toBe(false)
  })
})

describe('with a bladder tank', () => {
  /** Charged by the pump through the dead end, then stopped. */
  const charged = (d: ProjectDoc) => {
    let s = start(d)
    s = flip(d, s, 'tap', true).state
    s = advanceWithEvents(d, s, 5).state
    s = flip(d, s, 'tap', false).state
    s = advanceWithEvents(d, s, 300).state
    expect(pump(solve(d, s)).running).toBe(false)
    return s
  }

  it('holds the setting after the valve while the tank before it is above it, then follows it down, then the pump starts', () => {
    const d = house({ before: true, mains: false })
    let s = charged(d)
    const fullKPa = vessel(solve(d, s)).pressureKPa!
    expect(fullKPa).toBeGreaterThan(500)
    s = flip(d, s, 'tap', true).state
    let sawReducing = 0
    let sawOpen = 0
    let started = false
    for (let i = 0; i < 4000 && !started; i++) {
      const a = advanceWithEvents(d, s, 0.1)
      s = a.state
      started = a.events.some((e) => e.label === 'Pump with controller started by itself')
      const so = solve(d, s)
      const v = prv(so)
      const before = vessel(so).pressureKPa!
      if (pump(so).running) continue
      if (before > SET_KPA + 5) {
        expect(v.state).toBe('reducing')
        expect(Math.abs(v.afterKPa! - SET_KPA)).toBeLessThan(1)
        sawReducing++
      } else if (before < SET_KPA - 5) {
        expect(v.state).toBe('open')
        expect(v.afterKPa!).toBeLessThanOrEqual(before + 0.01)
        sawOpen++
      }
    }
    expect(started).toBe(true)
    expect(sawReducing).toBeGreaterThan(10)
    expect(sawOpen).toBeGreaterThan(10)
    // The pump feeds the tap and refills the tank; after the tap closes it stops.
    s = advanceWithEvents(d, s, 5).state
    s = flip(d, s, 'tap', false).state
    const r = advanceWithEvents(d, s, 300)
    expect(r.events.map((e) => e.label)).toEqual(['Pump with controller stopped: no flow'])
  })

  it('charges a vessel after the valve to the setting at most, and does not charge one before it from a mains that only reaches it backwards', () => {
    const d = house({ after: true, before: true })
    const withMains = { ...d, parts: d.parts.map((p) => (p.id === 'mains' ? { ...p, props: { ...p.props, onAtStart: true } } : p)) } as ProjectDoc
    const s = initialState(withMains)
    expect(s.vesselWaterL.vesselAfter).toBeCloseTo(boyleL(24, CONFIG.partDefaults.bladderTank.prechargeKPa, MAINS_KPA), 3)
    expect(s.vesselWaterL.vessel).toBe(0)
    const viaValve = doc(
      [part('mains', 'mains', 0, 0, { pressureKPa: 400 }), part('reducingValve', 'prv', 6, 0, { setKPa: SET_KPA }), part('bladderTank', 'vessel', 12, 0, { volumeL: 24 })],
      [
        ['mains.out', 'prv.in', 'thick', 3],
        ['prv.out', 'vessel.port', 'thick', 3],
      ],
    )
    expect(initialState(viaValve).vesselWaterL.vessel).toBeCloseTo(boyleL(24, 130, SET_KPA), 3)
  })
})

describe('water is conserved and the steps do not matter', () => {
  it('accounts for every millilitre with the valve reducing, open and shut in turn', () => {
    const d = house({ before: true, after: true })
    let s = start(d)
    s = flip(d, s, 'tap', true).state
    const tank0 = () => s.tankVolumeL.tank
    const t0 = tank0()
    const w0 = (s.vesselWaterL.vessel ?? 0) + (s.vesselWaterL.vesselAfter ?? 0)
    let out = 0
    let mainsIn = 0
    let open = true
    let mains = false
    for (let i = 0; i < 300; i++) {
      if (i % 5 === 0) {
        open = !open
        s = flip(d, s, 'tap', open).state
      }
      if (i % 40 === 20) {
        mains = !mains
        s = flip(d, s, 'mains', mains).state
      }
      const r = advanceWithTotals(d, s, 3 + (i % 4) * 4)
      s = r.state
      out += r.totals.outletsL
      mainsIn += r.totals.mainsInL - r.totals.mainsBackL
    }
    expect(out).toBeGreaterThan(50)
    const w1 = (s.vesselWaterL.vessel ?? 0) + (s.vesselWaterL.vesselAfter ?? 0)
    expect(Math.abs(t0 - tank0() + mainsIn - (out + (w1 - w0)))).toBeLessThan(1e-3)
  })

  it('gives the same answer in one call, many calls, and at 1x and 600x', () => {
    const d = house({ before: true })
    const base = flip(d, start(d), 'tap', true).state
    const once = advanceWithEvents(d, base, 120).state
    let many = base
    for (let i = 0; i < 1200; i++) many = advanceWithEvents(d, many, 0.1).state
    expect(many.vesselWaterL.vessel).toBeCloseTo(once.vesselWaterL.vessel, 1)
    expect(many.tankVolumeL.tank).toBeCloseTo(once.tankVolumeL.tank, 1)
    expect(many.controllers.pump.running).toBe(once.controllers.pump.running)
    const go = (speed: number, frames: number) => {
      const run = R.startRun(d)
      run.state = base
      R.setSpeed(run, speed)
      for (let i = 0; i < frames; i++) R.tick(run, 50)
      return run.state
    }
    const slow = go(1, 1200)
    const fast = go(600, 2)
    expect(fast.vesselWaterL.vessel).toBeCloseTo(slow.vesselWaterL.vessel, 1)
    expect(fast.tankVolumeL.tank).toBeCloseTo(slow.tankVolumeL.tank, 1)
    expect(fast.controllers.pump.running).toBe(slow.controllers.pump.running)
  })
})
