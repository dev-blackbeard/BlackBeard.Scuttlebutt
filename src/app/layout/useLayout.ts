// Which layout the window gets. Width and height classes are Material Design 3's (see
// CONFIG.layout). The phone layout is a compact width, or a compact height on a touch screen (a
// phone on its side). A small desktop window keeps the full editor.
import { useMemo, useSyncExternalStore } from 'react'
import { CONFIG } from '../../shared/config'

export type WidthClass = 'compact' | 'medium' | 'expanded' | 'large'
export interface Layout {
  /** The phone layout. */
  compact: boolean
  landscape: boolean
  widthClass: WidthClass
}

const L = CONFIG.layout

export function layoutOf(width: number, height: number, coarse: boolean): Layout {
  const widthClass: WidthClass = width < L.compactWidthBelowPx ? 'compact' : width < L.expandedFromPx ? 'medium' : width < L.largeFromPx ? 'expanded' : 'large'
  return { compact: widthClass === 'compact' || (coarse && height < L.compactHeightBelowPx), landscape: width > height, widthClass }
}

const read = () => {
  const l = layoutOf(window.innerWidth, window.innerHeight, window.matchMedia('(pointer: coarse)').matches)
  return `${l.compact ? 'c' : 'w'}${l.landscape ? 'l' : 'p'}${l.widthClass}`
}
const subscribe = (cb: () => void) => {
  window.addEventListener('resize', cb)
  window.addEventListener('orientationchange', cb)
  return () => {
    window.removeEventListener('resize', cb)
    window.removeEventListener('orientationchange', cb)
  }
}

export function useLayout(): Layout {
  const key = useSyncExternalStore(subscribe, read)
  return useMemo(() => ({ compact: key[0] === 'c', landscape: key[1] === 'l', widthClass: key.slice(2) as WidthClass }), [key])
}
