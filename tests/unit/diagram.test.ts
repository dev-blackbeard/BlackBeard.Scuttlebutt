// The drawing's own arithmetic: where the view goes, and which labels have room.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { blankDoc, newPart } from '../../src/shared/model'
import { sampleDoc } from '../../src/shared/sample'
import { demoProps } from '../../src/app/diagram/DiagramDemo'
import { drawingBox, planLabels, viewToFit, viewToOpen, wrapName } from '../../src/app/diagram/Diagram'

describe('the view', () => {
  it('boxes the whole drawing, parts and pipe corners', () => {
    expect(drawingBox(blankDoc())).toBeNull()
    const box = drawingBox(sampleDoc())!
    expect(box.minX).toBeLessThan(2)
    expect(box.maxX).toBeGreaterThan(77)
    expect(box.minY).toBeLessThan(-11)
    expect(box.maxY).toBeGreaterThanOrEqual(14)
  })

  it('fits the drawing inside the window with a margin', () => {
    const box = drawingBox(sampleDoc())!
    const W = 900
    const H = 700
    const v = viewToFit(box, W, H)
    const S = CONFIG.drawing.pxPerSquare * v.k
    // Where the corners land on the screen.
    const left = v.x + box.minX * S
    const right = v.x + box.maxX * S
    const top = v.y - box.maxY * S
    const bottom = v.y - box.minY * S
    expect(left).toBeGreaterThanOrEqual(0)
    expect(right).toBeLessThanOrEqual(W)
    expect(top).toBeGreaterThanOrEqual(0)
    expect(bottom).toBeLessThanOrEqual(H)
  })

  it('does not blow up a tiny drawing', () => {
    const doc = { ...blankDoc(), parts: [newPart('junction', 'j', 0, 0)] }
    expect(viewToFit(drawingBox(doc), 900, 700).k).toBeLessThanOrEqual(1.4)
  })

  it('has a sensible empty view with the ground low on the screen', () => {
    const v = viewToFit(null, 1000, 600)
    expect(v.k).toBe(1)
    expect(v.y).toBeGreaterThan(300)
  })
})

describe('labels', () => {
  it('wraps a name at spaces', () => {
    expect(wrapName('Mains stop valve', 10)).toEqual(['Mains stop', 'valve'])
    expect(wrapName('', 10)).toEqual([''])
  })

  it('leaves out names that would sit on each other when zoomed out, and keeps them all when zoomed in', () => {
    const doc = sampleDoc()
    const out = planLabels(doc, 0.45, undefined, [], true)
    const inn = planLabels(doc, 3, undefined, [], true)
    const named = doc.parts.filter((p) => p.type !== 'junction')
    expect(out.names.size).toBeLessThan(named.length)
    expect(out.names.size).toBeGreaterThan(5)
    expect(inn.names.size).toBeGreaterThan(out.names.size)
  })

  it('never names an unnamed junction, and always names what was asked for first', () => {
    const doc = sampleDoc()
    const plan = planLabels(doc, 0.2, undefined, ['v-mains'], false)
    expect(plan.names.has('j-in')).toBe(false)
    expect(plan.names.has('v-mains')).toBe(true)
    expect(plan.lengths.size).toBe(0)
  })
})

describe('the opening view', () => {
  const S = CONFIG.drawing.pxPerSquare
  const box = { minX: 1, minY: 0, maxX: 100, maxY: 28 }

  it('opens a big drawing on a phone at the comfortable scale, from its left end, ground in view', () => {
    const W = 390
    const H = 640
    const v = viewToOpen(box, W, H)
    expect(S * v.k).toBeCloseTo(CONFIG.drawing.comfortablePxPerSquare, 5)
    // The left end of the drawing is on the screen, and so is the ground (y = 0) and the top.
    expect(v.x + box.minX * S * v.k).toBeGreaterThanOrEqual(0)
    expect(v.x + box.minX * S * v.k).toBeLessThan(W * 0.2)
    expect(v.y - 0 * S * v.k).toBeLessThanOrEqual(H)
    expect(v.y - box.maxY * S * v.k).toBeGreaterThanOrEqual(0)
    // And it is larger than the whole drawing in the window.
    expect(v.k).toBeGreaterThan(viewToFit(box, W, H).k * 2)
  })

  it('never opens larger than the window can hold top to bottom, nor smaller than the whole drawing', () => {
    const short = viewToOpen(box, 844, 280)
    expect(short.y - box.maxY * S * short.k).toBeGreaterThanOrEqual(0)
    expect(short.y).toBeLessThanOrEqual(280)
    expect(short.k).toBeGreaterThanOrEqual(viewToFit(box, 844, 280).k)
    const small = { minX: 0, minY: 0, maxX: 10, maxY: 6 }
    expect(viewToOpen(small, 390, 640)).toEqual(viewToFit(small, 390, 640))
  })
})

describe('the demonstration of Test tab props', () => {
  it('only mentions parts and pipes the sample has', () => {
    const doc = sampleDoc()
    const demo = demoProps(doc, {})
    const parts = new Set(doc.parts.map((p) => p.id))
    const pipes = new Set(doc.pipes.map((p) => p.id))
    for (const id of [...Object.keys(demo.partStates), ...Object.keys(demo.readouts), ...Object.keys(demo.highlight.parts)]) expect(parts.has(id)).toBe(true)
    for (const id of [...Object.keys(demo.pipeStates), ...Object.keys(demo.highlight.pipes)]) expect(pipes.has(id)).toBe(true)
    expect(Object.keys(demo.pipeStates)).toHaveLength(doc.pipes.length)
  })
})
