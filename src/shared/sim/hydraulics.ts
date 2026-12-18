// The solver: heads at every connection point and flows in every link, for one state.
//
// The method is the one EPANET uses (Todini's global gradient method): every link's loss is
// made straight at its present flow, which turns the balance of flow at every node into one set
// of linear equations in the node heads. Solve them, work out the new flows, and repeat until
// nothing moves. Elements that pass water one way only (check valves, pumps, outlets, a tank's
// inlet) are open or shut; after each solution their positions are checked against the heads
// and the solution is repeated until none needs to change.
//
// Before solving, every connection point that water could reach from a supply (a mains that is
// on, a tank with water in it) is found. Everything else has no supply and no flow. What it has
// instead depends on whether the water has a way out:
//   - With a way out (an open tap, a float valve that is open, a mains that is off, an empty
//     tank's outlet) it has run away: no pressure.
//   - With no way out it is shut in. It keeps its water and the pressure it last had while it was
//     supplied. That pressure is remembered in the state (`heldHeadM`). If it was never supplied
//     its pressure is not known.
// Where shut-in water of different pressures is joined and stays shut in, the higher pressure wins.
import { CONFIG } from '../config'
import { controlAtStart, type ProjectDoc } from '../model'
import type { SimState } from './types'
import { addDiagonal, addOff, profileFor, solveProfile } from './linear'
import { compiled, headOfKPa, linkLoss, vesselHeadM, type Network } from './network'

/** Everything the solver found for one state. Flows in m3/s, heads in metres above the ground. */
export interface Hydraulics {
  net: Network
  /** Per node: 1 where water can reach. */
  supplied: Uint8Array
  /** Per node: 1 where a supply holds the head (a mains that is on, a tank's outlet). */
  held: Uint8Array
  /** Per node: head in metres, NaN where there is no supply. */
  headM: Float64Array
  /** Per link: flow in m3/s, positive from `from` to `to`. Zero for links not in use. */
  qM3S: Float64Array
  /** Per link: 1 when it takes part (switched on, both ends supplied). */
  used: Uint8Array
  /** Per link: 0 when a one-way element is shut. */
  open: Uint8Array
  /** Per link: the head of open air or of the tank at the far end, for links with `to` = -1. */
  sinkHeadM: Float64Array
  /** Per tank. Flow in through the inlet and out through the outlet, in m3/s. */
  tankInQ: Float64Array
  tankOutQ: Float64Array
  /** Per tank: how far open the float valve is, 0 to 1. */
  floatOpen: Float64Array
  /** Per tank: 1 when it holds no water. */
  empty: Uint8Array
  /** Per mains: flow out into the house, m3/s. Negative is water going back. */
  mainsQ: Float64Array
  /** Per link: for a pressure reducing valve, 0 shut, 1 fully open, 2 reducing. */
  prvState: Uint8Array
  /** Per bladder tank: flow into it, m3/s. Negative is water coming out. */
  vesselQ: Float64Array
  /** Per node: 1 when it has no supply and no way out: shut-in water. */
  shutIn: Uint8Array
  /** Per node: the head in metres where there is water at a known pressure (supplied, or shut in
   *  with a remembered pressure). NaN elsewhere. */
  effHeadM: Float64Array
  /** Per node: what to remember for the next solve. Equal to `effHeadM`. */
  nextHeldM: Float64Array
}

/** The remembered heads of a state as one number per node, NaN where there is none. */
export function heldArray(net: Network, held: Record<string, number> | undefined): Float64Array {
  const out = new Float64Array(net.nodes.length).fill(NaN)
  if (!held) return out
  net.nodes.forEach((node, i) => {
    const v = held[node.key]
    if (typeof v === 'number' && Number.isFinite(v)) out[i] = v
  })
  return out
}

/** The remembered heads of the network as they are kept in the state. */
export function heldRecord(net: Network, held: Float64Array): Record<string, number> {
  const out: Record<string, number> = {}
  net.nodes.forEach((node, i) => {
    if (Number.isFinite(held[i])) out[node.key] = held[i]
  })
  return out
}

/** A shut link still joins its ends by this tiny conductance, so a section held only by shut
 *  links keeps a defined head. Its flow is reported as zero. (EPANET does the same.) */
const SHUT_CONDUCTANCE = 1e-12
/** A one-way element shuts when water would go backwards faster than this, in m3/s. */
const SHUT_BELOW_M3S = 1e-10
/** A shut element opens when the head pushing it forward is more than this, in metres. */
export const OPEN_ABOVE_M = 1e-7
/** Stands in for a head held by a reducing valve: a conductance so large it pins the node. */
const PIN_CONDUCTANCE = 1e8
/** A tank this close to its capacity, as a fraction of it, has its float valve shut. */
const FLOAT_SHUT_FRAC = 1e-9
/** A tank with less than this fraction of its capacity in it is empty. */
export const EMPTY_FRAC = 1e-9

export const controlValue = (net: Network, state: SimState, partId: string): boolean => {
  const given = state.controls[partId]
  if (given !== undefined) return given
  const part = net.partById.get(partId)
  return part ? controlAtStart(part) === true : false
}

/** How far a float valve is open at this volume: fully until the last part, then closing evenly. */
export function floatOpening(capacityL: number, volumeL: number, floatValve: boolean): number {
  if (!floatValve) return 1
  // A tank within rounding of full is full: the valve is shut. Without this, a hair of lost volume
  // (1e-10 litre of rounding) leaves the valve "open" by a hair, which is a way out for the water
  // behind it, and shut-in pressure would drain away.
  if (capacityL - volumeL <= FLOAT_SHUT_FRAC * capacityL) return 0
  const taperL = CONFIG.sim.floatTaperFrac * capacityL
  return Math.min(1, Math.max(0, (capacityL - volumeL) / taperL))
}

const ONE_WAY: Record<string, boolean> = { checkValve: true, reducingValve: true, pump: true, mainsOff: true, tankInlet: true, tankOutlet: true, outlet: true }

// Warm start: the last answer for each network is the first guess for the next. It changes how
// many rounds the solver takes, never (beyond the tolerance) what it finds.
const warm = new WeakMap<Network, { q: Float64Array; open: Uint8Array }>()

/**
 * `held` is the remembered heads (see `heldArray`); without it they are read from the state.
 *
 * `stepS` is for time stepping. Without it every bladder tank that holds water is a supply with
 * the head its water gives it (like a tank's outlet), which is the instant as it is. With it, a
 * bladder tank is a link whose head follows the water it takes in over the step, worked out
 * together with the rest (implicit Euler): water and air are stiff, and this stays steady at
 * any step.
 */
export function solveHydraulics(net: Network, state: SimState, held?: Float64Array, stepS?: number): Hydraulics {
  const { nodes, links, tanks, mains } = net
  const volumes = state.tankVolumeL
  const nN = nodes.length
  const nL = links.length

  // Heads held by a supply.
  const fixedHead = new Float64Array(nN).fill(NaN)
  const empty = new Uint8Array(tanks.length)
  const floatOpen = new Float64Array(tanks.length)
  for (const m of mains) {
    if (m.node >= 0 && controlValue(net, state, m.partId)) fixedHead[m.node] = nodes[m.node].elevM + headOfKPa(m.pressureKPa)
  }
  const emptyBelowL = CONFIG.sim.vessel.emptyBelowL
  const vesselL = net.vessels.map((v) => Math.min(v.volumeL, Math.max(0, state.vesselWaterL?.[v.partId] ?? 0)))
  const vesselSeed = new Uint8Array(nN)
  net.vessels.forEach((v, i) => {
    if (v.node < 0 || vesselL[i] <= emptyBelowL) return
    if (stepS === undefined) fixedHead[v.node] = vesselHeadM(v, vesselL[i])
    else vesselSeed[v.node] = 1
  })
  tanks.forEach((t, i) => {
    const v = Math.min(t.capacityL, Math.max(0, volumes[t.partId] ?? 0))
    empty[i] = v <= EMPTY_FRAC * t.capacityL ? 1 : 0
    floatOpen[i] = floatOpening(t.capacityL, v, t.floatValve)
    if (!empty[i] && t.outletNode >= 0) fixedHead[t.outletNode] = t.baseM + v / 1000 / t.areaM2
  })

  // Which links are switched in, the head at their open end, and how a float valve narrows.
  const on = new Uint8Array(nL)
  const sinkHeadM = new Float64Array(nL)
  const bScale = new Float64Array(nL).fill(1)
  links.forEach((link, k) => {
    switch (link.kind) {
      case 'pipe':
      case 'checkValve':
      case 'reducingValve':
      case 'geyser':
        on[k] = 1
        break
      case 'pump':
        // A pump with a controller runs when it is switched on and its controller has started it.
        on[k] = controlValue(net, state, link.partId!) && (!link.auto || state.controllers?.[link.partId!]?.running === true) ? 1 : 0
        break
      case 'valve':
      case 'outlet':
        // A toilet's cistern is open only while it is taking in water after a flush.
        on[k] = (link.cistern ? (state.cisternToGoL?.[link.partId!] ?? 0) > 0 : controlValue(net, state, link.partId!)) ? 1 : 0
        if (link.kind === 'outlet') sinkHeadM[k] = nodes[link.from].elevM
        break
      case 'mainsOff':
        on[k] = controlValue(net, state, link.partId!) ? 0 : 1
        sinkHeadM[k] = nodes[link.from].elevM
        break
      case 'tankInlet': {
        const t = tanks[link.tank]
        const f = floatOpen[link.tank]
        on[k] = f > 0 ? 1 : 0
        bScale[k] = f * f
        sinkHeadM[k] = t.topM
        break
      }
      case 'vessel': {
        // Stepping: the vessel is in the solve. The instant: it is a held head, above, and not a link.
        const i = link.vessel
        on[k] = stepS === undefined ? 0 : 1
        sinkHeadM[k] = vesselHeadM(net.vessels[i], vesselL[i])
        break
      }
      case 'tankOutlet':
        on[k] = empty[link.tank]
        sinkHeadM[k] = tanks[link.tank].baseM
        break
    }
    if (link.from < 0) on[k] = 0
  })

  // Where water can reach: out from every held head, through links that would let it pass that
  // way. A one-way element passes forward only; a pump only while it is on.
  const supplied = new Uint8Array(nN)
  const queue: number[] = []
  for (let i = 0; i < nN; i++) {
    if (!Number.isNaN(fixedHead[i]) || vesselSeed[i]) {
      supplied[i] = 1
      queue.push(i)
    }
  }
  while (queue.length) {
    const n = queue.pop()!
    for (const k of net.linksAt[n]) {
      const link = links[k]
      if (!on[k] || link.to < 0) continue
      const forward = link.from === n
      if (!forward && ONE_WAY[link.kind]) continue
      const other = forward ? link.to : link.from
      if (!supplied[other]) {
        supplied[other] = 1
        queue.push(other)
      }
    }
  }

  // Water with no supply and no way out is shut in. Working back from every open end, a point
  // has a way out if water could run from it to one: through a link that is in use, forwards
  // through anything, backwards only through a link that passes both ways. Reaching a supplied
  // point is not a way out: that water cannot leave, it can only fall to that pressure.
  const drains = new Uint8Array(nN)
  const drainQueue: number[] = []
  links.forEach((link, k) => {
    // (A bladder tank is a dead end, not a way out.)
    if (on[k] && link.to < 0 && link.kind !== 'vessel' && !supplied[link.from] && !drains[link.from]) {
      drains[link.from] = 1
      drainQueue.push(link.from)
    }
  })
  while (drainQueue.length) {
    const n = drainQueue.pop()!
    for (const k of net.linksAt[n]) {
      const link = links[k]
      if (!on[k] || link.to < 0) continue
      const arrives = link.to === n
      if (!arrives && ONE_WAY[link.kind]) continue
      const other = arrives ? link.from : link.to
      if (supplied[other] || drains[other]) continue
      drains[other] = 1
      drainQueue.push(other)
    }
  }
  const shutIn = new Uint8Array(nN)
  for (let i = 0; i < nN; i++) shutIn[i] = !supplied[i] && !drains[i] ? 1 : 0

  // The unknowns: heads of supplied points that no supply holds.
  const index = new Int32Array(nN).fill(-1)
  let n = 0
  for (let i = 0; i < nN; i++) if (supplied[i] && Number.isNaN(fixedHead[i])) index[i] = n++
  const used = new Uint8Array(nL)
  const usedList: number[] = []
  for (let k = 0; k < nL; k++) {
    const link = links[k]
    if (on[k] && supplied[link.from] && (link.to < 0 || supplied[link.to])) {
      used[k] = 1
      usedList.push(k)
    }
  }

  // A bladder tank with no water in it is a dead end: it takes water, never gives it.
  const oneWay = (k: number): boolean => ONE_WAY[links[k].kind] || (links[k].kind === 'vessel' && vesselL[links[k].vessel] <= emptyBelowL)
  const vesselOf = (k: number) => ({ info: net.vessels[links[k].vessel], startL: vesselL[links[k].vessel], stepS: stepS ?? 0 })

  const start = warm.get(net)
  const q = new Float64Array(nL)
  const open = new Uint8Array(nL).fill(1)
  for (const k of usedList) {
    const link = links[k]
    if (start && start.q.length === nL) {
      q[k] = start.q[k]
      open[k] = start.open[k]
    } else {
      q[k] = link.law === 'pump' ? Math.sqrt(link.h0 / link.r) / 2 : 1e-4
    }
    if (!oneWay(k) || link.kind === 'reducingValve') open[k] = 1
    if (open[k] && q[k] === 0) q[k] = 1e-6
  }
  // A reducing valve starts every solve fully open, whatever it was last time, so the answer
  // depends only on the state given and not on the history of solves.
  const reducing = new Uint8Array(nL)
  const setHeadM = (k: number) => nodes[links[k].to].elevM + headOfKPa(links[k].setKPa)
  const pinned = (k: number) => links[k].kind === 'reducingValve' && reducing[k] === 1 && open[k] === 1 && index[links[k].to] >= 0
  const { bandM } = CONFIG.sim.reducingValve

  const H = new Float64Array(nN)
  for (let i = 0; i < nN; i++) H[i] = fixedHead[i]
  const pairs: number[] = []
  for (const k of usedList) {
    const mi = index[links[k].from]
    const mj = links[k].to >= 0 ? index[links[k].to] : -1
    if (mi >= 0 && mj >= 0) pairs.push(mi, mj)
  }
  const A = profileFor(n, pairs)
  const rhs = new Float64Array(n)
  const P = new Float64Array(nL)
  const C = new Float64Array(nL)
  const tol = CONFIG.sim.flowToleranceLMin / 60000

  const headAt = (k: number, end: number): number => (end < 0 ? sinkHeadM[k] : H[end])

  for (let round = 0; round < CONFIG.sim.maxStatusRounds; round++) {
    for (let iter = 0; iter < CONFIG.sim.maxIterations; iter++) {
      A.values.fill(0)
      rhs.fill(0)
      for (const k of usedList) {
        const link = links[k]
        let p: number
        let c: number
        if (pinned(k)) {
          // Reducing: it passes whatever keeps the head after it at the setting. Its flow is a known
          // quantity this round (and is worked out again below); the point after it is pinned.
          p = 0
          c = q[k]
        } else if (open[k]) {
          const [h, dh] = linkLoss(link, q[k], bScale[k], link.law === 'vessel' ? vesselOf(k) : undefined)
          p = 1 / dh
          c = q[k] - p * h
        } else {
          p = SHUT_CONDUCTANCE
          c = 0
        }
        P[k] = p
        C[k] = c
        const i = link.from
        const j = link.to
        const mi = index[i]
        const mj = j >= 0 ? index[j] : -1
        if (mi >= 0) {
          addDiagonal(A, mi, p)
          rhs[mi] -= c
          if (mj >= 0) addOff(A, mi, mj, -p)
          else rhs[mi] += p * headAt(k, j)
        }
        if (mj >= 0) {
          addDiagonal(A, mj, p)
          rhs[mj] += c
          if (mi < 0) rhs[mj] += p * H[i]
          if (pinned(k)) {
            addDiagonal(A, mj, PIN_CONDUCTANCE)
            rhs[mj] += PIN_CONDUCTANCE * setHeadM(k)
          }
        }
      }
      if (n > 0) solveProfile(A, rhs)
      for (let i = 0; i < nN; i++) if (index[i] >= 0) H[i] = rhs[index[i]]
      let change = 0
      for (const k of usedList) {
        if (pinned(k)) continue
        const link = links[k]
        const next = open[k] ? C[k] + P[k] * (H[link.from] - headAt(k, link.to)) : 0
        change = Math.max(change, Math.abs(next - q[k]))
        q[k] = next
      }
      // A reducing valve passes what the other links at its outlet draw away.
      for (const k of usedList) {
        if (!pinned(k)) continue
        const to = links[k].to
        let next = 0
        for (const j of net.linksAt[to]) {
          if (j === k || !used[j]) continue
          next += links[j].from === to ? q[j] : -q[j]
        }
        change = Math.max(change, Math.abs(next - q[k]))
        q[k] = next
      }
      if (change < tol) break
    }

    // Check every one-way element against the heads it now sits between.
    let changed = false
    for (const k of usedList) {
      const link = links[k]
      if (link.kind === 'reducingValve') {
        // The usual three tests on the head before it, the head after it and the flow, with a
        // dead band so a state is left only when the heads are clearly past the setting.
        const set = setHeadM(k)
        const hin = H[link.from]
        const hout = H[link.to]
        const canPin = index[link.to] >= 0
        let state: 'shut' | 'open' | 'reducing' = !open[k] ? 'shut' : reducing[k] ? 'reducing' : 'open'
        const was = state
        if (state === 'reducing') {
          if (q[k] < -SHUT_BELOW_M3S) state = 'shut'
          else if (hin < set - bandM) state = 'open'
        } else if (state === 'open') {
          if (q[k] < -SHUT_BELOW_M3S) state = 'shut'
          else if (canPin && hout > set + bandM) state = 'reducing'
        } else if (canPin && hin > set + bandM && hout < set - bandM) state = 'reducing'
        else if (hin < set - bandM ? hin > hout + bandM : hin > hout + OPEN_ABOVE_M && hout <= set + bandM) state = 'open'
        if (state !== was) {
          open[k] = state === 'shut' ? 0 : 1
          reducing[k] = state === 'reducing' ? 1 : 0
          q[k] = state === 'shut' ? 0 : Math.max(q[k], 1e-6)
          changed = true
        }
        continue
      }
      if (!oneWay(k)) continue
      if (open[k]) {
        if (q[k] < -SHUT_BELOW_M3S) {
          open[k] = 0
          q[k] = 0
          changed = true
        }
      } else {
        const lift = link.law === 'pump' ? link.h0 : 0
        if (H[link.from] - headAt(k, link.to) + lift > OPEN_ABOVE_M) {
          open[k] = 1
          q[k] = 1e-6
          changed = true
        }
      }
    }
    if (!changed) break
  }
  for (const k of usedList) if (!open[k] || (oneWay(k) && q[k] < 0)) q[k] = 0
  const prvState = new Uint8Array(nL)
  for (const k of usedList) if (links[k].kind === 'reducingValve') prvState[k] = !open[k] ? 0 : reducing[k] ? 2 : 1
  warm.set(net, { q: q.slice(), open: open.slice() })

  // The pressure of shut-in water: what it last had. Points joined by a path that passes both
  // ways are one body of water and share one head, the highest remembered in it. A check valve
  // that would pass water from one shut-in body to another lets the lower one take the higher
  // head; one that would pass water from shut-in water into a supply lets it fall to that
  // supply's head.
  const before = held ?? heldArray(net, state.heldHeadM)
  const parent = new Int32Array(nN)
  for (let i = 0; i < nN; i++) parent[i] = i
  const root = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]]
      i = parent[i]
    }
    return i
  }
  links.forEach((link, k) => {
    if (on[k] && link.to >= 0 && shutIn[link.from] && shutIn[link.to] && !ONE_WAY[link.kind]) parent[root(link.from)] = root(link.to)
  })
  const bodyHead = new Float64Array(nN).fill(NaN)
  for (let i = 0; i < nN; i++) {
    if (!shutIn[i] || !Number.isFinite(before[i])) continue
    const r = root(i)
    if (!(bodyHead[r] >= before[i])) bodyHead[r] = before[i]
  }
  for (let pass = 0; pass < 8; pass++) {
    let moved = false
    links.forEach((link, k) => {
      if (link.kind !== 'checkValve' || !on[k] || link.to < 0) return
      if (shutIn[link.from] && shutIn[link.to]) {
        const a = root(link.from)
        const b = root(link.to)
        if (Number.isFinite(bodyHead[a]) && !(bodyHead[b] >= bodyHead[a])) {
          bodyHead[b] = bodyHead[a]
          moved = true
        }
      } else if (shutIn[link.from] && supplied[link.to]) {
        const a = root(link.from)
        if (Number.isFinite(bodyHead[a]) && Number.isFinite(H[link.to]) && bodyHead[a] > H[link.to] + OPEN_ABOVE_M) {
          bodyHead[a] = H[link.to]
          moved = true
        }
      }
    })
    if (!moved) break
  }
  const effHeadM = new Float64Array(nN).fill(NaN)
  for (let i = 0; i < nN; i++) {
    if (supplied[i]) effHeadM[i] = H[i]
    else if (shutIn[i]) effHeadM[i] = bodyHead[root(i)]
  }

  for (let i = 0; i < nN; i++) if (!supplied[i]) H[i] = NaN
  const heldPoint = new Uint8Array(nN)
  for (let i = 0; i < nN; i++) heldPoint[i] = Number.isNaN(fixedHead[i]) ? 0 : 1

  // Flow out of a held point: the sum over its links.
  const outOf = (node: number): number => {
    let sum = 0
    for (const k of net.linksAt[node]) {
      if (!used[k]) continue
      if (links[k].from === node) sum += q[k]
      else sum -= q[k]
    }
    return sum
  }
  const tankInQ = new Float64Array(tanks.length)
  const tankOutQ = new Float64Array(tanks.length)
  tanks.forEach((t, i) => {
    tankInQ[i] = used[t.inletLink] ? q[t.inletLink] : 0
    if (t.outletNode < 0) return
    tankOutQ[i] = empty[i] ? -(used[t.outletLink] ? q[t.outletLink] : 0) : outOf(t.outletNode)
  })
  // Flow into each bladder tank: stepping, the flow of its link; at the instant, what its node gives out.
  const vesselQ = new Float64Array(net.vessels.length)
  net.vessels.forEach((v, i) => {
    if (v.node < 0) return
    if (stepS === undefined) vesselQ[i] = vesselL[i] > emptyBelowL ? -outOf(v.node) : 0
    else vesselQ[i] = used[v.link] ? q[v.link] : 0
  })
  const mainsQ = new Float64Array(mains.length)
  mains.forEach((m, i) => {
    if (m.node < 0) return
    mainsQ[i] = Number.isNaN(fixedHead[m.node]) ? -(used[m.offLink] ? q[m.offLink] : 0) : outOf(m.node)
  })

  return { net, supplied, held: heldPoint, headM: H, qM3S: q, used, open, sinkHeadM, tankInQ, tankOutQ, floatOpen, empty, mainsQ, vesselQ, prvState, shutIn, effHeadM, nextHeldM: effHeadM }
}

export const hydraulicsFor = (doc: ProjectDoc, state: SimState): Hydraulics => solveHydraulics(compiled(doc), state)
