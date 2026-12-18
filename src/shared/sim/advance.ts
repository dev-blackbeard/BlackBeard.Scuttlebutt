// Letting simulated time pass: the tank volumes are the only things that change by themselves.
//
// Each step solves the network at the start and at the end of the step and takes the average
// (Heun's method). The difference between the two is a measure of the step's error; a step whose
// error is too large is taken again shorter, and a step that went well lets the next one be
// longer. A step that would carry a tank past empty, past full or into the last part where its
// float valve closes is cut short to land exactly there. So the answer depends on how fast the
// levels change, not on how the caller cuts up the time.
import { CONFIG } from '../config'
import type { ProjectDoc } from '../model'
import type { ControllerEvent, ControllerState, SimState } from './types'
import { compiled, type Network } from './network'
import { controlValue, solveHydraulics, type Hydraulics } from './hydraulics'
import { copyControllers, pumpFlowLMin, settleInstant } from './controller'
import { heldArray, heldRecord } from './hydraulics'

/** Water that crossed the edge of the system during an advance, in litres. */
export interface WaterTotals {
  /** In from the mains. */
  mainsInL: number
  /** Back into the mains. */
  mainsBackL: number
  /** Out through taps, showers and garden taps. */
  outletsL: number
  /** Spilt over the top of full tanks. */
  overflowL: number
}

interface Rates {
  /** Litres per second into each tank, after a full tank's surplus has spilt. */
  dV: Float64Array
  /** Litres per second the toilets' cisterns have still to take in: zero or negative. */
  dC: Float64Array
  /** Litres per minute through each pump that has a controller. */
  autoFlowLMin: number[]
  mainsIn: number
  mainsBack: number
  outlets: number
  overflow: number
}

/** A tank this close to its capacity is full: what comes in beyond what goes out spills over. */
export const FULL_FRAC = 1e-12

/** A cistern with less than this left to take in is full (litres). */
const CISTERN_FULL_L = 1e-9

/** The state as the solver sees it: the tank volumes and cisterns being stepped, and the controllers as they are. */
function viewOf(net: Network, state: SimState, volumes: Float64Array, controllers: Record<string, ControllerState>, toGo: Float64Array): SimState {
  const tankVolumeL: Record<string, number> = {}
  net.tanks.forEach((t, i) => (tankVolumeL[t.partId] = volumes[i]))
  return { ...state, tankVolumeL, controllers, cisternToGoL: cisternRecord(net, toGo) }
}

function cisternRecord(net: Network, toGo: Float64Array): Record<string, number> {
  const out: Record<string, number> = {}
  net.cisterns.forEach((c, i) => (out[c.partId] = toGo[i]))
  return out
}

function rates(net: Network, h: Hydraulics, volumes: Float64Array, toGo: Float64Array): Rates {
  const dC = new Float64Array(net.cisterns.length)
  net.cisterns.forEach((c, i) => {
    if (toGo[i] > 0 && h.used[c.link]) dC[i] = -h.qM3S[c.link] * 1000
  })
  const dV = new Float64Array(net.tanks.length)
  let overflow = 0
  net.tanks.forEach((t, i) => {
    let gain = (h.tankInQ[i] - h.tankOutQ[i]) * 1000
    if (volumes[i] >= t.capacityL * (1 - FULL_FRAC) && gain > 0) {
      overflow += gain
      gain = 0
    }
    dV[i] = gain
  })
  let mainsIn = 0
  let mainsBack = 0
  for (const q of h.mainsQ) {
    if (q > 0) mainsIn += q * 1000
    else mainsBack -= q * 1000
  }
  let outlets = 0
  net.links.forEach((link, k) => {
    if (link.kind === 'outlet' && h.used[k]) outlets += h.qM3S[k] * 1000
  })
  return { dV, dC, autoFlowLMin: net.autoPumps.map((ap) => pumpFlowLMin(h, ap.link)), mainsIn, mainsBack, outlets, overflow }
}

/** Advance, and also report the water that came in and went out on the way, and what the pump
 *  controllers did by themselves. */
export function advanceWithTotals(doc: ProjectDoc, state: SimState, seconds: number): { state: SimState; totals: WaterTotals; events: ControllerEvent[] } {
  const totals: WaterTotals = { mainsInL: 0, mainsBackL: 0, outletsL: 0, overflowL: 0 }
  const events: ControllerEvent[] = []
  if (!(seconds > 0)) return { state, totals, events }
  const net = compiled(doc)
  const tanks = net.tanks
  const cap = tanks.map((t) => t.capacityL)
  const V = new Float64Array(tanks.map((t) => Math.min(t.capacityL, Math.max(0, state.tankVolumeL[t.partId] ?? 0))))
  const { maxStepS, minStepS, stepErrorFrac, floatTaperFrac } = CONFIG.sim
  const { flowStoppedBelowLMin } = CONFIG.sim.controller

  // What the controllers remember and what shut-in water remembers change as time passes.
  const controllers = copyControllers(net, state.controllers)
  const held = heldArray(net, state.heldHeadM)
  const powered = net.autoPumps.map((ap) => controlValue(net, state, ap.partId))
  // Litres each toilet's cistern still has to take in.
  const C = new Float64Array(net.cisterns.map((c) => Math.min(c.volumeL, Math.max(0, state.cisternToGoL?.[c.partId] ?? 0))))

  let t = 0
  /** The system at this moment, settled: the controllers have reacted to it. */
  const settle = (): Hydraulics => {
    const at = { ...state, tS: state.tS + t }
    return settleInstant(net, { ...viewOf(net, at, V, controllers, C) }, controllers, held, events, () => ({
      ...viewOf(net, at, V, copyControllers(net, controllers), C),
      heldHeadM: heldRecord(net, held),
    }))
  }
  let h: number = maxStepS
  let k1 = rates(net, settle(), V, C)
  let guard = 0
  while (seconds - t > 1e-9 && guard++ < 1_000_000) {
    h = Math.min(h, maxStepS, seconds - t)
    // Cut the step short to land on the next thing that changes how a tank behaves.
    let event = -1
    let target = 0
    tanks.forEach((tank, i) => {
      const rate = k1.dV[i]
      const marks: number[] = []
      if (rate < 0 && V[i] > 0) marks.push(0)
      if (rate < 0 && tank.floatValve) marks.push(cap[i] * (1 - floatTaperFrac))
      if (rate > 0 && V[i] < cap[i]) marks.push(cap[i])
      if (rate > 0 && tank.floatValve) marks.push(cap[i] * (1 - floatTaperFrac))
      for (const mark of marks) {
        const dt = (mark - V[i]) / rate
        if (dt > 0 && dt <= h) {
          h = dt
          event = i
          target = mark
        }
      }
    })

    // ... and on a cistern becoming full.
    let cEvent = -1
    net.cisterns.forEach((_, i) => {
      const rate = k1.dC[i]
      if (rate < 0 && C[i] > 0) {
        const dt = -C[i] / rate
        if (dt > 0 && dt <= h) {
          h = dt
          event = -1
          cEvent = i
        }
      }
    })

    // Land exactly on the moment a controller stops its pump: the flow has been low for the
    // whole stop delay.
    let stopping = -1
    net.autoPumps.forEach((ap, j) => {
      const c = controllers[ap.partId]
      if (!powered[j] || !c.running || k1.autoFlowLMin[j] >= flowStoppedBelowLMin) return
      const dt = ap.stopDelayS - c.lowFlowS
      if (dt > 0 && dt < h) {
        h = dt
        event = -1
        stopping = j
      }
    })

    const Vp = new Float64Array(V.length)
    for (let i = 0; i < V.length; i++) Vp[i] = Math.min(cap[i], Math.max(0, V[i] + h * k1.dV[i]))
    if (event >= 0) Vp[event] = target
    const Cp = new Float64Array(C.length)
    for (let i = 0; i < C.length; i++) Cp[i] = Math.max(0, C[i] + h * k1.dC[i])
    if (cEvent >= 0) Cp[cEvent] = 0
    const k2 = rates(net, solveHydraulics(net, viewOf(net, state, Vp, controllers, Cp), held), Vp, Cp)

    let err = 0
    for (let i = 0; i < V.length; i++) err = Math.max(err, (Math.abs(k2.dV[i] - k1.dV[i]) * h) / 2 / cap[i])
    net.cisterns.forEach((c, i) => (err = Math.max(err, (Math.abs(k2.dC[i] - k1.dC[i]) * h) / 2 / c.volumeL)))
    if (err > stepErrorFrac && h > minStepS) {
      h = Math.max(minStepS, h * Math.max(0.1, 0.9 * Math.sqrt(stepErrorFrac / err)))
      continue
    }

    // A step that lands on an event keeps the rate it started with, so it lands exactly; any
    // other step takes the average of the rates at its two ends.
    const w2 = event >= 0 || cEvent >= 0 ? 0 : 0.5
    const w1 = 1 - w2
    const Vn = new Float64Array(V.length)
    let outside = false
    for (let i = 0; i < V.length; i++) {
      Vn[i] = event === i ? target : V[i] + h * (w1 * k1.dV[i] + w2 * k2.dV[i])
      if (Vn[i] < -1e-9 * cap[i] || Vn[i] > cap[i] * (1 + 1e-9)) outside = true
    }
    const Cn = new Float64Array(C.length)
    for (let i = 0; i < C.length; i++) {
      Cn[i] = cEvent === i ? 0 : C[i] + h * (w1 * k1.dC[i] + w2 * k2.dC[i])
      if (Cn[i] < -1e-9 * net.cisterns[i].volumeL) outside = true
    }
    if (outside && h > minStepS) {
      h = Math.max(minStepS, h / 2)
      continue
    }
    totals.mainsInL += h * (w1 * k1.mainsIn + w2 * k2.mainsIn)
    totals.mainsBackL += h * (w1 * k1.mainsBack + w2 * k2.mainsBack)
    totals.outletsL += h * (w1 * k1.outlets + w2 * k2.outlets)
    totals.overflowL += h * (w1 * k1.overflow + w2 * k2.overflow)
    for (let i = 0; i < V.length; i++) {
      // What a step carried a hair past full spilt over; a hair below empty is rounding.
      if (Vn[i] > cap[i]) totals.overflowL += Vn[i] - cap[i]
      V[i] = Math.min(cap[i], Math.max(0, Vn[i]))
    }
    for (let i = 0; i < C.length; i++) C[i] = Cn[i] < CISTERN_FULL_L ? 0 : Cn[i]
    // A controller counts the time its pump has been running with next to no flow.
    net.autoPumps.forEach((ap, j) => {
      const c = controllers[ap.partId]
      if (!powered[j] || !c.running) return
      if (k1.autoFlowLMin[j] >= flowStoppedBelowLMin) c.lowFlowS = 0
      else c.lowFlowS = stopping === j ? ap.stopDelayS : c.lowFlowS + h
    })
    t += h
    k1 = rates(net, settle(), V, C)
    h = h * Math.min(4, err > 0 ? 0.9 * Math.sqrt(stepErrorFrac / err) : 4)
  }

  const tankVolumeL = { ...state.tankVolumeL }
  tanks.forEach((tank, i) => (tankVolumeL[tank.partId] = V[i]))
  return { state: { ...state, tS: state.tS + seconds, tankVolumeL, controllers, heldHeadM: heldRecord(net, held), cisternToGoL: cisternRecord(net, C) }, totals, events }
}

export function advance(doc: ProjectDoc, state: SimState, seconds: number): SimState {
  return advanceWithTotals(doc, state, seconds).state
}

export function advanceWithEvents(doc: ProjectDoc, state: SimState, seconds: number): { state: SimState; events: ControllerEvent[] } {
  const { state: next, events } = advanceWithTotals(doc, state, seconds)
  return { state: next, events }
}

/**
 * Let the controllers react to the state as it is now, and remember what the water holds. For a
 * moment when something was just switched, with no time passing.
 */
export function settle(doc: ProjectDoc, state: SimState): { state: SimState; events: ControllerEvent[] } {
  const net = compiled(doc)
  const events: ControllerEvent[] = []
  const controllers = copyControllers(net, state.controllers)
  const held = heldArray(net, state.heldHeadM)
  settleInstant(net, state, controllers, held, events, () => ({ ...state, controllers: copyControllers(net, controllers), heldHeadM: heldRecord(net, held) }))
  return { state: { ...state, controllers, heldHeadM: heldRecord(net, held) }, events }
}
