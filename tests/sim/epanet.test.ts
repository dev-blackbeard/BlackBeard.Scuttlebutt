// The same networks through the engine and through EPANET, answers compared.
//
// Both use Darcy-Weisbach with Swamee-Jain in turbulent flow and 64/Re in laminar flow. They
// differ in the band between (Re 2000 to 4000), where EPANET uses Dunlop's cubic and the engine a
// cubic matched in slope, and in the engine making square-law losses straight below 0.01 L/min.
// Flows agree to within 0.5% (or 0.02 L/min) and pressures to within 0.5 kPa.
import { describe, expect, it } from 'vitest'
import type { ProjectDoc } from '../../src/shared/model'
import { sampleDoc } from '../../src/shared/sample'
import { engine } from '../../src/shared/sim'
import type { SimState } from '../../src/shared/sim/types'
import { takeOut } from './edit'
import { runEpanet } from './epanet'
import { doc, part } from './helpers'

const { initialState, setControl, solve } = engine
const set = (state: SimState, changes: Record<string, boolean>) => Object.entries(changes).reduce((s, [id, v]) => setControl(s, id, v), state)

/** The largest differences found, for the hand-over note. */
const worst = { flowPct: 0, flowLMin: 0, pressureKPa: 0 }

async function compare(d: ProjectDoc, state: SimState = initialState(d)) {
  const ours = solve(d, state)
  const theirs = await runEpanet(d, state)
  for (const [id, q] of Object.entries(theirs.pipeFlowLMin)) {
    const mine = ours.pipes[id].flowLMin
    const diff = Math.abs(mine - q)
    worst.flowLMin = Math.max(worst.flowLMin, diff)
    if (Math.abs(q) > 1) worst.flowPct = Math.max(worst.flowPct, (100 * diff) / Math.abs(q))
    expect(diff, `pipe ${id}: engine ${mine}, EPANET ${q}`).toBeLessThan(Math.max(0.02, 0.005 * Math.abs(q)))
  }
  for (const [key, p] of Object.entries(theirs.pressureKPa)) {
    const mine = ours.pressuresKPa[key]
    if (mine === null || p < 0) continue
    worst.pressureKPa = Math.max(worst.pressureKPa, Math.abs(mine - p))
    expect(Math.abs(mine - p), `${key}: engine ${mine}, EPANET ${p}`).toBeLessThan(0.5)
  }
  return ours
}

describe('the engine against EPANET', () => {
  it('one pipe from the mains to an open tap', async () => {
    await compare(doc([part('mains', 'm', 0, 0, { pressureKPa: 300 }), part('tap', 't', 12, 0, { openAtStart: true })], [['m.out', 't.in', 'thick', 10]]))
  })

  it('gravity feed from a tank', async () => {
    await compare(doc([part('tank', 'k', 0, 2, { capacityL: 1000, heightM: 1 }), part('tap', 't', 10, 0, { openAtStart: true })], [['k.outlet', 't.in', 'thin', 5]]))
  })

  it('a loop with two outlets', async () => {
    await compare(
      doc(
        [
          part('mains', 'm', 0, 0, { pressureKPa: 350 }),
          part('junction', 'a', 6, 0),
          part('junction', 'b', 12, 0),
          part('junction', 'c', 9, 3),
          part('tap', 't', 18, 0, { openAtStart: true }),
          part('shower', 'sh', 18, 2, { openAtStart: true }),
          part('gardenTap', 'g', 18, -1, { openAtStart: true }),
        ],
        [
          ['m.out', 'a.j', 'thick', 8],
          ['a.j', 'b.j', 'thin', 5],
          ['a.j', 'b.j', 'thick', 12],
          ['a.j', 'c.j', 'thin', 3],
          ['c.j', 'b.j', 'thin', 3],
          ['b.j', 't.in', 'thin', 2],
          ['c.j', 'sh.in', 'thin', 4],
          ['b.j', 'g.in', 'thick', 20],
        ],
      ),
    )
  })

  it('a pump lifting from a tank', async () => {
    await compare(
      doc(
        [part('tank', 'k', 0, 0, { capacityL: 1000, heightM: 1 }), part('pump', 'p', 8, 0, { onAtStart: true }), part('tap', 't', 16, 30, { openAtStart: true }), part('gardenTap', 'g', 16, 0, { openAtStart: true })],
        [
          ['k.outlet', 'p.in', 'thick', 1],
          ['p.out', 't.in', 'thick', 31],
          ['p.out', 'g.in', 'thin', 6],
        ],
      ),
    )
  })

  it('two supplies, one shut out by a check valve, through valves', async () => {
    const d = doc(
      [
        part('mains', 'm1', 0, 0, { pressureKPa: 400 }),
        part('mains', 'm2', 0, 4, { pressureKPa: 250 }),
        part('valve', 'v', 5, 0),
        part('checkValve', 'c', 5, 4),
        part('junction', 'j', 10, 2),
        part('tap', 't', 16, 2, { openAtStart: true }),
      ],
      [
        ['m1.out', 'v.a', 'thick', 3],
        ['v.b', 'j.j', 'thick', 6],
        ['m2.out', 'c.in', 'thick', 3],
        ['c.out', 'j.j', 'thick', 6],
        ['j.j', 't.in', 'thin', 3],
      ],
    )
    const s = await compare(d)
    expect(s.parts.c).toMatchObject({ flowLMin: 0, holding: true })
    // With the higher supply's valve shut, the check valve opens.
    await compare(d, setControl(initialState(d), 'v', false))
  })

  it('two tanks joined at the bottom', async () => {
    await compare(
      doc(
        [part('tank', 'a', 0, 1, { capacityL: 1000, heightM: 1, startLevelPct: 80 }), part('tank', 'b', 10, 0, { capacityL: 1000, heightM: 1, startLevelPct: 20 })],
        [['a.outlet', 'b.outlet', 'thick', 3]],
      ),
    )
  })

  it('the sample: filling with the house taps open', async () => {
    const d = sampleDoc()
    await compare(d, set(initialState(d), { 'tap-kitchen': true, shower: true, 'tap-hot': true, garden: true }))
  })

  it('the sample: on the pump', async () => {
    const d = sampleDoc()
    await compare(d, set(initialState(d), { mains: false, pump: true, 'tap-kitchen': true, shower: true }))
  })

  it('the sample: mains and pump both on, transfer valve open', async () => {
    const d = sampleDoc()
    await compare(d, set(initialState(d), { pump: true, 'tap-kitchen': true, 'v-transfer': true }))
  })

  it('the sample without its bypass check valve, on the pump', async () => {
    const d = takeOut(sampleDoc(), 'c-bypass')
    await compare(d, set(initialState(d), { mains: false, pump: true, 'tap-kitchen': true }))
    console.log(`Largest differences from EPANET: ${worst.flowPct.toFixed(3)}% of flow (${worst.flowLMin.toFixed(4)} L/min), ${worst.pressureKPa.toFixed(3)} kPa`)
  })
})
