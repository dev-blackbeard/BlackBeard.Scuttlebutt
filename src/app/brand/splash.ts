// Whether the splash shows, and for how long. Kept apart from the component so it can be tested
// without a browser.
import { CONFIG } from '../../shared/config'

export interface SplashFacts {
  /** This tab has already shown the splash. */
  seen: boolean
  /** The address asks for the splash (`?splash`). */
  replay: boolean
  /** A test is driving the browser. It should not have to wait for, or click through, a splash. */
  automated: boolean
  /** The device asks for less motion. */
  reducedMotion: boolean
}

export interface SplashPlan {
  show: boolean
  /** False when the picture is shown still. */
  animate: boolean
  /** From the picture starting to the fade starting. */
  showMs: number
  fadeMs: number
}

export function planSplash(facts: SplashFacts): SplashPlan {
  const { runMs, holdMs, fadeMs, stillMs } = CONFIG.splash
  const show = facts.replay || (!facts.seen && !facts.automated)
  const animate = !facts.reducedMotion
  return { show, animate, showMs: animate ? runMs + holdMs : stillMs, fadeMs }
}

/** The facts, read from the browser. Storage can be switched off; then the splash simply shows each time. */
export function readSplashFacts(): SplashFacts {
  let seen = false
  try {
    seen = window.sessionStorage.getItem(CONFIG.splash.seenKey) !== null
  } catch {
    // No storage: carry on as if unseen.
  }
  return {
    seen,
    replay: new URLSearchParams(window.location.search).has(CONFIG.splash.replayParam),
    automated: navigator.webdriver === true,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  }
}

export function rememberSplashSeen(): void {
  try {
    window.sessionStorage.setItem(CONFIG.splash.seenKey, '1')
  } catch {
    // No storage: nothing to remember.
  }
}
