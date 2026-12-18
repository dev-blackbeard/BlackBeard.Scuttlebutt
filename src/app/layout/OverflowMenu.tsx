// The phone's top-bar menu: a button that opens a short list. Escape or a press outside closes it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import './layout.css'

export function OverflowMenu({ children }: { children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        button.current?.focus()
      }
    }
    const onDown = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])
  return (
    <div className="menu" ref={box}>
      <button ref={button} type="button" className="icon menu-button" aria-haspopup="menu" aria-expanded={open} aria-label="Menu" data-control-id="header.menu" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
          <circle cx="12" cy="5" r="2" />
          <circle cx="12" cy="12" r="2" />
          <circle cx="12" cy="19" r="2" />
        </svg>
      </button>
      {open && (
        <div className="menu-list" role="menu" data-control-id="header.menu.list">
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
