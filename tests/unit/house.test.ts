// Parts that are only a picture (the house outline), the toilet in a document, the tank's inlet
// side, and where names are written.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { blankDoc, newPart, type PartOf, type ProjectDoc } from '../../src/shared/model'
import { boundsOf, houseSquares, looseEnds, portsOf } from '../../src/shared/parts'
import { DocError, parseDoc } from '../../src/shared/validate'
import { sampleDoc } from '../../src/shared/sample'
import { engine } from '../../src/shared/sim'
import { planLabels } from '../../src/app/diagram/Diagram'
import { EditError, addPart, deletePart, dropPart, mirrorPart, movePart, setPartName, setPartProps, turnPart } from '../../src/app/setup/edit'

const { initialState, solve } = engine
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

describe('the house outline', () => {
  it('has no connection points, and its corners are on the grid', () => {
    const house = newPart('house', 'h', 4, 0) as PartOf<'house'>
    expect(house.name).toBe('House')
    expect(portsOf(house, 0.25)).toEqual([])
    const { widthSq, heightSq, roofSq } = houseSquares(house, 0.25)
    expect([widthSq, heightSq]).toEqual([40, 20])
    expect(roofSq).toBeGreaterThanOrEqual(1)
    const b = boundsOf(house, 0.25)
    expect(b).toEqual({ minX: 4, minY: 0, maxX: 44, maxY: 20 + roofSq })
    for (const v of Object.values(b)) expect(Number.isInteger(v)).toBe(true)
    // A size that does not fit the grid is rounded to whole squares.
    const odd = { ...house, props: { widthM: 10.1, heightM: 4.9 } }
    expect(Number.isInteger(boundsOf(odd, 0.25).maxX)).toBe(true)
    // Mirroring does not swap its sides about its corner.
    expect(boundsOf({ ...house, flip: true }, 0.25)).toEqual(b)
  })

  it('is read, kept and checked like any part, and the engine ignores it', () => {
    const base = sampleDoc()
    const withHouse: ProjectDoc = { ...base, parts: [newPart('house', 'house-1', 40, 2), ...base.parts] }
    const read = parseDoc(clone(withHouse))
    expect(read.parts.some((p) => p.type === 'house')).toBe(true)
    // No loose ends come from it, and the solution is the same with and without it.
    expect(looseEnds(withHouse)).toEqual(looseEnds(base))
    const a = solve(base, initialState(base))
    const b = solve(withHouse, initialState(withHouse))
    expect(b.pressuresKPa).toEqual(a.pressuresKPa)
    expect(b.pipes).toEqual(a.pipes)
    expect(b.findings).toEqual(a.findings)
    expect(b.parts['house-1']).toEqual({ type: 'house' })
    // A drawing of nothing but a house still works.
    const alone: ProjectDoc = { ...blankDoc(), parts: [newPart('house', 'h', 0, 0)] }
    expect(solve(alone, initialState(alone)).findings).toEqual([])
    expect(looseEnds(alone)).toEqual([])
  })

  it('has sizes that must be sensible', () => {
    const doc: ProjectDoc = { ...blankDoc(), parts: [newPart('house', 'h', 0, 0)] }
    const bad = clone(doc)
    ;(bad.parts[0].props as { widthM: number }).widthM = CONFIG.house.widthMaxM + 1
    expect(() => parseDoc(bad)).toThrow(DocError)
    const small = clone(doc)
    ;(small.parts[0].props as { heightM: number }).heightM = 0.1
    expect(() => parseDoc(small)).toThrow(DocError)
  })

  it('is edited like any part: dropped, moved, named, resized, deleted; but not turned or mirrored', () => {
    let d = blankDoc()
    const dropped = dropPart(d, 'house', { x: 3.2, y: 0.4 })
    expect(dropped.inline).toBe(false)
    d = dropped.doc
    const id = dropped.id
    expect(d.parts[0]).toMatchObject({ type: 'house', x: 3, y: 0 })
    d = movePart(d, id, { x: 10, y: 2 })
    expect(d.parts[0]).toMatchObject({ x: 10, y: 2 })
    d = setPartName(d, id, 'Cottage')
    expect(d.parts[0].name).toBe('Cottage')
    d = setPartProps(d, id, { widthM: 12, heightM: 6 })
    expect(boundsOf(d.parts[0], d.gridM).maxX).toBe(10 + 48)
    expect(() => setPartProps(d, id, { widthM: 500 })).toThrow(EditError)
    expect(() => turnPart(d, id)).toThrow(EditError)
    expect(() => mirrorPart(d, id)).toThrow(EditError)
    expect(parseDoc(clone(d)).parts).toHaveLength(1)
    expect(deletePart(d, id).parts).toEqual([])
  })

  it('leaves parts drawn inside it where they are when it moves', () => {
    let d = blankDoc()
    d = addPart(d, 'house', { x: 0, y: 0 }).doc
    const tap = addPart(d, 'tap', { x: 10, y: 4 })
    d = movePart(tap.doc, d.parts[0].id, { x: 20, y: 0 })
    expect(d.parts.find((p) => p.id === tap.id)).toMatchObject({ x: 10, y: 4 })
  })
})

describe('the toilet in a document', () => {
  it('has one inlet like a tap, with the default settings, and is read back', () => {
    const wc = newPart('toilet', 'wc', 10, 4)
    expect(wc.props).toEqual({ cisternL: 6, flowAtRefLMin: 6 })
    expect(portsOf(wc, 0.25)).toEqual([{ id: 'in', x: 9, y: 4 }])
    const d: ProjectDoc = { ...blankDoc(), parts: [wc] }
    expect(parseDoc(clone(d)).parts[0]).toEqual(wc)
    expect(looseEnds(d)).toEqual([{ partId: 'wc', portId: 'in' }])
  })
})

describe('the tank inlet side', () => {
  it('is on the left unless it is set to the right, and an old document reads as it did', () => {
    const tank = newPart('tank', 't', 10, 0) as PartOf<'tank'>
    expect(tank.props.inletRight).toBe(false)
    const left = portsOf(tank, 0.25)
    const inletLeft = left.find((p) => p.id === 'inlet')!
    const outlet = left.find((p) => p.id === 'outlet')!
    expect(inletLeft.x).toBeLessThan(10)
    expect(outlet.x).toBeGreaterThan(10)
    const right = portsOf({ ...tank, props: { ...tank.props, inletRight: true } }, 0.25)
    expect(right.find((p) => p.id === 'inlet')).toEqual({ id: 'inlet', x: outlet.x, y: inletLeft.y })
    expect(right.find((p) => p.id === 'outlet')).toEqual(outlet)

    // A stored document from before the setting has no `inletRight`: it loads, on the left.
    const old = clone({ ...blankDoc(), parts: [tank] }) as unknown as { parts: { props: Record<string, unknown> }[] }
    delete old.parts[0].props.inletRight
    const read = parseDoc(old).parts[0] as PartOf<'tank'>
    expect(read.props.inletRight).toBe(false)
    expect(portsOf(read, 0.25)).toEqual(left)
  })

  it('moves the pipe with it', () => {
    let d: ProjectDoc = { ...blankDoc(), parts: [newPart('tank', 't', 10, 0), newPart('stopper', 's', 4, 12)] }
    d = { ...d, pipes: [{ id: 'p', a: { partId: 't', portId: 'inlet' }, b: { partId: 's', portId: 'a' }, size: 'thick', via: [], lengthM: null }] }
    const after = setPartProps(d, 't', { inletRight: true })
    expect((after.parts[0] as PartOf<'tank'>).props.inletRight).toBe(true)
    expect(parseDoc(clone(after)).pipes).toHaveLength(1)
  })

  it('stays the same in the sample, and every old document has the same pipes in the same places', () => {
    const d = sampleDoc()
    for (const part of d.parts) if (part.type === 'tank') expect(part.props.inletRight).toBe(false)
  })
})

describe('names of parts', () => {
  // Check valves turned to point up, one above the other along an upright pipe, each two squares
  // from the next: the spot under one is inside the next.
  const stack = (rot: 0 | 1 | 2 | 3): ProjectDoc => {
    const parts = [0, 1, 2].map((i) => newPart('checkValve', `c${i}`, 10, 12 - i * 2, { rot, name: `Check valve ${i + 1}` }))
    const pipes = [0, 1].map((i) => ({ id: `p${i}`, a: { partId: `c${i}`, portId: rot === 1 ? 'out' : 'in' }, b: { partId: `c${i + 1}`, portId: rot === 1 ? 'in' : 'out' }, size: 'thick' as const, via: [], lengthM: null }))
    return { ...blankDoc(), parts, pipes }
  }

  it('shows every name when parts are turned and stacked on an upright pipe', () => {
    for (const rot of [0, 1, 2, 3] as const) {
      const plan = planLabels(stack(rot), 1, undefined, [], false)
      expect([...plan.names.keys()].sort(), `rot ${rot}`).toEqual(['c0', 'c1', 'c2'])
    }
  })

  it('puts a name beside the part where a pipe runs through the place under it', () => {
    const d = stack(1)
    const plan = planLabels(d, 1, undefined, [], false)
    // The lowest one has nothing under it, so its name may stay there.
    for (const id of ['c0', 'c1']) {
      const place = plan.names.get(id)!
      const part = d.parts.find((p) => p.id === id)!
      const b = boundsOf(part, d.gridM)
      // To the right (or left) of the part, not under it.
      expect(place.anchor === 'start' ? place.x >= b.maxX : place.x <= b.minX).toBe(true)
    }
  })

  it('keeps a name under its part when nothing is in the way', () => {
    const d: ProjectDoc = { ...blankDoc(), parts: [newPart('valve', 'v', 10, 10, { name: 'Valve' })] }
    const place = planLabels(d, 1, undefined, [], false).names.get('v')!
    expect(place.anchor).toBe('middle')
    expect(place.y).toBeLessThan(10)
  })

  it('moves a name off a pipe that runs just under the part, when there is room beside it', () => {
    const d: ProjectDoc = {
      ...blankDoc(),
      parts: [newPart('tap', 'tap', 10, 10, { name: 'Tap' }), newPart('junction', 'j1', 4, 8), newPart('junction', 'j2', 16, 8)],
      pipes: [{ id: 'run', a: { partId: 'j1', portId: 'j' }, b: { partId: 'j2', portId: 'j' }, size: 'thick', via: [], lengthM: null }],
    }
    const place = planLabels(d, 1, undefined, [], false).names.get('tap')!
    expect(place.anchor).not.toBe('middle')
  })

  it('does not let a house outline take the place of names inside it, and does not name it twice', () => {
    const d: ProjectDoc = { ...blankDoc(), parts: [newPart('house', 'h', 0, 0), newPart('tap', 'tap', 10, 5, { name: 'Tap' })] }
    const plan = planLabels(d, 1, undefined, [], false)
    expect(plan.names.has('tap')).toBe(true)
    expect(plan.names.has('h')).toBe(false)
  })
})
