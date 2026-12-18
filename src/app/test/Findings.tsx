// What the engine says is going on, in its own plain words. Warnings come first. Check valves
// holding back water are many and ordinary, so they sit under one line that opens.
//
// Three places show it, all fed by the same list: a panel at the right on wide screens
// (FindingsPanel), a bottom sheet on a phone held upright, a side sheet on a phone on its side
// (FindingsSheet). None of them ever changes the size of the drawing.
import { useId, useRef, useState } from 'react'
import { CONFIG } from '../../shared/config'
import type { Finding } from '../../shared/sim/types'
import { SidePanel } from '../layout/SidePanel'
import { sortFindings } from './view'

interface ListProps {
  findings: readonly Finding[]
  pinned: Finding | null
  onFocus: (f: Finding | null) => void
  onPin: (f: Finding) => void
}

export function summarise(findings: readonly Finding[]) {
  const { loud, holding } = sortFindings(findings)
  const warnings = loud.filter((f) => f.level === 'warning')
  const notes = loud.filter((f) => f.level !== 'warning')
  return { loud, holding, warnings, notes, top: loud[0] ?? null }
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`

function Badges({ warnings, notes }: { warnings: number; notes: number }) {
  return (
    <span className="badges">
      <span className="badge badge-warning" data-control-id="test.findings.badge.warnings" title={plural(warnings, 'warning')}>
        <span aria-hidden="true">!</span>
        {warnings}
      </span>
      <span className="badge" data-control-id="test.findings.badge.notes" title={plural(notes, 'note')}>
        {notes}
        <span className="sr-only"> notes</span>
      </span>
    </span>
  )
}

export function FindingsList({ findings, pinned, onFocus, onPin }: ListProps) {
  const { loud, holding } = summarise(findings)
  const row = (f: Finding, i: number) => (
    <li key={`${f.code}.${i}`}>
      <button
        type="button"
        className={'test-finding ' + (f.level === 'warning' ? 'test-finding-warning' : 'test-finding-note') + (pinned && pinned.text === f.text ? ' pinned' : '')}
        data-control-id={`test.finding.${f.code}`}
        aria-pressed={!!pinned && pinned.text === f.text}
        onMouseEnter={() => onFocus(f)}
        onMouseLeave={() => onFocus(null)}
        onFocus={() => onFocus(f)}
        onBlur={() => onFocus(null)}
        onClick={() => onPin(f)}
      >
        {f.level === 'warning' && (
          <span className="test-finding-mark" aria-hidden="true">
            !
          </span>
        )}
        <span>{f.text}</span>
      </button>
    </li>
  )
  return (
    <div className="test-findings" data-control-id="test.findings" aria-live="polite">
      {loud.length === 0 && holding.length === 0 && <p className="muted test-findings-none">Nothing to report.</p>}
      <ul>{loud.map(row)}</ul>
      {holding.length > 0 && (
        <details className="test-holding" data-control-id="test.findings.holding">
          <summary>{holding.length === 1 ? '1 check valve is holding back water' : `${holding.length} check valves are holding back water`}</summary>
          <ul>{holding.map((f, i) => row(f, i))}</ul>
        </details>
      )}
    </div>
  )
}

/** Wide screens: the right-hand slot, open or a rail. */
export function FindingsPanel(props: ListProps & { defaultOpen: boolean }) {
  const { warnings, notes } = summarise(props.findings)
  return (
    <SidePanel
      id="test.findings"
      title="Findings"
      defaultOpen={props.defaultOpen}
      badges={<Badges warnings={warnings.length} notes={notes.length} />}
      railStatus={`${plural(warnings.length, 'warning')}, ${plural(notes.length, 'note')}`}
    >
      <FindingsList {...props} />
    </SidePanel>
  )
}

/** A phone: one line when shut; a tap or a drag opens it over the drawing. */
export function FindingsSheet({ landscape, ...props }: ListProps & { landscape: boolean }) {
  const [open, setOpen] = useState(false)
  const { warnings, notes, top } = summarise(props.findings)
  const id = useId()
  const drag = useRef<{ at: number } | null>(null)
  const swallow = useRef(false)
  const axis = landscape ? 'clientX' : 'clientY'
  // Up opens a bottom sheet, left opens a side sheet.
  const sign = -1
  const shown = props.pinned ?? top
  const line = shown ? shown.text : 'Nothing to report.'
  return (
    <div className={'test-sheet' + (open ? ' is-open' : '') + (landscape ? ' is-side' : '')} data-control-id="test.sheet" data-open={open}>
      <button
        type="button"
        className="test-sheet-handle"
        aria-expanded={open}
        aria-controls={id}
        data-control-id="test.sheet.toggle"
        onPointerDown={(e) => {
          // A drag is followed by no click, so the flag must not outlive it into the next press.
          swallow.current = false
          drag.current = { at: e[axis] }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={(e) => {
          const d = drag.current
          drag.current = null
          if (!d) return
          const delta = (e[axis] - d.at) * sign
          if (Math.abs(delta) >= CONFIG.layout.sheetDragPx) {
            swallow.current = true
            setOpen(delta > 0)
          }
        }}
        onPointerCancel={() => (drag.current = null)}
        onClick={() => {
          if (swallow.current) swallow.current = false
          else setOpen(!open)
        }}
        onKeyDown={(e) => e.key === 'Escape' && open && setOpen(false)}
      >
        <span className="test-sheet-grip" aria-hidden="true" />
        <Badges warnings={warnings.length} notes={notes.length} />
        <span className="test-sheet-line" aria-live="polite" data-control-id="test.sheet.line">
          {props.pinned && <span className="sr-only">Pinned: </span>}
          {line}
        </span>
        <svg className="test-sheet-chevron" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={landscape ? (open ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7') : open ? 'M5 9l7 7 7-7' : 'M5 15l7-7 7 7'} />
        </svg>
      </button>
      {open && (
        <div id={id} className="test-sheet-body" role="region" aria-label="Findings" onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
          <FindingsList
            {...props}
            // Tapping a finding highlights its parts and tucks the sheet away so they can be seen.
            onPin={(f) => {
              props.onPin(f)
              setOpen(false)
            }}
          />
        </div>
      )}
    </div>
  )
}
