import { describe, expect, it } from 'vitest'
import { planSplash } from '../../src/app/brand/splash'
import { BRAND, brandIconSvg } from '../../src/shared/brand'
import { CONFIG } from '../../src/shared/config'

const facts = { seen: false, replay: false, automated: false, reducedMotion: false }

describe('the splash', () => {
  it('shows the first time a tab opens the app', () => {
    const plan = planSplash(facts)
    expect(plan.show).toBe(true)
    expect(plan.animate).toBe(true)
    expect(plan.showMs).toBe(CONFIG.splash.runMs + CONFIG.splash.holdMs)
  })

  it('does not show again in the same tab', () => {
    expect(planSplash({ ...facts, seen: true }).show).toBe(false)
  })

  it('stays out of the way of a browser test', () => {
    expect(planSplash({ ...facts, automated: true }).show).toBe(false)
  })

  it('shows again when the address asks for it, whatever else is true', () => {
    expect(planSplash({ ...facts, seen: true, replay: true }).show).toBe(true)
    expect(planSplash({ ...facts, automated: true, replay: true }).show).toBe(true)
  })

  it('is still, and shorter, for people who ask for less motion', () => {
    const plan = planSplash({ ...facts, reducedMotion: true })
    expect(plan.show).toBe(true)
    expect(plan.animate).toBe(false)
    expect(plan.showMs).toBe(CONFIG.splash.stillMs)
  })
})

describe('the mark', () => {
  it('has both eyes inside its box', () => {
    for (const eye of BRAND.mark.eyes) {
      expect(eye.x).toBeGreaterThan(0)
      expect(eye.x).toBeLessThan(BRAND.mark.width)
      expect(eye.y).toBeGreaterThan(0)
      expect(eye.y).toBeLessThan(BRAND.mark.height)
    }
  })

  it('makes a tab icon that is one whole picture in the colours asked for', () => {
    const svg = brandIconSvg('#0C1E31', '#FFFFFF')
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg.endsWith('</svg>')).toBe(true)
    expect(svg).toContain('fill="#0C1E31"')
    expect(svg).toContain('fill="#FFFFFF"')
    expect(svg).toContain(BRAND.mark.path)
  })
})
