// The Setup tab's editing functions. Every result must be a document parseDoc accepts.
import { describe, expect, it } from 'vitest'
import { blankDoc, newPart, type PortRef, type ProjectDoc } from '../../src/shared/model'
import { drawnLengthM, looseEnds, pipePath, portPosition } from '../../src/shared/parts'
import { sampleDoc } from '../../src/shared/sample'
import { parseDoc } from '../../src/shared/validate'
import {
  EditError, addPart, deletePart, deletePipe, dropPart, fitInline, inlineSpot, joinPorts, joinToPipe, mirrorPart, movePart, newId, readTypedNumber,
  reverseCheckValve, routeBetween, setGridM, setPartName, setPartProps, setPipeLength, setPipeSize, splitPipe, tidyPath, turnPart,
} from '../../src/app/setup/edit'

const ID = /^[A-Za-z0-9_-]{1,40}$/
const ok = (doc: ProjectDoc): ProjectDoc => parseDoc(JSON.parse(JSON.stringify(doc)))
const ref = (partId: string, portId: string): PortRef => ({ partId, portId })
/** A repeatable "random" source, so ids in a test are the same every run. */
const seeded = (): (() => number) => {
  let n = 7
  return () => {
    n = (n * 48271) % 2147483647
    return n / 2147483647
  }
}
const rand = seeded()

function twoParts(): ProjectDoc {
  let doc = blankDoc()
  doc = { ...doc, parts: [newPart('mains', 'm', 2, 5), newPart('tap', 't', 14, 5)] }
  return doc
}
function pipeDoc(): ProjectDoc {
  // mains.out (3,5) to tap.in (13,5): a straight level pipe ten squares long.
  return joinPorts(twoParts(), ref('m', 'out'), ref('t', 'in'), 'thick', rand).doc
}

describe('ids', () => {
  it('makes short ids that fit the rules and are not in use', () => {
    const doc = sampleDoc()
    const used = new Set([...doc.parts.map((p) => p.id), ...doc.pipes.map((p) => p.id)])
    for (let i = 0; i < 50; i++) {
      const id = newId(doc, rand)
      expect(id).toMatch(ID)
      expect(used.has(id)).toBe(false)
    }
  })
  it('does not loop for ever with a stuck random source', () => {
    const doc = { ...blankDoc(), parts: [newPart('junction', 'aaaaaaaa', 0, 0)] }
    expect(newId(doc, () => 0)).toMatch(ID)
  })
})

describe('adding and moving parts', () => {
  it('puts a new part on the grid with its default settings', () => {
    const { doc, id } = addPart(blankDoc(), 'tank', { x: 3.4, y: 7.6 }, rand)
    const part = doc.parts[0]
    expect(part.id).toBe(id)
    expect([part.x, part.y]).toEqual([3, 8])
    expect(part.props).toEqual({ capacityL: 2500, heightM: 1.75, startLevelPct: 50, floatValve: true, inletRight: false })
    ok(doc)
  })

  it('moves a part and re-routes only the pipes whose ends moved', () => {
    const doc = pipeDoc()
    const moved = movePart(doc, 't', { x: 16, y: 9 })
    ok(moved)
    const pipe = moved.pipes[0]
    const path = pipePath(moved, pipe)!
    // Every leg is level or upright.
    for (let i = 1; i < path.length; i++) expect(path[i].x === path[i - 1].x || path[i].y === path[i - 1].y).toBe(true)
    expect(path[0]).toEqual({ x: 3, y: 5 })
    expect(path[path.length - 1]).toEqual({ x: 15, y: 9 })
  })

  it('leaves a pipe alone when neither end moved', () => {
    const base = pipeDoc()
    const sample = sampleDoc()
    const moved = movePart(sample, 'garden', { x: 32, y: 3 })
    const untouched = sample.pipes.filter((p) => p.a.partId !== 'garden' && p.b.partId !== 'garden')
    for (const p of untouched) expect(moved.pipes.find((q) => q.id === p.id)).toEqual(p)
    void base
  })

  it('refuses to turn a tank, and turns other parts a quarter anticlockwise', () => {
    const { doc, id } = addPart(blankDoc(), 'tank', { x: 5, y: 5 }, rand)
    expect(() => turnPart(doc, id)).toThrow(EditError)
    const v = addPart(blankDoc(), 'valve', { x: 5, y: 5 }, rand)
    const turned = turnPart(v.doc, v.id)
    expect(turned.parts[0].rot).toBe(1)
    expect(portPosition(turned, ref(v.id, 'b'))).toEqual({ x: 5, y: 6 })
    expect(ok(turnPart(turnPart(turnPart(turned, v.id), v.id), v.id)).parts[0].rot).toBe(0)
  })

  it('mirrors a part and has its pipes follow', () => {
    const doc = pipeDoc()
    const mirrored = mirrorPart(doc, 't')
    ok(mirrored)
    expect(mirrored.parts.find((p) => p.id === 't')!.flip).toBe(true)
    expect(portPosition(mirrored, ref('t', 'in'))).toEqual({ x: 15, y: 5 })
    expect(pipePath(mirrored, mirrored.pipes[0])!.at(-1)).toEqual({ x: 15, y: 5 })
  })
})

describe('deleting', () => {
  it('removes a part and its pipes', () => {
    const doc = deletePart(sampleDoc(), 'pump')
    ok(doc)
    expect(doc.parts.some((p) => p.id === 'pump')).toBe(false)
    expect(doc.pipes.some((p) => p.a.partId === 'pump' || p.b.partId === 'pump')).toBe(false)
  })

  it('takes a valve or check valve out of a pipe and closes the pipe up', () => {
    const before = sampleDoc()
    const doc = deletePart(before, 'c-bypass')
    ok(doc)
    expect(doc.parts.some((p) => p.id === 'c-bypass')).toBe(false)
    expect(doc.pipes).toHaveLength(before.pipes.length - 1)
    const joined = doc.pipes.find((p) => p.a.partId === 'v-bypass' && p.b.partId === 'j-house')!
    expect(joined.a.portId).toBe('b')
    // It runs where the two halves ran: along the top, then down to the house line.
    expect(pipePath(doc, joined)).toEqual([{ x: 31, y: 14 }, { x: 46, y: 14 }, { x: 46, y: 4 }])
    expect(joined.lengthM).toBeNull()
    expect(looseEnds(doc)).toEqual([])
  })

  it('keeps a typed length when a pipe closes up', () => {
    const base = sampleDoc()
    const typed = { ...base, pipes: base.pipes.map((p) => (p.b.partId === 'c-mains' ? { ...p, lengthM: 10 } : p)) }
    const doc = deletePart(typed, 'c-mains')
    ok(doc)
    const joined = doc.pipes.find((p) => p.a.partId === 'v-mains' && p.b.partId === 'j-in')!
    // 10 m typed on one half, 2 squares drawn on the other.
    expect(joined.lengthM).toBeCloseTo(10 + 2 * doc.gridM)
  })

  it('removes a valve with its pipes when it is not fitted in one pipe', () => {
    const base = pipeDoc()
    const withValve = { ...base, parts: [...base.parts, newPart('valve', 'v', 8, 12)] }
    const doc = joinToPipe(withValve, ref('v', 'a'), base.pipes[0].id, { x: 8, y: 5 }, 'thin', rand).doc
    const gone = deletePart(doc, 'v')
    ok(gone)
    expect(gone.pipes.some((p) => p.a.partId === 'v' || p.b.partId === 'v')).toBe(false)
  })

  it('removes a junction that is left with no pipe', () => {
    const base = pipeDoc()
    const withTap = { ...base, parts: [...base.parts, newPart('tap', 'x', 14, 12)] }
    const doc = joinToPipe(withTap, ref('x', 'in'), base.pipes[0].id, { x: 8, y: 5 }, 'thin', rand).doc
    expect(doc.parts.filter((p) => p.type === 'junction')).toHaveLength(1)
    const gone = deletePart(deletePart(deletePart(doc, 'm'), 't'), 'x')
    expect(gone.parts.filter((p) => p.type === 'junction')).toHaveLength(0)
    ok(gone)
  })

  it('deletes one pipe', () => {
    const doc = pipeDoc()
    const next = deletePipe(doc, doc.pipes[0].id)
    expect(next.pipes).toHaveLength(0)
    expect(next.parts).toHaveLength(2)
  })
})

describe('joining', () => {
  it('draws a square-cornered pipe between two points in the chosen size', () => {
    const doc = joinPorts({ ...twoParts(), parts: [newPart('mains', 'm', 2, 2), newPart('tap', 't', 14, 9)] }, ref('m', 'out'), ref('t', 'in'), 'thin', rand).doc
    ok(doc)
    const pipe = doc.pipes[0]
    expect(pipe.size).toBe('thin')
    expect(pipe.lengthM).toBeNull()
    expect(pipe.via.length).toBeGreaterThan(0)
    const path = pipePath(doc, pipe)!
    for (let i = 1; i < path.length; i++) expect(path[i].x === path[i - 1].x || path[i].y === path[i - 1].y).toBe(true)
    // It leaves the mains to the right, straight out of its point.
    expect(path[1].y).toBe(path[0].y)
    expect(path[1].x).toBeGreaterThan(path[0].x)
  })

  it('has no corner for a straight run', () => {
    expect(pipeDoc().pipes[0].via).toEqual([])
  })

  it('refuses a join to itself, a repeat join, and two points on top of each other', () => {
    const doc = pipeDoc()
    expect(() => joinPorts(doc, ref('m', 'out'), ref('m', 'out'), 'thin')).toThrow(/two different/)
    expect(() => joinPorts(doc, ref('m', 'out'), ref('t', 'in'), 'thin')).toThrow(/already joined/)
    expect(() => joinPorts(doc, ref('t', 'in'), ref('m', 'out'), 'thin')).toThrow(/already joined/)
    const stacked = { ...blankDoc(), parts: [newPart('valve', 'a', 5, 5), newPart('valve', 'b', 7, 5)] }
    expect(() => joinPorts(stacked, ref('a', 'b'), ref('b', 'a'), 'thin')).toThrow(/on top of each other/)
  })

  it('lets any number of pipes end on one point', () => {
    let doc: ProjectDoc = { ...blankDoc(), parts: [newPart('junction', 'j', 10, 10), newPart('tap', 'a', 20, 10), newPart('tap', 'b', 20, 14), newPart('tap', 'c', 20, 6)] }
    for (const t of ['a', 'b', 'c']) doc = joinPorts(doc, ref('j', 'j'), ref(t, 'in'), 'thin', rand).doc
    expect(ok(doc).pipes).toHaveLength(3)
  })
})

describe('routing', () => {
  it('goes straight when the ends line up', () => {
    expect(routeBetween({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 10, y: 0 }, { x: -1, y: 0 })).toEqual([])
  })
  it('uses an upright leg between two level runs, leaving and arriving level', () => {
    const via = routeBetween({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 10, y: 6 }, { x: -1, y: 0 })
    const full = [{ x: 0, y: 0 }, ...via, { x: 10, y: 6 }]
    expect(via.length).toBe(2)
    expect(full[1].y).toBe(0)
    expect(full[full.length - 2].y).toBe(6)
    for (let i = 1; i < full.length; i++) expect(full[i].x === full[i - 1].x || full[i].y === full[i - 1].y).toBe(true)
  })
  it('does not leave a part backwards through its body when it can help it', () => {
    // Going right then back left would fold; the path should step out first, then around.
    const via = routeBetween({ x: 5, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 4 }, { x: -1, y: 0 })
    const full = tidyPath([{ x: 5, y: 0 }, ...via, { x: 0, y: 4 }])
    expect(full[1].x).toBeGreaterThanOrEqual(5)
  })
  it('tidies straight runs and repeats', () => {
    expect(tidyPath([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 3 }])).toEqual([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 3 }])
  })
})

describe('a junction on a pipe', () => {
  it('splits the pipe and ends the new pipe on a junction at that place', () => {
    const base = pipeDoc()
    const withTap = { ...base, parts: [...base.parts, newPart('tap', 'x', 14, 12)] }
    const out = joinToPipe(withTap, ref('x', 'in'), base.pipes[0].id, { x: 8.2, y: 5.3 }, 'thin', rand)
    ok(out.doc)
    const junction = out.doc.parts.find((p) => p.id === out.junctionId)!
    expect([junction.type, junction.x, junction.y]).toEqual(['junction', 8, 5])
    expect(out.doc.pipes).toHaveLength(3)
    const [one, two, three] = out.doc.pipes
    expect(one.id).toBe(base.pipes[0].id)
    expect(one.b).toEqual(ref(out.junctionId, 'j'))
    expect(two.a).toEqual(ref(out.junctionId, 'j'))
    expect(two.b).toEqual(ref('t', 'in'))
    expect([three.a, three.b]).toEqual([ref('x', 'in'), ref(out.junctionId, 'j')])
    expect(three.size).toBe('thin')
    // Nothing was lost: the two pieces are as long as the pipe was.
    expect(drawnLengthM(out.doc, one) + drawnLengthM(out.doc, two)).toBeCloseTo(drawnLengthM(base, base.pipes[0]), 9)
  })

  it('shares a typed length out between the two pieces', () => {
    const plain = pipeDoc()
    const base = setPipeLength(plain, plain.pipes[0].id, 12)
    const cut = splitPipe(base, base.pipes[0].id, { x: 6, y: 5 }, rand).doc
    const [a, b] = cut.pipes
    expect((a.lengthM ?? 0) + (b.lengthM ?? 0)).toBeCloseTo(12, 9)
    expect(a.lengthM).toBeCloseTo(12 * 0.3, 9)
    ok(cut)
  })

  it('keeps the corners of a bent pipe on the right side of the cut', () => {
    const doc = sampleDoc()
    const bent = doc.pipes.find((p) => p.id === 'p7')! // j-fill up over the tank to the bypass valve
    const cut = splitPipe(doc, bent.id, { x: 13, y: 14 }, rand)
    ok(cut.doc)
    const first = cut.doc.pipes.find((p) => p.id === bent.id)!
    expect(first.via).toEqual([])
    expect(portPosition(cut.doc, first.b)).toEqual({ x: 13, y: 14 })
  })

  it('refuses a junction on the very end of a pipe, and a spot that is not on it', () => {
    const doc = pipeDoc()
    expect(() => splitPipe(doc, doc.pipes[0].id, { x: 3, y: 5 })).toThrow(EditError)
    expect(() => splitPipe(doc, doc.pipes[0].id, { x: 13, y: 5 })).toThrow(EditError)
  })
})

describe('fitting inline', () => {
  it('fits a valve along a level pipe, with its two points on the pipe', () => {
    const base = pipeDoc()
    const out = fitInline(base, 'valve', base.pipes[0].id, { x: 8, y: 5 }, rand)
    ok(out.doc)
    const valve = out.doc.parts.find((p) => p.id === out.id)!
    expect([valve.x, valve.y, valve.rot]).toEqual([8, 5, 0])
    expect(out.doc.pipes).toHaveLength(2)
    expect(portPosition(out.doc, out.doc.pipes[0].b)).toEqual({ x: 7, y: 5 })
    expect(portPosition(out.doc, out.doc.pipes[1].a)).toEqual({ x: 9, y: 5 })
    expect(out.doc.pipes[0].a).toEqual(ref('m', 'out'))
    expect(out.doc.pipes[1].b).toEqual(ref('t', 'in'))
  })

  it('turns the part to lie along an upright leg, and with the flow of the pipe', () => {
    const doc = { ...blankDoc(), parts: [newPart('mains', 'm', 2, 2), newPart('tap', 't', 3, 12)] }
    const piped = joinPorts({ ...doc, parts: [newPart('mains', 'm', 2, 2), newPart('shower', 't', 6, 12)] }, ref('m', 'out'), ref('t', 'in'), 'thick', rand).doc
    // out (3,2) -> east to x = 4 -> up to y = 12 -> in (5,12): an upright leg at x = 4.
    const out = fitInline(piped, 'checkValve', piped.pipes[0].id, { x: 4, y: 7 }, rand)
    const part = out.doc.parts.find((p) => p.id === out.id)!
    expect([part.rot, part.x, part.y]).toEqual([1, 4, 7])
    expect(portPosition(out.doc, ref(out.id, 'in'))).toEqual({ x: 4, y: 6 })
    expect(portPosition(out.doc, ref(out.id, 'out'))).toEqual({ x: 4, y: 8 })
    // Water goes from the pipe's first end to its second, so `in` faces the first end.
    expect(out.doc.pipes[0].b).toEqual(ref(out.id, 'in'))
    ok(out.doc)
  })

  it('turns round for a pipe that runs right to left', () => {
    const doc = joinPorts({ ...blankDoc(), parts: [newPart('tap', 't', 3, 5), newPart('mains', 'm', 30, 5, { flip: true })] }, ref('m', 'out'), ref('t', 'in'), 'thick', rand).doc
    const out = fitInline(doc, 'valve', doc.pipes[0].id, { x: 15, y: 5 }, rand)
    expect(out.doc.parts.find((p) => p.id === out.id)!.rot).toBe(2)
    ok(out.doc)
  })

  it('refuses where there is no room', () => {
    const doc = joinPorts({ ...blankDoc(), parts: [newPart('mains', 'm', 2, 5), newPart('tap', 't', 7, 5)] }, ref('m', 'out'), ref('t', 'in'), 'thin', rand).doc
    // out (3,5), in (6,5): three squares long, a valve needs two plus a square each side.
    expect(() => fitInline(doc, 'valve', doc.pipes[0].id, { x: 4, y: 5 })).toThrow(/no room/)
    expect(() => fitInline(doc, 'valve', doc.pipes[0].id, { x: 3, y: 5 })).toThrow(/no room/)
  })

  it('ends a pipe at a stopper dropped on it, and drops the piece beyond', () => {
    const base = pipeDoc()
    const out = fitInline(base, 'stopper', base.pipes[0].id, { x: 8, y: 5 }, rand)
    ok(out.doc)
    expect(out.doc.pipes).toHaveLength(1)
    expect(out.doc.pipes[0].b).toEqual(ref(out.id, 'a'))
    expect(portPosition(out.doc, ref(out.id, 'a'))).toEqual({ x: 8, y: 5 })
    // The tap is left with a loose end, which is flagged, not refused.
    expect(looseEnds(out.doc)).toContainEqual(ref('t', 'in'))
  })

  it('only fits valves, check valves and stoppers', () => {
    const base = pipeDoc()
    expect(() => fitInline(base, 'tank', base.pipes[0].id, { x: 8, y: 5 })).toThrow(EditError)
  })

  it('finds the pipe under a drop, slides along it to find room, and lets other parts land free', () => {
    const base = pipeDoc()
    expect(inlineSpot(base, 'valve', { x: 8.3, y: 5.4 })).toEqual({ pipeId: base.pipes[0].id, at: { x: 8, y: 5 } })
    // Near the end of the pipe it slides in to where there is room.
    expect(inlineSpot(base, 'valve', { x: 4, y: 5 })?.at.x).toBe(5)
    expect(inlineSpot(base, 'valve', { x: 8, y: 9 })).toBeNull()
    expect(dropPart(base, 'valve', { x: 8, y: 5 }, rand).inline).toBe(true)
    const tank = dropPart(base, 'tank', { x: 8, y: 5 }, rand)
    expect(tank.inline).toBe(false)
    expect(tank.doc.pipes).toHaveLength(1)
  })
})

describe('reversing a check valve', () => {
  it('flips the arrow and keeps every pipe where it was', () => {
    const doc = sampleDoc()
    const before = doc.pipes.map((p) => pipePath(doc, p))
    const next = reverseCheckValve(doc, 'c-mains')
    ok(next)
    expect(next.parts.find((p) => p.id === 'c-mains')!.flip).toBe(true)
    expect(next.pipes.map((p) => pipePath(next, p))).toEqual(before)
    // The pipe that came in on `in` now sits on `out`.
    expect(next.pipes.find((p) => p.id === 'p2')!.b).toEqual(ref('c-mains', 'out'))
    expect(reverseCheckValve(next, 'c-mains')).toEqual(doc)
  })
  it('refuses other parts', () => {
    expect(() => reverseCheckValve(sampleDoc(), 'pump')).toThrow(EditError)
  })
})

describe('settings', () => {
  it('names a part, trims, and refuses a name that is too long', () => {
    expect(setPartName(sampleDoc(), 'pump', '  Booster  ').parts.find((p) => p.id === 'pump')!.name).toBe('Booster')
    expect(() => setPartName(sampleDoc(), 'pump', 'x'.repeat(200))).toThrow(EditError)
  })
  it('changes a setting and re-routes pipes when a tank changes size', () => {
    const doc = sampleDoc()
    const bigger = setPartProps<'tank'>(doc, 'tank', { capacityL: 6000 })
    ok(bigger)
    for (const p of bigger.pipes) {
      const path = pipePath(bigger, p)!
      for (let i = 1; i < path.length; i++) expect(path[i].x === path[i - 1].x || path[i].y === path[i - 1].y).toBe(true)
    }
    expect(setPartProps<'pump'>(doc, 'pump', { onAtStart: true }).parts.find((p) => p.id === 'pump')!.props).toMatchObject({ onAtStart: true, shutOffKPa: 450 })
  })
  it('refuses nonsense settings', () => {
    const doc = sampleDoc()
    for (const bad of [0, -2, NaN, Infinity]) expect(() => setPartProps<'pump'>(doc, 'pump', { shutOffKPa: bad })).toThrow(EditError)
    expect(() => setPartProps<'tank'>(doc, 'tank', { startLevelPct: 120 })).toThrow(EditError)
    expect(ok(setPartProps<'tank'>(doc, 'tank', { startLevelPct: 0 })).parts.find((p) => p.id === 'tank')).toBeTruthy()
  })
  it('sets a pipe size and a typed length, and clears it again', () => {
    const doc = pipeDoc()
    const id = doc.pipes[0].id
    expect(setPipeSize(doc, id, 'thin').pipes[0].size).toBe('thin')
    const typed = setPipeLength(doc, id, 25)
    expect(typed.pipes[0].lengthM).toBe(25)
    expect(setPipeLength(typed, id, null).pipes[0].lengthM).toBeNull()
    for (const bad of [0, -3, NaN, Infinity, 20000]) expect(() => setPipeLength(doc, id, bad)).toThrow(EditError)
    ok(typed)
  })
  it('sets the grid scale within its limits', () => {
    ok(setGridM(sampleDoc(), 0.5))
    for (const bad of [0, -1, NaN, 5]) expect(() => setGridM(sampleDoc(), bad)).toThrow(EditError)
  })
})

describe('typed numbers', () => {
  it('reads plain numbers, with a comma for the point', () => {
    expect(readTypedNumber('12.5')).toEqual({ ok: true, value: 12.5 })
    expect(readTypedNumber(' 3,5 ')).toEqual({ ok: true, value: 3.5 })
  })
  it('refuses nonsense in plain words', () => {
    for (const text of ['', 'abc', '1..2', '12 L', 'NaN', 'Infinity']) {
      const r = readTypedNumber(text)
      expect(r.ok).toBe(false)
      if (!r.ok) expect(r.message.length).toBeGreaterThan(3)
    }
    expect(readTypedNumber('0', { min: 0, moreThanMin: true })).toMatchObject({ ok: false, message: 'It must be more than 0.' })
    expect(readTypedNumber('-1', { min: 0, moreThanMin: true }).ok).toBe(false)
    expect(readTypedNumber('101', { min: 0, max: 100 })).toMatchObject({ ok: false })
    expect(readTypedNumber('0', { min: 0, max: 100 }).ok).toBe(true)
  })
})

describe('the sample project', () => {
  it('still reads, and survives a run of edits', () => {
    let doc = ok(sampleDoc())
    doc = movePart(doc, 'v-fill', { x: 18, y: 11 })
    doc = turnPart(doc, 'pump')
    doc = mirrorPart(doc, 'tank-low')
    doc = deletePart(doc, 'c-bypass')
    doc = dropPart(doc, 'valve', { x: 21, y: 14 }, rand).doc
    ok(doc)
  })
})
