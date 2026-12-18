// Shut-in water keeps its pressure. Water with no supply and no way out stays where it is, at the
// pressure it last had while it was supplied. Water with a way out has run away.
import { describe, expect, it } from 'vitest'
import type { ProjectDoc } from '../../src/shared/model'
import { sampleDoc } from '../../src/shared/sample'
import { advance, engine } from '../../src/shared/sim'
import type { SimState, Solution } from '../../src/shared/sim/types'
import { doc, part } from './helpers'

const { initialState, solve, setControl, settle } = engine
const set = (state: SimState, changes: Record<string, boolean>) => Object.entries(changes).reduce((s, [id, v]) => setControl(s, id, v), state)
/** What the Test tab does after every switch: let the state take note. */
const flip = (d: ProjectDoc, state: SimState, changes: Record<string, boolean>) => settle(d, set(state, changes)).state
const codes = (s: Solution) => s.findings.map((f) => f.code)
/** The pipes the "nothing is supplying" finding names. */
const named = (s: Solution) => s.findings.find((f) => f.code === 'no-supply')?.pipeIds ?? []

/** Mains (400 kPa), a check valve, 3 m of pipe each side, and a closed tap. */
const house = (tapProps = {}, mainsProps = {}) =>
  doc(
    [part('mains', 'mains', 0, 0, mainsProps), part('checkValve', 'cv', 4, 0), part('tap', 'tap', 8, 0, tapProps)],
    [
      ['mains.out', 'cv.in', 'thick', 3],
      ['cv.out', 'tap.in', 'thick', 3],
    ],
  )

describe('water with no supply and no way out', () => {
  it('keeps the pressure it had when the mains is cut, and is drawn as still water', () => {
    const d = house()
    const live = solve(d, initialState(d))
    expect(live.pressuresKPa['tap:in']).toBeCloseTo(400, 3)
    const cut = solve(d, flip(d, initialState(d), { mains: false }))
    expect(cut.pressuresKPa['tap:in']).toBeCloseTo(400, 3)
    expect(cut.pressuresKPa['cv:out']).toBeCloseTo(400, 3)
    expect(cut.pipes.p2.status).toBe('still')
    expect(cut.parts.cv).toMatchObject({ type: 'checkValve', holding: true })
    expect(named(cut)).not.toContain('p2')
    // The street side has a way out (the mains is off), so it has no pressure and no water.
    expect(cut.pressuresKPa['mains:out']).toBeNull()
    expect(cut.pipes.p1.status).toBe('no-supply')
  })

  it('keeps it for as long as time passes', () => {
    const d = house()
    const cut = flip(d, initialState(d), { mains: false })
    const later = advance(d, cut, 3600)
    expect(solve(d, later).pressuresKPa['tap:in']).toBeCloseTo(400, 3)
  })

  it('loses it the moment there is a way out, and does not get it back by closing the way', () => {
    const d = house()
    let s = flip(d, initialState(d), { mains: false })
    s = flip(d, s, { tap: true })
    const open = solve(d, s)
    expect(open.pressuresKPa['tap:in']).toBeNull()
    expect(open.pipes.p2.status).toBe('no-supply')
    expect(codes(open)).toContain('no-supply')
    // The water ran out of the tap. Closing it leaves pipes that still have no pressure to read.
    s = flip(d, s, { tap: false })
    const closed = solve(d, s)
    expect(closed.pressuresKPa['tap:in']).toBeNull()
    expect(closed.pipes.p2.status).toBe('still')
  })

  it('has an unknown pressure, and still pipes, if it was never supplied', () => {
    const d = house({}, { onAtStart: false })
    const s = solve(d, settle(d, initialState(d)).state)
    expect(s.pressuresKPa['tap:in']).toBeNull()
    expect(s.pressuresKPa['cv:out']).toBeNull()
    expect(s.pipes.p2.status).toBe('still')
    expect(named(s)).not.toContain('p2')
  })

  it('has run away through a mains that is off, with no check valve to stop it', () => {
    const d = doc([part('mains', 'mains', 0, 0), part('tap', 'tap', 8, 0)], [['mains.out', 'tap.in', 'thick', 6]])
    const s = solve(d, flip(d, initialState(d), { mains: false }))
    expect(s.pressuresKPa['tap:in']).toBeNull()
    expect(s.pipes.p1.status).toBe('no-supply')
  })

  it('has a way out into a tank through a float valve that is open, and none when it is shut', () => {
    // Mains, check valve, then the tank's inlet.
    const build = (volumeFrac: number) => {
      const d = doc(
        [part('mains', 'mains', 0, 0), part('checkValve', 'cv', 4, 0), part('tank', 'tank', 12, 0, { startLevelPct: volumeFrac * 100, capacityL: 2500, heightM: 1.75 })],
        [
          ['mains.out', 'cv.in', 'thick', 3],
          ['cv.out', 'tank.inlet', 'thick', 3],
        ],
      )
      return d
    }
    const half = build(0.5)
    expect(solve(half, flip(half, initialState(half), { mains: false })).pipes.p2.status).toBe('no-supply')
    const full = build(1)
    const cut = solve(full, flip(full, initialState(full), { mains: false }))
    expect(cut.pipes.p2.status).toBe('still')
    expect(cut.pressuresKPa['cv:out']).not.toBeNull()
  })

  it('has a way out into an empty tank', () => {
    // A tank's outlet, a pipe, a closed valve in a loop with nothing: the pipe from an empty tank.
    const d = doc([part('tank', 'tank', 0, 0, { startLevelPct: 0 }), part('valve', 'v', 6, 0, { openAtStart: true }), part('checkValve', 'cv', 10, 0), part('tap', 'tap', 14, 0)], [
      ['tank.outlet', 'v.a', 'thick', 3],
      ['v.b', 'cv.in', 'thick', 3],
      ['cv.out', 'tap.in', 'thick', 3],
    ])
    const s = solve(d, settle(d, initialState(d)).state)
    expect(s.pipes.p1.status).toBe('no-supply')
    expect(s.pipes.p3.status).toBe('still')
  })

  it('is shut in behind a pump that is not running, and behind a check valve that faces it', () => {
    const d = doc(
      [part('tank', 'tank', 0, 0), part('pump', 'pump', 8, 0), part('tap', 'tap', 14, 0)],
      [
        ['tank.outlet', 'pump.in', 'thick', 3],
        ['pump.out', 'tap.in', 'thick', 3],
      ],
    )
    const s = solve(d, settle(d, initialState(d)).state)
    expect(s.pipes.p2.status).toBe('still')
    expect(s.pressuresKPa['tap:in']).toBeNull()
    expect(codes(s)).not.toContain('no-supply')
  })

  it('shares the highest pressure where shut-in water of two pressures is joined and stays shut in', () => {
    const d = doc(
      [
        part('mains', 'mainsA', 0, 0, { pressureKPa: 400 }),
        part('checkValve', 'cvA', 4, 0),
        part('valve', 'join', 10, 0, { openAtStart: false }),
        part('checkValve', 'cvB', 16, 0),
        part('mains', 'mainsB', 22, 0, { pressureKPa: 200 }),
      ],
      [
        ['mainsA.out', 'cvA.in', 'thick', 3],
        ['cvA.out', 'join.a', 'thick', 3],
        ['join.b', 'cvB.out', 'thick', 3],
        ['cvB.in', 'mainsB.out', 'thick', 3],
      ],
    )
    let s = initialState(d)
    const live = solve(d, s)
    expect(live.pressuresKPa['cvA:out']).toBeCloseTo(400, 3)
    expect(live.pressuresKPa['cvB:out']).toBeCloseTo(200, 3)
    s = flip(d, s, { mainsA: false, mainsB: false })
    const apart = solve(d, s)
    expect(apart.pressuresKPa['cvA:out']).toBeCloseTo(400, 3)
    expect(apart.pressuresKPa['cvB:out']).toBeCloseTo(200, 3)
    s = flip(d, s, { join: true })
    const joined = solve(d, s)
    expect(joined.pressuresKPa['cvA:out']).toBeCloseTo(400, 3)
    expect(joined.pressuresKPa['cvB:out']).toBeCloseTo(400, 3)
  })

  it('no longer reports the short pipe between a stopped pump and its check valve as having no water', () => {
    // This was a known gap. The pipe is full of water, shut in; it has not been supplied, so its pressure is unknown.
    const d = sampleDoc()
    const s = solve(d, initialState(d))
    expect(s.pipes.p13.status).toBe('still')
    expect(s.pressuresKPa['c-pump:in']).toBeNull()
    expect(s.findings.filter((f) => f.code === 'no-supply')[0]?.pipeIds).not.toContain('p13')
  })
})
