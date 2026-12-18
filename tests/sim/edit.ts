// Changing the sample the way a person would in Setup.
import type { ProjectDoc } from '../../src/shared/model'
import { pipeLengthM } from '../../src/shared/parts'

/** Take out an inline part (a check valve, say) and join the two pipes it sat between. */
export function takeOut(doc: ProjectDoc, partId: string): ProjectDoc {
  const touching = doc.pipes.filter((p) => p.a.partId === partId || p.b.partId === partId)
  if (touching.length !== 2) throw new Error(`${partId} does not sit between two pipes`)
  const [first, second] = touching
  const otherEnd = (p: (typeof touching)[number]) => (p.a.partId === partId ? p.b : p.a)
  const joined = { id: first.id, a: otherEnd(first), b: otherEnd(second), size: first.size, via: [], lengthM: pipeLengthM(doc, first) + pipeLengthM(doc, second) }
  return { ...doc, parts: doc.parts.filter((p) => p.id !== partId), pipes: [...doc.pipes.filter((p) => !touching.includes(p)), joined] }
}
