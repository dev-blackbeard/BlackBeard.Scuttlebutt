// Small pieces every screen shares.
import { useEffect, type ReactNode } from 'react'

export function Modal({ title, children, onClose, controlId, wide }: { title: string; children: ReactNode; onClose?: () => void; controlId?: string; wide?: boolean }) {
  useEffect(() => {
    if (!onClose) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={'modal' + (wide ? ' modal-wide' : '')} role="dialog" aria-modal="true" aria-label={title} data-control-id={controlId}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}
