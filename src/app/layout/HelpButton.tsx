// A "?" button that opens a small note. Help that is read once is not permanent furniture: it sits
// behind this. The note floats (it never pushes anything) and Escape or a press outside closes it.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import './layout.css'

export function HelpButton({ controlId, title, placement, children }: { controlId: string; title: string; placement: 'above' | 'below'; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const noteId = useId()
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const onDown = (e: PointerEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])
  return (
    <span className="help" ref={box}>
      <button type="button" className={'icon help-button' + (open ? ' toggled' : '')} aria-expanded={open} aria-controls={open ? noteId : undefined} aria-label={title} title={title} data-control-id={controlId} onClick={() => setOpen(!open)}>
        ?
      </button>
      {open && (
        <div id={noteId} className={`help-note help-${placement}`} role="region" aria-label={title} data-control-id={`${controlId}.note`}>
          {children}
        </div>
      )}
    </span>
  )
}
