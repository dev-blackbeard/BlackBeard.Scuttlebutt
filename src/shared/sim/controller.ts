// The pump's automatic controller, and the settling of an instant.
//
// A controller reads the pressure at its pump's outlet and starts the pump when that falls below
// its start pressure. While the pump runs it watches the flow: when the flow has stayed below the
// "flow has stopped" limit for the stop delay, it stops the pump. With no water to pump it stops
// the pump and goes into failure: it stays stopped, even when water comes back, until someone
// presses Reset (or switches it off and on). Its built-in check valve is the pump itself: a pump that is not
// running passes nothing either way.
//
// Everything here is a decision about one instant. Time passing (the stop delay counting down) is
// done by `advance`, which then asks for the instant to be settled again.
import { CONFIG } from '../config'
import { partLabel } from '../parts'
import type { ControllerEvent, ControllerState, SimState } from './types'
import { heldArray, heldRecord, controlValue, solveHydraulics, type Hydraulics } from './hydraulics'
import { kPaOfHead, type Network } from './network'

const NOISE_S = 1e-9

export const freshController = (): ControllerState => ({ running: false, lowFlowS: 0, failed: false })

/** A copy of the controllers, with one for every pump that has one. Safe to change. */
export function copyControllers(net: Network, from: Record<string, ControllerState> | undefined): Record<string, ControllerState> {
  const out: Record<string, ControllerState> = {}
  for (const ap of net.autoPumps) out[ap.partId] = { ...freshController(), ...from?.[ap.partId] }
  return out
}

/** Flow through a pump, in litres per minute. */
export function pumpFlowLMin(h: Hydraulics, link: number): number {
  return h.used[link] ? h.qM3S[link] * 60000 : 0
}

/** Pressure at a connection point as a controller reads it: no pressure reads as zero. */
export function readPressureKPa(net: Network, h: Hydraulics, node: number): number {
  const head = h.effHeadM[node]
  if (!Number.isFinite(head)) return 0
  return Math.max(0, kPaOfHead(head - net.nodes[node].elevM))
}

/**
 * Let the controllers react to the instant `state` describes. `controllers` and `held` are
 * changed in place: the controllers by what they decide, and `held` by what the water now has.
 * Returns the solution of the settled instant. Each start or stop is added to `events`.
 */
export function settleInstant(
  net: Network,
  state: SimState,
  controllers: Record<string, ControllerState>,
  held: Float64Array,
  events: ControllerEvent[] | null,
  snapshot: () => SimState,
): Hydraulics {
  const view: SimState = { ...state, controllers }
  let h = solveHydraulics(net, view, held)
  held.set(h.nextHeldM)
  const { flowStoppedBelowLMin } = CONFIG.sim.controller
  for (let round = 0; round < CONFIG.sim.controller.maxRoundsPerInstant; round++) {
    let changed = false
    for (const ap of net.autoPumps) {
      const c = controllers[ap.partId]
      const part = net.partById.get(ap.partId)!
      const say = (what: string) => {
        if (events) events.push({ tS: state.tS, label: `${partLabel(part)} ${what}`, partId: ap.partId, byItself: true, state: snapshot() })
      }
      if (!controlValue(net, state, ap.partId)) {
        // Switched off: the controller rests, with nothing to remember.
        if (c.running) changed = true
        c.running = false
        c.lowFlowS = 0
        c.failed = false
        continue
      }
      // In failure it stays stopped, whatever the water or the pressure.
      if (c.failed) continue
      const water = h.supplied[ap.inNode] === 1
      if (c.running) {
        if (!water) {
          c.running = false
          c.lowFlowS = 0
          c.failed = true
          say('stopped: no water')
          changed = true
        } else if (pumpFlowLMin(h, ap.link) >= flowStoppedBelowLMin) {
          c.lowFlowS = 0
        } else if (c.lowFlowS >= ap.stopDelayS - NOISE_S) {
          c.running = false
          c.lowFlowS = 0
          say('stopped: no flow')
          changed = true
        }
      } else if (readPressureKPa(net, h, ap.outNode) < ap.startKPa) {
        // It starts whether or not there is water: with none, it finds out and fails (next round).
        c.running = true
        c.lowFlowS = 0
        say('started by itself')
        changed = true
      }
    }
    if (!changed) break
    h = solveHydraulics(net, view, held)
    held.set(h.nextHeldM)
  }
  return h
}

export { heldArray, heldRecord }
