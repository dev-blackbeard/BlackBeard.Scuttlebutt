// The pump with a controller: it starts when the pressure at its outlet falls below the start
// pressure, runs while water flows, and stops after the stop delay once the flow has stopped.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import type { ProjectDoc } from '../../src/shared/model'
import { autoSampleDoc } from '../../src/shared/sample'
import { advanceWithEvents, advanceWithTotals, engine } from '../../src/shared/sim'
import type { SimState, Solution } from '../../src/shared/sim/types'
import { takeOut } from './edit'
import { doc, part } from './helpers'

const { initialState, solve, setControl, settle, setTankVolume } = engine
const set = (state: SimState, changes: Record<string, boolean>) => Object.entries(changes).reduce((s, [id, v]) => setControl(s, id, v), state)
/** What the Test tab does after every switch: flip it, then let the controllers react. */
const flip = (d: ProjectDoc, state: SimState, changes: Record<string, boolean>) => settle(d, set(state, changes))
const start = (d: ProjectDoc) => settle(d, initialState(d)).state
const reading = (s: Solution, id = 'pump') => {
  const r = s.parts[id]
  if (r.type !== 'autoPump') throw new Error(`${id} is a ${r.type}`)
  return r
}
const codes = (s: Solution) => s.findings.map((f) => f.code)
const STOP_DELAY_S = CONFIG.partDefaults.autoPump.stopDelayS

describe('the pump with a controller, in the second sample', () => {
  it('stands by with the mains on, and the mains feeds the house', () => {
    const d = autoSampleDoc()
    const s = solve(d, flip(d, start(d), { 'tap-kitchen': true }).state)
    expect(reading(s)).toMatchObject({ power: true, running: false, standingBy: true })
    expect(s.parts['tap-kitchen']).toMatchObject({ type: 'outlet', open: true })
    expect((s.parts['tap-kitchen'] as { flowLMin: number }).flowLMin).toBeGreaterThan(10)
    expect(reading(s).flowLMin).toBe(0)
    expect(s.findings.find((f) => f.code === 'autopump-standing-by')?.text).toMatch(/^Pump is standing by: the pipes after it are at \d+ kPa, above its start pressure of 150 kPa\./)
  })

  it('stays off when the mains is cut with every tap closed: the bypass check valve holds the pressure in', () => {
    const d = autoSampleDoc()
    const { state, events } = flip(d, start(d), { mains: false })
    expect(events).toEqual([])
    const s = solve(d, state)
    expect(reading(s)).toMatchObject({ running: false, standingBy: true, holding: true })
    expect(reading(s).outletKPa!).toBeGreaterThan(350)
    expect(s.findings.find((f) => f.code === 'autopump-standing-by')?.text).toMatch(/^Pump is standing by: the pipes after it hold \d+ kPa, above its start pressure of 150 kPa\./)
    expect(codes(s)).toContain('check-valve-holding')
    // Time passes and nothing happens.
    const later = advanceWithEvents(d, state, 1800)
    expect(later.events).toEqual([])
    expect(later.state.controllers.pump.running).toBe(false)
    expect(reading(solve(d, later.state)).outletKPa!).toBeGreaterThan(350)
  })

  it('starts at once when a tap opens, and the house runs on the tank', () => {
    const d = autoSampleDoc()
    const cut = flip(d, start(d), { mains: false }).state
    const opened = flip(d, cut, { 'tap-kitchen': true })
    expect(opened.events.map((e) => e.label)).toEqual(['Pump started by itself'])
    expect(opened.events[0].tS).toBe(0)
    const s = solve(d, opened.state)
    expect(reading(s)).toMatchObject({ running: true, standingBy: false })
    expect((s.parts['tap-kitchen'] as { flowLMin: number }).flowLMin).toBeGreaterThan(10)
    const tank = s.parts.tank as { outletFlowLMin: number }
    expect(tank.outletFlowLMin).toBeCloseTo(reading(s).flowLMin, 6)
    expect(codes(s)).not.toContain('mains-backflow')
    expect(codes(s)).not.toContain('pump-recirculating')
  })

  it('stops about ten seconds after the tap is closed, and the house then holds the pump\'s pressure', () => {
    const d = autoSampleDoc()
    let s = flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state
    s = advanceWithEvents(d, s, 60).state
    expect(s.controllers.pump.running).toBe(true)
    s = flip(d, s, { 'tap-kitchen': false }).state
    const closedAt = s.tS
    // Just before the delay it is still running.
    const before = advanceWithEvents(d, s, STOP_DELAY_S - 0.5)
    expect(before.events).toEqual([])
    expect(before.state.controllers.pump.running).toBe(true)
    // And it stops exactly on the delay, whatever the step.
    const after = advanceWithEvents(d, s, 30)
    expect(after.events.map((e) => e.label)).toEqual(['Pump stopped: no flow'])
    expect(after.events[0].tS).toBeCloseTo(closedAt + STOP_DELAY_S, 9)
    expect(after.events[0].state.controllers.pump.running).toBe(false)
    expect(after.state.controllers.pump.running).toBe(false)
    const held = solve(d, after.state)
    expect(reading(held)).toMatchObject({ running: false, standingBy: true, holding: true })
    // The pump's shut-off pressure (450) on top of the tank's head, not the mains' 400.
    expect(reading(held).outletKPa!).toBeGreaterThan(450)
    // The house pipes are still, not dry. (The street side, with the mains off, has run dry.)
    expect(held.pipes['p-pump-house'].status).toBe('still')
    expect(held.findings.find((f) => f.code === 'no-supply')?.pipeIds ?? []).not.toContain('p-pump-house')
  })

  it('stops at the same moment however the time is cut up', () => {
    const d = autoSampleDoc()
    const ready = flip(d, flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state, { 'tap-kitchen': false }).state
    const stopTimes = [30, 1, 0.37, 7.3].map((slice) => {
      let s = ready
      let stoppedAt = NaN
      for (let t = 0; t < 30 - 1e-9; t += slice) {
        const r = advanceWithEvents(d, s, Math.min(slice, 30 - t))
        s = r.state
        for (const e of r.events) if (e.label.endsWith('stopped: no flow')) stoppedAt = e.tS
      }
      return stoppedAt
    })
    for (const at of stopTimes) expect(at).toBeCloseTo(STOP_DELAY_S, 6)
  })

  it('keeps running while flow goes on, and the delay starts again when the flow does', () => {
    const d = autoSampleDoc()
    let s = flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state
    s = flip(d, advanceWithEvents(d, s, 100).state, { 'tap-kitchen': false }).state
    s = advanceWithEvents(d, s, 6).state
    expect(s.controllers.pump.lowFlowS).toBeCloseTo(6, 9)
    s = flip(d, s, { 'tap-kitchen': true }).state
    s = advanceWithEvents(d, s, 30).state
    expect(s.controllers.pump.running).toBe(true)
    expect(s.controllers.pump.lowFlowS).toBe(0)
  })

  it('is switched off by its switch: it stays off, and says so', () => {
    const d = autoSampleDoc()
    const cut = flip(d, start(d), { mains: false, pump: false }).state
    const s = solve(d, flip(d, cut, { 'tap-kitchen': true }).state)
    expect(reading(s)).toMatchObject({ power: false, running: false, standingBy: false, failed: false })
    expect((s.parts['tap-kitchen'] as { flowLMin: number }).flowLMin).toBe(0)
    expect(s.findings.find((f) => f.code === 'autopump-off')?.text).toBe('Pump is switched off.')
    // Switching it off while it runs stops it at once, with nothing to say about it.
    const running = flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state
    expect(running.controllers.pump.running).toBe(true)
    expect(flip(d, running, { pump: false }).state.controllers.pump.running).toBe(false)
    expect(flip(d, running, { pump: false }).events).toEqual([])
  })

  it('stops for lack of water and goes into failure: it stays stopped until it is reset', () => {
    const d = autoSampleDoc()
    // A nearly empty tank, mains off, a tap open: the pump runs the tank dry.
    let s = flip(d, start(d), { mains: false }).state
    s = setTankVolume(d, s, 'tank', 5)
    s = flip(d, s, { 'tap-kitchen': true }).state
    expect(s.controllers.pump.running).toBe(true)
    const r = advanceWithEvents(d, s, 120)
    expect(r.events.map((e) => e.label)).toEqual(['Pump stopped: no water'])
    expect(r.state.controllers.pump).toMatchObject({ running: false, failed: true })
    expect(r.state.tankVolumeL.tank).toBe(0)
    const dry = solve(d, r.state)
    expect(reading(dry)).toMatchObject({ running: false, failed: true, standingBy: false })
    expect(dry.findings.find((f) => f.code === 'autopump-failed')?.text).toMatch(/^Pump has stopped: no water to pump\. It stays stopped until it is reset\./)
    expect(codes(dry)).not.toContain('pump-running-dry')
    // Time passes and it stays stopped.
    expect(advanceWithEvents(d, r.state, 600).events).toEqual([])
    // Water comes back: it stays in failure.
    const back = settle(d, setTankVolume(d, r.state, 'tank', 500))
    expect(back.events).toEqual([])
    expect(back.state.controllers.pump).toMatchObject({ running: false, failed: true })
    expect(reading(solve(d, back.state)).failed).toBe(true)
    expect(advanceWithEvents(d, back.state, 60).state.controllers.pump.running).toBe(false)
  })

  it('is reset by Reset: it tries again, starts if there is water, and fails again if there is none', () => {
    const d = autoSampleDoc()
    let s = flip(d, start(d), { mains: false }).state
    s = setTankVolume(d, s, 'tank', 5)
    s = advanceWithEvents(d, flip(d, s, { 'tap-kitchen': true }).state, 120).state
    expect(s.controllers.pump.failed).toBe(true)
    // Reset with no water: it starts and fails again at once.
    const empty = settle(d, engine.resetController(s, 'pump'))
    expect(empty.events.map((e) => e.label)).toEqual(['Pump started by itself', 'Pump stopped: no water'])
    expect(empty.state.controllers.pump).toMatchObject({ running: false, failed: true })
    // Reset with water: it runs.
    const filled = setTankVolume(d, empty.state, 'tank', 500)
    const ok = settle(d, engine.resetController(filled, 'pump'))
    expect(ok.events.map((e) => e.label)).toEqual(['Pump started by itself'])
    expect(ok.state.controllers.pump).toMatchObject({ running: true, failed: false })
    // A Reset on a pump that is not in failure changes nothing.
    expect(engine.resetController(ok.state, 'pump')).toBe(ok.state)
  })

  it('is cleared of failure by switching it off and on', () => {
    const d = autoSampleDoc()
    let s = flip(d, start(d), { mains: false }).state
    s = setTankVolume(d, s, 'tank', 5)
    s = advanceWithEvents(d, flip(d, s, { 'tap-kitchen': true }).state, 120).state
    s = setTankVolume(d, s, 'tank', 500)
    expect(s.controllers.pump.failed).toBe(true)
    s = flip(d, s, { pump: false }).state
    expect(s.controllers.pump.failed).toBe(false)
    const on = flip(d, s, { pump: true })
    expect(on.events.map((e) => e.label)).toEqual(['Pump started by itself'])
    expect(on.state.controllers.pump.running).toBe(true)
  })

  it('starts at once, and sends water back into the street, with both check valves taken out', () => {
    const d = takeOut(takeOut(autoSampleDoc(), 'c-bypass'), 'c-mains')
    const cut = flip(d, start(d), { mains: false })
    expect(cut.events.map((e) => e.label)).toEqual(['Pump started by itself'])
    expect(cut.events[0].tS).toBe(0)
    const s = solve(d, cut.state)
    expect(reading(s).running).toBe(true)
    expect(s.parts.mains).toMatchObject({ type: 'mains', backflow: true })
    expect(codes(s)).toContain('mains-backflow')
    expect(s.findings.find((f) => f.code === 'mains-backflow')?.text).toMatch(/^Water is going back into the mains at \d+ L\/min\.$/)
  })

  it('with only the bypass check valve taken out, runs on and sends water round into its own tank', () => {
    const d = takeOut(autoSampleDoc(), 'c-bypass')
    const cut = flip(d, start(d), { mains: false })
    expect(cut.events.map((e) => e.label)).toEqual(['Pump started by itself'])
    const s = solve(d, cut.state)
    expect(reading(s).running).toBe(true)
    expect(codes(s)).toContain('pump-recirculating')
    // The mains check valve keeps it out of the street.
    expect(codes(s)).not.toContain('mains-backflow')
    expect(s.parts['c-mains']).toMatchObject({ type: 'checkValve', holding: true })
    // The water goes round and round, so the flow never stops and the pump never stops.
    const later = advanceWithEvents(d, cut.state, 600)
    expect(later.events).toEqual([])
    expect(later.state.controllers.pump.running).toBe(true)
    expect(reading(solve(d, later.state)).flowLMin).toBeGreaterThan(10)
  })

  it('with only the bypass check valve taken out and a full tank, has no way out and stays off', () => {
    const d = takeOut(autoSampleDoc(), 'c-bypass')
    const full = setTankVolume(d, start(d), 'tank', 2500)
    const cut = flip(d, full, { mains: false })
    expect(cut.events).toEqual([])
    expect(reading(solve(d, cut.state))).toMatchObject({ running: false, standingBy: true })
  })

  it('shows every sort of finding in words that a person can use', () => {
    const d = autoSampleDoc()
    const texts = (s: SimState) => solve(d, s).findings.map((f) => f.text)
    expect(texts(start(d)).some((t) => t.startsWith('Pump is standing by'))).toBe(true)
    expect(texts(flip(d, start(d), { pump: false }).state)).toContain('Pump is switched off.')
  })
})

describe('a pump too weak for its start pressure', () => {
  // Tank, pump with controller, closed tap. The pump adds 100 kPa, but it starts below 150 kPa.
  const weak = () =>
    doc(
      [part('tank', 'tank', 0, 0), part('autoPump', 'pump', 8, 0, { shutOffKPa: 100, startKPa: 150, stopDelayS: 10 }), part('tap', 'tap', 14, 0)],
      [
        ['tank.outlet', 'pump.in', 'thick', 3],
        ['pump.out', 'tap.in', 'thick', 3],
      ],
    )

  it('starts again every time it stops, at the rhythm of the stop delay, and says why', () => {
    const d = weak()
    const first = settle(d, initialState(d))
    expect(first.events.map((e) => e.label)).toEqual(['Pump with controller started by itself'])
    const run = advanceWithEvents(d, first.state, 35)
    const stops = run.events.filter((e) => e.label.endsWith('stopped: no flow')).map((e) => e.tS)
    const starts = run.events.filter((e) => e.label.endsWith('started by itself')).map((e) => e.tS)
    expect(stops.length).toBe(3)
    stops.forEach((t, i) => expect(t).toBeCloseTo(10 * (i + 1), 6))
    // Each stop is followed by a start in the same instant.
    expect(starts).toEqual(stops)
    expect(run.state.controllers.pump.running).toBe(true)
    const s = solve(d, run.state)
    const text = s.findings.find((f) => f.code === 'autopump-cycling')?.text
    expect(text).toMatch(/^Pump with controller keeps starting again\. It can only raise the pressure to \d+ kPa, which is not above its start pressure of 150 kPa\./)
  })

  it('does not call a pump that can lift the pressure above its start pressure weak', () => {
    const d = autoSampleDoc()
    const s = solve(d, flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state)
    expect(codes(s)).not.toContain('autopump-cycling')
  })
})

describe('a pump whose maximum pressure is too near its start pressure', () => {
  const withProps = (props: object) =>
    doc(
      [part('tank', 'tank', 0, 0), part('autoPump', 'pump', 8, 0, props), part('tap', 'tap', 14, 0)],
      [
        ['tank.outlet', 'pump.in', 'thick', 3],
        ['pump.out', 'tap.in', 'thick', 3],
      ],
    )
  const weakCodes = (d: ProjectDoc) => codes(solve(d, settle(d, initialState(d)).state))

  it('is warned about, even before it cycles', () => {
    // 250 kPa is more than the 150 kPa it starts at, so it does not cycle, but it is under 100 kPa clear.
    const d = withProps({ shutOffKPa: 240, startKPa: 150 })
    expect(weakCodes(d)).toContain('autopump-weak')
    expect(weakCodes(d)).not.toContain('autopump-cycling')
    const text = solve(d, settle(d, initialState(d)).state).findings.find((f) => f.code === 'autopump-weak')?.text
    expect(text).toBe('Pump with controller may be too weak for its start pressure. Its maximum pressure of 240 kPa is less than 100 kPa above its start pressure of 150 kPa.')
  })

  it('is not warned about when there is 100 kPa to spare, as with the defaults', () => {
    expect(weakCodes(withProps({ shutOffKPa: 250, startKPa: 150 }))).not.toContain('autopump-weak')
    expect(weakCodes(autoSampleDoc())).not.toContain('autopump-weak')
  })
})

describe('the controller keeps the engine\'s rules', () => {
  it('gives the same answer for the same inputs', () => {
    const d = autoSampleDoc()
    const a = advanceWithEvents(d, flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state, 45)
    const b = advanceWithEvents(d, flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state, 45)
    expect(b).toEqual(a)
  })

  it('never creates or loses water, with the controller starting and stopping the pump', () => {
    const d = autoSampleDoc()
    const total = (s: SimState) => Object.values(s.tankVolumeL).reduce((x, y) => x + y, 0)
    let s = start(d)
    const before = total(s)
    const sum = { mainsInL: 0, mainsBackL: 0, outletsL: 0, overflowL: 0 }
    const run = (seconds: number) => {
      const r = advanceWithTotals(d, s, seconds)
      s = r.state
      for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += r.totals[key]
    }
    run(600)
    s = flip(d, s, { mains: false, 'tap-kitchen': true }).state
    run(300)
    s = flip(d, s, { 'tap-kitchen': false }).state
    run(300)
    s = flip(d, s, { shower: true }).state
    run(900)
    const accounted = sum.mainsInL - sum.mainsBackL - sum.outletsL - sum.overflowL
    expect(sum.outletsL).toBeGreaterThan(100)
    expect(Math.abs(total(s) - before - accounted)).toBeLessThan(1e-6 * (sum.mainsInL + sum.outletsL))
  })

  it('carries the controller in the state, so the timeline can bring it back', () => {
    const d = autoSampleDoc()
    const running = flip(d, flip(d, start(d), { mains: false }).state, { 'tap-kitchen': true }).state
    const copy = JSON.parse(JSON.stringify(running)) as SimState
    expect(copy.controllers.pump.running).toBe(true)
    // The same state gives the same answer (the solver's tolerance aside).
    expect(reading(solve(d, copy)).outletKPa).toBeCloseTo(reading(solve(d, running)).outletKPa!, 6)
    expect(solve(d, copy).findings.map((f) => f.text)).toEqual(solve(d, running).findings.map((f) => f.text))
  })
})
