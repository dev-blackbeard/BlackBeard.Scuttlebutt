// The findings strip: what the engine says is going on, in its own plain words. Warnings come
// first. Check valves holding back water are many and ordinary, so they sit under one line.
import type { Finding } from '../../shared/sim/types'
import { sortFindings } from './view'

interface Props {
  findings: readonly Finding[]
  pinned: Finding | null
  onFocus: (f: Finding | null) => void
  onPin: (f: Finding) => void
}

export function Findings({ findings, pinned, onFocus, onPin }: Props) {
  const { loud, holding } = sortFindings(findings)
  const row = (f: Finding, i: number) => (
    <li key={`${f.code}.${i}`}>
      <button
        type="button"
        className={'test-finding ' + (f.level === 'warning' ? 'test-finding-warning' : 'test-finding-note') + (pinned && pinned.text === f.text ? ' pinned' : '')}
        data-control-id={`test.finding.${f.code}`}
        onMouseEnter={() => onFocus(f)}
        onMouseLeave={() => onFocus(null)}
        onFocus={() => onFocus(f)}
        onBlur={() => onFocus(null)}
        onClick={() => onPin(f)}
      >
        {f.level === 'warning' && <span className="test-finding-mark" aria-hidden="true">!</span>}
        {f.text}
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
