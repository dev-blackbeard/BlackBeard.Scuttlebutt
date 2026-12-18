// The stories the sample project is there to tell (SPEC section 6).
import { describe, expect, it } from 'vitest'
import type { ProjectDoc } from '../../src/shared/model'
import { sampleDoc } from '../../src/shared/sample'
import { advance, engine } from '../../src/shared/sim'
import type { SimState, Solution } from '../../src/shared/sim/types'
import { takeOut } from './edit'

const { initialState, solve, setControl } = engine
const HOUSE_TAPS = ['shower', 'tap-hot', 'tap-kitchen']

function set(state: SimState, changes: Record<string, boolean>): SimState {
  return Object.entries(changes).reduce((s, [id, value]) => setControl(s, id, value), state)
}
const reading = <T extends Solution['parts'][string]['type']>(s: Solution, id: string, type: T) => {
  const r = s.parts[id]
  if (r.type !== type) throw new Error(`${id} is a ${r.type}`)
  return r as Extract<Solution['parts'][string], { type: T }>
}
const codes = (s: Solution) => s.findings.map((f) => f.code)

/** Mains off, pump on, the kitchen tap open: the house running on the tank. */
const onThePump = (doc: ProjectDoc) => set(initialState(doc), { mains: false, pump: true, 'tap-kitchen': true })

describe('the sample project', () => {
  it('1. starts with the main tank filling from the mains, and the kitchen tap runs at close to mains pressure', () => {
    const doc = sampleDoc()
    const start = solve(doc, initialState(doc))
    const tank = reading(start, 'tank', 'tank')
    expect(tank.inletFlowLMin).toBeGreaterThan(10)
    expect(tank.secondsToFull).not.toBeNull()
    expect(start.findings[0].text).toMatch(/^Main tank is filling at \d+ L\/min and will be full in /)

    const open = solve(doc, setControl(initialState(doc), 'tap-kitchen', true))
    const tap = reading(open, 'tap-kitchen', 'outlet')
    // Mains 400 kPa at 0.5 m; the tap is 0.75 m higher and loses a little in the pipes.
    expect(tap.pressureKPa!).toBeGreaterThan(0.85 * 400)
    expect(tap.flowLMin).toBeGreaterThan(12)
    expect(reading(open, 'mains', 'mains').flowLMin).toBeCloseTo(tank.inletFlowLMin + tap.flowLMin, 0)
  })

  it('2. with the mains off and the pump off, every house tap has no water', () => {
    const doc = sampleDoc()
    const s = solve(doc, set(initialState(doc), { mains: false, shower: true, 'tap-hot': true, 'tap-kitchen': true }))
    for (const id of HOUSE_TAPS) expect(s.parts[id]).toMatchObject({ flowLMin: 0, pressureKPa: null })
    const texts = s.findings.map((f) => f.text)
    expect(texts).toContain('Shower has no water.')
    expect(texts).toContain('Kitchen cold tap has no water.')
    expect(texts).toContain('Basin hot tap has no water.')
  })

  it('3. with the mains off and the pump on, the house runs on the tank and nothing goes back', () => {
    const doc = sampleDoc()
    const s = solve(doc, onThePump(doc))
    expect(reading(s, 'tap-kitchen', 'outlet').flowLMin).toBeGreaterThan(10)
    const tank = reading(s, 'tank', 'tank')
    expect(tank.outletFlowLMin).toBeCloseTo(reading(s, 'tap-kitchen', 'outlet').flowLMin, 6)
    expect(tank.inletFlowLMin).toBe(0)
    expect(tank.netFlowLMin).toBeLessThan(0)
    expect(reading(s, 'mains', 'mains')).toMatchObject({ flowLMin: 0, backflow: false })
    expect(reading(s, 'c-bypass', 'checkValve').holding).toBe(true)
    expect(codes(s)).not.toContain('mains-backflow')
    expect(codes(s)).not.toContain('pump-recirculating')
  })

  it('4. without the bypass check valve, the pump sends water round into its own tank', () => {
    const doc = takeOut(sampleDoc(), 'c-bypass')
    const s = solve(doc, onThePump(doc))
    const finding = s.findings.find((f) => f.code === 'pump-recirculating')
    expect(finding?.text).toMatch(/^Pump is sending water round into Main tank, the tank it draws from, at \d+ L\/min\.$/)
    expect(finding?.partIds).toEqual(['pump', 'tank'])
    expect(reading(s, 'tank', 'tank').inletFlowLMin).toBeGreaterThan(5)
    // The mains check valve still keeps it out of the street.
    expect(reading(s, 'mains', 'mains').backflow).toBe(false)
    expect(reading(s, 'c-mains', 'checkValve').holding).toBe(true)
  })

  it('5. without the mains check valve, the bypass check valve still keeps the water out of the street', () => {
    // The sample as drawn cannot show backflow with only the mains check valve taken out: the
    // bypass check valve passes water from the mains towards the house only, so nothing the
    // pump delivers can reach the mains side. See docs/handover/engine.md.
    const doc = takeOut(sampleDoc(), 'c-mains')
    const s = solve(doc, onThePump(doc))
    expect(reading(s, 'mains', 'mains').backflow).toBe(false)
    expect(reading(s, 'c-bypass', 'checkValve').holding).toBe(true)
  })

  it('5b. without both the mains and the bypass check valves, water goes back into the mains', () => {
    const doc = takeOut(takeOut(sampleDoc(), 'c-mains'), 'c-bypass')
    const s = solve(doc, onThePump(doc))
    const mains = reading(s, 'mains', 'mains')
    expect(mains.backflow).toBe(true)
    expect(mains.flowLMin).toBeLessThan(-10)
    const finding = s.findings.find((f) => f.code === 'mains-backflow')
    expect(finding?.text).toMatch(/^Water is going back into the mains at \d+ L\/min\.$/)
    expect(finding?.level).toBe('warning')
  })

  it('6. with only the garden tap open, the main tank drains to empty and stops', () => {
    const doc = sampleDoc()
    let s = set(initialState(doc), { mains: false, 'v-mains': false, 'v-fill': false, 'v-bypass': false, 'v-pump': false, garden: true })
    const first = reading(solve(doc, s), 'garden', 'outlet')
    expect(first.flowLMin).toBeGreaterThan(2)
    s = advance(doc, s, 12 * 3600)
    expect(s.tankVolumeL.tank).toBe(0)
    expect(s.tankVolumeL['tank-low']).toBe(100)
    const end = solve(doc, s)
    expect(reading(end, 'garden', 'outlet').flowLMin).toBe(0)
    expect(end.findings.map((f) => f.text)).toContain('Main tank is empty.')
    expect(end.findings.map((f) => f.text)).toContain('Garden tap has no water.')
    // And it stays empty.
    expect(advance(doc, s, 3600).tankVolumeL.tank).toBe(0)
  })

  it('7. with the transfer valve open, the lower tank fills until its float valve shuts', () => {
    const doc = sampleDoc()
    let s = setControl(initialState(doc), 'v-transfer', true)
    expect(reading(solve(doc, s), 'tank-low', 'tank').inletFlowLMin).toBeGreaterThan(2)
    for (let hour = 0; hour < 8; hour++) {
      s = advance(doc, s, 3600)
      expect(s.tankVolumeL['tank-low']).toBeLessThanOrEqual(1000)
    }
    const end = solve(doc, s)
    const low = reading(end, 'tank-low', 'tank')
    expect(low.floatShut).toBe(true)
    expect(low.levelPct).toBeGreaterThan(98)
    expect(low.inletFlowLMin).toBeLessThan(0.05)
    expect(end.findings.map((f) => f.text)).toContain('Lower tank is full and its float valve has shut.')
  })
})
