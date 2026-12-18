// The live run behind the Test tab: time, switches, the timeline, the scrubber.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { newPart } from '../../src/shared/model'
import { autoSampleDoc, sampleDoc } from '../../src/shared/sample'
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

describe('the pump with a controller in the run', () => {
  const auto = () => R.startRun(autoSampleDoc())

  it('marks what the controller did by itself, apart from what a person did', () => {
    const run = auto()
    R.flip(run, 'mains', false)
    R.flip(run, 'tap-kitchen', true)
    expect(run.state.controllers.pump.running).toBe(true)
    R.flip(run, 'tap-kitchen', false)
    R.setSpeed(run, 10)
    // Real time passes: 12 s of simulated time a frame, a little more than the stop delay.
    for (let i = 0; i < 30; i++) R.tick(run, 100)
    const marks = run.timeline.events.map((e) => [e.label, e.byItself === true])
    expect(marks).toEqual([
      ['Mains off', false],
      ['Kitchen cold tap opened', false],
      ['Pump started by itself', true],
      ['Kitchen cold tap closed', false],
      ['Pump stopped: no flow', true],
    ])
  })

  it('brings the controller back with the moment when scrubbing', () => {
    const run = auto()
    R.flip(run, 'mains', false)
    R.flip(run, 'tap-kitchen', true)
    const running = run.state.tS
    R.setSpeed(run, 10)
    for (let i = 0; i < 10; i++) R.tick(run, 100)
    R.scrubTo(run, running)
    expect(R.shownState(run).controllers.pump.running).toBe(true)
    const v = buildView(run.doc, R.shownSolution(run), R.shownState(run), true, null)
    expect(v.partStates.pump).toEqual({ on: true, controller: 'running' })
    expect(v.readouts.pump.lines[0]).toBe('running')
  })

  it('switches between auto and off with a click, and says which', () => {
    const run = auto()
    const view = () => buildView(run.doc, R.shownSolution(run), run.state, false, null)
    expect(view().partStates.pump).toEqual({ on: false, controller: 'standby' })
    expect(view().clickable).toContain('pump')
    R.flip(run, 'pump')
    expect(view().partStates.pump).toEqual({ on: false, controller: 'off' })
    expect(view().readouts.pump.lines).toEqual(['off'])
    expect(run.timeline.events.map((e) => e.label)).toEqual(['Pump switched off'])
    R.flip(run, 'pump')
    expect(run.timeline.events.map((e) => e.label)).toEqual(['Pump switched off', 'Pump set to auto'])
  })

  it('shows failure, and a click on it presses Reset instead of switching the power', () => {
    const run = auto()
    R.flip(run, 'mains', false)
    R.flip(run, 'tank-low', true) // not a switch: ignored
    R.setTank(run, 'tank', 'empty')
    R.flip(run, 'tap-kitchen', true)
    expect(run.state.controllers.pump.failed).toBe(true)
    const v = buildView(run.doc, R.shownSolution(run), run.state, false, null)
    expect(v.partStates.pump).toEqual({ on: false, controller: 'failed' })
    expect(v.readouts.pump.lines).toEqual(['Stopped: no water.', 'Click to reset.'])
    expect(run.timeline.events.at(-1)?.label).toBe('Pump stopped: no water')
    // Click: Reset. With no water it fails again at once; the power is not touched.
    R.flip(run, 'pump')
    expect(run.state.controls.pump).toBe(true)
    expect(run.timeline.events.map((e) => [e.label, e.byItself === true]).slice(-3)).toEqual([
      ['Pump reset', false],
      ['Pump started by itself', true],
      ['Pump stopped: no water', true],
    ])
    expect(run.state.controllers.pump.failed).toBe(true)
    // With water back, Reset starts it.
    R.setTank(run, 'tank', 'half')
    R.flip(run, 'pump')
    expect(run.state.controllers.pump).toMatchObject({ running: true, failed: false })
    // Not in failure: a click switches the power off.
    R.flip(run, 'pump')
    expect(run.state.controls.pump).toBe(false)
  })

  it('starts the run with the first decisions already taken: no mains, so the pump starts at once', () => {
    const doc = autoSampleDoc()
    const off = { ...doc, parts: doc.parts.map((p) => (p.type === 'mains' ? { ...p, props: { ...p.props, onAtStart: false } } : p)) } as typeof doc
    const run = R.startRun(off)
    expect(run.state.controllers.pump.running).toBe(true)
    expect(run.timeline.events.map((e) => e.label)).toEqual(['Pump started by itself'])
  })
})

describe('a toilet in the run', () => {
  const toiletDoc = () => {
    const base = autoSampleDoc()
    const wc = newPart('toilet', 'wc', 82, 5, { name: 'Toilet' })
    return {
      ...base,
      parts: [...base.parts, wc],
      pipes: [...base.pipes, { id: 'p-wc', a: { partId: 'tap-kitchen', portId: 'in' }, b: { partId: 'wc', portId: 'in' }, size: 'thin' as const, via: [], lengthM: null }],
    }
  }

  it('flushes with a click, marks it, fills, and shows litres to go while it does', () => {
    const run = R.startRun(toiletDoc())
    expect(run.state.cisternToGoL.wc ?? 0).toBe(0)
    expect(buildView(run.doc, R.shownSolution(run), run.state, false, null).clickable).toContain('wc')
    expect(R.flush(run, 'wc')).toBe(true)
    expect(run.timeline.events.map((e) => e.label)).toContain('Toilet flushed')
    expect(run.state.cisternToGoL.wc).toBe(CONFIG.partDefaults.toilet.cisternL)
    R.tick(run, 1000)
    const view = buildView(run.doc, R.shownSolution(run), run.state, false, null)
    expect(view.readouts.wc.lines[0]).toMatch(/^filling, \d+(\.\d)? L to go$/)
    expect(view.partStates.wc).toEqual({ filling: true })
    // A second click while it refills does nothing, and adds no mark.
    const marks = run.timeline.events.length
    expect(R.flush(run, 'wc')).toBe(false)
    expect(run.timeline.events).toHaveLength(marks)
    // Later it is full and shut, and nothing more is marked.
    R.setSpeed(run, 600)
    R.tick(run, 1000)
    R.tick(run, 1000)
    expect(run.state.cisternToGoL.wc).toBe(0)
    expect(run.timeline.events.map((e) => e.label).filter((l) => l.includes('Toilet'))).toEqual(['Toilet flushed'])
    expect(buildView(run.doc, R.shownSolution(run), run.state, false, null).partStates.wc).toEqual({ filling: false })
  })

  it('does not flush while looking at the past, or a part that is not a toilet', () => {
    const run = R.startRun(toiletDoc())
    R.tick(run, 1000)
    R.scrubTo(run, 0)
    expect(R.flush(run, 'wc')).toBe(false)
    R.backToNow(run)
    expect(R.flush(run, 'mains')).toBe(false)
  })

  it('leaves a house outline with no readout and not clickable', () => {
    const base = toiletDoc()
    const doc = { ...base, parts: [newPart('house', 'house-1', 40, 0), ...base.parts] }
    const run = R.startRun(doc)
    const view = buildView(doc, R.shownSolution(run), run.state, false, null)
    expect(view.clickable).not.toContain('house-1')
    expect(view.readouts['house-1']).toBeUndefined()
    expect(view.partStates['house-1']).toBeUndefined()
  })
})
