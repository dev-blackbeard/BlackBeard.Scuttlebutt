// A pump with a controller beside a full tank whose float valve is shut: with the mains cut it
// stands by, and stays standing by however long nothing is touched.
import { describe, expect, it } from 'vitest'
import { advanceWithEvents, engine } from '../../src/shared/sim'
import { doc, part } from './helpers'

const { initialState, solve, setControl, settle, setTankVolume } = engine

// Mains -> stop valve -> check valve -> J on a riser. Tank outlet -> valve -> pump with controller
// -> valve -> J. Off the riser: a garden tap, a tap, a branch through an open valve to the tank's
// inlet (float valve), and a last tap. No other check valves.
const house = () =>
  doc(
    [
      part('mains', 'mains', 0, 0, { pressureKPa: 400 }), part('valve', 'vs', 4, 0), part('checkValve', 'cv', 8, 0), part('junction', 'J', 12, 0),
      part('tank', 'tank', 30, 0, { capacityL: 1000, heightM: 1.5 }), part('valve', 'vt', 38, 0), { ...part('autoPump', 'pump', 42, 0), name: 'Pump' }, part('valve', 'vp', 46, 0),
      part('junction', 'r1', 12, 1), part('junction', 'r2', 12, 2), part('junction', 'r3', 12, 3), part('junction', 'r4', 12, 4),
      part('gardenTap', 'garden', 16, 1), part('tap', 'tap', 16, 2), part('valve', 'vb', 16, 3), part('tap', 'tap2', 16, 4),
    ],
    [
      ['mains.out', 'vs.a', 'thick', 4], ['vs.b', 'cv.in', 'thick', 4], ['cv.out', 'J.j', 'thick', 4],
      ['tank.outlet', 'vt.a', 'thick', 3], ['vt.b', 'pump.in', 'thick', 3], ['pump.out', 'vp.a', 'thick', 3], ['vp.b', 'J.j', 'thick', 20],
      ['J.j', 'r1.j', 'thick', 1], ['r1.j', 'r2.j', 'thick', 1], ['r2.j', 'r3.j', 'thick', 1], ['r3.j', 'r4.j', 'thick', 1],
      ['r1.j', 'garden.in', 'thin', 2], ['r2.j', 'tap.in', 'thin', 2], ['r3.j', 'vb.a', 'thin', 2], ['vb.b', 'tank.inlet', 'thin', 10], ['r4.j', 'tap2.in', 'thin', 2],
    ],
  )

describe('a pump with a controller, a full tank with a shut float valve, and the mains cut', () => {
  const standing = () => {
    const d = house()
    let s = setTankVolume(d, initialState(d), 'tank', 1000)
    s = settle(d, s).state
    return { d, s: settle(d, setControl(s, 'mains', false)).state }
  }

  it('stands by, holding the mains pressure, and nothing changes while no one touches anything', () => {
    const { d, s } = standing()
    expect(s.controllers.pump.running).toBe(false)
    for (const seconds of [10, 30, 600, 3600]) {
      const r = advanceWithEvents(d, s, seconds)
      expect(r.events, `after ${seconds} s`).toEqual([])
      expect(r.state.controllers.pump.running).toBe(false)
      const reading = solve(d, r.state).parts.pump
      if (reading.type !== 'autoPump') throw new Error('not a pump with a controller')
      expect(reading).toMatchObject({ standingBy: true, holding: true })
      expect(reading.outletKPa!).toBeGreaterThan(390)
    }
  })

  it('still starts at once with the tank half full, and recirculates', () => {
    const d = house()
    let s = setTankVolume(d, initialState(d), 'tank', 500)
    s = settle(d, s).state
    const r = settle(d, setControl(s, 'mains', false))
    expect(r.events.map((e) => e.label)).toEqual(['Pump started by itself'])
  })
})
