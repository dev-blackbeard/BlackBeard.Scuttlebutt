// The drawing turned into a network the solver can work on: one node for every connection point,
// and links between them for pipes and for what each part does to water passing through it.
//
// A compiled network depends only on the drawing, not on tank levels or switches, so it is made
// once per document and kept (see `compiled` below).
import { CONFIG } from '../config'
import type { Part, PartOf, ProjectDoc } from '../model'
import { pipeLengthM, portKey, portsOf, tankGeometry } from '../parts'

const G = CONFIG.physics.gravityMS2
const NU = CONFIG.physics.kinematicViscosityM2S

/** How a link turns flow into loss of head. */
export type LinkLaw =
  /** Darcy-Weisbach in a round pipe. */
  | 'pipe'
  /** Loss grows with the square of the flow: h = b Q|Q|. Valves, fittings, outlets. */
  | 'square'
  /** A pump: h = -h0 + r Q|Q|, so it adds h0 at no flow and nothing at its largest flow. */
  | 'pump'
  /** A bladder tank: the head at the far end follows the water held (Boyle's law). */
  | 'vessel'

export type LinkKind =
  | 'pipe'
  | 'valve'
  | 'checkValve'
  /** Holds the pressure after it at its setting (three states, see hydraulics.ts). */
  | 'reducingValve'
  | 'pump'
  | 'geyser'
  /** From a mains that is off into the street: water going back. */
  | 'mainsOff'
  /** From the inlet point into the tank's open top. */
  | 'tankInlet'
  /** From the outlet point into an empty tank. While a tank holds water its outlet point is held
   *  at the head of the water surface instead. */
  | 'tankOutlet'
  /** From an outlet's point into open air. */
  | 'outlet'
  /** From a bladder tank's connection into its air cushion (see `vesselHeadM`). */
  | 'vessel'

export interface Link {
  /** The pipe id for a pipe, otherwise the part id. */
  id: string
  kind: LinkKind
  law: LinkLaw
  partId: string | null
  /** Node index the flow leaves from when positive. */
  from: number
  /** Node index the flow arrives at, or -1 for open air or a tank at a fixed head. */
  to: number
  /** Pipe: length and bore, and the two constants of Darcy-Weisbach. */
  lengthM: number
  boreM: number
  /** Laminar loss per unit flow: h = lam * Q. */
  lam: number
  /** Turbulent loss: h = f * c * Q|Q|. */
  c: number
  /** Square law: h = b Q|Q|. */
  b: number
  /** Pump: head at no flow, and r = h0 / Qmax^2. */
  h0: number
  r: number
  /** For tank links, the tank's index in `tanks`. */
  tank: number
  /** A pump whose controller decides whether it runs. */
  auto: boolean
  /** An outlet that is a toilet cistern: open only while it is refilling. */
  cistern: boolean
  /** For the link of a bladder tank, its index in `vessels`. */
  vessel: number
  /** A pressure reducing valve: the pressure it holds after itself, in kPa. */
  setKPa: number
}

export interface NodeInfo {
  key: string
  partId: string
  elevM: number
}

export interface TankInfo {
  partId: string
  capacityL: number
  baseM: number
  topM: number
  areaM2: number
  floatValve: boolean
  inletNode: number
  outletNode: number
  /** Index of the tankInlet and tankOutlet links. */
  inletLink: number
  outletLink: number
}

export interface MainsInfo {
  partId: string
  node: number
  pressureKPa: number
  /** Index of the mainsOff link. */
  offLink: number
}

export interface AutoPumpInfo {
  partId: string
  inNode: number
  outNode: number
  /** Index of the pump's link. */
  link: number
  startKPa: number
  stopDelayS: number
}

export interface CisternInfo {
  partId: string
  volumeL: number
  /** Index of the toilet's outlet link. */
  link: number
}

export interface VesselInfo {
  partId: string
  node: number
  /** Index of the vessel's link. */
  link: number
  volumeL: number
  prechargeKPa: number
  ratedKPa: number
  /** Height of its connection above the ground, in metres. */
  elevM: number
}

export interface Network {
  doc: ProjectDoc
  nodes: NodeInfo[]
  nodeIndex: Map<string, number>
  links: Link[]
  /** Link indices touching each node. */
  linksAt: number[][]
  tanks: TankInfo[]
  mains: MainsInfo[]
  autoPumps: AutoPumpInfo[]
  cisterns: CisternInfo[]
  vessels: VesselInfo[]
  partById: Map<string, Part>
  /** Link index of each part's own link (valve, check valve, pump, geyser, outlet). */
  partLink: Map<string, number>
  /** Pipe ids whose ends could not be found: shown as having no supply. */
  brokenPipes: string[]
}

const squareB = (k: number, boreM: number): number => {
  const area = (Math.PI * boreM * boreM) / 4
  return k / (2 * G * area * area)
}

/** Head of a pressure in kPa, in metres of water. */
export const headOfKPa = (kPa: number): number => (kPa * 1000) / (CONFIG.physics.densityKgM3 * G)
/** Pressure of a head in metres, in kPa. */
export const kPaOfHead = (m: number): number => (m * CONFIG.physics.densityKgM3 * G) / 1000

/** An outlet that passes `flowLMin` at the reference pressure, as a square law: h = b Q|Q|. */
export const outletB = (flowLMin: number): number => {
  const q = flowLMin / 60000
  return headOfKPa(CONFIG.outletReferenceKPa) / (q * q)
}

export function compile(doc: ProjectDoc): Network {
  const nodes: NodeInfo[] = []
  const nodeIndex = new Map<string, number>()
  const partById = new Map<string, Part>()
  for (const part of doc.parts) {
    partById.set(part.id, part)
    for (const port of portsOf(part, doc.gridM)) {
      const ref = { partId: part.id, portId: port.id }
      const key = portKey(ref)
      nodeIndex.set(key, nodes.length)
      nodes.push({ key, partId: part.id, elevM: port.y * doc.gridM })
    }
  }
  const node = (partId: string, portId: string): number => nodeIndex.get(portKey({ partId, portId })) ?? -1

  // The bore a part's fittings are sized at: the largest pipe joined to it.
  const boreOfPart = new Map<string, number>()
  for (const pipe of doc.pipes) {
    const bore = doc.pipeSizes[pipe.size].boreMm / 1000
    for (const end of [pipe.a, pipe.b]) boreOfPart.set(end.partId, Math.max(boreOfPart.get(end.partId) ?? 0, bore))
  }
  const fittingBore = (partId: string) => boreOfPart.get(partId) ?? doc.pipeSizes.thick.boreMm / 1000

  const links: Link[] = []
  const blank = { lengthM: 0, boreM: 0, lam: 0, c: 0, b: 0, h0: 0, r: 0, tank: -1, auto: false, cistern: false, vessel: -1, setKPa: 0 }
  const brokenPipes: string[] = []
  for (const pipe of doc.pipes) {
    const from = node(pipe.a.partId, pipe.a.portId)
    const to = node(pipe.b.partId, pipe.b.portId)
    if (from < 0 || to < 0 || from === to) {
      brokenPipes.push(pipe.id)
      continue
    }
    const boreM = doc.pipeSizes[pipe.size].boreMm / 1000
    const lengthM = Math.max(CONFIG.sim.minPipeLengthM, pipeLengthM(doc, pipe))
    links.push({
      ...blank,
      id: pipe.id,
      kind: 'pipe',
      law: 'pipe',
      partId: null,
      from,
      to,
      lengthM,
      boreM,
      // Laminar: h = 32 nu L v / (g D^2), with v = 4Q / (pi D^2).
      lam: (128 * NU * lengthM) / (G * Math.PI * boreM ** 4),
      // Turbulent: h = f (L/D) v^2 / 2g = f * 8 L Q^2 / (g pi^2 D^5).
      c: (8 * lengthM) / (G * Math.PI * Math.PI * boreM ** 5),
    })
  }

  const tanks: TankInfo[] = []
  const mains: MainsInfo[] = []
  const autoPumps: AutoPumpInfo[] = []
  const cisterns: CisternInfo[] = []
  const vessels: VesselInfo[] = []
  const partLink = new Map<string, number>()
  const k = CONFIG.sim.lossK
  const addPartLink = (part: Part, kind: LinkKind, fromPort: string, toPort: string | null, law: LinkLaw, extra: Partial<Link>) => {
    const from = node(part.id, fromPort)
    const to = toPort === null ? -1 : node(part.id, toPort)
    links.push({ ...blank, id: part.id, kind, law, partId: part.id, from, to, ...extra })
    return links.length - 1
  }

  for (const part of doc.parts) {
    const bore = fittingBore(part.id)
    switch (part.type) {
      case 'valve':
        partLink.set(part.id, addPartLink(part, 'valve', 'a', 'b', 'square', { b: squareB(k.valveOpen, bore) }))
        break
      case 'checkValve':
        partLink.set(part.id, addPartLink(part, 'checkValve', 'in', 'out', 'square', { b: squareB(k.checkValve, bore) }))
        break
      case 'reducingValve':
        partLink.set(part.id, addPartLink(part, 'reducingValve', 'in', 'out', 'square', { b: squareB(k.reducingValve, bore), setKPa: part.props.setKPa }))
        break
      case 'geyser':
        partLink.set(part.id, addPartLink(part, 'geyser', 'in', 'out', 'square', { b: squareB(k.geyser, bore) }))
        break
      case 'pump': {
        const h0 = headOfKPa(part.props.shutOffKPa)
        const qMax = part.props.maxFlowLMin / 60000
        partLink.set(part.id, addPartLink(part, 'pump', 'in', 'out', 'pump', { h0, r: h0 / (qMax * qMax) }))
        break
      }
      case 'autoPump': {
        const h0 = headOfKPa(part.props.shutOffKPa)
        const qMax = part.props.maxFlowLMin / 60000
        const link = addPartLink(part, 'pump', 'in', 'out', 'pump', { h0, r: h0 / (qMax * qMax), auto: true })
        partLink.set(part.id, link)
        autoPumps.push({
          partId: part.id,
          inNode: node(part.id, 'in'),
          outNode: node(part.id, 'out'),
          link,
          startKPa: part.props.startKPa,
          stopDelayS: Math.max(CONFIG.sim.controller.minStopDelayS, part.props.stopDelayS),
        })
        break
      }
      case 'tap':
      case 'shower':
      case 'gardenTap':
        partLink.set(part.id, addPartLink(part, 'outlet', 'in', null, 'square', { b: outletB(part.props.flowAtRefLMin) }))
        break
      case 'toilet': {
        const link = addPartLink(part, 'outlet', 'in', null, 'square', { b: outletB(part.props.flowAtRefLMin), cistern: true })
        partLink.set(part.id, link)
        cisterns.push({ partId: part.id, volumeL: part.props.cisternL, link })
        break
      }
      case 'bladderTank': {
        const link = addPartLink(part, 'vessel', 'port', null, 'vessel', { vessel: vessels.length })
        partLink.set(part.id, link)
        vessels.push({ partId: part.id, node: node(part.id, 'port'), link, volumeL: part.props.volumeL, prechargeKPa: part.props.prechargeKPa, ratedKPa: part.props.ratedKPa, elevM: nodes[node(part.id, 'port')].elevM })
        break
      }
      case 'mains': {
        const offLink = addPartLink(part, 'mainsOff', 'out', null, 'square', { b: squareB(k.openEnd, bore) })
        mains.push({ partId: part.id, node: node(part.id, 'out'), pressureKPa: part.props.pressureKPa, offLink })
        break
      }
      case 'tank': {
        const geo = tankGeometry(part as PartOf<'tank'>, doc.gridM)
        const index = tanks.length
        // With a float valve the inlet passes like a tap; without one it is an open pipe end.
        const inletB = part.props.floatValve ? outletB(CONFIG.sim.floatValveFlowAtRefLMin) : squareB(k.openEnd, bore)
        const inletLink = addPartLink(part, 'tankInlet', 'inlet', null, 'square', { b: inletB, tank: index })
        const outletLink = addPartLink(part, 'tankOutlet', 'outlet', null, 'square', { b: squareB(k.openEnd, bore), tank: index })
        tanks.push({
          partId: part.id,
          capacityL: part.props.capacityL,
          baseM: geo.baseM,
          topM: geo.topM,
          areaM2: geo.areaM2,
          floatValve: part.props.floatValve,
          inletNode: node(part.id, 'inlet'),
          outletNode: node(part.id, 'outlet'),
          inletLink,
          outletLink,
        })
        break
      }
      default:
        break
    }
  }

  const linksAt: number[][] = nodes.map(() => [])
  links.forEach((link, i) => {
    linksAt[link.from].push(i)
    if (link.to >= 0) linksAt[link.to].push(i)
  })
  return { doc, nodes, nodeIndex, links, linksAt, tanks, mains, autoPumps, cisterns, vessels, partById, partLink, brokenPipes }
}

// ------------------------------------------------------------------------------- friction factor

const RE_LAMINAR = 2000
const RE_TURBULENT = 4000

/** Swamee-Jain, and its slope with Reynolds number. */
function swameeJain(re: number, relRough: number): [number, number] {
  const a = relRough / 3.7
  const t = 5.74 * re ** -0.9
  const lg = Math.log10(a + t)
  const f = 0.25 / (lg * lg)
  const dlg = (-0.9 * t) / re / ((a + t) * Math.LN10)
  return [f, (-0.5 * dlg) / (lg * lg * lg)]
}

/**
 * Darcy friction factor and its slope dF/dRe. Laminar 64/Re below Re 2000, Swamee-Jain above
 * 4000, and between them a cubic that meets both in value and slope, so the loss and its slope
 * are smooth all the way down to zero flow.
 */
export function frictionFactor(re: number, relRough: number): [number, number] {
  if (re <= RE_LAMINAR) return [64 / re, -64 / (re * re)]
  if (re >= RE_TURBULENT) return swameeJain(re, relRough)
  const [f1, d1] = [64 / RE_LAMINAR, -64 / (RE_LAMINAR * RE_LAMINAR)]
  const [f2, d2] = swameeJain(RE_TURBULENT, relRough)
  const span = RE_TURBULENT - RE_LAMINAR
  const s = (re - RE_LAMINAR) / span
  // Cubic Hermite on [0, 1] with slopes scaled to s.
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1
  const h10 = s ** 3 - 2 * s ** 2 + s
  const h01 = -2 * s ** 3 + 3 * s ** 2
  const h11 = s ** 3 - s ** 2
  const f = h00 * f1 + h10 * span * d1 + h01 * f2 + h11 * span * d2
  const dh00 = 6 * s ** 2 - 6 * s
  const dh10 = 3 * s ** 2 - 4 * s + 1
  const dh01 = -6 * s ** 2 + 6 * s
  const dh11 = 3 * s ** 2 - 2 * s
  const df = (dh00 * f1 + dh10 * span * d1 + dh01 * f2 + dh11 * span * d2) / span
  return [f, df]
}

// ------------------------------------------------------------------------------ bladder tank

/**
 * The air in a bladder tank obeys Boyle's law at constant temperature, in absolute pressure:
 * (P + atm) x (volume - water) = (precharge + atm) x volume. All pressures here are gauge, in kPa.
 */
export function vesselPressureKPa(v: Pick<VesselInfo, 'volumeL' | 'prechargeKPa'>, waterL: number): number {
  const { atmosphereKPa: atm, maxWaterFrac, emptySpringFactor } = CONFIG.sim.vessel
  const top = v.volumeL * maxWaterFrac
  const at = (w: number) => ((v.prechargeKPa + atm) * v.volumeL) / (v.volumeL - w) - atm
  const slope = (w: number) => ((v.prechargeKPa + atm) * v.volumeL) / (v.volumeL - w) ** 2
  // Past either end the curve carries on in a straight line, so the solver can look there and come back.
  if (waterL < 0) return v.prechargeKPa + emptySpringFactor * slope(0) * waterL
  if (waterL > top) return at(top) + slope(top) * (waterL - top)
  return at(waterL)
}

/** Pressure change per litre of water at this volume, in kPa per litre. */
export function vesselSlopeKPaL(v: Pick<VesselInfo, 'volumeL' | 'prechargeKPa'>, waterL: number): number {
  const { atmosphereKPa: atm, maxWaterFrac, emptySpringFactor } = CONFIG.sim.vessel
  const top = v.volumeL * maxWaterFrac
  const slope = (w: number) => ((v.prechargeKPa + atm) * v.volumeL) / (v.volumeL - w) ** 2
  if (waterL < 0) return emptySpringFactor * slope(0)
  return slope(Math.min(waterL, top))
}

/** Litres of water the vessel holds at a gauge pressure: zero at or below the pre-charge. */
export function vesselWaterAtKPa(v: Pick<VesselInfo, 'volumeL' | 'prechargeKPa'>, pressureKPa: number): number {
  if (!(pressureKPa > v.prechargeKPa)) return 0
  const atm = CONFIG.sim.vessel.atmosphereKPa
  return v.volumeL * (1 - (v.prechargeKPa + atm) / (pressureKPa + atm))
}

/** Head, in metres above the ground, of the water at the vessel's connection when it holds `waterL`. */
export const vesselHeadM = (v: VesselInfo, waterL: number): number => v.elevM + headOfKPa(vesselPressureKPa(v, waterL))

const Q_SMOOTH = CONFIG.sim.smoothBelowLMin / 60000

/**
 * Loss of head across a link at flow q (m3/s), and its slope dh/dq. `bScale` divides the square
 * law, for a float valve part way shut.
 */
export function linkLoss(link: Link, q: number, bScale = 1, vessel?: { info: VesselInfo; startL: number; stepS: number }): [number, number] {
  if (link.law === 'vessel' && vessel) {
    // Over the step the vessel takes in q x stepS litres, and its head follows (implicit Euler).
    const { info, startL, stepS } = vessel
    const endL = startL + q * 1000 * stepS
    return [headOfKPa(vesselPressureKPa(info, endL)) - headOfKPa(vesselPressureKPa(info, startL)), headOfKPa(vesselSlopeKPaL(info, endL)) * 1000 * stepS]
  }
  if (link.law === 'pipe') {
    const aq = Math.abs(q)
    const re = (4 * aq) / (Math.PI * link.boreM * NU)
    if (re <= RE_LAMINAR) return [link.lam * q, link.lam]
    const [f, df] = frictionFactor(re, CONFIG.pipeRoughnessMm / 1000 / link.boreM)
    // h = c f(Re) q|q|; dh/dq = c |q| (2f + Re f'(Re)).
    return [link.c * f * q * aq, link.c * aq * (2 * f + re * df)]
  }
  // q|q| made smooth near zero: q * sqrt(q^2 + q0^2).
  const root = Math.sqrt(q * q + Q_SMOOTH * Q_SMOOTH)
  const sq = q * root
  const dsq = (2 * q * q + Q_SMOOTH * Q_SMOOTH) / root
  if (link.law === 'pump') return [-link.h0 + link.r * sq, link.r * dsq]
  const b = link.b / bScale
  return [b * sq, b * dsq]
}

// ----------------------------------------------------------------------------- one cache per doc

const cache = new WeakMap<ProjectDoc, Network>()

/** The compiled network for a document, made once and kept while the document lives. */
export function compiled(doc: ProjectDoc): Network {
  let net = cache.get(doc)
  if (!net) {
    net = compile(doc)
    cache.set(doc, net)
  }
  return net
}

export const isTank = (part: Part | undefined): part is PartOf<'tank'> => part?.type === 'tank'
