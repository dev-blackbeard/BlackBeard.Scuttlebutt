// A panel in a fixed slot at the right of a tab: open it is a fixed width that scrolls inside
// itself; collapsed it is a narrow rail with its badges. Opening or closing is the person's own
// act and may resize the drawing; what is inside changing never does. Escape inside it collapses it.
import { useRef, type ReactNode } from 'react'
import { usePersistedFlag } from './usePersisted'
import './layout.css'

export interface SidePanelProps {
  /** Names the stored state and the data-control-ids. */
  id: string
  title: string
  /** Open when nothing is stored yet. */
  defaultOpen: boolean
  /** Shown on the rail and beside the title: counts. */
  badges?: ReactNode
  /** A line for screen readers on the rail, said when it changes. */
  railStatus?: string
  /** Extra header controls (a help button). */
  tools?: ReactNode
  children: ReactNode
}

export function SidePanel({ id, title, defaultOpen, badges, railStatus, tools, children }: SidePanelProps) {
  const [open, setOpen] = usePersistedFlag(id, defaultOpen)
  const toggle = useRef<HTMLButtonElement>(null)
  const name = open ? `Hide ${title.toLowerCase()}` : `Show ${title.toLowerCase()}`
  const icon = (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M14.5 4.5v15" />
      {open ? <path d="M17 12h2M17 12l1-1M17 12l1 1" /> : <path d="M19 12h-2M19 12l-1-1M19 12l-1 1" />}
    </svg>
  )
  return (
    <aside
      className={'side-panel' + (open ? ' is-open' : ' is-rail')}
      aria-label={title}
      data-control-id={`${id}.panel`}
      data-open={open}
      onKeyDown={(e) => {
        const t = e.target as HTMLElement
        if (e.key === 'Escape' && open && !['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) {
          e.stopPropagation()
          setOpen(false)
          toggle.current?.focus()
        }
      }}
    >
      <div className="side-panel-head">
        {open && <h2 className="side-panel-title">{title}</h2>}
        {open && badges}
        <span className="spacer" />
        {open && tools}
        <button ref={toggle} type="button" className="icon side-panel-toggle" aria-expanded={open} aria-label={name} title={name} data-control-id={`${id}.toggle`} onClick={() => setOpen(!open)}>
          {icon}
        </button>
      </div>
      {!open && (
        <div className="side-panel-rail" data-control-id={`${id}.rail`}>
          {badges}
          <span className="sr-only" role="status" aria-live="polite">
            {railStatus}
          </span>
        </div>
      )}
      {open && <div className="side-panel-body">{children}</div>}
    </aside>
  )
}
