// The live run behind the Test tab: time, switches, the timeline, the scrubber.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { sampleDoc } from '../../src/shared/sample'
import * as R from '../../src/app/test/run'
import { buildView, sortFindings } from '../../src/app/test/view'

const fresh = () => R.startRun(sampleDoc())

describe('the run', () => {
  it('moves time by real time times speed', () => {
    const run = fresh()
    R.tick(run, 50)
    expect(run.state.tS).toBeCloseTo(0.05, 6)
    R.setSpeed(run, 600)
    R.tick(run, 50)
    expect(run.state.tS).toBeCloseTo(0.05 + 30, 6)
  })

  it('counts at most one capped frame of real time', () => {
    const run = fresh()
    R.tick(run, 60_000)
    expect(run.state.tS).toBeCloseTo(CONFIG.sim.maxFrameMs / 1000, 6)
  })

  it('does not move while paused, and moves again on play', () => {
    const run = fresh()
    R.pause(run)
    expect(R.tick(run, 50)).toBe(false)
    expect(run.state.tS).toBe(0)
    R.play(run)
    expect(R.tick(run, 50)).toBe(true)
  })

  it('flips a switch, marks it, and keeps the mark at that moment', () => {
    const run = fresh()
    R.tick(run, 100)
    expect(R.flip(run, 'mains')).toBe(true)
    expect(run.state.controls.mains).toBe(false)
    expect(R.flip(run, 'pump', true)).toBe(true)
    expect(R.flip(run, 'garden')).toBe(true)
    expect(R.flip(run, 'v-transfer', true)).toBe(true)
    expect(run.timeline.events.map((e) => e.label)).toEqual(['Mains off', 'Pump on', 'Garden tap opened', 'Transfer valve opened'])
    expect(run.timeline.events[0].tS).toBeCloseTo(0.1, 6)
  })

  it('refuses a part with no switch, and a flip that changes nothing', () => {
    const run = fresh()
    expect(R.flip(run, 'tank')).toBe(false)
    expect(R.flip(run, 'c-mains')).toBe(false)
    expect(R.flip(run, 'nothing')).toBe(false)
    expect(R.flip(run, 'mains', true)).toBe(false)
    expect(run.timeline.events).toHaveLength(0)
  })

  it('sets a tank to empty, half or full and marks it', () => {
    const run = fresh()
    R.setTank(run, 'tank', 'empty')
    expect(run.state.tankVolumeL.tank).toBe(0)
    R.setTank(run, 'tank', 'full')
    expect(run.state.tankVolumeL.tank).toBe(2500)
    R.setTank(run, 'tank', 'half')
    expect(run.state.tankVolumeL.tank).toBe(1250)
    expect(run.timeline.events.map((e) => e.label)).toEqual(['Main tank set to empty', 'Main tank set to full', 'Main tank set to half'])
    expect(R.setTank(run, 'pump', 'half')).toBe(false)
  })

  it('shows the sample filling its tank from the mains', () => {
    const run = fresh()
    const before = run.state.tankVolumeL.tank
    R.setSpeed(run, 600)
    for (let i = 0; i < 20; i++) R.tick(run, 16)
    expect(run.state.tankVolumeL.tank).toBeGreaterThan(before)
  })
})

describe('looking back', () => {
  const runFor60 = () => {
    const run = fresh()
    R.setSpeed(run, 60)
    for (let i = 0; i < 30; i++) R.tick(run, 100) // 180 s
    R.flip(run, 'garden', true) // a mark at 180 s
    for (let i = 0; i < 30; i++) R.tick(run, 100)
    return run
  }

  it('scrubbing pauses and shows the earlier state', () => {
    const run = runFor60()
    const end = run.state.tS
    R.scrubTo(run, 60)
    expect(run.playing).toBe(false)
    expect(R.isLooking(run)).toBe(true)
    expect(R.shownState(run).tS).toBeLessThanOrEqual(60)
    expect(R.shownState(run).controls.garden).toBe(false)
    expect(run.state.tS).toBe(end)
    expect(R.tick(run, 100)).toBe(false)
  })

  it('cannot flip a switch or set a tank while looking back', () => {
    const run = runFor60()
    R.scrubTo(run, 60)
    expect(R.flip(run, 'mains')).toBe(false)
    expect(R.setTank(run, 'tank', 'empty')).toBe(false)
  })

  it('continues from the past moment, dropping what came after', () => {
    const run = runFor60()
    R.scrubTo(run, 60)
    const at = R.shownState(run).tS
    R.continueFromHere(run)
    expect(R.isLooking(run)).toBe(false)
    expect(run.playing).toBe(true)
    expect(run.state.tS).toBe(at)
    expect(run.timeline.events).toHaveLength(0) // the mark was after it
    R.tick(run, 100)
    expect(run.state.tS).toBeGreaterThan(at)
    expect(run.state.tS).toBeLessThan(120)
  })

  it('goes back to now and stays paused; scrubbing to the end is now', () => {
    const run = runFor60()
    R.scrubTo(run, 60)
    R.backToNow(run)
    expect(R.isLooking(run)).toBe(false)
    expect(run.playing).toBe(false)
    R.scrubTo(run, 1e9)
    expect(R.isLooking(run)).toBe(false)
  })

  it('reset goes back to the start and clears the timeline', () => {
    const run = runFor60()
    R.reset(run)
    expect(run.state.tS).toBe(0)
    expect(run.timeline.events).toHaveLength(0)
    expect(run.timeline.endS).toBe(0)
    expect(run.state.controls.garden).toBe(false)
  })
})

describe('keeping the run', () => {
  it('finds the same run for the same drawing, and a new one for a changed drawing', () => {
    const doc = sampleDoc()
    const a = R.runFor(doc)
    R.tick(a, 100)
    expect(R.runFor(doc)).toBe(a)
    expect(R.runFor({ ...doc })).not.toBe(a)
  })
})

describe('the clock', () => {
  it('reads h:mm:ss', () => {
    expect(R.clockText(0)).toBe('0:00:00')
    expect(R.clockText(3725.9)).toBe('1:02:05')
  })
})

describe('what is drawn', () => {
  it('shows the sample at its start: mains on, tank filling, parts clickable', () => {
    const run = fresh()
    const v = buildView(run.doc, R.shownSolution(run), run.state, false, null)
    expect(v.partStates.mains).toEqual({ on: true })
    expect(v.readouts.tank.lines.some((l) => l.startsWith('full in'))).toBe(true)
    expect(v.clickable).toEqual(expect.arrayContaining(['mains', 'pump', 'tank', 'garden', 'v-transfer', 'tap-kitchen']))
    expect(v.clickable).not.toContain('c-mains')
    expect(Object.keys(v.highlight.parts)).toHaveLength(0)
    expect(v.readouts.geyser.lines[1]).toBe('rated 400 kPa')
  })

  it('locks the controls while looking back', () => {
    const run = fresh()
    expect(buildView(run.doc, R.shownSolution(run), run.state, true, null).clickable).toEqual([])
  })

  it('says outage when the mains is off', () => {
    const run = fresh()
    R.flip(run, 'mains', false)
    R.flip(run, 'pump', true)
    const v = buildView(run.doc, R.shownSolution(run), run.state, false, null)
    expect(v.readouts.mains.lines).toEqual(['outage'])
    expect(v.partStates.pump).toEqual({ on: true })
  })

  it('gathers check valves that hold apart from the rest', () => {
    const run = fresh()
    const { loud, holding } = sortFindings(R.shownSolution(run).findings)
    expect(holding.every((f) => f.code === 'check-valve-holding')).toBe(true)
    expect(loud.some((f) => f.code === 'check-valve-holding')).toBe(false)
  })
})
