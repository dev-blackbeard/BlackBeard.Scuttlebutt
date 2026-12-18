// Time: water is never created or lost, the answer does not depend on how time is cut up, and
// it is fast enough for the live view.
import { describe, expect, it } from 'vitest'
import type { ProjectDoc } from '../../src/shared/model'
import { sampleDoc } from '../../src/shared/sample'
import { advance, advanceWithTotals, engine } from '../../src/shared/sim'
import type { SimState } from '../../src/shared/sim/types'
import { takeOut } from './edit'
import { doc, part } from './helpers'

const { initialState, setControl, solve } = engine
const set = (state: SimState, changes: Record<string, boolean>) => Object.entries(changes).reduce((s, [id, v]) => setControl(s, id, v), state)
const stored = (s: SimState) => Object.values(s.tankVolumeL).reduce((a, b) => a + b, 0)

/** The sample with no check valves on the mains side and no float valve on the main tank. */
function leakySample(): ProjectDoc {
  const d = takeOut(takeOut(sampleDoc(), 'c-mains'), 'c-bypass')
  return { ...d, parts: d.parts.map((p) => (p.id === 'tank' && p.type === 'tank' ? { ...p, props: { ...p.props, floatValve: false } } : p)) }
}

describe('water is never created or lost', () => {
  it('over a long run with every kind of water in and out', () => {
    // Six hours: the mains fills the tank until it overflows (no float valve) with taps open;
    // then the mains fails and the pump pushes water back into the street (no check valves)
    // and round into the tank; then the garden tap and the transfer valve drain it down.
    const d = leakySample()
    let s = set(initialState(d), { 'tap-kitchen': true, shower: true })
    const before = stored(s)
    const sum = { mainsInL: 0, mainsBackL: 0, outletsL: 0, overflowL: 0 }
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 300) {
        const r = advanceWithTotals(d, s, 300)
        s = r.state
        for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += r.totals[key]
      }
    }
    run(2 * 3600)
    expect(sum.overflowL).toBeGreaterThan(100)
    s = set(s, { mains: false, pump: true })
    run(3600)
    expect(sum.mainsBackL).toBeGreaterThan(100)
    s = set(s, { pump: false, garden: true, 'v-transfer': true })
    run(3 * 3600)
    const change = stored(s) - before
    const accounted = sum.mainsInL - sum.mainsBackL - sum.outletsL - sum.overflowL
    expect(Math.abs(change - accounted)).toBeLessThan(1e-6 * (sum.mainsInL + sum.mainsBackL + sum.outletsL))
  })

  it('agrees with adding up the flows the solver reports, second by second', () => {
    // An independent account: read the flows from solve() every second and add them up by the
    // trapezium rule. Steps of one second are small next to how fast anything changes here.
    const d = leakySample()
    let s = set(initialState(d), { mains: false, pump: true, 'tap-kitchen': true, garden: true })
    const flows = (state: SimState) => {
      const sol = solve(d, state)
      let net = 0
      for (const r of Object.values(sol.parts)) {
        if (r.type === 'mains') net += r.flowLMin
        if (r.type === 'outlet') net -= r.flowLMin
        if (r.type === 'tank') net -= r.overflowLMin
      }
      return net / 60
    }
    const before = stored(s)
    let added = 0
    let rate = flows(s)
    for (let t = 0; t < 600; t++) {
      s = advance(d, s, 1)
      const next = flows(s)
      added += (rate + next) / 2
      rate = next
    }
    expect(Math.abs(added)).toBeGreaterThan(100)
    expect(stored(s) - before).toBeCloseTo(added, 1)
  })
})

describe('the answer does not depend on how time is cut up', () => {
  const cases: [string, () => ProjectDoc, (s: SimState) => SimState][] = [
    ['the sample filling, with the kitchen tap open', sampleDoc, (s) => set(s, { 'tap-kitchen': true })],
    ['the sample on the pump', sampleDoc, (s) => set(s, { mains: false, pump: true, 'tap-kitchen': true, shower: true })],
    ['the sample draining to the garden and the lower tank', sampleDoc, (s) => set(s, { mains: false, garden: true, 'v-transfer': true })],
    ['the sample with no check valves and no float valve', leakySample, (s) => set(s, { mains: false, pump: true, 'tap-kitchen': true })],
    [
      'two tanks levelling out',
      () =>
        doc(
          [part('tank', 'a', 0, 0.5, { capacityL: 500, heightM: 1, startLevelPct: 90 }), part('tank', 'b', 20, 0, { capacityL: 500, heightM: 1, startLevelPct: 5 })],
          [['a.outlet', 'b.outlet', 'thin', 2]],
        ),
      (s) => s,
    ],
  ]
  for (const [name, build, setUp] of cases) {
    it(`one hour at once or a second at a time: ${name}`, () => {
      const d = build()
      const start = setUp(initialState(d))
      const once = advance(d, start, 3600)
      let bySecond = start
      for (let i = 0; i < 3600; i++) bySecond = advance(d, bySecond, 1)
      let byOdd = start
      for (let i = 0; i < 3600 / 7.2; i++) byOdd = advance(d, byOdd, 7.2)
      expect(bySecond.tS).toBeCloseTo(3600, 6)
      for (const p of d.parts) {
        if (p.type !== 'tank') continue
        const tolL = 0.001 * p.props.capacityL
        expect(Math.abs(once.tankVolumeL[p.id] - bySecond.tankVolumeL[p.id])).toBeLessThan(tolL)
        expect(Math.abs(once.tankVolumeL[p.id] - byOdd.tankVolumeL[p.id])).toBeLessThan(tolL)
      }
    })
  }
})

describe('fast enough for the live view', () => {
  const time = (fn: () => void) => {
    const t0 = performance.now()
    fn()
    return performance.now() - t0
  }
  const states: [string, (d: ProjectDoc) => SimState][] = [
    ['at the start', (d) => initialState(d)],
    ['on the pump', (d) => set(initialState(d), { mains: false, pump: true, 'tap-kitchen': true, shower: true })],
    ['transferring', (d) => set(initialState(d), { 'v-transfer': true, garden: true })],
  ]
  for (const [name, setUp] of states) {
    it(`the sample ${name}: 10 s in well under 4 ms, 600 s in under 50 ms`, () => {
      const d = sampleDoc()
      let s = setUp(d)
      s = advance(d, s, 10) // warm up
      const n10 = 300
      const ms10 = time(() => {
        for (let i = 0; i < n10; i++) s = advance(d, s, 10)
      })
      const n600 = 30
      const ms600 = time(() => {
        for (let i = 0; i < n600; i++) s = advance(d, s, 600)
      })
      console.log(`sample ${name}: advance 10 s ${(ms10 / n10).toFixed(3)} ms, 600 s ${(ms600 / n600).toFixed(2)} ms on average`)
      expect(ms10 / n10).toBeLessThan(2)
      expect(ms600 / n600).toBeLessThan(50)
    })
  }
})
