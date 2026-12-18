// From the engine's answer to what the drawing shows: pipe water, part states, readouts beside
// parts, warning highlights. Plain TypeScript, no React, so it can be tested.
import { CONFIG } from '../../shared/config'
import { CONTROLLABLE, type ProjectDoc } from '../../shared/model'
import type { HighlightKind, PartVisual, PipeVisual, Readout } from '../diagram/Diagram'
import { durationWords, flowWords } from '../../shared/sim/words'
import type { Finding, FindingCode, SimState, Solution } from '../../shared/sim/types'

/** The findings that are drawn on the drawing as warnings. The rest are only in the strip. */
export const DRAWN_WARNINGS: readonly FindingCode[] = ['mains-backflow', 'pump-recirculating', 'pump-running-dry', 'autopump-failed', 'autopump-weak', 'autopump-cycling', 'tank-overflowing', 'vessel-over-rated', 'vessel-precharge-high', 'vessel-draining']

export interface TestView {
  pipeStates: Record<string, PipeVisual>
  partStates: Record<string, PartVisual>
  readouts: Record<string, Readout>
  highlight: { parts: Record<string, HighlightKind>; pipes: Record<string, HighlightKind> }
  /** Parts a person can click. */
  clickable: string[]
}

const kPa = (v: number) => `${Math.round(v)} kPa`

export function buildView(doc: ProjectDoc, solution: Solution, state: SimState, locked: boolean, focus: Finding | null): TestView {
  const still = CONFIG.sim.stillBelowLMin
  const pipeStates: Record<string, PipeVisual> = {}
  for (const pipe of doc.pipes) {
    const r = solution.pipes[pipe.id]
    if (!r) continue
    if (r.status === 'flowing') pipeStates[pipe.id] = { state: 'flowing', flowLMin: Math.abs(r.flowLMin), dir: r.flowLMin >= 0 ? 1 : -1 }
    else pipeStates[pipe.id] = { state: r.status === 'still' ? 'still' : 'dry' }
  }

  const partStates: Record<string, PartVisual> = {}
  const readouts: Record<string, Readout> = {}
  const clickable: string[] = []
  for (const part of doc.parts) {
    const r = solution.parts[part.id]
    if (!r) continue
    if (CONTROLLABLE[part.type] && !locked && part.id in state.controls) clickable.push(part.id)
    if ((part.type === 'tank' || part.type === 'toilet') && !locked) clickable.push(part.id)
    switch (r.type) {
      case 'mains':
        partStates[part.id] = { on: r.on }
        readouts[part.id] = r.backflow
          ? { lines: [`back ${flowWords(-r.flowLMin)}`], tone: 'warning', side: 'above' }
          : { lines: [r.on ? (r.flowLMin >= still ? flowWords(r.flowLMin) : 'on') : 'outage'], tone: r.on ? 'normal' : 'warning', side: 'above' }
        break
      case 'pump':
        partStates[part.id] = { on: r.on }
        if (r.runningDry) readouts[part.id] = { lines: ['no water'], tone: 'warning', side: 'above' }
        else if (r.on) readouts[part.id] = { lines: [r.flowLMin >= still ? flowWords(r.flowLMin) : 'no flow'], side: 'above' }
        break
      case 'autoPump': {
        const controller = !r.power ? 'off' : r.running ? 'running' : r.failed ? 'failed' : 'standby'
        partStates[part.id] = { on: r.running, controller }
        if (controller === 'off') readouts[part.id] = { lines: ['off'], side: 'above' }
        else if (controller === 'failed') readouts[part.id] = { lines: ['Stopped: no water.', 'Click to reset.'], tone: 'warning', side: 'above' }
        else if (controller === 'running') readouts[part.id] = { lines: ['running', r.flowLMin >= still ? flowWords(r.flowLMin) : 'no flow'], side: 'above' }
        else readouts[part.id] = { lines: ['standing by', ...(r.outletKPa !== null ? [kPa(r.outletKPa)] : [])], side: 'above' }
        break
      }
      case 'valve':
        partStates[part.id] = { open: r.open }
        break
      case 'checkValve':
        partStates[part.id] = { passing: !r.holding && Math.abs(r.flowLMin) >= still }
        break
      case 'reducingValve': {
        partStates[part.id] = { passing: r.flowLMin >= still }
        const lines: string[] = [r.state]
        if (r.beforeKPa !== null) lines.push(`before ${kPa(r.beforeKPa)}`)
        if (r.afterKPa !== null) lines.push(`after ${kPa(r.afterKPa)}`)
        if (r.flowLMin >= still) lines.push(flowWords(r.flowLMin))
        readouts[part.id] = { lines, side: 'above' }
        break
      }
      case 'outlet': {
        partStates[part.id] = { open: r.open }
        const lines: string[] = []
        if (r.open) lines.push(r.flowLMin >= still ? flowWords(r.flowLMin) : 'no water')
        if (r.pressureKPa !== null) lines.push(kPa(r.pressureKPa))
        if (lines.length) readouts[part.id] = { lines, tone: r.open && r.flowLMin < still ? 'warning' : 'normal' }
        break
      }
      case 'toilet': {
        partStates[part.id] = { filling: r.filling }
        if (r.filling) {
          const lines = [r.flowLMin >= still ? `filling, ${(Math.round(r.toGoL * 10) / 10).toString()} L to go` : 'waiting for water', ...(r.flowLMin >= still ? [flowWords(r.flowLMin)] : [])]
          if (r.pressureKPa !== null) lines.push(kPa(r.pressureKPa))
          readouts[part.id] = { lines, tone: r.flowLMin < still ? 'warning' : 'normal' }
        } else if (r.pressureKPa !== null) readouts[part.id] = { lines: [kPa(r.pressureKPa)] }
        break
      }
      case 'bladderTank': {
        partStates[part.id] = { waterPct: r.levelPct }
        const lines = [`${(Math.round(r.waterL * 10) / 10).toString()} L held`]
        if (r.pressureKPa !== null) lines.push(kPa(r.pressureKPa))
        if (r.flowLMin >= still) lines.push(`filling ${flowWords(r.flowLMin)}`)
        else if (r.flowLMin <= -still) lines.push(`giving ${flowWords(-r.flowLMin)}`)
        readouts[part.id] = { lines, tone: r.pressureKPa !== null && r.pressureKPa > r.ratedKPa ? 'warning' : 'normal' }
        break
      }
      case 'house':
        break
      case 'geyser': {
        const rated = part.type === 'geyser' ? part.props.ratedKPa : 0
        readouts[part.id] = { lines: [r.inletPressureKPa === null ? 'no water' : kPa(r.inletPressureKPa), `rated ${rated} kPa`], side: 'above' }
        break
      }
      case 'tank': {
        partStates[part.id] = { levelPct: r.levelPct }
        const lines = [`${Math.round(r.volumeL)} L`, `${Math.round(r.levelPct)} %`]
        if (r.secondsToFull !== null) lines.push(`full in ${durationWords(r.secondsToFull)}`)
        else if (r.secondsToEmpty !== null) lines.push(`empty in ${durationWords(r.secondsToEmpty)}`)
        if (r.overflowLMin >= still) lines.push(`spilling ${flowWords(r.overflowLMin)}`)
        readouts[part.id] = { lines, tone: r.overflowLMin >= still ? 'warning' : 'normal' }
        break
      }
    }
  }

  const highlight: TestView['highlight'] = { parts: {}, pipes: {} }
  for (const f of solution.findings) {
    if (!DRAWN_WARNINGS.includes(f.code)) continue
    for (const id of f.partIds) highlight.parts[id] = 'warning'
    for (const id of f.pipeIds) highlight.pipes[id] = 'warning'
  }
  if (focus) {
    for (const id of focus.partIds) highlight.parts[id] = 'focus'
    for (const id of focus.pipeIds) highlight.pipes[id] = 'focus'
  }
  return { pipeStates, partStates, readouts, highlight, clickable }
}

/** Findings in the order they are shown: warnings first, then the ordinary notes. Check valves
 *  holding are many and ordinary, so they are returned apart. */
export function sortFindings(findings: readonly Finding[]): { loud: Finding[]; holding: Finding[] } {
  const loud = findings.filter((f) => f.code !== 'check-valve-holding')
  loud.sort((a, b) => Number(b.level === 'warning') - Number(a.level === 'warning'))
  return { loud, holding: findings.filter((f) => f.code === 'check-valve-holding') }
}
