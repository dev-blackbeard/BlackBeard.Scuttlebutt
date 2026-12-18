// The live run behind the Test tab. Plain TypeScript: no React, no timers, no clock. The screen
// calls `tick` with the real time that has passed, and everything else a person can do.
//
// A run belongs to one drawing (the document object). Leaving the tab pauses it; coming back to
// the same drawing finds it where it was. A changed drawing gets a new run from its start.
import { CONFIG } from '../../shared/config'
import { CONTROLLABLE, type Part, type ProjectDoc } from '../../shared/model'
import { partLabel } from '../../shared/parts'
import { engine, createTimeline } from '../../shared/sim'
import type { ControllerEvent, SimState, Solution, Timeline } from '../../shared/sim/types'

export type TankShortcut = keyof typeof CONFIG.sim.tankShortcuts

export interface Run {
  readonly doc: ProjectDoc
  /** The live state: the present moment of the system. */
  state: SimState
  timeline: Timeline
  speed: number
  playing: boolean
  /** The moment being looked at when the person has scrubbed into the past, else null. */
  viewS: number | null
  /** Counts every change, so a screen can tell when to redraw. */
  version: number
  solved: { state: SimState; solution: Solution } | null
}

/** The starting state, with the pump controllers' first decisions (a pump may start at once). */
function firstState(doc: ProjectDoc): { state: SimState; events: ControllerEvent[] } {
  return engine.settle(doc, engine.initialState(doc))
}

/** Mark on the timeline what the controllers did by themselves, keeping the state at each moment. */
function noteEvents(timeline: Timeline, events: readonly ControllerEvent[]) {
  for (const e of events) {
    timeline.record(e.state)
    timeline.mark({ tS: e.tS, label: e.label, partId: e.partId, byItself: true })
  }
}

export function startRun(doc: ProjectDoc): Run {
  const { state, events } = firstState(doc)
  const timeline = createTimeline(state)
  noteEvents(timeline, events)
  return { doc, state, timeline, speed: CONFIG.sim.defaultSpeed, playing: true, viewS: null, version: 0, solved: null }
}

const runs = new WeakMap<ProjectDoc, Run>()

/** The run for this drawing: the one kept from before, or a new one. */
export function runFor(doc: ProjectDoc): Run {
  let run = runs.get(doc)
  if (!run) {
    run = startRun(doc)
    runs.set(doc, run)
  }
  return run
}

const changed = (run: Run) => {
  run.version++
}

/** The moment on show: the past when scrubbed back, else the present. */
export function shownState(run: Run): SimState {
  return run.viewS === null ? run.state : run.timeline.stateAt(run.viewS)
}

/** The flows and pressures for the moment on show. Solved once per state. */
export function shownSolution(run: Run): Solution {
  const state = shownState(run)
  if (!run.solved || run.solved.state !== state) run.solved = { state, solution: engine.solve(run.doc, state) }
  return run.solved.solution
}

export const isLooking = (run: Run) => run.viewS !== null

/** Let real time pass. Returns true if the system moved. */
export function tick(run: Run, realMs: number): boolean {
  if (!run.playing || run.viewS !== null) return false
  const counted = Math.min(Math.max(0, realMs), CONFIG.sim.maxFrameMs)
  const seconds = (counted / 1000) * run.speed
  if (!(seconds > 0)) return false
  const { state, events } = engine.advanceWithEvents(run.doc, run.state, seconds)
  run.state = state
  noteEvents(run.timeline, events)
  run.timeline.record(run.state)
  changed(run)
  return true
}

export function setSpeed(run: Run, speed: number) {
  if (run.speed === speed) return
  run.speed = speed
  changed(run)
}

export function play(run: Run) {
  // From the past, playing is "Continue from here", which is its own button.
  if (run.viewS !== null || run.playing) return
  run.playing = true
  changed(run)
}

export function pause(run: Run) {
  if (!run.playing) return
  run.playing = false
  changed(run)
}

export function togglePlay(run: Run) {
  if (run.playing) pause(run)
  else play(run)
}

/** What a switch's change is called on the timeline, for example "Mains off" or "Garden tap opened". */
export function changeLabel(part: Part, value: boolean): string {
  const name = partLabel(part)
  if (part.type === 'mains' || part.type === 'pump') return `${name} ${value ? 'on' : 'off'}`
  if (part.type === 'autoPump') return `${name} ${value ? 'set to auto' : 'switched off'}`
  return `${name} ${value ? 'opened' : 'closed'}`
}

/** Flip a switch, or set it. Refused (false) while looking at the past, or for a part with no switch. */
export function flip(run: Run, partId: string, value?: boolean): boolean {
  if (run.viewS !== null) return false
  const part = run.doc.parts.find((p) => p.id === partId)
  if (!part || !CONTROLLABLE[part.type] || !(partId in run.state.controls)) return false
  // A controller in failure: a click presses Reset. Power is switched in the ordinary way otherwise.
  if (part.type === 'autoPump' && value === undefined && run.state.controllers[partId]?.failed && run.state.controls[partId]) {
    commit(run, engine.resetController(run.state, partId), `${partLabel(part)} reset`, partId)
    return true
  }
  const next = value ?? !run.state.controls[partId]
  const changedState = engine.setControl(run.state, partId, next)
  if (changedState === run.state) return false
  commit(run, changedState, changeLabel(part, next), partId)
  return true
}

/** Flush a toilet. Does nothing while its cistern is still refilling. */
export function flush(run: Run, partId: string): boolean {
  if (run.viewS !== null) return false
  const part = run.doc.parts.find((p) => p.id === partId)
  if (!part || part.type !== 'toilet') return false
  const flushed = engine.flushToilet(run.doc, run.state, partId)
  if (flushed === run.state) return false
  commit(run, flushed, `${partLabel(part)} flushed`, partId)
  return true
}

/** Set a tank to empty, half or full. */
export function setTank(run: Run, partId: string, level: TankShortcut): boolean {
  if (run.viewS !== null) return false
  const part = run.doc.parts.find((p) => p.id === partId)
  if (!part || part.type !== 'tank') return false
  const state = engine.setTankVolume(run.doc, run.state, partId, part.props.capacityL * CONFIG.sim.tankShortcuts[level])
  commit(run, state, `${partLabel(part)} set to ${level}`, partId)
  return true
}

/** Record a change the person made: the new state replaces the one kept at this moment. */
function commit(run: Run, state: SimState, label: string, partId: string) {
  run.timeline.mark({ tS: run.state.tS, label, partId })
  // The controllers react at once, and what they do is marked as theirs.
  const settled = engine.settle(run.doc, state)
  run.state = settled.state
  noteEvents(run.timeline, settled.events)
  run.timeline.record(run.state)
  changed(run)
}

/** Look at an earlier moment. Pauses. Dragging all the way to the end is the present again. */
export function scrubTo(run: Run, tS: number) {
  const end = run.timeline.endS
  run.playing = false
  run.viewS = tS >= end ? null : Math.max(0, tS)
  changed(run)
}

/** Carry on from the moment being looked at, dropping what came after. */
export function continueFromHere(run: Run) {
  if (run.viewS === null) return
  run.timeline.truncateAfter(run.viewS)
  run.state = run.timeline.stateAt(run.viewS)
  run.viewS = null
  run.playing = true
  changed(run)
}

/** Stop looking at the past. Stays paused. */
export function backToNow(run: Run) {
  if (run.viewS === null) return
  run.viewS = null
  changed(run)
}

/** Back to the starting state set in Setup, with the history cleared. */
export function reset(run: Run) {
  const { state, events } = firstState(run.doc)
  run.state = state
  run.timeline = createTimeline(state)
  noteEvents(run.timeline, events)
  run.viewS = null
  changed(run)
}

/** "0:05:09": hours, minutes and seconds. */
export function clockText(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
