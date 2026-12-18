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
import { copyControllers, pumpFlowLMin, readPressureKPa, settleInstant } from './controller'
import { partLabel } from '../parts'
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
  /** Litres per second into each bladder tank (negative: out of it). */
  dW: Float64Array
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
function viewOf(net: Network, state: SimState, volumes: Float64Array, controllers: Record<string, ControllerState>, toGo: Float64Array, water: Float64Array): SimState {
  const tankVolumeL: Record<string, number> = {}
  net.tanks.forEach((t, i) => (tankVolumeL[t.partId] = volumes[i]))
  const vesselWaterL: Record<string, number> = {}
  net.vessels.forEach((v, i) => (vesselWaterL[v.partId] = water[i]))
  return { ...state, tankVolumeL, controllers, cisternToGoL: cisternRecord(net, toGo), vesselWaterL }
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
  const dW = new Float64Array(net.vessels.length)
  net.vessels.forEach((_, i) => (dW[i] = h.vesselQ[i] * 1000))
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
  return { dV, dC, dW, autoFlowLMin: net.autoPumps.map((ap) => pumpFlowLMin(h, ap.link)), mainsIn, mainsBack, outlets, overflow }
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
  const vesselCfg = CONFIG.sim.vessel
  const hasVessels = net.vessels.length > 0
  const { flowStoppedBelowLMin } = CONFIG.sim.controller

  // What the controllers remember and what shut-in water remembers change as time passes.
  const controllers = copyControllers(net, state.controllers)
  const held = heldArray(net, state.heldHeadM)
  const powered = net.autoPumps.map((ap) => controlValue(net, state, ap.partId))
  // Litres each toilet's cistern still has to take in.
  const C = new Float64Array(net.cisterns.map((c) => Math.min(c.volumeL, Math.max(0, state.cisternToGoL?.[c.partId] ?? 0))))

  // Litres of water each bladder tank holds.
  const W = new Float64Array(net.vessels.map((v) => Math.min(v.volumeL, Math.max(0, state.vesselWaterL?.[v.partId] ?? 0))))

  let t = 0
  /** The system at this moment, settled: the controllers have reacted to it. */
  const settle = (): Hydraulics => {
    const at = { ...state, tS: state.tS + t }
    return settleInstant(net, { ...viewOf(net, at, V, controllers, C, W) }, controllers, held, events, () => ({
      ...viewOf(net, at, V, copyControllers(net, controllers), C, W),
      heldHeadM: heldRecord(net, held),
    }))
  }
  let h: number = maxStepS
  /** The system as it is now, settled. */
  let inst = settle()
  let k1 = rates(net, inst, V, C)
  /** Flow through each pump with a controller as it is now. */
  let flow0 = k1.autoFlowLMin
  let guard = 0
  while (seconds - t > 1e-9 && guard++ < 1_000_000) {
    h = Math.min(h, maxStepS, seconds - t)
    if (hasVessels) {
      // A bladder tank is stiff, so it is worked out over the step together with the rest
      // (implicit Euler), and the step is kept short enough that it moves only a little of its
      // volume, and lands where a pump's controller would start it.
      for (let tries = 0; tries < 16; tries++) {
        const hyd = solveHydraulics(net, viewOf(net, state, V, controllers, C, W), held, h)
        k1 = rates(net, hyd, V, C)
        flow0 = rates(net, inst, V, C).autoFlowLMin
        let fit = 1
        net.vessels.forEach((v, i) => {
          const move = Math.abs(k1.dW[i]) * h
          const allowed = vesselCfg.stepFrac * v.volumeL
          if (move > allowed) fit = Math.min(fit, allowed / move)
        })
        net.autoPumps.forEach((ap, j) => {
          const c = controllers[ap.partId]
          if (!powered[j] || c.running || c.failed) return
          const before = readPressureKPa(net, inst, ap.outNode)
          const after = readPressureKPa(net, hyd, ap.outNode)
          const target = ap.startKPa - vesselCfg.landBelowStartKPa
          if (before >= ap.startKPa && after > target && before > after && after < ap.startKPa + 0.5) fit = Math.min(fit, (before - target) / (before - after))
          else if (before >= ap.startKPa && after < target) fit = Math.min(fit, (before - target) / (before - after))
        })
        if (fit >= 1 || h <= minStepS) break
        h = Math.max(minStepS, h * Math.max(0.05, fit < 0.999 ? fit * 0.98 : fit))
      }
    }
    // Cut the step short to land exactly on the next thing that changes how something behaves:
    // a tank reaching a mark, a cistern full, a bladder tank empty, or a controller stopping its pump.
    // Only the last landing found is kept: each one that is found is earlier than the ones before.
    let event = -1
    let target = 0
    let cEvent = -1
    let wEvent = -1
    let stopping = -1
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
          cEvent = wEvent = stopping = -1
        }
      }
    })
    net.cisterns.forEach((_, i) => {
      const rate = k1.dC[i]
      if (rate < 0 && C[i] > 0) {
        const dt = -C[i] / rate
        if (dt > 0 && dt <= h) {
          h = dt
          cEvent = i
          event = wEvent = stopping = -1
        }
      }
    })
    net.vessels.forEach((_, i) => {
      const rate = k1.dW[i]
      if (rate < 0 && W[i] > vesselCfg.emptyBelowL) {
        const dt = -W[i] / rate
        if (dt > 0 && dt <= h) {
          h = dt
          wEvent = i
          event = cEvent = stopping = -1
        }
      }
    })
    net.autoPumps.forEach((ap, j) => {
      const c = controllers[ap.partId]
      if (!powered[j] || !c.running || flow0[j] >= flowStoppedBelowLMin) return
      const dt = ap.stopDelayS - c.lowFlowS
      if (dt > 0 && dt < h) {
        h = dt
        stopping = j
        event = cEvent = wEvent = -1
      }
    })
    const landed = event >= 0 || cEvent >= 0 || wEvent >= 0

    const Vp = new Float64Array(V.length)
    for (let i = 0; i < V.length; i++) Vp[i] = Math.min(cap[i], Math.max(0, V[i] + h * k1.dV[i]))
    if (event >= 0) Vp[event] = target
    const Cp = new Float64Array(C.length)
    for (let i = 0; i < C.length; i++) Cp[i] = Math.max(0, C[i] + h * k1.dC[i])
    if (cEvent >= 0) Cp[cEvent] = 0
    const k2 = rates(net, solveHydraulics(net, viewOf(net, state, Vp, controllers, Cp, W), held, hasVessels ? h : undefined), Vp, Cp)

    let err = 0
    for (let i = 0; i < V.length; i++) err = Math.max(err, (Math.abs(k2.dV[i] - k1.dV[i]) * h) / 2 / cap[i])
    net.cisterns.forEach((c, i) => (err = Math.max(err, (Math.abs(k2.dC[i] - k1.dC[i]) * h) / 2 / c.volumeL)))
    net.vessels.forEach((v, i) => (err = Math.max(err, (Math.abs(k2.dW[i] - k1.dW[i]) * h) / 2 / v.volumeL)))
    if (err > stepErrorFrac && h > minStepS) {
      h = Math.max(minStepS, h * Math.max(0.1, 0.9 * Math.sqrt(stepErrorFrac / err)))
      continue
    }

    // A step that lands on an event keeps the rate it started with, so it lands exactly; any
    // other step takes the average of the rates at its two ends.
    const w2 = landed ? 0 : 0.5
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
    const Wn = new Float64Array(W.length)
    for (let i = 0; i < W.length; i++) {
      Wn[i] = wEvent === i ? 0 : W[i] + h * (w1 * k1.dW[i] + w2 * k2.dW[i])
      if (Wn[i] < -1e-6 * net.vessels[i].volumeL) outside = true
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
    const wasHolding = net.vessels.map((_, i) => W[i] > vesselCfg.emptyBelowL)
    for (let i = 0; i < W.length; i++) W[i] = Wn[i] < vesselCfg.emptyBelowL ? 0 : Math.min(net.vessels[i].volumeL, Wn[i])
    // A controller counts the time its pump has been running with next to no flow. With a bladder
    // tank the flow fades rather than stops, so the moment it crossed the limit is worked out
    // from the flow at both ends of the step.
    let flow1: number[] | null = null
    if (hasVessels) flow1 = rates(net, solveHydraulics(net, viewOf(net, state, V, controllers, C, W), held), V, C).autoFlowLMin
    net.autoPumps.forEach((ap, j) => {
      const c = controllers[ap.partId]
      if (!powered[j] || !c.running) return
      if (flow1) {
        const f0 = flow0[j]
        const f1 = flow1[j]
        const low = flowStoppedBelowLMin
        if (stopping === j) c.lowFlowS = ap.stopDelayS
        else if (f0 >= low && f1 >= low) c.lowFlowS = 0
        else if (f0 < low && f1 < low) c.lowFlowS += h
        else if (f0 >= low) c.lowFlowS = h * (1 - (f0 - low) / (f0 - f1))
        else c.lowFlowS = 0
        return
      }
      if (flow0[j] >= flowStoppedBelowLMin) c.lowFlowS = 0
      else c.lowFlowS = stopping === j ? ap.stopDelayS : c.lowFlowS + h
    })
    t += h
    inst = settle()
    // A bladder tank that has just run out of water: say so.
    net.vessels.forEach((v, i) => {
      if (!wasHolding[i] || W[i] > 0) return
      const at = { ...state, tS: state.tS + t }
      events.push({
        tS: state.tS + t,
        label: `${partLabel(net.partById.get(v.partId)!)} ran empty`,
        partId: v.partId,
        byItself: true,
        state: { ...viewOf(net, at, V, copyControllers(net, controllers), C, W), heldHeadM: heldRecord(net, held) },
      })
    })
    k1 = rates(net, inst, V, C)
    flow0 = k1.autoFlowLMin
    h = h * Math.min(4, err > 0 ? 0.9 * Math.sqrt(stepErrorFrac / err) : 4)
  }

  const tankVolumeL = { ...state.tankVolumeL }
  tanks.forEach((tank, i) => (tankVolumeL[tank.partId] = V[i]))
  return { state: { ...state, tS: state.tS + seconds, tankVolumeL, controllers, heldHeadM: heldRecord(net, held), cisternToGoL: cisternRecord(net, C), vesselWaterL: Object.fromEntries(net.vessels.map((v, i) => [v.partId, W[i]])) }, totals, events }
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
