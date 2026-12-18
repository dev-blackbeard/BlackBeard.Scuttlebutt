// A busy drawing for the label tests: a whole house, made up for the purpose. The plant is on the
// left (mains, valves, a tank, a pump, a pressure tank) and fourteen outlets stand in two rows
// five squares apart inside a house outline. The names and numbers are invented.
import type { ProjectDoc } from '../../src/shared/model'
import type { Readout } from '../../src/app/diagram/Diagram'
import dense from '../fixtures/dense-house.json'

export const denseDoc = (): ProjectDoc => structuredClone(dense) as unknown as ProjectDoc

/** The readouts a running test would show on it: two lines at every outlet, the worst case. */
export function denseReadouts(doc: ProjectDoc): Record<string, Readout> {
  const out: Record<string, Readout> = {}
  for (const p of doc.parts) {
    if (p.type === 'tap' || p.type === 'shower' || p.type === 'toilet' || p.type === 'gardenTap') out[p.id] = { lines: ['9.0 L/min', '378 kPa'] }
    else if (p.type === 'pump') out[p.id] = { lines: ['standing by', '378 kPa'], side: 'above' }
    else if (p.type === 'tank') out[p.id] = { lines: ['full', 'in 46 min'] }
    else if (p.type === 'mains') out[p.id] = { lines: ['on', '450 kPa'], side: 'above' }
    else if (p.type === 'bladderTank') out[p.id] = { lines: ['378 kPa', 'rated 1000 kPa'], side: 'above' }
  }
  return out
}
