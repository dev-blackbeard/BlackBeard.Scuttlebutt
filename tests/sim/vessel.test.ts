// The bladder tank: an air cushion behind a bag of water. Its water follows Boyle's law, it is
// stepped with time, and every litre is accounted for.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import type { ProjectDoc } from '../../src/shared/model'
import * as R from '../../src/app/test/run'
import { advanceWithEvents, advanceWithTotals, engine } from '../../src/shared/sim'
import type { SimState, Solution } from '../../src/shared/sim/types'
import { doc, part } from './helpers'

const { initialState, solve, setControl, settle, flushToilet } = engine
const ATM = CONFIG.sim.vessel.atmosphereKPa
/** Water held by a vessel at a gauge pressure, by Boyle's law, in litres. */
const boyleL = (volumeL: number, prechargeKPa: number, pressureKPa: number) =>
  pressureKPa <= prechargeKPa ? 0 : volumeL * (1 - (prechargeKPa + ATM) / (pressureKPa + ATM))
const vessel = (s: Solution, id = 'vessel') => {
  const r = s.parts[id]
  if (r.type !== 'bladderTank') throw new Error(`${id} is a ${r.type}`)
  return r
}
const pump = (s: Solution) => {
  const r = s.parts.pump
  if (r.type !== 'autoPump') throw new Error('not a pump')
  return r
}
const outlet = (s: Solution, id: string) => (s.parts[id] as { flowLMin: number }).flowLMin
const START_KPA = CONFIG.partDefaults.autoPump.startKPa

/** A full tank, a pump with a controller, a tap, and a vessel on the pump's outlet side. No mains. */
function rig(vessel: { volumeL?: number; prechargeKPa?: number } = {}, extra: { toilet?: boolean } = {}): ProjectDoc {
  return doc(
    [
      part('tank', 'tank', 0, 0, { capacityL: 2500, startLevelPct: 100 }),
      part('autoPump', 'pump', 6, 0),
      part('junction', 'j', 10, 0),
      part('tap', 'tap', 14, 0),
      part('bladderTank', 'vessel', 10, 0, { volumeL: 50, ...vessel }),
      ...(extra.toilet ? [part('toilet', 'toilet', 18, 0)] : []),
    ],
    [
      ['tank.outlet', 'pump.in', 'thick', 3],
      ['pump.out', 'j.j', 'thick', 3],
      ['j.j', 'tap.in', 'thick', 3],
      ['j.j', 'vessel.port', 'thick', 1],
      ...(extra.toilet ? ([['j.j', 'toilet.in', 'thick', 3]] as [string, string, 'thick', number][]) : []),
    ],
  )
}
/** The same rig with the vessel filled by the pump and the pump stopped again. */
function charged(d: ProjectDoc): SimState {
  let s = settle(d, initialState(d)).state
  s = settle(d, setControl(s, 'tap', true)).state
  s = advanceWithEvents(d, s, 5).state
  s = settle(d, setControl(s, 'tap', false)).state
  s = advanceWithEvents(d, s, 200).state
  expect(pump(solve(d, s)).running).toBe(false)
  return s
}
/** Mains at a fixed pressure straight onto a vessel. */
const onMains = (pressureKPa: number, volumeL: number, prechargeKPa: number) =>
  doc([part('mains', 'mains', 0, 0, { pressureKPa }), part('bladderTank', 'vessel', 6, 0, { volumeL, prechargeKPa })], [['mains.out', 'vessel.port', 'thick', 3]])

describe('the bladder tank holds water by Boyle\'s law', () => {
  it.each([
    [400, 24, 130],
    [250, 50, 130],
    [600, 100, 200],
    [140, 2, 130],
    [999, 500, 50],
  ])('charges to the formula from a mains at %i kPa (%i L, pre-charge %i kPa)', (mains, volumeL, pre) => {
    const d = onMains(mains, volumeL, pre)
    const s = initialState(d)
    const expected = boyleL(volumeL, pre, mains)
    expect(s.vesselWaterL.vessel).toBeCloseTo(expected, 6)
    expect(Math.abs(s.vesselWaterL.vessel - expected)).toBeLessThanOrEqual(expected * 0.001)
    const r = vessel(solve(d, settle(d, s).state))
    expect(r.waterL).toBeCloseTo(expected, 6)
    expect(r.pressureKPa).toBeCloseTo(mains, 3)
    expect(r.levelPct).toBeCloseTo((expected / volumeL) * 100, 6)
  })

  it('holds no water at or below its air pre-charge, and a line below it never fills it', () => {
    const d = onMains(100, 24, 130)
    const s = settle(d, initialState(d)).state
    expect(s.vesselWaterL.vessel).toBe(0)
    const later = advanceWithEvents(d, s, 3600)
    expect(later.state.vesselWaterL.vessel).toBe(0)
    expect(later.events).toEqual([])
    expect(solve(d, later.state).findings.map((f) => f.code)).toContain('vessel-empty')
  })

  it('takes water only once the line is above the pre-charge', () => {
    const d = onMains(100, 24, 130)
    const raised = { ...d, parts: d.parts.map((p) => (p.type === 'mains' ? { ...p, props: { ...p.props, pressureKPa: 300 } } : p)) } as ProjectDoc
    // Start with the vessel empty, then let the line rise: the water follows the pressure up.
    const s0 = settle(raised, { ...initialState(raised), vesselWaterL: { vessel: 0 } }).state
    const later = advanceWithEvents(raised, s0, 600).state
    expect(later.vesselWaterL.vessel).toBeCloseTo(boyleL(24, 130, 300), 3)
  })
})

describe('the vessel serves the taps before the pump starts', () => {
  it('delivers what the formula says between the charged pressure and the start pressure', () => {
    const d = rig({ volumeL: 50, prechargeKPa: 130 })
    let s = charged(d)
    const fullKPa = vessel(solve(d, s)).pressureKPa!
    const w0 = s.vesselWaterL.vessel
    expect(w0).toBeCloseTo(boyleL(50, 130, fullKPa), 1)
    s = settle(d, setControl(s, 'tap', true)).state
    let delivered = 0
    let started: SimState | null = null
    for (let i = 0; i < 4000 && !started; i++) {
      const r = advanceWithTotals(d, s, 0.1)
      s = r.state
      delivered += r.totals.outletsL
      const ev = r.events.find((e) => e.label === 'Pump with controller started by itself')
      if (ev) started = ev.state
    }
    expect(started).not.toBeNull()
    const expected = boyleL(50, 130, fullKPa) - boyleL(50, 130, START_KPA)
    expect(Math.abs(delivered - expected) / expected).toBeLessThan(0.02)
    // The vessel's own reading says the same.
    expect(Math.abs(w0 - started!.vesselWaterL.vessel - expected) / expected).toBeLessThan(0.02)
  })

  it('runs the whole cycle: serve, start at the start pressure, refill, stop, then stand by for an hour', () => {
    const d = rig({ volumeL: 50, prechargeKPa: 130 })
    let s = charged(d)
    const fullL = s.vesselWaterL.vessel
    let r = settle(d, setControl(s, 'tap', true))
    s = r.state
    expect(r.events).toEqual([])
    expect(pump(solve(d, s)).running).toBe(false)
    expect(outlet(solve(d, s), 'tap')).toBeGreaterThan(5)
    const labels: string[] = []
    let startedAtKPa = NaN
    for (let t = 0; t < 600 && !labels.includes('Pump with controller started by itself'); t++) {
      const a = advanceWithEvents(d, s, 0.5)
      s = a.state
      for (const e of a.events) labels.push(e.label)
      if (a.events.some((e) => e.label === 'Pump with controller started by itself')) startedAtKPa = vessel(solve(d, s)).pressureKPa!
    }
    expect(labels).toEqual(['Pump with controller started by itself'])
    expect(startedAtKPa).toBeGreaterThan(START_KPA - 1)
    expect(startedAtKPa).toBeLessThan(START_KPA + 2)
    expect(pump(solve(d, s)).running).toBe(true)
    expect(s.vesselWaterL.vessel).toBeLessThan(fullL)
    // The pump feeds the tap and fills the vessel at the same time.
    s = advanceWithEvents(d, s, 5).state
    const mid = solve(d, s)
    expect(outlet(mid, 'tap')).toBeGreaterThan(5)
    expect(vessel(mid).flowLMin).toBeGreaterThan(0)
    // Taps shut: the pump keeps running while the vessel fills, then stops by itself.
    s = settle(d, setControl(s, 'tap', false)).state
    expect(pump(solve(d, s)).running).toBe(true)
    const after = advanceWithEvents(d, s, 300)
    expect(after.events.map((e) => e.label)).toEqual(['Pump with controller stopped: no flow'])
    expect(pump(solve(d, after.state)).running).toBe(false)
    expect(after.state.vesselWaterL.vessel).toBeCloseTo(fullL, 0)
    // An hour untouched: nothing happens.
    const hour = advanceWithEvents(d, after.state, 3600)
    expect(hour.events).toEqual([])
    expect(pump(solve(d, hour.state)).running).toBe(false)
    expect(hour.state.vesselWaterL.vessel).toBeCloseTo(after.state.vesselWaterL.vessel, 6)
  })

  it('serves a toilet flush from a 24 L vessel alone, with the pump never starting', () => {
    const d = rig({ volumeL: 24, prechargeKPa: 130 }, { toilet: true })
    let s = charged(d)
    s = flushToilet(d, s, 'toilet')
    const w0 = s.vesselWaterL.vessel
    const r = advanceWithEvents(d, settle(d, s).state, 600)
    expect(r.events).toEqual([])
    expect(pump(solve(d, r.state)).running).toBe(false)
    expect(r.state.cisternToGoL?.toilet ?? 0).toBe(0)
    expect(w0 - r.state.vesselWaterL.vessel).toBeCloseTo(CONFIG.partDefaults.toilet.cisternL, 1)
  })
})

describe('water is conserved and the steps do not matter', () => {
  it('accounts for every millilitre over a long run of taps opening and closing', () => {
    const d = rig({ volumeL: 50, prechargeKPa: 130 })
    let s = charged(d)
    const tank0 = s.tankVolumeL.tank
    const w0 = s.vesselWaterL.vessel
    let out = 0
    let open = false
    for (let i = 0; i < 400; i++) {
      // Open and close at uneven times, from a fixed pattern.
      if (i % 7 === 0 || i % 11 === 3) {
        open = !open
        s = settle(d, setControl(s, 'tap', open)).state
      }
      const r = advanceWithTotals(d, s, 4 + (i % 5) * 3)
      s = r.state
      out += r.totals.outletsL
    }
    expect(out).toBeGreaterThan(100)
    const gone = tank0 - s.tankVolumeL.tank
    expect(Math.abs(gone - (out + (s.vesselWaterL.vessel - w0)))).toBeLessThan(1e-3)
  })

  it('gives the same answer in one call as in many', () => {
    const d = rig({ volumeL: 50, prechargeKPa: 130 })
    const base = settle(d, setControl(charged(d), 'tap', true)).state
    const once = advanceWithEvents(d, base, 120).state
    let many = base
    for (let i = 0; i < 120; i++) many = advanceWithEvents(d, many, 1).state
    let fine = base
    for (let i = 0; i < 1200; i++) fine = advanceWithEvents(d, fine, 0.1).state
    for (const other of [many, fine]) {
      expect(other.vesselWaterL.vessel).toBeCloseTo(once.vesselWaterL.vessel, 1)
      expect(other.tankVolumeL.tank).toBeCloseTo(once.tankVolumeL.tank, 1)
      expect(other.controllers.pump.running).toBe(once.controllers.pump.running)
    }
  })

  it('gives the same answer at 1x and at 600x in the Test tab', () => {
    const d = rig({ volumeL: 50, prechargeKPa: 130 })
    const go = (speed: number, frames: number) => {
      const run = R.startRun(d)
      run.state = settle(d, setControl(charged(d), 'tap', true)).state
      R.setSpeed(run, speed)
      for (let i = 0; i < frames; i++) R.tick(run, 50)
      return run.state
    }
    const slow = go(1, 1200) // 60 s at 1x, in 50 ms frames
    const fast = go(600, 2) // 60 s at 600x, in two frames
    expect(fast.tS).toBeCloseTo(slow.tS, 6)
    expect(fast.vesselWaterL.vessel).toBeCloseTo(slow.vesselWaterL.vessel, 1)
    expect(fast.tankVolumeL.tank).toBeCloseTo(slow.tankVolumeL.tank, 1)
    expect(fast.controllers.pump.running).toBe(slow.controllers.pump.running)
  })
})

describe('faults and findings', () => {
  /** Mains, a check valve, then a vessel and the tank's inlet on the house side of it. */
  const wrongSide = () =>
    doc(
      [
        part('mains', 'mains', 0, 0, { pressureKPa: 400 }),
        part('checkValve', 'check', 4, 0),
        part('junction', 'j', 8, 0),
        part('bladderTank', 'vessel', 8, 0, { volumeL: 24 }),
        part('tank', 'tank', 14, 0, { capacityL: 2500, startLevelPct: 20 }),
      ],
      [
        ['mains.out', 'check.in', 'thick', 3],
        ['check.out', 'j.j', 'thick', 3],
        ['j.j', 'vessel.port', 'thick', 1],
        ['j.j', 'tank.inlet', 'thick', 3],
      ],
    )

  it('drains into the tank when the check valve is on the wrong side, and says so', () => {
    const d = wrongSide()
    let s = settle(d, initialState(d)).state
    const w0 = s.vesselWaterL.vessel
    expect(w0).toBeGreaterThan(5)
    s = settle(d, setControl(s, 'mains', false)).state
    const sol = solve(d, s)
    expect(vessel(sol).flowLMin).toBeLessThan(-1)
    expect(sol.findings.find((f) => f.code === 'vessel-draining')?.level).toBe('warning')
    const tank0 = s.tankVolumeL.tank
    const r = advanceWithEvents(d, s, 600)
    expect(r.state.vesselWaterL.vessel).toBe(0)
    expect(r.state.tankVolumeL.tank - tank0).toBeCloseTo(w0, 2)
    expect(r.events.map((e) => e.label)).toContain('Bladder tank ran empty')
  })

  it('warns when the pressure is above the rating and when the pre-charge is not below the start pressure', () => {
    const over = onMains(700, 24, 130)
    const rated = { ...over, parts: over.parts.map((p) => (p.type === 'bladderTank' ? { ...p, props: { ...p.props, ratedKPa: 500 } } : p)) } as ProjectDoc
    const sol = solve(rated, settle(rated, initialState(rated)).state)
    expect(sol.findings.map((f) => f.code)).toContain('vessel-over-rated')
    const high = rig({ prechargeKPa: START_KPA + 20 })
    const codes = solve(high, settle(high, initialState(high)).state).findings.map((f) => f.code)
    expect(codes).toContain('vessel-precharge-high')
    const fine = rig({ prechargeKPa: 100 })
    expect(solve(fine, settle(fine, initialState(fine)).state).findings.map((f) => f.code)).not.toContain('vessel-precharge-high')
    // A note says what it holds.
    const noted = solve(rated, settle(rated, initialState(rated)).state).findings.find((f) => f.code === 'vessel-holding')
    expect(noted?.level).toBe('note')
    expect(noted?.text).toMatch(/L of water/)
  })
})
