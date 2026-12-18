import { describe, expect, it } from 'vitest'
import { layoutOf } from '../../src/app/layout/useLayout'
import { viewToFit, drawingBox } from '../../src/app/diagram/Diagram'
import { sampleDoc } from '../../src/shared/sample'

describe('window classes', () => {
  it('splits width at 600 and 840 and 1200', () => {
    expect(layoutOf(599, 900, false).widthClass).toBe('compact')
    expect(layoutOf(600, 900, false).widthClass).toBe('medium')
    expect(layoutOf(839, 900, false).widthClass).toBe('medium')
    expect(layoutOf(840, 900, false).widthClass).toBe('expanded')
    expect(layoutOf(1200, 900, false).widthClass).toBe('large')
  })
  it('gives a phone the phone layout, upright or on its side', () => {
    expect(layoutOf(390, 844, true)).toMatchObject({ compact: true, landscape: false })
    expect(layoutOf(844, 390, true)).toMatchObject({ compact: true, landscape: true })
  })
  it('keeps the full editor on a tablet and on a short desktop window', () => {
    expect(layoutOf(820, 1180, true).compact).toBe(false)
    expect(layoutOf(1024, 768, true).compact).toBe(false)
    expect(layoutOf(900, 450, false).compact).toBe(false)
  })
})

describe('fit', () => {
  it('leaves room at the right for readouts, which keep their size on the screen', () => {
    const box = drawingBox(sampleDoc())!
    const v = viewToFit(box, 700, 600)
    const right = v.x + box.maxX * 28 * v.k
    expect(right).toBeLessThanOrEqual(700 - 60)
  })
})
