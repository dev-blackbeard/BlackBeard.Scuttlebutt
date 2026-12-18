// The pressure reducing valve as a part: where its points are, its setting and its limits, and what
// the Test tab shows for it.
import { describe, expect, it } from 'vitest'
import { CONFIG } from '../../src/shared/config'
import { blankDoc, newPart, type PartOf } from '../../src/shared/model'
import { PART_KINDS, portsOf } from '../../src/shared/parts'
import { DocError, parseDoc } from '../../src/shared/validate'
import * as R from '../../src/app/test/run'
import { buildView } from '../../src/app/test/view'
import { FIELDS } from '../../src/app/setup/fields'
import { isInlineType } from '../../src/app/setup/edit'

const valve = () => newPart('reducingValve', 'rv', 10, 4) as PartOf<'reducingValve'>

describe('the pressure reducing valve part', () => {
  it('has the points of a check valve, a plain name and one setting', () => {
    expect(PART_KINDS.reducingValve.label).toBe('Pressure reducing valve')
    expect(portsOf(valve(), 0.25)).toEqual(portsOf(newPart('checkValve', 'c', 10, 4), 0.25))
    expect(portsOf(valve(), 0.25).map((p) => p.id)).toEqual(['in', 'out'])
    expect(valve().props).toEqual({ setKPa: 300 })
    expect(FIELDS.reducingValve.map((f) => f.label)).toEqual(['Holds the pressure after it at'])
    expect(isInlineType('reducingValve')).toBe(true)
  })

  it('keeps its setting within the limits', () => {
    const { setMinKPa, setMaxKPa } = CONFIG.sim.reducingValve
    const make = (setKPa: number) => ({ ...blankDoc(), parts: [{ ...valve(), props: { setKPa } }] })
    expect(parseDoc(make(setMinKPa)).parts).toHaveLength(1)
    expect(parseDoc(make(setMaxKPa)).parts).toHaveLength(1)
    expect(() => parseDoc(make(setMinKPa - 1))).toThrow(DocError)
    expect(() => parseDoc(make(setMaxKPa + 1))).toThrow(DocError)
  })
})

describe('the valve in the Test tab', () => {
  it('reads its state, the pressures either side and the flow, and cannot be clicked', () => {
    const doc = {
      ...blankDoc(),
      parts: [newPart('mains', 'mains', 2, 4, { props: { pressureKPa: 400, onAtStart: true } }), valve(), newPart('tap', 'tap', 20, 4, { props: { flowAtRefLMin: 12, openAtStart: true } })],
      pipes: [
        { id: 'p1', a: { partId: 'mains', portId: 'out' }, b: { partId: 'rv', portId: 'in' }, size: 'thick' as const, via: [], lengthM: null },
        { id: 'p2', a: { partId: 'rv', portId: 'out' }, b: { partId: 'tap', portId: 'in' }, size: 'thick' as const, via: [], lengthM: null },
      ],
    }
    const run = R.startRun(doc)
    const view = buildView(doc, R.shownSolution(run), run.state, false, null)
    expect(view.readouts.rv.lines[0]).toBe('reducing')
    expect(view.readouts.rv.lines.join(' ')).toMatch(/before 4\d\d kPa/)
    expect(view.readouts.rv.lines.join(' ')).toMatch(/after 300 kPa/)
    expect(view.clickable).not.toContain('rv')
  })
})
