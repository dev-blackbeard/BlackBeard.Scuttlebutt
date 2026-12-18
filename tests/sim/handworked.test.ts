// Small networks worked out by hand, with the arithmetic in the comments.
//
// Constants used throughout:
//   one metre of water = rho g = 998 * 9.81 / 1000 = 9.790 kPa
//   thick pipe bore 20.2 mm: area = pi/4 * 0.0202^2 = 3.205e-4 m2
//   thin pipe bore 13.6 mm:  area = pi/4 * 0.0136^2 = 1.453e-4 m2
//   an outlet passes Qref * sqrt(p / 300 kPa)
import { describe, expect, it } from 'vitest'
import { advance, engine } from '../../src/shared/sim'
import { doc, KPA_PER_M, part, pipeLossM } from './helpers'

const { initialState, solve, setControl } = engine

describe('one pipe from the mains to an open tap', () => {
  // Mains at 300 kPa, 10 m of thick pipe, a tap passing 12 L/min at 300 kPa, all at ground level.
  const d = doc(
    [part('mains', 'mains', 0, 0, { pressureKPa: 300 }), part('tap', 'tap', 12, 0, { openAtStart: true })],
    [['mains.out', 'tap.in', 'thick', 10]],
  )

  it('runs at the flow where the pipe loss and the tap agree', () => {
    // First guess 12 L/min = 2.0e-4 m3/s: v = 2.0e-4 / 3.205e-4 = 0.624 m/s,
    // Re = 0.624 * 0.0202 / 1e-6 = 12 600, Swamee-Jain f = 0.0292,
    // loss = f L/D v^2/2g = 0.0292 * 10/0.0202 * 0.624^2/19.62 = 0.287 m = 2.81 kPa.
    // So the tap sees 297.2 kPa and passes 12 * sqrt(297.2/300) = 11.94 L/min. One more round
    // changes the loss by less than 0.03 kPa: 11.94 L/min at 297.2 kPa.
    const s = solve(d, initialState(d))
    const tap = s.parts.tap
    expect(tap.type).toBe('outlet')
    if (tap.type !== 'outlet') return
    expect(tap.flowLMin).toBeCloseTo(11.94, 1)
    expect(tap.pressureKPa!).toBeCloseTo(297.2, 0)
    // The helper's Swamee-Jain loss at the answer agrees with the pressure drop.
    expect(300 - tap.pressureKPa!).toBeCloseTo(pipeLossM(tap.flowLMin, 20.2, 10) * KPA_PER_M, 2)
    expect(s.pipes.p1.status).toBe('flowing')
    expect(s.parts.mains).toMatchObject({ flowLMin: expect.closeTo(tap.flowLMin, 6), backflow: false })
  })

  it('stops when the tap is shut, and the pipe is full and still at mains pressure', () => {
    const s = solve(d, setControl(initialState(d), 'tap', false))
    expect(s.pipes.p1.status).toBe('still')
    expect(s.pressuresKPa['tap:in']).toBeCloseTo(300, 6)
  })
})

describe('gravity feed from a tank', () => {
  // A 1000 L tank 1 m tall (plan area 1 m2) standing with its base 2 m up, half full: the water
  // surface is 2.5 m above the ground. 5 m of thin pipe from its outlet to a tap.
  const tank = part('tank', 'tank', 0, 2, { capacityL: 1000, heightM: 1, startLevelPct: 50 })

  it('feeds a tap below it', () => {
    // Static head at a tap on the ground: 2.5 m = 24.5 kPa, so the first guess is
    // 12 * sqrt(24.5/300) = 3.43 L/min: v = 5.72e-5 / 1.453e-4 = 0.394 m/s, Re = 5 360,
    // f = 0.0372, loss = 0.0372 * 5/0.0136 * 0.394^2/19.62 = 0.108 m.
    // Then p = (2.5 - 0.108) * 9.79 = 23.4 kPa and Q = 3.35 L/min; one more round gives
    // a loss of 0.104 m, p = 23.46 kPa and Q = 3.36 L/min.
    const d = doc([tank, part('tap', 'tap', 10, 0, { openAtStart: true })], [['tank.outlet', 'tap.in', 'thin', 5]])
    const s = solve(d, initialState(d))
    const tap = s.parts.tap
    if (tap.type !== 'outlet') throw new Error('not an outlet')
    expect(tap.flowLMin).toBeCloseTo(3.36, 1)
    expect(tap.pressureKPa!).toBeCloseTo(23.46, 0)
    const t = s.parts.tank
    if (t.type !== 'tank') throw new Error('not a tank')
    expect(t.outletFlowLMin).toBeCloseTo(tap.flowLMin, 6)
    expect(s.findings.map((f) => f.code)).toContain('tank-draining')
  })

  it('gives nothing to a tap above the water level', () => {
    // A tap 3 m up is 0.5 m above the water surface: it would need suction to run.
    const d = doc([tank, { ...part('tap', 'tap', 10, 3, { openAtStart: true }), name: 'Upstairs tap' }], [['tank.outlet', 'tap.in', 'thin', 5]])
    const s = solve(d, initialState(d))
    expect(s.parts.tap).toMatchObject({ flowLMin: 0, pressureKPa: null })
    expect(s.findings.find((f) => f.code === 'outlet-no-water')?.text).toBe('Upstairs tap has no water.')
  })
})

describe('two tanks joined at the bottom', () => {
  const pair = (aBaseM: number, aPct: number, bPct: number) =>
    doc(
      [
        part('tank', 'a', 0, aBaseM, { capacityL: 1000, heightM: 1, startLevelPct: aPct }),
        part('tank', 'b', 20, 0, { capacityL: 1000, heightM: 1, startLevelPct: bPct }),
      ],
      [['a.outlet', 'b.outlet', 'thick', 3]],
    )

  it('level out', () => {
    // Both on the ground, 1 m2 each: 800 L and 200 L. The water is level when both hold
    // (800 + 200) / 2 = 500 L. Near the end the flow is slow and laminar, and the difference
    // halves every half minute or so; two hours is long enough to settle completely.
    const d = pair(0, 80, 20)
    const s = advance(d, initialState(d), 2 * 3600)
    expect(s.tankVolumeL.a).toBeCloseTo(500, 1)
    expect(s.tankVolumeL.b).toBeCloseTo(500, 1)
    const after = solve(d, s)
    expect(after.pipes.p1.status).toBe('still')
  })

  it('stop when the higher one is empty, if its base is above the other water', () => {
    // a's base is 1 m up, half full: surface 1.5 m. b on the ground, 100 L: surface 0.1 m.
    // Level would need 1 + x = y with x + y = 0.6 m, so x = -0.2: a cannot go below empty.
    // a empties, and b ends with all 600 L: surface 0.6 m, still below a's base at 1 m, so
    // nothing comes back.
    const d = pair(1, 50, 10)
    const s = advance(d, initialState(d), 2 * 3600)
    expect(s.tankVolumeL.a).toBe(0)
    expect(s.tankVolumeL.b).toBeCloseTo(600, 3)
    const after = solve(d, s)
    expect(after.pipes.p1.flowLMin).toBe(0)
    expect(after.findings.find((f) => f.partIds.includes('a'))?.code).toBe('tank-empty')
  })
})

describe('a check valve', () => {
  // Mains at 300 kPa, 5 m of thick pipe, a check valve, 5 m more, an open tap.
  const build = (reversed: boolean) =>
    doc(
      [
        part('mains', 'mains', 0, 0, { pressureKPa: 300 }),
        { ...part('checkValve', 'c', 8, 0), flip: reversed, name: 'Check valve' },
        part('tap', 'tap', 16, 0, { openAtStart: true }),
      ],
      reversed
        ? [
            ['mains.out', 'c.out', 'thick', 5],
            ['c.in', 'tap.in', 'thick', 5],
          ]
        : [
            ['mains.out', 'c.in', 'thick', 5],
            ['c.out', 'tap.in', 'thick', 5],
          ],
    )

  it('passes water its own way', () => {
    // As the single pipe above (10 m, 11.94 L/min) plus the check valve's 2 velocity heads:
    // 2 * 0.62^2 / 19.62 = 0.04 m = 0.4 kPa more loss, so a hair under 11.94 L/min.
    const s = solve(build(false), initialState(build(false)))
    expect(s.parts.tap.type === 'outlet' && s.parts.tap.flowLMin).toBeCloseTo(11.93, 1)
    expect(s.parts.c).toMatchObject({ holding: false })
  })

  it('holds when it is the wrong way round', () => {
    // The mains presses on the outlet side at 300 kPa; the inlet side has only an open tap and
    // no supply. Nothing passes and the valve is holding.
    const d = build(true)
    const s = solve(d, initialState(d))
    expect(s.parts.c).toMatchObject({ flowLMin: 0, holding: true })
    expect(s.parts.tap).toMatchObject({ flowLMin: 0, pressureKPa: null })
    expect(s.pressuresKPa['c:out']).toBeCloseTo(300, 6)
    expect(s.findings.find((f) => f.code === 'check-valve-holding')?.text).toBe('Check valve is holding back water.')
  })
})

describe('a pump', () => {
  // A 1000 L tank 1 m tall on the ground, half full: surface 0.5 m. A short thick pipe to the
  // pump on the ground, and a short pipe up to a tap or a valve. Pipes are typed 0.1 m long, so
  // their loss is too small to matter. Pump: 450 kPa shut-off = 45.96 m, 70 L/min at open outlet.
  const H0 = 450 / KPA_PER_M
  const build = (tapHeightM: number, withValve: boolean) =>
    doc(
      [
        part('tank', 'tank', 0, 0, { capacityL: 1000, heightM: 1, startLevelPct: 50 }),
        part('pump', 'pump', 8, 0, { onAtStart: true }),
        part('valve', 'v', 12, 0, { openAtStart: !withValve }),
        part('tap', 'tap', 16, tapHeightM, { openAtStart: true }),
      ],
      [
        ['tank.outlet', 'pump.in', 'thick', 0.1],
        ['pump.out', 'v.a', 'thick', 0.1],
        ['v.b', 'tap.in', 'thick', 0.1],
      ],
    )

  it('lifts water to a tap 40 m up', () => {
    // Pump head 45.96 (1 - (Q/70)^2) must equal the lift 40 - 0.5 = 39.5 m plus the tap's
    // 30.64 m * (Q/12)^2:
    //   45.96 - 0.009380 Q^2 = 39.5 + 0.21279 Q^2  ->  Q^2 = 6.463 / 0.22217 = 29.09  ->  Q = 5.39
    const d = build(40, false)
    const s = solve(d, initialState(d))
    expect(s.parts.pump.type === 'pump' && s.parts.pump.flowLMin).toBeCloseTo(5.39, 1)
  })

  it('lifts to its shut-off head against a closed valve, and no further', () => {
    // No flow: the pump adds its full 450 kPa to the 0.5 m (4.9 kPa) of water above its inlet.
    const d = build(40, true)
    const s = solve(d, initialState(d))
    expect(s.parts.pump).toMatchObject({ flowLMin: 0, boostKPa: expect.closeTo(450, 6) })
    expect(s.pressuresKPa['pump:out']).toBeCloseTo(450 + 0.5 * KPA_PER_M, 4)
    expect(s.pipes.p2.status).toBe('still')
  })

  it('cannot reach a tap above its shut-off head', () => {
    // 0.5 + 45.96 = 46.46 m is as high as it can lift: a tap at 50 m gets nothing.
    const d = build(50, false)
    const s = solve(d, initialState(d))
    expect(H0 + 0.5).toBeLessThan(50)
    expect(s.parts.tap).toMatchObject({ flowLMin: 0, pressureKPa: null })
    expect(s.parts.pump).toMatchObject({ flowLMin: 0, boostKPa: expect.closeTo(450, 6) })
  })

  it('runs dry when the tank is empty', () => {
    const d = build(10, false)
    const s = solve(d, engine.setTankVolume(d, initialState(d), 'tank', 0))
    expect(s.parts.pump).toMatchObject({ runningDry: true, flowLMin: 0 })
    expect(s.findings.find((f) => f.code === 'pump-running-dry')?.text).toBe('Pump is on but has no water to pump.')
  })
})

describe('a tank inlet', () => {
  // Mains at 300 kPa on the ground, 5 m of thick pipe to the inlet at the top of a 1000 L tank
  // 1 m tall standing on the ground, 90% full.
  const build = (floatValve: boolean, startLevelPct: number) =>
    doc(
      [part('mains', 'mains', 0, 0, { pressureKPa: 300 }), part('tank', 'tank', 10, 0, { capacityL: 1000, heightM: 1, startLevelPct, floatValve })],
      [['mains.out', 'tank.inlet', 'thick', 5]],
    )

  it('fills through the float valve until it shuts', () => {
    // At the inlet, 1 m up: 300 - 9.8 = 290.2 kPa less the pipe loss. At about 24.4 L/min,
    // v = 4.07e-4 / 3.205e-4 = 1.27 m/s, Re = 25 600, f = 0.0245, loss = 0.0245 * 5/0.0202 *
    // 1.27^2/19.62 = 0.50 m = 4.9 kPa, so the float valve sees 285.3 kPa and passes
    // 25 * sqrt(285.3/300) = 24.4 L/min. 900 L to 980 L, where the float valve starts to close,
    // is 80 / 24.4 = 3.3 min; then it closes off gradually.
    const d = build(true, 90)
    let s = initialState(d)
    const first = solve(d, s).parts.tank
    if (first.type !== 'tank') throw new Error('not a tank')
    expect(first.inletFlowLMin).toBeCloseTo(24.4, 1)
    s = advance(d, s, 190)
    expect(s.tankVolumeL.tank).toBeLessThan(980)
    s = advance(d, s, 20)
    expect(s.tankVolumeL.tank).toBeGreaterThanOrEqual(980)
    for (let i = 0; i < 60; i++) {
      s = advance(d, s, 60)
      expect(s.tankVolumeL.tank).toBeLessThanOrEqual(1000)
    }
    const end = solve(d, s)
    expect(end.parts.tank).toMatchObject({ floatShut: true, overflowLMin: 0 })
    expect(end.parts.tank.type === 'tank' && end.parts.tank.inletFlowLMin).toBeLessThan(0.05)
    expect(end.findings.map((f) => f.text)).toContain('Tank is full and its float valve has shut.')
  })

  it('overflows without a float valve, and never holds more than its capacity', () => {
    const d = build(false, 99)
    const s = advance(d, initialState(d), 600)
    expect(s.tankVolumeL.tank).toBe(1000)
    const t = solve(d, s).parts.tank
    if (t.type !== 'tank') throw new Error('not a tank')
    expect(t.inletFlowLMin).toBeGreaterThan(10)
    expect(t.overflowLMin).toBeCloseTo(t.inletFlowLMin, 6)
    expect(t.netFlowLMin).toBeCloseTo(0, 6)
    expect(solve(d, s).findings.map((f) => f.code)).toContain('tank-overflowing')
  })
})

describe('a section cut off by a closed valve', () => {
  // Mains, 5 m of pipe, a closed valve, 5 m of pipe, an open tap. Behind the valve nothing can
  // reach: no pressure, no flow. In front of it the pipe is full and still at mains pressure.
  const d = doc(
    [
      part('mains', 'mains', 0, 0, { pressureKPa: 300 }),
      part('valve', 'v', 8, 0, { openAtStart: false }),
      part('tap', 'tap', 16, 0, { openAtStart: true }),
    ],
    [
      ['mains.out', 'v.a', 'thick', 5],
      ['v.b', 'tap.in', 'thick', 5],
    ],
  )

  it('has no supply behind the valve', () => {
    const s = solve(d, initialState(d))
    expect(s.pipes.p1.status).toBe('still')
    expect(s.pressuresKPa['v:a']).toBeCloseTo(300, 6)
    expect(s.pipes.p2).toEqual({ flowLMin: 0, velocityMS: 0, status: 'no-supply' })
    expect(s.pressuresKPa['v:b']).toBeNull()
    expect(s.parts.tap).toMatchObject({ flowLMin: 0, pressureKPa: null })
    const codes = s.findings.map((f) => f.code)
    expect(codes).toContain('no-supply')
    expect(codes).toContain('outlet-no-water')
    expect(s.findings.find((f) => f.code === 'no-supply')?.partIds).toEqual(['tap'])
  })

  it('runs once the valve is opened', () => {
    const s = solve(d, setControl(initialState(d), 'v', true))
    expect(s.pipes.p2.status).toBe('flowing')
  })
})
