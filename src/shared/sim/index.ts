// The engine: see types.ts for the contract and hydraulics.ts for how the network is solved.
import { controlAtStart, type ProjectDoc } from '../model'
import { advance, advanceWithEvents, settle } from './advance'
import { heldRecord, solveHydraulics } from './hydraulics'
import { compiled, kPaOfHead, vesselWaterAtKPa } from './network'
import { copyControllers } from './controller'
import { solve } from './solution'
import type { Engine, SimState } from './types'

export function initialState(doc: ProjectDoc): SimState {
  const tankVolumeL: Record<string, number> = {}
  const controls: Record<string, boolean> = {}
  const net = compiled(doc)
  for (const part of doc.parts) {
    if (part.type === 'tank') tankVolumeL[part.id] = (part.props.capacityL * Math.min(100, Math.max(0, part.props.startLevelPct))) / 100
    const control = controlAtStart(part)
    if (control !== null) controls[part.id] = control
  }
  const empty: SimState = { tS: 0, tankVolumeL, controls, controllers: copyControllers(net, undefined), heldHeadM: {}, cisternToGoL: {}, vesselWaterL: {} }
  // A bladder tank starts charged to the pressure of whatever supplies it: the line as it is with
  // the vessel taken out, at the height of its connection. One that nothing supplies is empty.
  const bare = solveHydraulics(net, empty)
  const vesselWaterL: Record<string, number> = {}
  for (const v of net.vessels) {
    const supplied = v.node >= 0 && bare.supplied[v.node] === 1 && Number.isFinite(bare.headM[v.node])
    vesselWaterL[v.partId] = supplied ? vesselWaterAtKPa(v, kPaOfHead(bare.headM[v.node] - v.elevM)) : 0
  }
  const start: SimState = { ...empty, vesselWaterL }
  // Water that is supplied at the start is remembered, so that cutting its supply shuts it in.
  const h = solveHydraulics(net, start)
  return { ...start, heldHeadM: heldRecord(net, h.nextHeldM) }
}

/** Only the switches the state already holds can be flipped: initialState lists every one. */
export function setControl(state: SimState, partId: string, value: boolean): SimState {
  if (!(partId in state.controls) || state.controls[partId] === value) return state
  return { ...state, controls: { ...state.controls, [partId]: value } }
}

/** Press Reset on a controller that is in failure. Anything else is left as it is. */
export function resetController(state: SimState, partId: string): SimState {
  const c = state.controllers[partId]
  if (!c?.failed) return state
  return { ...state, controllers: { ...state.controllers, [partId]: { ...c, failed: false, lowFlowS: 0 } } }
}

/**
 * Flush a toilet. A cistern that is full takes in its whole volume again; one that is still
 * refilling is left as it is, so a second click does nothing.
 */
export function flushToilet(doc: ProjectDoc, state: SimState, partId: string): SimState {
  const part = doc.parts.find((p) => p.id === partId)
  if (!part || part.type !== 'toilet') return state
  if ((state.cisternToGoL?.[partId] ?? 0) > 0) return state
  return { ...state, cisternToGoL: { ...state.cisternToGoL, [partId]: part.props.cisternL } }
}

export function setTankVolume(doc: ProjectDoc, state: SimState, partId: string, volumeL: number): SimState {
  const tank = doc.parts.find((p) => p.id === partId)
  if (!tank || tank.type !== 'tank' || !Number.isFinite(volumeL)) return state
  const clamped = Math.min(tank.props.capacityL, Math.max(0, volumeL))
  return { ...state, tankVolumeL: { ...state.tankVolumeL, [partId]: clamped } }
}

export { advance, advanceWithEvents, settle, solve }
export { advanceWithTotals, type WaterTotals } from './advance'
export { createTimeline } from './timeline'

export const engine: Engine = { initialState, solve, advance, advanceWithEvents, settle, setControl, flushToilet, resetController, setTankVolume }
