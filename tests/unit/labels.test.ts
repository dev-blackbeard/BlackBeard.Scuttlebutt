// Text on the drawing is never written over other text, at any zoom.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { boundsOf } from '../../src/shared/parts'
import { planLabels, type NamePlace, type ReadoutPlace } from '../../src/app/diagram/Diagram'
import { denseDoc, denseReadouts } from '../support/dense'

const S = CONFIG.drawing.pxPerSquare
const doc = denseDoc()
const readouts = denseReadouts(doc)
const named = doc.parts.filter((p) => p.type !== 'junction' && p.type !== 'house')

/** Every written text as a box in screen pixels (y down), rebuilt from what the plan says. */
function boxesPx(k: number, plan = planLabels(doc, k, readouts, [], false)) {
  const px = S * k
  const out: { id: string; kind: 'name' | 'readout'; x0: number; y0: number; x1: number; y1: number }[] = []
  for (const [id, p] of plan.names as Map<string, NamePlace>) {
    const x0 = p.anchor === 'middle' ? p.x * px - p.wPx / 2 : p.anchor === 'end' ? p.x * px - p.wPx : p.x * px
    out.push({ id, kind: 'name', x0, x1: x0 + p.wPx, y0: -p.y * px, y1: -p.y * px + p.hPx })
  }
  for (const [id, r] of plan.readouts as Map<string, ReadoutPlace>) {
    const b = boundsOf(doc.parts.find((q) => q.id === id)!, doc.gridM)
    const cx = ((b.minX + b.maxX) / 2) * px
    const x0 = r.side === 'right' ? (b.maxX + 0.25) * px : cx - r.wPx / 2
    const top = r.side === 'right' ? -b.maxY * px : r.side === 'above' ? -(b.maxY + 0.2) * px - r.hPx : -(b.minY - 1.4) * px
    out.push({ id, kind: 'readout', x0, x1: x0 + r.wPx, y0: top, y1: top + r.hPx })
  }
  return out
}
const clash = (a: { x0: number; y0: number; x1: number; y1: number }, b: typeof a) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

describe('labels on a busy drawing', () => {
  it('has the size of a whole house', () => {
    expect(doc.parts.length).toBeGreaterThanOrEqual(40)
    expect(doc.parts.filter((p) => ['tap', 'shower', 'toilet', 'gardenTap'].includes(p.type))).toHaveLength(14)
  })

  it('never puts two texts over each other, at any zoom', () => {
    for (const k of [0.12, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.65, 0.8, 1, 1.4, 2, 3, 6]) {
      const boxes = boxesPx(k)
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(clash(boxes[i], boxes[j]), `${boxes[i].id} and ${boxes[j].id} at ${k}`).toBe(false)
    }
  })

  it('writes less when zoomed out, and everything once zoomed in far enough', () => {
    const count = (k: number) => {
      const p = planLabels(doc, k, readouts, [], false)
      return p.names.size + p.readouts.size
    }
    expect(count(0.12)).toBeLessThan(count(0.4))
    expect(count(0.4)).toBeLessThanOrEqual(count(1))
    const all = planLabels(doc, 2, readouts, [], false)
    expect(all.names.size).toBe(named.length)
    expect(all.readouts.size).toBe(Object.keys(readouts).length)
  })

  it('gives a warning its room before any plain readout', () => {
    const fixtures = doc.parts.filter((p) => ['tap', 'shower', 'toilet', 'gardenTap'].includes(p.type))
    const warned = fixtures.filter((_, i) => i % 2 === 0).map((p) => p.id)
    const mixed = structuredClone(readouts)
    const onlyWarned: Record<string, (typeof readouts)[string]> = {}
    for (const id of warned) {
      mixed[id] = { lines: ['back 3.0 L/min', 'check valve'], tone: 'warning' }
      onlyWarned[id] = mixed[id]
    }
    for (const k of [0.2, 0.3, 0.4, 0.5, 0.6, 0.8]) {
      const alone = planLabels(doc, k, onlyWarned, [], false)
      const crowded = planLabels(doc, k, mixed, [], false)
      // Plain readouts and names, added to the drawing, never take a warning's place.
      for (const id of warned) expect(crowded.readouts.get(id)?.side, `${id} at ${k}`).toBe(alone.readouts.get(id)?.side)
    }
  })

  it('always writes the part it is told to, on a backing, even with no room', () => {
    const id = 'a3'
    const plan = planLabels(doc, 0.12, readouts, [id], false)
    expect(plan.names.has(id)).toBe(true)
    expect(plan.readouts.has(id)).toBe(true)
    const others = boxesPx(0.12, plan).filter((b) => b.id !== id)
    const mine = boxesPx(0.12, plan).filter((b) => b.id === id)
    // The others still do not sit on each other.
    for (let i = 0; i < others.length; i++) for (let j = i + 1; j < others.length; j++) expect(clash(others[i], others[j])).toBe(false)
    expect(mine.length).toBe(2)
  })

  it('has a comfortable zoom that shows every name and readout, and not one notch smaller', () => {
    const pxPerSquare = CONFIG.drawing.comfortablePxPerSquare
    const every = (k: number) => {
      const p = planLabels(doc, k, readouts, [], false)
      return p.names.size === named.length && p.readouts.size === Object.keys(readouts).length
    }
    expect(every(pxPerSquare / S)).toBe(true)
    expect(every((pxPerSquare - 1) / S)).toBe(false)
  })
})
