// Running the same network through EPANET (epanet-js, the OWA EPANET 2.2 toolkit) for comparison.
//
// The engine's compiled network is written out as an EPANET input file:
//   - every supplied connection point is a junction at its height, or a reservoir where a supply
//     holds it (a mains that is on, a tank with water in it);
//   - every pipe is a pipe with the same length, bore and roughness (Darcy-Weisbach);
//   - a valve, check valve or geyser is a pipe 1 mm long with the same minor loss, a check valve
//     with status CV;
//   - a pump has a one-point curve, which EPANET fits as h = 4/3 H1 (1 - (Q / 2 Q1)^2): the same
//     curve as the engine's with Q1 = Qmax / 2 and H1 = 3/4 of the shut-off head;
//   - an open tap, shower, garden tap or tank inlet is an emitter, q = C p^0.5, which is the same
//     square law.
// Only the parts the engine found supplied are written, so EPANET sees no unconnected nodes.
import { LinkProperty, NodeProperty, Project, Workspace } from 'epanet-js'
import { CONFIG } from '../../src/shared/config'
import type { ProjectDoc } from '../../src/shared/model'
import { solveHydraulics } from '../../src/shared/sim/hydraulics'
import { compiled } from '../../src/shared/sim/network'
import type { SimState } from '../../src/shared/sim/types'

let workspace: Workspace | null = null
async function ws(): Promise<Workspace> {
  if (!workspace) {
    workspace = new Workspace()
    await workspace.loadModule()
  }
  return workspace
}

const G = CONFIG.physics.gravityMS2
/** EPANET's viscosity is relative to 1.1e-5 ft2/s (1.022e-6 m2/s). */
const RELATIVE_VISCOSITY = CONFIG.physics.kinematicViscosityM2S / (1.1e-5 * 0.3048 * 0.3048)
/** Valves and fittings are written as 1 mm pipes of this bore with a minor loss. */
const FITTING_BORE_MM = 20.2

export interface EpanetResult {
  /** Flow in each pipe in L/min, by pipe id, positive from its a end to its b end. */
  pipeFlowLMin: Record<string, number>
  /** Pressure at each connection point written, in kPa, by portKey. */
  pressureKPa: Record<string, number>
  inp: string
}

export async function runEpanet(doc: ProjectDoc, state: SimState): Promise<EpanetResult> {
  const net = compiled(doc)
  const h = solveHydraulics(net, state)
  const name = (i: number) => `N${i}`
  const junctions: string[] = []
  const reservoirs: string[] = []
  const pipes: string[] = []
  const pumps: string[] = []
  const curves: string[] = []
  const emitters = new Map<number, number>()
  net.nodes.forEach((node, i) => {
    if (!h.supplied[i]) return
    if (h.held[i]) reservoirs.push(`${name(i)} ${h.headM[i]}`)
    else junctions.push(`${name(i)} ${node.elevM} 0`)
  })
  const fittingArea = (Math.PI * (FITTING_BORE_MM / 1000) ** 2) / 4
  net.links.forEach((link, k) => {
    if (!h.used[k]) return
    const from = name(link.from)
    switch (link.kind) {
      case 'pipe':
        pipes.push(`L${k} ${from} ${name(link.to)} ${link.lengthM} ${link.boreM * 1000} ${CONFIG.pipeRoughnessMm} 0 Open`)
        break
      case 'valve':
      case 'geyser':
      case 'checkValve': {
        // h = b Q^2 = K v^2 / 2g at the fitting bore: K = b 2g A^2.
        const kLoss = link.b * 2 * G * fittingArea * fittingArea
        pipes.push(`L${k} ${from} ${name(link.to)} 0.001 ${FITTING_BORE_MM} ${CONFIG.pipeRoughnessMm} ${kLoss} ${link.kind === 'checkValve' ? 'CV' : 'Open'}`)
        break
      }
      case 'pump': {
        const q1Lps = (Math.sqrt(link.h0 / link.r) / 2) * 1000
        curves.push(`C${k} ${q1Lps} ${0.75 * link.h0}`)
        pumps.push(`L${k} ${from} ${name(link.to)} HEAD C${k}`)
        break
      }
      case 'outlet':
      case 'tankInlet': {
        // p = b q^2 with q in m3/s; in L/s, b' = b / 1e6 and C = 1 / sqrt(b').
        if (link.kind === 'tankInlet' && h.floatOpen[link.tank] < 1) throw new Error('a float valve part shut has no EPANET equivalent here')
        emitters.set(link.from, 1 / Math.sqrt(link.b / 1e6))
        break
      }
      default:
        throw new Error(`no EPANET equivalent written for ${link.kind}`)
    }
  })
  const inp = [
    '[TITLE]',
    'Scuttlebutt comparison',
    '[JUNCTIONS]',
    ...junctions,
    '[RESERVOIRS]',
    ...reservoirs,
    '[PIPES]',
    ...pipes,
    '[PUMPS]',
    ...pumps,
    '[CURVES]',
    ...curves,
    '[EMITTERS]',
    ...[...emitters].map(([i, c]) => `${name(i)} ${c}`),
    '[OPTIONS]',
    'Units LPS',
    'Headloss D-W',
    `Viscosity ${RELATIVE_VISCOSITY}`,
    'Accuracy 0.00000001',
    'Trials 500',
    '[END]',
    '',
  ].join('\n')

  const w = await ws()
  w.writeFile('net.inp', inp)
  const model = new Project(w)
  model.open('net.inp', 'net.rpt', 'net.bin')
  model.solveH()
  const pipeFlowLMin: Record<string, number> = {}
  net.links.forEach((link, k) => {
    if (link.kind === 'pipe') pipeFlowLMin[link.id] = h.used[k] ? model.getLinkValue(model.getLinkIndex(`L${k}`), LinkProperty.Flow) * 60 : 0
  })
  const pressureKPa: Record<string, number> = {}
  net.nodes.forEach((node, i) => {
    if (!h.supplied[i] || h.held[i]) return
    const metres = model.getNodeValue(model.getNodeIndex(name(i)), NodeProperty.Pressure)
    pressureKPa[node.key] = (metres * CONFIG.physics.densityKgM3 * G) / 1000
  })
  model.close()
  return { pipeFlowLMin, pressureKPa, inp }
}
