// The bladder tank as a part: its place on the drawing, the limits on its settings, and what the
// Test tab shows for it.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { newPart, type PartOf } from '../../src/shared/model'
import { PART_KINDS, boundsOf, portsOf } from '../../src/shared/parts'
import { DocError, parseDoc } from '../../src/shared/validate'
import { blankDoc } from '../../src/shared/model'
import * as R from '../../src/app/test/run'
import { buildView } from '../../src/app/test/view'
import { FIELDS } from '../../src/app/setup/fields'

const vessel = () => newPart('bladderTank', 'bt', 10, 4) as PartOf<'bladderTank'>

describe('the bladder tank part', () => {
  it('has one connection point at the bottom, and is named plainly', () => {
    const p = vessel()
    expect(PART_KINDS.bladderTank.label).toBe('Bladder tank')
    expect(portsOf(p, 0.25)).toEqual([{ id: 'port', x: 10, y: 4 }])
    expect(boundsOf(p, 0.25)).toEqual({ minX: 9, minY: 4, maxX: 11, maxY: 7 })
    expect(p.props).toEqual({ volumeL: 24, prechargeKPa: 130, ratedKPa: 1000 })
  })

  it('has three settings, with plain labels', () => {
    expect(FIELDS.bladderTank.map((f) => f.label)).toEqual(['Size', 'Air pre-charge', 'Rated pressure'])
  })

  it('keeps its size within the limits', () => {
    const { volumeMinL, volumeMaxL } = CONFIG.sim.vessel
    const make = (volumeL: number) => ({ ...blankDoc(), parts: [{ ...vessel(), props: { ...vessel().props, volumeL } }] })
    expect(parseDoc(make(volumeMinL)).parts).toHaveLength(1)
    expect(parseDoc(make(volumeMaxL)).parts).toHaveLength(1)
    expect(() => parseDoc(make(volumeMinL - 1))).toThrow(DocError)
    expect(() => parseDoc(make(volumeMaxL + 1))).toThrow(DocError)
  })
})

describe('the bladder tank in the Test tab', () => {
  it('reads litres held and pressure, shows its water, and cannot be clicked', () => {
    const doc = {
      ...blankDoc(),
      parts: [newPart('mains', 'mains', 2, 4), vessel()],
      pipes: [{ id: 'p1', a: { partId: 'mains', portId: 'out' }, b: { partId: 'bt', portId: 'port' }, size: 'thick' as const, via: [], lengthM: null }],
    }
    const run = R.startRun(doc)
    const view = buildView(doc, R.shownSolution(run), run.state, false, null)
    expect(view.readouts.bt.lines[0]).toMatch(/^\d+(\.\d)? L held$/)
    expect(view.readouts.bt.lines.some((l) => /kPa$/.test(l))).toBe(true)
    expect(view.partStates.bt.waterPct).toBeGreaterThan(0)
    expect(view.clickable).not.toContain('bt')
  })
})
