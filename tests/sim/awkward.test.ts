// Networks that are hard for a solver: dead ends, loops, closed valves cutting the network into
// pieces, zero flow, a pump against a closed valve, tanks joined at the bottom. For every one the
// solver must give finite answers in which the flow into every connection point equals the flow
// out of it, and every one-way element is either passing forward or shut against its heads.
import { describe, expect, it } from 'vitest'
import { blankDoc, type ProjectDoc } from '../../src/shared/model'
import { sampleDoc } from '../../src/shared/sample'
import { engine } from '../../src/shared/sim'
import { OPEN_ABOVE_M, solveHydraulics } from '../../src/shared/sim/hydraulics'
import { compiled } from '../../src/shared/sim/network'
import type { SimState } from '../../src/shared/sim/types'
import { takeOut } from './edit'
import { doc, part } from './helpers'

const { initialState, setControl, solve } = engine

function check(d: ProjectDoc, state: SimState = initialState(d)) {
  const net = compiled(d)
  const h = solveHydraulics(net, state)
  const balance = new Float64Array(net.nodes.length)
  net.links.forEach((link, k) => {
    expect(Number.isFinite(h.qM3S[k])).toBe(true)
    balance[link.from] -= h.qM3S[k]
    if (link.to >= 0) balance[link.to] += h.qM3S[k]
    const oneWay = ['checkValve', 'pump', 'mainsOff', 'tankInlet', 'tankOutlet', 'outlet'].includes(link.kind)
    if (oneWay) expect(h.qM3S[k]).toBeGreaterThanOrEqual(0)
    if (oneWay && h.used[k] && !h.open[k]) {
      const lift = link.kind === 'pump' ? link.h0 : 0
      const far = link.to < 0 ? h.sinkHeadM[k] : h.headM[link.to]
      expect(h.headM[link.from] - far + lift).toBeLessThanOrEqual(OPEN_ABOVE_M)
    }
  })
  net.nodes.forEach((_, i) => {
    if (h.supplied[i] && !h.held[i]) expect(Math.abs(balance[i])).toBeLessThan(1e-9)
    if (h.supplied[i]) expect(Number.isFinite(h.headM[i])).toBe(true)
    else expect(Number.isNaN(h.headM[i])).toBe(true)
  })
  const s = solve(d, state)
  for (const p of Object.values(s.pipes)) expect(Number.isFinite(p.flowLMin)).toBe(true)
  return s
}

const mains = (pressureKPa = 300, heightM = 0) => part('mains', 'm', 0, heightM, { pressureKPa })

describe('awkward networks', () => {
  it('an empty drawing, and parts with nothing joined', () => {
    check(blankDoc())
    const s = check(doc([mains(), part('tap', 't', 10, 0, { openAtStart: true }), part('tank', 'k', 20, 0)], []))
    expect(s.parts.t).toMatchObject({ flowLMin: 0, pressureKPa: null })
  })

  it('dead ends: stoppers and loose points', () => {
    check(
      doc(
        [mains(), part('junction', 'j', 6, 0), part('stopper', 's', 10, 2), part('valve', 'v', 10, -2), part('tap', 't', 16, 0, { openAtStart: true })],
        [
          ['m.out', 'j.j', 'thick', 3],
          ['j.j', 's.a', 'thin', 2],
          ['j.j', 'v.a', 'thin', 2],
          ['j.j', 't.in', 'thin', 4],
        ],
      ),
    )
  })

  it('loops, and the same pipe drawn twice', () => {
    const d = doc(
      [mains(), part('junction', 'a', 6, 0), part('junction', 'b', 12, 0), part('junction', 'c', 9, 3), part('tap', 't', 18, 0, { openAtStart: true }), part('shower', 'sh', 18, 2, { openAtStart: true })],
      [
        ['m.out', 'a.j', 'thick', 3],
        ['a.j', 'b.j', 'thin', 5],
        ['a.j', 'b.j', 'thick', 12],
        ['a.j', 'c.j', 'thin', 3],
        ['c.j', 'b.j', 'thin', 3],
        ['b.j', 't.in', 'thin', 2],
        ['c.j', 'sh.in', 'thin', 4],
      ],
    )
    const s = check(d)
    // Water takes both routes between a and b.
    expect(s.pipes.p2.flowLMin).toBeGreaterThan(0)
    expect(s.pipes.p3.flowLMin).toBeGreaterThan(0)
  })

  it('closed valves cutting the network into pieces, one fed by a tank', () => {
    const d = doc(
      [
        mains(),
        part('valve', 'v1', 6, 0, { openAtStart: false }),
        part('junction', 'j', 10, 0),
        part('tank', 'k', 14, 1, { capacityL: 500, heightM: 1 }),
        part('valve', 'v2', 20, 0, { openAtStart: false }),
        part('tap', 't1', 12, -1, { openAtStart: true }),
        part('tap', 't2', 26, 0, { openAtStart: true }),
      ],
      [
        ['m.out', 'v1.a', 'thick', 2],
        ['v1.b', 'j.j', 'thick', 2],
        ['k.outlet', 'j.j', 'thick', 2],
        ['j.j', 't1.in', 'thin', 2],
        ['j.j', 'v2.a', 'thick', 2],
        ['v2.b', 't2.in', 'thin', 2],
      ],
    )
    const s = check(d)
    expect(s.parts.t1.type === 'outlet' && s.parts.t1.flowLMin).toBeGreaterThan(1)
    expect(s.parts.t2).toMatchObject({ flowLMin: 0, pressureKPa: null })
    expect(s.pressuresKPa['v1:a']).toBeCloseTo(300, 6)
  })

  it('nothing open anywhere: zero flow everywhere', () => {
    const d = sampleDoc()
    const s = check(d, setControl(initialState(d), 'v-fill', false))
    for (const [id, p] of Object.entries(s.pipes)) expect([id, p.status]).not.toEqual([id, 'flowing'])
  })

  it('a pump against a closed valve, a pump round its own bypass, and two pumps in a row', () => {
    const tank = part('tank', 'k', 0, 0, { capacityL: 500, heightM: 1 })
    const pump = (id: string, x: number) => part('pump', id, x, 0, { onAtStart: true })
    check(
      doc(
        [tank, pump('p', 6), part('valve', 'v', 10, 0, { openAtStart: false })],
        [
          ['k.outlet', 'p.in', 'thick', 1],
          ['p.out', 'v.a', 'thick', 1],
        ],
      ),
    )
    const round = check(
      doc(
        [tank, pump('p', 6), part('junction', 'a', 3, 0), part('junction', 'b', 9, 0), part('tap', 't', 14, 0, { openAtStart: true })],
        [
          ['k.outlet', 'a.j', 'thick', 1],
          ['a.j', 'p.in', 'thick', 1],
          ['p.out', 'b.j', 'thick', 1],
          ['b.j', 'a.j', 'thin', 3],
          ['b.j', 't.in', 'thin', 2],
        ],
      ),
    )
    // Water goes round the bypass, backwards from b to a.
    expect(round.pipes.p4.flowLMin).toBeGreaterThan(1)
    check(
      doc(
        [tank, pump('p1', 6), pump('p2', 10), part('tap', 't', 16, 30, { openAtStart: true })],
        [
          ['k.outlet', 'p1.in', 'thick', 1],
          ['p1.out', 'p2.in', 'thick', 1],
          ['p2.out', 't.in', 'thick', 31],
        ],
      ),
    )
  })

  it('two pumps side by side, one off', () => {
    const tank = part('tank', 'k', 0, 0, { capacityL: 500, heightM: 1 })
    const d = doc(
      [tank, part('junction', 'a', 3, 0), part('pump', 'p1', 6, 1, { onAtStart: true }), part('pump', 'p2', 6, -1), part('junction', 'b', 9, 0), part('tap', 't', 14, 0, { openAtStart: true })],
      [
        ['k.outlet', 'a.j', 'thick', 1],
        ['a.j', 'p1.in', 'thick', 1],
        ['a.j', 'p2.in', 'thick', 1],
        ['p1.out', 'b.j', 'thick', 1],
        ['p2.out', 'b.j', 'thick', 1],
        ['b.j', 't.in', 'thin', 2],
      ],
    )
    const s = check(d)
    expect(s.parts.p2).toMatchObject({ flowLMin: 0 })
    check(d, setControl(initialState(d), 'p2', true))
  })

  it('tanks joined at the bottom: level, one empty, one full with no float valve, one feeding the other from the top', () => {
    const pair = (aPct: number, bPct: number, floatValve = true) =>
      doc(
        [part('tank', 'a', 0, 0, { capacityL: 500, heightM: 1, startLevelPct: aPct }), part('tank', 'b', 10, 0, { capacityL: 500, heightM: 1, startLevelPct: bPct, floatValve })],
        [['a.outlet', 'b.outlet', 'thick', 2]],
      )
    expect(check(pair(50, 50)).pipes.p1.status).toBe('still')
    check(pair(0, 50))
    check(pair(0, 0))
    check(pair(100, 100, false))
    const cascade = doc(
      [part('tank', 'a', 0, 3, { capacityL: 500, heightM: 1 }), part('tank', 'b', 10, 0, { capacityL: 500, heightM: 1, startLevelPct: 99.9 })],
      [['a.outlet', 'b.inlet', 'thick', 4]],
    )
    check(cascade)
  })

  it('water going back into a mains that is off, by gravity from a tank above it', () => {
    const d = doc([mains(300, 0), part('tank', 'k', 10, 3, { capacityL: 500, heightM: 1 })], [['m.out', 'k.outlet', 'thick', 5]])
    const s = check(d, setControl(initialState(d), 'm', false))
    expect(s.parts.m).toMatchObject({ backflow: true })
    // With the mains on, it fills the tank backwards through its outlet instead.
    const on = check(d)
    expect(on.parts.k.type === 'tank' && on.parts.k.outletFlowLMin).toBeLessThan(0)
  })

  it('pipes with no length, or ends on parts that are gone', () => {
    const d = doc([mains(), part('tap', 't', 1, 0, { openAtStart: true })], [['m.out', 't.in', 'thin', 0]])
    expect(check(d).parts.t.type === 'outlet').toBe(true)
    const broken: ProjectDoc = { ...d, pipes: [...d.pipes, { id: 'gone', a: { partId: 'm', portId: 'out' }, b: { partId: 'nobody', portId: 'x' }, size: 'thin', via: [], lengthM: null }] }
    expect(check(broken).pipes.gone.status).toBe('no-supply')
  })

  it('every switch of the sample, one at a time, and with its check valves taken out', () => {
    for (const d of [sampleDoc(), takeOut(sampleDoc(), 'c-bypass'), takeOut(takeOut(sampleDoc(), 'c-mains'), 'c-bypass')]) {
      const start = initialState(d)
      for (const id of Object.keys(start.controls)) {
        check(d, setControl(start, id, !start.controls[id]))
        check(d, setControl(setControl(start, 'mains', false), id, !start.controls[id]))
      }
      check(d, engine.setTankVolume(d, start, 'tank', 0))
      check(d, engine.setTankVolume(d, setControl(start, 'pump', true), 'tank', 2500))
    }
  })
})
