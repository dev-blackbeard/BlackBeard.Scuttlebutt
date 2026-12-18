// Turning the solver's heads and flows into what the Test tab shows: readings for every pipe and
// part, pressures at every connection point, and findings in plain words.
import { CONFIG } from '../config'
import type { Part, ProjectDoc } from '../model'
import { partLabel } from '../parts'
import type { Finding, PartReading, PipeReading, PortPressures, SimState, Solution } from './types'
import { compiled, kPaOfHead, type Network } from './network'
import { FULL_FRAC } from './advance'
import { controlValue, heldArray, OPEN_ABOVE_M, type Hydraulics } from './hydraulics'
import { copyControllers, settleInstant } from './controller'
import { durationWords, flowWords, listWords } from './words'

const STILL = CONFIG.sim.stillBelowLMin
/** Flows this small are rounding left over from the solver, in L/min. */
const NOISE_LMIN = 1e-6
const toLMin = (m3s: number) => (Math.abs(m3s * 60000) < NOISE_LMIN ? 0 : m3s * 60000)
/** A tank this close to its capacity is called full in the findings. */
const SHOWN_FULL_FRAC = 1e-6
/** Below this gauge pressure a point sits above the water that feeds it, in kPa. */
const ABOVE_WATER_KPA = -0.01

export function solve(doc: ProjectDoc, rawState: SimState): Solution {
  const net = compiled(doc)
  // Show the system as its controllers would have it at this moment, even if the state has not
  // been settled yet (a switch was only just flipped).
  const controllers = copyControllers(net, rawState.controllers)
  const held = heldArray(net, rawState.heldHeadM)
  const h = settleInstant(net, rawState, controllers, held, null, () => rawState)
  const state: SimState = { ...rawState, controllers }
  const { nodes, links } = net

  // Pressure at every point. A point above the water that feeds it, with nothing moving through
  // it, has no water in it (air is not modelled, so it would otherwise show suction). Water that
  // is shut in has the pressure it last had.
  const pressure: (number | null)[] = nodes.map((node, i) => {
    if (!h.supplied[i]) {
      if (!Number.isFinite(h.effHeadM[i])) return null
      const p = kPaOfHead(h.effHeadM[i] - node.elevM)
      return p >= ABOVE_WATER_KPA ? Math.max(0, p) : null
    }
    const p = kPaOfHead(h.headM[i] - node.elevM)
    if (p >= ABOVE_WATER_KPA) return Math.max(0, p)
    const moving = net.linksAt[i].some((k) => h.used[k] && Math.abs(toLMin(h.qM3S[k])) >= STILL)
    return moving ? 0 : null
  })
  const pressuresKPa: PortPressures = {}
  nodes.forEach((node, i) => (pressuresKPa[node.key] = pressure[i]))

  const pipes: Record<string, PipeReading> = {}
  for (const id of net.brokenPipes) pipes[id] = { flowLMin: 0, velocityMS: 0, status: 'no-supply' }
  links.forEach((link, k) => {
    if (link.kind !== 'pipe') return
    const flowLMin = toLMin(h.qM3S[k])
    const area = (Math.PI * link.boreM * link.boreM) / 4
    // Water that is shut in is still, whether or not its pressure is known.
    const reached = pressure[link.from] !== null || pressure[link.to] !== null || h.shutIn[link.from] === 1 || h.shutIn[link.to] === 1
    const status = !reached ? 'no-supply' : Math.abs(flowLMin) >= STILL ? 'flowing' : 'still'
    pipes[link.id] = { flowLMin, velocityMS: flowLMin / 60000 / area, status }
  })

  const parts: Record<string, PartReading> = {}
  const tankIndex = new Map(net.tanks.map((t, i) => [t.partId, i]))
  const mainsIndex = new Map(net.mains.map((m, i) => [m.partId, i]))
  const nodeOf = (partId: string, portId: string) => net.nodeIndex.get(`${partId}:${portId}`) ?? -1
  const pressureOf = (partId: string, portId: string) => {
    const n = nodeOf(partId, portId)
    return n >= 0 ? pressure[n] : null
  }
  const partFlow = (partId: string) => {
    const k = net.partLink.get(partId)
    return k === undefined || !h.used[k] ? 0 : toLMin(h.qM3S[k])
  }

  for (const part of doc.parts) {
    switch (part.type) {
      case 'mains': {
        const flowLMin = toLMin(h.mainsQ[mainsIndex.get(part.id)!])
        parts[part.id] = { type: 'mains', on: controlValue(net, state, part.id), flowLMin, backflow: flowLMin <= -STILL }
        break
      }
      case 'tank': {
        const i = tankIndex.get(part.id)!
        const t = net.tanks[i]
        const volumeL = Math.min(t.capacityL, Math.max(0, state.tankVolumeL[part.id] ?? 0))
        const inletFlowLMin = toLMin(h.tankInQ[i])
        const outletFlowLMin = toLMin(h.tankOutQ[i])
        const gain = inletFlowLMin - outletFlowLMin
        const full = volumeL >= t.capacityL * (1 - FULL_FRAC)
        const overflowLMin = full && gain > 0 ? gain : 0
        const netFlowLMin = gain - overflowLMin
        const floatShut = t.floatValve && (h.floatOpen[i] === 0 || (h.floatOpen[i] < 1 && inletFlowLMin < STILL))
        parts[part.id] = {
          type: 'tank',
          volumeL,
          levelPct: (volumeL / t.capacityL) * 100,
          inletFlowLMin,
          outletFlowLMin,
          netFlowLMin,
          floatShut,
          overflowLMin,
          secondsToFull: netFlowLMin >= STILL ? ((t.capacityL - volumeL) / netFlowLMin) * 60 : null,
          secondsToEmpty: netFlowLMin <= -STILL ? (volumeL / -netFlowLMin) * 60 : null,
        }
        break
      }
      case 'pump': {
        const on = controlValue(net, state, part.id)
        const inN = nodeOf(part.id, 'in')
        const outN = nodeOf(part.id, 'out')
        const k = net.partLink.get(part.id)!
        let boostKPa = 0
        if (on && h.supplied[inN] && h.supplied[outN]) boostKPa = Math.min(part.props.shutOffKPa, kPaOfHead(h.headM[outN] - h.headM[inN]))
        if (on && h.used[k] && !h.open[k]) boostKPa = part.props.shutOffKPa
        parts[part.id] = { type: 'pump', on, flowLMin: partFlow(part.id), boostKPa, runningDry: on && !h.supplied[inN] }
        break
      }
      case 'autoPump': {
        const power = controlValue(net, state, part.id)
        const running = power && state.controllers[part.id].running
        const inN = nodeOf(part.id, 'in')
        const outN = nodeOf(part.id, 'out')
        const k = net.partLink.get(part.id)!
        let boostKPa = 0
        if (running && h.supplied[inN] && h.supplied[outN]) boostKPa = Math.min(part.props.shutOffKPa, kPaOfHead(h.headM[outN] - h.headM[inN]))
        if (running && h.used[k] && !h.open[k]) boostKPa = part.props.shutOffKPa
        parts[part.id] = {
          type: 'autoPump',
          power,
          running,
          standingBy: power && !running && !state.controllers[part.id].failed,
          failed: power && state.controllers[part.id].failed,
          flowLMin: partFlow(part.id),
          boostKPa,
          outletKPa: pressure[outN],
          holding: !running && !h.supplied[outN] && h.shutIn[outN] === 1 && pressure[outN] !== null,
          startKPa: part.props.startKPa,
          stopDelayS: part.props.stopDelayS,
        }
        break
      }
      case 'valve':
        parts[part.id] = { type: 'valve', open: controlValue(net, state, part.id), flowLMin: partFlow(part.id) }
        break
      case 'checkValve':
        parts[part.id] = { type: 'checkValve', flowLMin: partFlow(part.id), holding: isHolding(net, h, part.id) }
        break
      case 'reducingValve': {
        const k = net.partLink.get(part.id)!
        const code = h.prvState[k]
        parts[part.id] = {
          type: 'reducingValve',
          state: code === 2 ? 'reducing' : code === 1 ? 'open' : 'shut',
          flowLMin: partFlow(part.id),
          beforeKPa: pressureOf(part.id, 'in'),
          afterKPa: pressureOf(part.id, 'out'),
          setKPa: part.props.setKPa,
        }
        break
      }
      case 'tap':
      case 'shower':
      case 'gardenTap':
        parts[part.id] = { type: 'outlet', open: controlValue(net, state, part.id), flowLMin: partFlow(part.id), pressureKPa: pressureOf(part.id, 'in') }
        break
      case 'toilet': {
        const toGoL = Math.max(0, state.cisternToGoL?.[part.id] ?? 0)
        parts[part.id] = { type: 'toilet', filling: toGoL > 0, toGoL, flowLMin: partFlow(part.id), pressureKPa: pressureOf(part.id, 'in') }
        break
      }
      case 'bladderTank': {
        const i = net.vessels.findIndex((v) => v.partId === part.id)
        const waterL = Math.min(part.props.volumeL, Math.max(0, state.vesselWaterL?.[part.id] ?? 0))
        parts[part.id] = {
          type: 'bladderTank',
          waterL,
          volumeL: part.props.volumeL,
          levelPct: (waterL / part.props.volumeL) * 100,
          pressureKPa: pressureOf(part.id, 'port'),
          flowLMin: toLMin(h.vesselQ[i]),
          prechargeKPa: part.props.prechargeKPa,
          ratedKPa: part.props.ratedKPa,
        }
        break
      }
      case 'house':
        parts[part.id] = { type: 'house' }
        break
      case 'geyser':
        parts[part.id] = { type: 'geyser', flowLMin: partFlow(part.id), inletPressureKPa: pressureOf(part.id, 'in') }
        break
      case 'stopper':
        parts[part.id] = { type: 'stopper' }
        break
      case 'junction':
        parts[part.id] = { type: 'junction' }
        break
    }
  }

  const solution: Solution = { tS: state.tS, pipes, parts, pressuresKPa, findings: [] }
  solution.findings = findings(doc, net, h, solution, pressure)
  return solution
}

/** Shut, with water on its outlet side pressing back harder than its inlet side. */
function isHolding(net: Network, h: Hydraulics, partId: string): boolean {
  const k = net.partLink.get(partId)
  if (k === undefined) return false
  const link = net.links[k]
  const out = link.to
  // Water at a known pressure on the outlet side: supplied, or shut in and holding its pressure.
  const outHead = h.effHeadM[out]
  if (out < 0 || !Number.isFinite(outHead) || outHead <= net.nodes[out].elevM) return false
  if (h.used[k] && h.open[k] && h.qM3S[k] > 0) return false
  const inHead = h.effHeadM[link.from]
  return !Number.isFinite(inHead) || outHead - inHead > OPEN_ABOVE_M
}

/** The tanks a pump draws from, and whether what it delivers goes back into one of them. */
function recirculation(net: Network, h: Hydraulics, pumpId: string): { tank: number; flowLMin: number } | null {
  const k = net.partLink.get(pumpId)
  if (k === undefined || !h.used[k] || toLMin(h.qM3S[k]) < STILL) return null
  const { links } = net
  const moving = (j: number) => h.used[j] && Math.abs(toLMin(h.qM3S[j])) >= STILL
  // Follow the water upstream from the pump's inlet to the tanks it comes out of.
  const drawsFrom = new Set<number>()
  const seenUp = new Set<number>([links[k].from])
  const up = [links[k].from]
  while (up.length) {
    const n = up.pop()!
    net.tanks.forEach((t, i) => {
      if (t.outletNode === n && h.tankOutQ[i] * 60000 >= STILL) drawsFrom.add(i)
    })
    if (h.held[n]) continue
    for (const j of net.linksAt[n]) {
      if (!moving(j) || j === k) continue
      const link = links[j]
      const from = h.qM3S[j] > 0 ? link.from : link.to
      const to = h.qM3S[j] > 0 ? link.to : link.from
      if (to === n && from >= 0 && !seenUp.has(from)) {
        seenUp.add(from)
        up.push(from)
      }
    }
  }
  if (!drawsFrom.size) return null
  // Follow it downstream from the pump's outlet and see whether it reaches one of those tanks.
  const seen = new Set<number>([links[k].to])
  const down = [links[k].to]
  while (down.length) {
    const n = down.pop()!
    for (const i of drawsFrom) {
      const t = net.tanks[i]
      if (t.inletNode === n && toLMin(h.tankInQ[i]) >= STILL) return { tank: i, flowLMin: toLMin(h.tankInQ[i]) }
      if (t.outletNode === n && toLMin(h.tankOutQ[i]) <= -STILL) return { tank: i, flowLMin: -toLMin(h.tankOutQ[i]) }
    }
    if (h.held[n]) continue
    for (const j of net.linksAt[n]) {
      if (!moving(j) || j === k) continue
      const link = links[j]
      const from = h.qM3S[j] > 0 ? link.from : link.to
      const to = h.qM3S[j] > 0 ? link.to : link.from
      if (from === n && to >= 0 && !seen.has(to)) {
        seen.add(to)
        down.push(to)
      }
    }
  }
  return null
}

/** Whether the water a bladder tank is giving out ends up in a tank's inlet, which is a real fault. */
function vesselDrainsIntoTank(net: Network, h: Hydraulics, vesselNode: number): { tank: number; flowLMin: number } | null {
  const { links } = net
  const moving = (j: number) => h.used[j] && Math.abs(toLMin(h.qM3S[j])) >= STILL
  const seen = new Set<number>([vesselNode])
  const down = [vesselNode]
  while (down.length) {
    const n = down.pop()!
    for (let i = 0; i < net.tanks.length; i++) {
      if (net.tanks[i].inletNode === n && toLMin(h.tankInQ[i]) >= STILL) return { tank: i, flowLMin: toLMin(h.tankInQ[i]) }
    }
    for (const j of net.linksAt[n]) {
      if (!moving(j)) continue
      const link = links[j]
      const from = h.qM3S[j] > 0 ? link.from : link.to
      const to = h.qM3S[j] > 0 ? link.to : link.from
      if (from === n && to >= 0 && !seen.has(to)) {
        seen.add(to)
        down.push(to)
      }
    }
  }
  return null
}

/** Whether water pushed by this pump can reach the node, by any way that does not go through a pump. */
function fedBy(net: Network, pumpId: string, node: number): boolean {
  const k = net.partLink.get(pumpId)
  if (k === undefined) return false
  const seen = new Set<number>([net.links[k].to])
  const todo = [net.links[k].to]
  while (todo.length) {
    const n = todo.pop()!
    if (n === node) return true
    for (const j of net.linksAt[n]) {
      const link = net.links[j]
      if (link.kind === 'pump' || link.kind === 'vessel') continue
      const other = link.from === n ? link.to : link.from
      if (other >= 0 && !seen.has(other)) {
        seen.add(other)
        todo.push(other)
      }
    }
  }
  return false
}

function findings(doc: ProjectDoc, net: Network, h: Hydraulics, s: Solution, pressure: (number | null)[]): Finding[] {
  const out: Finding[] = []
  const add = (code: Finding['code'], level: Finding['level'], text: string, partIds: string[], pipeIds: string[] = []) =>
    out.push({ code, level, text, partIds, pipeIds })
  const label = (part: Part) => partLabel(part)
  const kPa = (v: number) => `${Math.round(v)} kPa`
  const litres = (v: number) => `${(Math.round(v * 10) / 10).toString()} L`

  /** What a pump with a controller is doing, in words. */
  const autoPumpFindings = (part: Part, r: Extract<PartReading, { type: 'autoPump' }>) => {
    const name = label(part)
    let cycling = false
    if (!r.power) {
      add('autopump-off', 'note', `${name} is switched off.`, [part.id])
    } else if (r.failed) {
      add('autopump-failed', 'warning', `${name} has stopped: no water to pump. It stays stopped until it is reset. Click it to reset.`, [part.id])
    } else if (r.standingBy) {
      const how = r.holding ? 'hold' : 'are at'
      add(
        'autopump-standing-by',
        'note',
        `${name} is standing by: the pipes after it ${how} ${kPa(r.outletKPa ?? 0)}, above its start pressure of ${kPa(r.startKPa)}. It starts when the pressure falls, for example when a tap opens.`,
        [part.id],
      )
    } else if (r.running && r.flowLMin < CONFIG.sim.controller.flowStoppedBelowLMin && part.type === 'autoPump') {
      // A pump that cannot lift the pressure above its start pressure starts again every time it stops.
      const inKPa = pressure[net.nodeIndex.get(`${part.id}:in`) ?? -1] ?? 0
      const reachKPa = part.props.shutOffKPa + inKPa
      if (reachKPa <= part.props.startKPa) {
        cycling = true
        add(
          'autopump-cycling',
          'warning',
          `${name} keeps starting again. It can only raise the pressure to ${kPa(reachKPa)}, which is not above its start pressure of ${kPa(part.props.startKPa)}. So each time it stops after ${Math.round(part.props.stopDelayS)} s without flow, it starts again at once.`,
          [part.id],
        )
      }
    }
    // Makers advise a maximum pressure well above the start pressure, even before it cycles.
    const { minHeadroomKPa } = CONFIG.sim.controller
    if (part.type === 'autoPump' && r.power && !cycling && part.props.shutOffKPa < part.props.startKPa + minHeadroomKPa) {
      add(
        'autopump-weak',
        'warning',
        `${name} may be too weak for its start pressure. Its maximum pressure of ${kPa(part.props.shutOffKPa)} is less than ${kPa(minHeadroomKPa)} above its start pressure of ${kPa(part.props.startKPa)}.`,
        [part.id],
      )
    }
  }

  for (const part of doc.parts) {
    const r = s.parts[part.id]
    if (r?.type === 'mains' && r.backflow) {
      const name = label(part) === 'Mains' ? 'the mains' : label(part)
      add('mains-backflow', 'warning', `Water is going back into ${name} at ${flowWords(-r.flowLMin)}.`, [part.id])
    }
  }
  for (const part of doc.parts) {
    const r = s.parts[part.id]
    if (r?.type !== 'pump' && r?.type !== 'autoPump') continue
    if (r.type === 'pump' && r.runningDry) add('pump-running-dry', 'warning', `${label(part)} is on but has no water to pump.`, [part.id])
    if (r.type === 'autoPump') autoPumpFindings(part, r)
    const loop = recirculation(net, h, part.id)
    if (loop) {
      const tank = net.partById.get(net.tanks[loop.tank].partId)!
      add(
        'pump-recirculating',
        'warning',
        `${label(part)} is sending water round into ${label(tank)}, the tank it draws from, at ${flowWords(loop.flowLMin)}.`,
        [part.id, tank.id],
      )
    }
  }
  for (const part of doc.parts) {
    const r = s.parts[part.id]
    if (r?.type === 'toilet' && r.filling && r.flowLMin < STILL) {
      add('toilet-waiting', 'warning', `${label(part)} is waiting for water: its cistern still has ${litres(r.toGoL)} to fill.`, [part.id])
    }
    if (r?.type === 'outlet' && r.open && r.flowLMin < STILL) add('outlet-no-water', 'warning', `${label(part)} has no water.`, [part.id])
  }
  for (const part of doc.parts) {
    const r = s.parts[part.id]
    if (r?.type !== 'tank') continue
    const name = label(part)
    if (r.overflowLMin >= STILL) add('tank-overflowing', 'warning', `${name} is overflowing at ${flowWords(r.overflowLMin)}.`, [part.id])
    if (r.secondsToFull !== null) {
      add('tank-filling', 'note', `${name} is filling at ${flowWords(r.netFlowLMin)} and will be full in ${durationWords(r.secondsToFull)}.`, [part.id])
    } else if (r.secondsToEmpty !== null) {
      add('tank-draining', 'note', `${name} is emptying at ${flowWords(-r.netFlowLMin)} and will be empty in ${durationWords(r.secondsToEmpty)}.`, [part.id])
    } else if (r.levelPct >= 100 * (1 - SHOWN_FULL_FRAC) || r.floatShut) {
      add('tank-full', 'note', r.floatShut ? `${name} is full and its float valve has shut.` : `${name} is full.`, [part.id])
    } else if (r.volumeL <= 0) {
      add('tank-empty', 'warning', `${name} is empty.`, [part.id])
    }
  }
  for (const part of doc.parts) {
    const r = s.parts[part.id]
    if (r?.type !== 'reducingValve') continue
    const name = label(part)
    if (r.state === 'reducing') {
      add('reducing-valve-holding', 'note', `${name} is holding the pipes after it at ${kPa(r.setKPa)}; ${r.beforeKPa === null ? 'no pressure' : kPa(r.beforeKPa)} before it.`, [part.id])
    } else if (r.state === 'shut' && r.afterKPa !== null && r.afterKPa >= r.setKPa) {
      add('reducing-valve-shut', 'note', `${name} is shut: the pressure after it, ${kPa(r.afterKPa)}, is already above its setting of ${kPa(r.setKPa)}.`, [part.id])
    }
  }
  for (const part of doc.parts) {
    const r = s.parts[part.id]
    if (r?.type !== 'bladderTank' || part.type !== 'bladderTank') continue
    const name = label(part)
    const i = net.vessels.findIndex((v) => v.partId === part.id)
    const empty = r.waterL <= CONFIG.sim.vessel.emptyBelowL
    if (empty) {
      add('vessel-empty', 'note', `${name} has no water in it. It takes water once the pipes are above its air pre-charge of ${kPa(r.prechargeKPa)}.`, [part.id])
    } else {
      const moving = r.flowLMin >= STILL ? ' It is filling.' : r.flowLMin <= -STILL ? ' It is giving water out.' : ''
      add('vessel-holding', 'note', `${name} holds ${litres(r.waterL)} of water${r.pressureKPa === null ? '' : ` at ${kPa(r.pressureKPa)}`}.${moving}`, [part.id])
    }
    if (r.pressureKPa !== null && r.pressureKPa > r.ratedKPa) {
      add('vessel-over-rated', 'warning', `${name} is at ${kPa(r.pressureKPa)}, above its rated pressure of ${kPa(r.ratedKPa)}.`, [part.id])
    }
    for (const other of doc.parts) {
      if (other.type !== 'autoPump' || !fedBy(net, other.id, net.vessels[i].node)) continue
      if (r.prechargeKPa >= other.props.startKPa) {
        add(
          'vessel-precharge-high',
          'warning',
          `${name} has an air pre-charge of ${kPa(r.prechargeKPa)}, which is not below the start pressure of ${kPa(other.props.startKPa)} of ${label(other)}. The vessel would hold no water by the time the pump starts, so it cannot help.`,
          [part.id, other.id],
        )
      }
    }
    if (r.flowLMin <= -STILL) {
      const loop = vesselDrainsIntoTank(net, h, net.vessels[i].node)
      if (loop) {
        const tank = net.partById.get(net.tanks[loop.tank].partId)!
        add(
          'vessel-draining',
          'warning',
          `${name} is emptying into ${label(tank)} at ${flowWords(loop.flowLMin)}. Its water goes back to the tank instead of to the taps. A check valve on the wrong side of it can cause this.`,
          [part.id, tank.id],
        )
      }
    }
  }
  for (const part of doc.parts) {
    const r = s.parts[part.id]
    if (r?.type === 'checkValve' && r.holding) add('check-valve-holding', 'note', `${label(part)} is holding back water.`, [part.id])
  }

  const dry = Object.entries(s.pipes)
    .filter(([, p]) => p.status === 'no-supply')
    .map(([id]) => id)
  if (dry.length) {
    const cutOff = doc.parts.filter((part) => {
      const ends = net.nodes.map((n, i) => (n.partId === part.id ? i : -1)).filter((i) => i >= 0)
      return part.type !== 'junction' && part.type !== 'mains' && ends.length > 0 && ends.every((i) => pressure[i] === null && !h.shutIn[i])
    })
    const names = cutOff.map(label)
    const text = names.length
      ? `Nothing is supplying ${names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more parts` : listWords(names)}.`
      : dry.length === 1
        ? 'One pipe has no water reaching it.'
        : `${dry.length} pipes have no water reaching them.`
    add('no-supply', 'note', text, cutOff.map((p) => p.id), dry)
  }
  return out
}
