// The Test tab: the plumbing the person drew, running live. The run itself is in run.ts; this file
// connects it to the drawing, the findings strip and the transport bar.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { CONFIG } from '../../shared/config'
import { partLabel } from '../../shared/parts'
import { navigate, parseRoute, projectPath, usePath } from '../core'
import { Diagram, type DiagramHandle } from '../diagram/Diagram'
import type { TestTabProps } from '../project/tabs'
import { useLayout } from '../layout/useLayout'
import { FindingsPanel, FindingsSheet } from './Findings'
import * as R from './run'
import { Transport } from './Transport'
import { buildView } from './view'
import type { Finding } from '../../shared/sim/types'
import './test.css'

/** How many copies of the tab are mounted for each run. A run is paused when the last one goes. */
const mounted = new WeakMap<R.Run, number>()

function EmptyDrawing() {
  const route = parseRoute(usePath())
  return (
    <div className="test-empty" data-control-id="test.empty">
      <h2>Nothing to test yet</h2>
      <p className="muted">The drawing is empty. Add a mains, a tap and some pipe in Setup, then come back.</p>
      {route.name === 'project' && (
        <button type="button" className="primary" data-control-id="test.empty.setup" onClick={() => navigate(projectPath(route.projectId, 'setup'))}>
          Go to Setup
        </button>
      )}
    </div>
  )
}

export function TestTab({ doc }: TestTabProps) {
  const run = R.runFor(doc)
  const [, redraw] = useReducer((n: number) => n + 1, 0)
  const [focus, setFocus] = useState<Finding | null>(null)
  const [pinned, setPinned] = useState<Finding | null>(null)
  const [menu, setMenu] = useState<{ partId: string; x: number; y: number } | null>(null)
  const layout = useLayout()
  const stage = useRef<HTMLDivElement>(null)
  const diagram = useRef<DiagramHandle>(null)

  // The run moves on every frame; the screen is redrawn a little less often.
  useEffect(() => {
    mounted.set(run, (mounted.get(run) ?? 0) + 1)
    let raf = 0
    let last = performance.now()
    let lastDraw = 0
    let drawn = -1
    const frame = (now: number) => {
      R.tick(run, now - last)
      last = now
      if (run.version !== drawn && now - lastDraw >= CONFIG.sim.redrawEveryMs) {
        drawn = run.version
        lastDraw = now
        redraw()
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      mounted.set(run, (mounted.get(run) ?? 1) - 1)
      // React may unmount and mount again at once (in development). Only a real leave pauses.
      queueMicrotask(() => {
        if ((mounted.get(run) ?? 0) === 0) R.pause(run)
      })
    }
  }, [run])

  // Space plays and pauses, unless a field has the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return
      const t = e.target as HTMLElement | null
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(t.tagName))) return
      e.preventDefault()
      if (R.isLooking(run)) return
      R.togglePlay(run)
      redraw()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [run])

  const state = R.shownState(run)
  const solution = R.shownSolution(run)
  const looking = R.isLooking(run)
  const shownFocus = focus ?? pinned
  const view = useMemo(
    () => buildView(doc, solution, state, looking, shownFocus),
    // The solution object changes with every new state.
    [doc, solution, state, looking, shownFocus],
  )

  const act = (fn: () => void) => {
    fn()
    redraw()
  }

  if (doc.parts.length === 0) return <EmptyDrawing />

  const menuPart = menu ? doc.parts.find((p) => p.id === menu.partId) : null

  const help = (
    <>
      <p data-control-id="test.hint">
        Click the mains, pumps, valves and taps to switch them. A pump with a controller switches between auto and off; if it has stopped for lack of water, a click presses Reset. Click a toilet to flush it. Click a tank to set its level.
        {layout.compact ? ' On a touch screen: tap instead of click, drag with one finger to move the drawing, and pinch with two to zoom.' : ''}
      </p>
      <p data-control-id="test.notmodelled">Not modelled: air in pipes and priming, pipes draining down, water hammer, hot water. A pipe either has water or it has not.</p>
    </>
  )
  const findingsProps = {
    findings: solution.findings,
    pinned,
    onFocus: setFocus,
    onPin: (f: Finding) => setPinned((p) => (p && p.code === f.code && p.text === f.text ? null : f)),
  }

  return (
    <div className={'test' + (layout.compact ? ' is-compact' : '')} data-control-id="test">
      <div className="test-main">
        <div className="test-stage" ref={stage}>
          <Diagram
            ref={diagram}
            doc={doc}
            controlId="diagram"
            pipeStates={view.pipeStates}
            partStates={view.partStates}
            readouts={view.readouts}
            highlight={view.highlight}
            clickableParts={view.clickable}
            onPartClick={(id, e) => {
              const part = doc.parts.find((p) => p.id === id)
              if (!part || looking) return
              if (part.type === 'tank') {
                const box = stage.current?.getBoundingClientRect()
                setMenu({ partId: id, x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0) })
              } else if (part.type === 'toilet') {
                setMenu(null)
                act(() => R.flush(run, id))
              } else {
                setMenu(null)
                act(() => R.flip(run, id))
              }
            }}
            showLengths={false}
            showPorts={false}
          />
          {looking && (
            <div className="test-looking" data-control-id="test.looking" role="status">
              Looking at {R.clockText(state.tS)}, in the past. Switches are locked.
            </div>
          )}
          {menu && menuPart && (
            <>
              <div className="test-menu-backdrop" onPointerDown={() => setMenu(null)} />
              <div
                className={'test-menu' + (layout.compact ? ' is-sheet' : '')}
                style={layout.compact ? undefined : { left: menu.x, top: menu.y }}
                role="menu"
                data-control-id={`test.tank.${menu.partId}.menu`}
                onKeyDown={(e) => e.key === 'Escape' && setMenu(null)}
              >
                <div className="test-menu-title">{partLabel(menuPart)}</div>
                {(['empty', 'half', 'full'] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    className="small"
                    data-control-id={`test.tank.${menu.partId}.${level}`}
                    onClick={() => {
                      act(() => R.setTank(run, menu.partId, level))
                      setMenu(null)
                    }}
                  >
                    Set to {level}
                  </button>
                ))}
                {layout.compact && (
                  <button type="button" className="small" data-control-id={`test.tank.${menu.partId}.cancel`} onClick={() => setMenu(null)}>
                    Cancel
                  </button>
                )}
              </div>
            </>
          )}
          {/* The same readouts as plain text, for a screen reader and for the browser test. */}
          <ul className="test-readings" data-control-id="test.readings">
            {Object.entries(view.readouts).map(([id, r]) => (
              <li key={id} data-control-id={`test.reading.${id}`}>
                {partLabel(doc.parts.find((p) => p.id === id)!)}: {r.lines.join(', ')}
              </li>
            ))}
          </ul>
          {layout.compact && <FindingsSheet {...findingsProps} landscape={layout.landscape} />}
        </div>
        {!layout.compact && <FindingsPanel {...findingsProps} defaultOpen={layout.widthClass === 'large'} />}
      </div>
      <Transport run={run} state={state} onChange={() => redraw()} compact={layout.compact} help={help} />
    </div>
  )
}
