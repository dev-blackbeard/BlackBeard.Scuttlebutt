// Small networks for the engine tests, built from parts placed by height in metres.
import { blankDoc, newPart, type Part, type PartType, type PipeSize, type ProjectDoc, type PropsByType } from '../../src/shared/model'
import { CONFIG } from '../../src/shared/config'

export const GRID = CONFIG.drawing.gridM
/** One metre of water, in kPa: rho * g / 1000. */
export const KPA_PER_M = (CONFIG.physics.densityKgM3 * CONFIG.physics.gravityMS2) / 1000

/** A part at grid column x, with its anchor `heightM` metres above the ground. */
export function part<T extends PartType>(type: T, id: string, x: number, heightM: number, props: Partial<PropsByType[T]> = {}): Part {
  const p = newPart(type, id, x, Math.round(heightM / GRID))
  return { ...p, props: { ...p.props, ...props } } as Part
}

/** Pipes as [from "part.port", to "part.port", size, typed length in metres]. */
export function doc(parts: Part[], pipes: [string, string, PipeSize, number][]): ProjectDoc {
  return {
    ...blankDoc(),
    parts,
    pipes: pipes.map(([a, b, size, lengthM], i) => {
      const [ap, aport] = a.split('.')
      const [bp, bport] = b.split('.')
      return { id: `p${i + 1}`, a: { partId: ap, portId: aport }, b: { partId: bp, portId: bport }, size, via: [], lengthM }
    }),
  }
}

/** Darcy friction factor by Swamee-Jain, for the hand-worked cases. */
export function swameeJain(re: number, boreMm: number): number {
  const rel = CONFIG.pipeRoughnessMm / boreMm
  return 0.25 / Math.log10(rel / 3.7 + 5.74 / re ** 0.9) ** 2
}

/** Head lost along a pipe in metres, for a flow in L/min, in turbulent flow. */
export function pipeLossM(flowLMin: number, boreMm: number, lengthM: number): number {
  const d = boreMm / 1000
  const v = flowLMin / 60000 / ((Math.PI * d * d) / 4)
  const re = (v * d) / CONFIG.physics.kinematicViscosityM2S
  return (swameeJain(re, boreMm) * lengthM * v * v) / d / (2 * CONFIG.physics.gravityMS2)
}
