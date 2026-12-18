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
// on, a tank with water in it) is found. Everything else has no supply: no pressure, no flow.
import { CONFIG } from '../config'
import { controlAtStart, type ProjectDoc } from '../model'
import type { SimState } from './types'
import { compiled, headOfKPa, linkLoss, type Network } from './network'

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
  q: Float64Array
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
}

/** A shut link still joins its ends by this tiny conductance, so a section held only by shut
 *  links keeps a defined head. Its flow is reported as zero. (EPANET does the same.) */
const SHUT_CONDUCTANCE = 1e-12
/** A one-way element shuts when water would go backwards faster than this, in m3/s. */
const SHUT_BELOW_M3S = 1e-10
/** A shut element opens when the head pushing it forward is more than this, in metres. */
export const OPEN_ABOVE_M = 1e-7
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
  const taperL = CONFIG.sim.floatTaperFrac * capacityL
  return Math.min(1, Math.max(0, (capacityL - volumeL) / taperL))
}

const ONE_WAY: Record<string, boolean> = { checkValve: true, pump: true, mainsOff: true, tankInlet: true, tankOutlet: true, outlet: true }

// Warm start: the last answer for each network is the first guess for the next. It changes how
// many rounds the solver takes, never (beyond the tolerance) what it finds.
const warm = new WeakMap<Network, { q: Float64Array; open: Uint8Array }>()

export function solveHydraulics(net: Network, state: SimState): Hydraulics {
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
      case 'geyser':
        on[k] = 1
        break
      case 'valve':
      case 'pump':
      case 'outlet':
        on[k] = controlValue(net, state, link.partId!) ? 1 : 0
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
    if (!Number.isNaN(fixedHead[i])) {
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
    if (!ONE_WAY[link.kind]) open[k] = 1
    if (open[k] && q[k] === 0) q[k] = 1e-6
  }

  const H = new Float64Array(nN)
  for (let i = 0; i < nN; i++) H[i] = fixedHead[i]
  const A = new Float64Array(n * n)
  const rhs = new Float64Array(n)
  const P = new Float64Array(nL)
  const C = new Float64Array(nL)
  const tol = CONFIG.sim.flowToleranceLMin / 60000

  const headAt = (k: number, end: number): number => (end < 0 ? sinkHeadM[k] : H[end])

  for (let round = 0; round < CONFIG.sim.maxStatusRounds; round++) {
    for (let iter = 0; iter < CONFIG.sim.maxIterations; iter++) {
      A.fill(0)
      rhs.fill(0)
      for (const k of usedList) {
        const link = links[k]
        let p: number
        let c: number
        if (open[k]) {
          const [h, dh] = linkLoss(link, q[k], bScale[k])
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
          A[mi * n + mi] += p
          rhs[mi] -= c
          if (mj >= 0) A[mi * n + mj] -= p
          else rhs[mi] += p * headAt(k, j)
        }
        if (mj >= 0) {
          A[mj * n + mj] += p
          rhs[mj] += c
          if (mi >= 0) A[mj * n + mi] -= p
          else rhs[mj] += p * H[i]
        }
      }
      if (n > 0) choleskySolve(A, rhs, n)
      for (let i = 0; i < nN; i++) if (index[i] >= 0) H[i] = rhs[index[i]]
      let change = 0
      for (const k of usedList) {
        const link = links[k]
        const next = open[k] ? C[k] + P[k] * (H[link.from] - headAt(k, link.to)) : 0
        change = Math.max(change, Math.abs(next - q[k]))
        q[k] = next
      }
      if (change < tol) break
    }

    // Check every one-way element against the heads it now sits between.
    let changed = false
    for (const k of usedList) {
      const link = links[k]
      if (!ONE_WAY[link.kind]) continue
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
  for (const k of usedList) if (!open[k] || (ONE_WAY[links[k].kind] && q[k] < 0)) q[k] = 0
  warm.set(net, { q: q.slice(), open: open.slice() })

  for (let i = 0; i < nN; i++) if (!supplied[i]) H[i] = NaN
  const held = new Uint8Array(nN)
  for (let i = 0; i < nN; i++) held[i] = Number.isNaN(fixedHead[i]) ? 0 : 1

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
  const mainsQ = new Float64Array(mains.length)
  mains.forEach((m, i) => {
    if (m.node < 0) return
    mainsQ[i] = Number.isNaN(fixedHead[m.node]) ? -(used[m.offLink] ? q[m.offLink] : 0) : outOf(m.node)
  })

  return { net, supplied, held, headM: H, q, used, open, sinkHeadM, tankInQ, tankOutQ, floatOpen, empty, mainsQ }
}

export const hydraulicsFor = (doc: ProjectDoc, state: SimState): Hydraulics => solveHydraulics(compiled(doc), state)

/** Solve A x = b in place for a symmetric positive definite A (n by n, row major). x is left in b. */
function choleskySolve(A: Float64Array, b: Float64Array, n: number): void {
  for (let j = 0; j < n; j++) {
    const jn = j * n
    let d = A[jn + j]
    for (let k = 0; k < j; k++) d -= A[jn + k] * A[jn + k]
    // A tiny or negative pivot can only come from rounding on a node joined by shut links alone.
    d = Math.sqrt(Math.max(d, 1e-300))
    A[jn + j] = d
    for (let i = j + 1; i < n; i++) {
      const in_ = i * n
      let s = A[in_ + j]
      for (let k = 0; k < j; k++) s -= A[in_ + k] * A[jn + k]
      A[in_ + j] = s / d
    }
  }
  for (let i = 0; i < n; i++) {
    const in_ = i * n
    let s = b[i]
    for (let k = 0; k < i; k++) s -= A[in_ + k] * b[k]
    b[i] = s / A[in_ + i]
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]
    for (let k = i + 1; k < n; k++) s -= A[k * n + i] * b[k]
    b[i] = s / A[i * n + i]
  }
}
