// The Setup tab: build the plumbing. Parts on the left, the drawing in the middle, the settings of
// whatever is selected on the right.
//
// The document belongs to the project screen. While a part is being dragged this tab keeps a local
// draft and draws that; `onChange` is called once, when the drag ends, so each finished action is
// one Undo step. All the editing itself is in edit.ts.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { CONFIG } from '../../shared/config'
import type { GridPoint, PartType, PipeSize, PortRef, ProjectDoc } from '../../shared/model'
import { PART_KINDS, portPosition, portsOf } from '../../shared/parts'
import { Diagram, type DiagramHandle, type DiagramPointer, type Hit } from '../diagram/Diagram'
import { DiagramDemo } from '../diagram/DiagramDemo'
import { HelpButton } from '../layout/HelpButton'
import { useLayout } from '../layout/useLayout'
import { PlacedSymbol } from '../diagram/symbols'
import type { SetupTabProps } from '../project/tabs'
import { EditError, deletePart, deletePipe, dropPart, joinPorts, joinToPipe, mirrorPart, movePart, portDirection, previewDrop, reverseCheckValve, routeBetween, turnPart } from './edit'
import { Inspector, type Selection } from './Inspector'
import { PartIcon, PartsPanel } from './PartsPanel'
import './setup.css'

interface Note {
  tone: 'info' | 'error'
  text: string
}
interface PanelDrag {
  type: PartType
  startX: number
  startY: number
}
interface Ghost {
  part: ReturnType<typeof previewDrop>['part']
  pipeId: string | null
  error: string | null
}

const SINGLE_POINT: readonly PartType[] = ['junction', 'stopper']

/** The connection point nearest a spot, if it is within reach. */
function nearestPort(doc: ProjectDoc, at: GridPoint, reach: number, not: PortRef): PortRef | null {
  let best: { ref: PortRef; d: number } | null = null
  for (const part of doc.parts) {
    for (const p of portsOf(part, doc.gridM)) {
      const d = Math.hypot(p.x - at.x, p.y - at.y)
      if (d <= reach && !(part.id === not.partId && p.id === not.portId) && (!best || d < best.d)) best = { ref: { partId: part.id, portId: p.id }, d }
    }
  }
  return best?.ref ?? null
}

export function SetupTab(props: SetupTabProps) {
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('diagramDemo')) return <DiagramDemo doc={props.doc} />
  return <SetupSwitch {...props} />
}

/** A phone views the drawing, with pan and zoom, and says that editing needs a wider screen. */
function SetupSwitch(props: SetupTabProps) {
  const layout = useLayout()
  return layout.compact ? <ReadOnly doc={props.doc} /> : <Editor {...props} />
}

function ReadOnly({ doc }: { doc: ProjectDoc }) {
  return (
    <div className="setup is-readonly" data-control-id="setup">
      <p className="setup-readonly-note" role="status" data-control-id="setup.readonly">
        Editing needs a wider screen. You can pan and zoom the drawing here.
      </p>
      <div className="setup-canvas">
        <Diagram doc={doc} showLengths partStates={tankLevels(doc)} />
      </div>
    </div>
  )
}

function Editor({ doc, onChange, undo, redo, canUndo, canRedo }: SetupTabProps) {
  const layout = useLayout()
  const [draft, setDraft] = useState<ProjectDoc | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [pipeSize, setPipeSize] = useState<PipeSize>('thick')
  const [joinFrom, setJoinFrom] = useState<PortRef | null>(null)
  const [pointerAt, setPointerAt] = useState<GridPoint | null>(null)
  const [note, setNote] = useState<Note | null>(null)
  const [panelDrag, setPanelDrag] = useState<PanelDrag | null>(null)
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const [flying, setFlying] = useState<{ x: number; y: number; over: boolean } | null>(null)

  const diagram = useRef<DiagramHandle>(null)
  const stage = useRef<HTMLDivElement>(null)
  const dragPart = useRef<{ id: string; start: GridPoint; orig: GridPoint; port?: PortRef } | null>(null)

  // The latest values, for handlers that outlive a render.
  const latest = useRef({ doc, draft, joinFrom, pipeSize })
  latest.current = { doc, draft, joinFrom, pipeSize }

  const shown = draft ?? doc

  // A new document (after Undo, say) ends any drag, and drops a selection that is no longer there.
  useEffect(() => setDraft(null), [doc])
  const sel: Selection | null = selection && (selection.kind === 'part' ? doc.parts.some((p) => p.id === selection.id) : doc.pipes.some((p) => p.id === selection.id)) ? selection : null
  const joining = joinFrom && portPosition(doc, joinFrom) ? joinFrom : null
  const selPart = sel?.kind === 'part' ? doc.parts.find((p) => p.id === sel.id) : undefined

  const commit = useCallback(
    (next: ProjectDoc) => {
      setDraft(null)
      setNote(null)
      onChange(next)
    },
    [onChange],
  )
  const attempt = useCallback((fn: () => void) => {
    try {
      fn()
    } catch (e) {
      if (e instanceof EditError) setNote({ tone: 'error', text: e.message })
      else throw e
    }
  }, [])

  // ---- actions on the selection
  const turn = () => selPart && attempt(() => commit(turnPart(doc, selPart.id)))
  const mirror = () => selPart && attempt(() => commit(mirrorPart(doc, selPart.id)))
  const reverse = () => selPart && attempt(() => commit(reverseCheckValve(doc, selPart.id)))
  const remove = () => {
    if (!sel) return
    attempt(() => commit(sel.kind === 'part' ? deletePart(doc, sel.id) : deletePipe(doc, sel.id)))
    setSelection(null)
  }

  const cancelJoin = () => {
    setJoinFrom(null)
    setPointerAt(null)
    setNote(null)
  }

  // ---- keys: R turns, F mirrors, Delete deletes, Escape lets go. Undo and redo keys are the project screen's.
  const keys = useRef({ turn, mirror, remove, cancelJoin })
  keys.current = { turn, mirror, remove, cancelJoin }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      const k = keys.current
      if (e.key === 'Escape') {
        if (latest.current.joinFrom) k.cancelJoin()
        else setSelection(null)
      } else if (e.key === 'r' || e.key === 'R') k.turn()
      else if (e.key === 'f' || e.key === 'F') k.mirror()
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        k.remove()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // ---- joining
  const portClick = (ref: PortRef) => {
    const { doc: d, joinFrom: from, pipeSize: size } = latest.current
    if (!from) {
      setJoinFrom(ref)
      const part = d.parts.find((p) => p.id === ref.partId)
      setSelection(part && SINGLE_POINT.includes(part.type) ? { kind: 'part', id: part.id } : null)
      setNote(null)
      return
    }
    if (from.partId === ref.partId && from.portId === ref.portId) return cancelJoin()
    attempt(() => {
      const out = joinPorts(d, from, ref, size)
      commit(out.doc)
      setSelection({ kind: 'pipe', id: out.pipeId })
      setJoinFrom(null)
      setPointerAt(null)
    })
  }
  const pipeClick = (id: string, at: GridPoint) => {
    const { doc: d, joinFrom: from, pipeSize: size } = latest.current
    if (!from) return setSelection({ kind: 'pipe', id })
    attempt(() => {
      const out = joinToPipe(d, from, id, at, size)
      commit(out.doc)
      setSelection({ kind: 'pipe', id: out.pipeId })
      setJoinFrom(null)
      setPointerAt(null)
    })
  }

  // ---- the drawing's pointer
  const pointer: DiagramPointer = {
    onDown(hit: Hit, at) {
      const d = latest.current.doc
      let id: string | null = null
      let port: PortRef | undefined
      if (hit.kind === 'part') id = hit.id
      else if (hit.kind === 'port' && SINGLE_POINT.includes(d.parts.find((p) => p.id === hit.ref.partId)?.type as PartType)) {
        id = hit.ref.partId
        port = hit.ref
      }
      const part = id ? d.parts.find((p) => p.id === id) : undefined
      if (!part) return false
      dragPart.current = { id: part.id, start: at, orig: { x: part.x, y: part.y }, port }
      if (!port) setSelection({ kind: 'part', id: part.id })
      return true
    },
    onMove(at) {
      const drag = dragPart.current
      if (drag) {
        const to = { x: drag.orig.x + Math.round(at.x - drag.start.x), y: drag.orig.y + Math.round(at.y - drag.start.y) }
        const base = latest.current.doc
        const next = movePart(base, drag.id, to)
        setDraft(next === base ? null : next)
      } else if (latest.current.joinFrom) setPointerAt(at)
    },
    onUp(_hit, _at, _e, moved) {
      const drag = dragPart.current
      dragPart.current = null
      const pending = latest.current.draft
      if (pending) return commit(pending)
      setDraft(null)
      if (!moved && drag?.port) portClick(drag.port)
    },
    onClick(hit, at) {
      if (hit.kind === 'port') portClick(hit.ref)
      else if (hit.kind === 'pipe') pipeClick(hit.id, at)
      else if (latest.current.joinFrom) cancelJoin()
      else setSelection(null)
    },
  }

  // ---- dragging a part in from the panel
  const startPanelDrag = (type: PartType, e: ReactPointerEvent) => {
    if (e.type === 'keydown' || !('clientX' in e)) return placeAtCentre(type)
    e.preventDefault()
    setPanelDrag({ type, startX: e.clientX, startY: e.clientY })
  }
  const overStage = (x: number, y: number) => {
    const r = stage.current?.getBoundingClientRect()
    return !!r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  }
  const dropAt = (type: PartType, raw: GridPoint) => {
    attempt(() => {
      const out = dropPart(latest.current.doc, type, raw)
      commit(out.doc)
      setSelection({ kind: 'part', id: out.id })
      setNote(out.inline ? { tone: 'info', text: `The ${PART_KINDS[type].label.toLowerCase()} is fitted into the pipe.` } : null)
    })
  }
  const placeAtCentre = (type: PartType) => {
    const r = stage.current?.getBoundingClientRect()
    const raw = r && diagram.current?.screenToWorld(r.left + r.width / 2, r.top + r.height / 2)
    if (raw) dropAt(type, raw)
  }

  useEffect(() => {
    if (!panelDrag) return
    const { type, startX, startY } = panelDrag
    let moved = false
    const onMove = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) < CONFIG.drawing.dragStartPx) return
      moved = true
      const over = overStage(e.clientX, e.clientY)
      setFlying({ x: e.clientX, y: e.clientY, over })
      const raw = over ? diagram.current?.screenToWorld(e.clientX, e.clientY) : null
      setGhost(raw ? previewDrop(latest.current.doc, type, raw) : null)
    }
    const end = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('keydown', onKey)
      setPanelDrag(null)
      setFlying(null)
      setGhost(null)
    }
    const onUp = (e: PointerEvent) => {
      end()
      if (!moved) return placeAtCentre(type)
      if (!overStage(e.clientX, e.clientY)) return
      const raw = diagram.current?.screenToWorld(e.clientX, e.clientY)
      if (raw) dropAt(type, raw)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && end()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('keydown', onKey)
    return end
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelDrag])

  // ---- what to draw on top of the plumbing
  const overlay: ReactNode[] = []
  if (joining) {
    const start = portPosition(shown, joining)
    if (start) {
      overlay.push(<circle key="from" cx={start.x} cy={start.y} r={0.5} className="setup-join-start" />)
      if (pointerAt) {
        const target = nearestPort(shown, pointerAt, 0.7, joining)
        const end = target ? portPosition(shown, target)! : { x: Math.round(pointerAt.x), y: Math.round(pointerAt.y) }
        const via = routeBetween(start, portDirection(shown, joining), end, target ? portDirection(shown, target) : null)
        const d = [start, ...via, end].map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ')
        overlay.push(<path key="rubber" d={d} className="setup-rubber" strokeWidth={CONFIG.drawing.pipeWidthSquares[pipeSize]} data-control-id="setup.rubber" />)
        if (target) overlay.push(<circle key="to" cx={end.x} cy={end.y} r={0.5} className="setup-join-target" />)
      }
    }
  }
  if (ghost) overlay.push(<PlacedSymbol key="ghost" part={ghost.part} gridM={shown.gridM} ghost />)

  const highlight = {
    parts: { ...(sel?.kind === 'part' ? { [sel.id]: 'selected' as const } : {}), ...(joining ? { [joining.partId]: 'focus' as const } : {}) },
    pipes: { ...(sel?.kind === 'pipe' ? { [sel.id]: 'selected' as const } : {}), ...(ghost?.pipeId ? { [ghost.pipeId]: 'focus' as const } : {}) },
  }

  // The tank's start level is drawn, so a person sees what they set.
  const status: Note | null = ghost?.error
    ? { tone: 'error', text: ghost.error }
    : ghost
      ? { tone: 'info', text: ghost.pipeId ? 'Let go to fit it into the pipe.' : 'Let go to put it here. A valve, check valve or stopper dropped on a pipe is fitted into it.' }
      : joining
        ? { tone: 'info', text: 'Now click another connection point, or a place along a pipe. Press Esc to cancel.' }
        : note

  return (
    <div className="setup" data-control-id="setup">
      <PartsPanel doc={doc} pipeSize={pipeSize} onPipeSize={setPipeSize} onStartDrag={startPanelDrag} />
      <div className="setup-stage">
        <div className="setup-toolbar" data-control-id="setup.toolbar">
          <button type="button" disabled={!canUndo} data-control-id="setup.undo" onClick={undo}>
            Undo
          </button>
          <button type="button" disabled={!canRedo} data-control-id="setup.redo" onClick={redo}>
            Redo
          </button>
          <span className="setup-sep" />
          <button type="button" disabled={!selPart || !PART_KINDS[selPart.type].turns} data-control-id="setup.turn" title="Turn a quarter (R)" onClick={turn}>
            Turn
          </button>
          <button type="button" disabled={!selPart || selPart.type === 'house'} data-control-id="setup.mirror" title="Mirror left to right (F)" onClick={mirror}>
            Mirror
          </button>
          {(selPart?.type === 'checkValve' || selPart?.type === 'reducingValve') && (
            <button type="button" data-control-id="setup.reverse" title="Make water pass the other way" onClick={reverse}>
              Reverse
            </button>
          )}
          <button type="button" className="danger" disabled={!sel} data-control-id="setup.delete" title="Delete (Delete key)" onClick={remove}>
            Delete
          </button>
          {joining && (
            <button type="button" data-control-id="setup.cancelJoin" onClick={cancelJoin}>
              Cancel pipe
            </button>
          )}
          <span className="spacer" />
          <HelpButton controlId="setup.help" title="Help with the drawing" placement="below">
            <p data-control-id="setup.hint">Drag a part from the left onto the drawing. Click a connection point, then another, to join them with pipe. Click a connection point, then a place along a pipe, to make a junction.</p>
            <p>A valve, check valve or stopper dropped on a pipe is fitted into it. Press R to turn a part, F to mirror it, Delete to remove it. Drag the background to move the drawing and use the wheel to zoom.</p>
          </HelpButton>
        </div>
        <div className="setup-canvas" ref={stage}>
          {/* What the drawing is saying right now floats over it, so it never moves the drawing. */}
          {status && (
            <div className={`setup-status setup-status-${status.tone}`} role="status" data-control-id="setup.status">
              {status.text}
            </div>
          )}
          <Diagram
            ref={diagram}
            doc={shown}
            showLengths
            showPorts
            markLooseEnds
            highlight={highlight}
            partStates={tankLevels(shown)}
            pointer={pointer}
            overlay={overlay}
            emptyHint={<span>Drag a part from the left onto the drawing to begin.</span>}
          />
        </div>
      </div>
      <Inspector doc={doc} selection={sel} onChange={commit} onPickLoose={(id) => setSelection({ kind: 'part', id })} defaultOpen={layout.widthClass === 'large'} />
      {flying && panelDrag && !flying.over && (
        <div className="setup-flying" style={{ left: flying.x, top: flying.y }}>
          <PartIcon type={panelDrag.type} />
        </div>
      )}
    </div>
  )
}

/** Tanks are drawn filled to the level they start at. */
function tankLevels(doc: ProjectDoc): Record<string, { levelPct: number }> {
  const out: Record<string, { levelPct: number }> = {}
  for (const p of doc.parts) if (p.type === 'tank') out[p.id] = { levelPct: p.props.startLevelPct }
  return out
}

