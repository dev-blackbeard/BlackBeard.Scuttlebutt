// The shared model: connection points, lengths, and reading documents from outside.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { blankDoc, controlAtStart, newPart, type ProjectDoc } from '../../src/shared/model'
import { boundsOf, drawnLengthM, looseEnds, pipeLengthM, pipePath, portElevationM, portsOf, tankGeometry, tankSquares } from '../../src/shared/parts'
import { SAMPLES, autoSampleDoc, sampleDoc } from '../../src/shared/sample'
import { DocError, parseDoc } from '../../src/shared/validate'

const GRID = CONFIG.drawing.gridM
const at = (ports: { id: string; x: number; y: number }[], id: string) => {
  const p = ports.find((q) => q.id === id)!
  return [p.x, p.y]
}

describe('connection points', () => {
  it('puts a valve point one square either side, and turns them with the part', () => {
    const valve = newPart('valve', 'v', 10, 5)
    expect(at(portsOf(valve, GRID), 'a')).toEqual([9, 5])
    expect(at(portsOf(valve, GRID), 'b')).toEqual([11, 5])
    const up = { ...valve, rot: 1 as const }
    expect(at(portsOf(up, GRID), 'a')).toEqual([10, 4])
    expect(at(portsOf(up, GRID), 'b')).toEqual([10, 6])
  })

  it('reverses a check valve when it is mirrored', () => {
    const check = newPart('checkValve', 'c', 0, 0, { flip: true })
    expect(at(portsOf(check, GRID), 'in')).toEqual([1, 0])
    expect(at(portsOf(check, GRID), 'out')).toEqual([-1, 0])
  })

  it('gives a tank its inlet at the top and its outlet at the bottom, at real height', () => {
    const tank = newPart('tank', 't', 24, 4)
    const { halfWidth, height } = tankSquares(tank, GRID)
    expect(height).toBe(7)
    expect(at(portsOf(tank, GRID), 'inlet')).toEqual([24 - halfWidth, 11])
    expect(at(portsOf(tank, GRID), 'outlet')).toEqual([24 + halfWidth, 4])
    const g = tankGeometry(tank, GRID)
    expect(g.baseM).toBeCloseTo(1)
    expect(g.topM).toBeCloseTo(2.75)
    expect(g.areaM2 * tank.props.heightM * 1000).toBeCloseTo(tank.props.capacityL)
    // A tank never turns, only mirrors.
    expect(at(portsOf({ ...tank, rot: 1, flip: true }, GRID), 'inlet')).toEqual([24 + halfWidth, 11])
    expect(boundsOf(tank, GRID)).toEqual({ minX: 24 - halfWidth, minY: 4, maxX: 24 + halfWidth, maxY: 11 })
  })
})

describe('the sample project', () => {
  const doc = sampleDoc()

  it('reads back through the same check the API uses', () => {
    expect(parseDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
  })

  it('has every pipe joined at both ends and no loose connection points', () => {
    for (const pipe of doc.pipes) expect(pipePath(doc, pipe), pipe.id).not.toBeNull()
    expect(looseEnds(doc)).toEqual([])
  })

  it('is drawn with straight runs only: every pipe leg is level or upright', () => {
    for (const pipe of doc.pipes) {
      const path = pipePath(doc, pipe)!
      for (let i = 1; i < path.length; i++) expect(path[i].x === path[i - 1].x || path[i].y === path[i - 1].y, `${pipe.id} leg ${i}`).toBe(true)
    }
  })

  it('measures a pipe as drawn unless a length is typed', () => {
    const riser = doc.pipes.find((p) => p.a.partId === 'j-in' && p.b.partId === 'j-fill')!
    expect(drawnLengthM(doc, riser)).toBeCloseTo(9 * GRID)
    expect(pipeLengthM(doc, { ...riser, lengthM: 30 })).toBe(30)
  })

  it('puts the lower tank below the main tank outlet', () => {
    expect(portElevationM(doc, { partId: 'tank-low', portId: 'inlet' })!).toBeLessThan(portElevationM(doc, { partId: 'tank', portId: 'outlet' })!)
  })

  it('starts with the mains on, the pump off and the transfer valve shut', () => {
    const start = Object.fromEntries(doc.parts.map((p) => [p.id, controlAtStart(p)]))
    expect(start.mains).toBe(true)
    expect(start.pump).toBe(false)
    expect(start['v-transfer']).toBe(false)
    expect(start.tank).toBeNull()
  })
})

describe('reading a document from outside', () => {
  const broken = (change: (doc: any) => void) => {
    const doc = JSON.parse(JSON.stringify(sampleDoc()))
    change(doc)
    return () => parseDoc(doc)
  }

  it('accepts a blank document', () => {
    expect(parseDoc(blankDoc())).toEqual(blankDoc())
  })

  it('refuses what does not fit the model', () => {
    expect(() => parseDoc(null)).toThrow(DocError)
    expect(broken((d) => (d.schemaVersion = 99))).toThrow(DocError)
    expect(broken((d) => (d.parts[0].type = 'teleporter'))).toThrow(DocError)
    expect(broken((d) => (d.parts[0].props.pressureKPa = 'high'))).toThrow(DocError)
    expect(broken((d) => (d.parts[1].id = d.parts[0].id))).toThrow(DocError)
    expect(broken((d) => (d.pipes[0].a.partId = 'nothing'))).toThrow(DocError)
    expect(broken((d) => (d.pipes[0].a.portId = 'inlet'))).toThrow(DocError)
    expect(broken((d) => (d.pipes[0].size = 'huge'))).toThrow(DocError)
    expect(broken((d) => (d.pipes[0].lengthM = -1))).toThrow(DocError)
    expect(broken((d) => (d.gridM = 0))).toThrow(DocError)
  })

  it('drops anything it does not know about', () => {
    const doc = JSON.parse(JSON.stringify(sampleDoc())) as ProjectDoc & { extra?: string }
    doc.extra = 'ignore me'
    expect(parseDoc(doc)).toEqual(sampleDoc())
  })
})

describe('the second sample project and the pump with a controller', () => {
  const doc = autoSampleDoc()

  it('reads back through the same check the API uses, and has no loose ends', () => {
    expect(parseDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    expect(looseEnds(doc)).toEqual([])
    for (const pipe of doc.pipes) expect(pipePath(doc, pipe), pipe.id).not.toBeNull()
  })

  it('is the first sample with the pump swapped and the pump check valve left out', () => {
    const first = sampleDoc()
    expect(doc.parts.find((p) => p.id === 'pump')?.type).toBe('autoPump')
    expect(doc.parts.some((p) => p.id === 'c-pump')).toBe(false)
    expect(doc.parts.map((p) => p.id).filter((id) => id !== 'c-pump')).toEqual(first.parts.map((p) => p.id).filter((id) => id !== 'c-pump'))
    expect(doc.parts.some((p) => p.id === 'c-mains') && doc.parts.some((p) => p.id === 'c-bypass')).toBe(true)
  })

  it('leaves the first sample exactly as it was', () => {
    expect(sampleDoc().parts.find((p) => p.id === 'pump')?.type).toBe('pump')
    expect(sampleDoc().parts.some((p) => p.id === 'c-pump')).toBe(true)
  })

  it('keeps each sample under its own key, with a description that fits', () => {
    expect(SAMPLES.map((s) => s.key)).toEqual(['tank-and-pump', 'automatic-pump'])
    for (const s of SAMPLES) expect(s.description.length, s.key).toBeLessThanOrEqual(CONFIG.limits.descriptionMax)
  })

  it('gives the pump its inlet on one side and its outlet on the other, with a switch that starts on auto', () => {
    const pump = newPart('autoPump', 'p', 4, 4)
    expect(portsOf(pump, GRID).map((p) => [p.id, p.x, p.y])).toEqual([
      ['in', 3, 4],
      ['out', 5, 4],
    ])
    expect(controlAtStart(pump)).toBe(true)
    expect(pump.props).toEqual({ shutOffKPa: 520, maxFlowLMin: 45, startKPa: 150, stopDelayS: 10 })
    // The controller box on top is part of what a click can pick.
    expect(boundsOf(pump, GRID).maxY).toBeGreaterThan(5)
  })

  it('is read from outside, and old documents with no such part still read unchanged', () => {
    const withPump = { ...blankDoc(), parts: [newPart('autoPump', 'p', 4, 4)] }
    expect(parseDoc(JSON.parse(JSON.stringify(withPump)))).toEqual(withPump)
    const broken = JSON.parse(JSON.stringify(withPump))
    delete broken.parts[0].props.startKPa
    expect(() => parseDoc(broken)).toThrow(DocError)
    expect(parseDoc(JSON.parse(JSON.stringify(sampleDoc())))).toEqual(sampleDoc())
  })

  it('accepts a start pressure from 150 to 300 kPa and no other', () => {
    const withStart = (startKPa: number) => JSON.parse(JSON.stringify({ ...blankDoc(), parts: [newPart('autoPump', 'p', 4, 4, { props: { ...CONFIG.partDefaults.autoPump, startKPa } })] }))
    expect(() => parseDoc(withStart(150))).not.toThrow()
    expect(() => parseDoc(withStart(300))).not.toThrow()
    expect(() => parseDoc(withStart(149))).toThrow(DocError)
    expect(() => parseDoc(withStart(301))).toThrow(DocError)
  })
})
