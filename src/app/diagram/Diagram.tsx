// The drawing: one SVG component that draws a ProjectDoc. The Setup tab and the Test tab both use it.
//
// THE VIEW. A side-on view: x runs right, y runs UP, in grid squares, and y = 0 is the ground line.
// Height on the screen is real height. Drag the background to pan, turn the wheel to zoom towards
// the pointer, press "Fit" to see the whole drawing.
//
// PROPS FOR BOTH TABS (all but `doc` are optional; with only `doc` it draws the plumbing at rest):
//
//   doc             The project to draw. Never changed here.
//
// What the Test tab feeds it, from the engine:
//   pipeStates      by pipe id: { state: 'flowing' | 'still' | 'dry', flowLMin?, dir? }.
//                   'flowing' is animated water, faster for more flow. `dir` is 1 when water goes
//                   from the pipe's first end (a) to its second (b), -1 for the other way.
//                   'still' is full but not moving; 'dry' has no supply. No entry: a plain pipe.
//   partStates      by part id: { on?, open?, levelPct?, passing? }. `on` for mains and pump, `open`
//                   for valves, taps, showers and garden taps, `levelPct` (0 to 100) for a tank,
//                   `passing` for a check valve (true: letting water by, false: holding it back).
//   readouts        by part id: { lines: string[], tone?, side? }. Text beside the part, such as
//                   "12 L/min" and "340 kPa". `tone: 'warning'` uses the warning colour.
//   highlight       { parts?: {id: kind}, pipes?: {id: kind} }, kind 'selected' | 'warning' | 'focus':
//                   an outline round a part, a halo under a pipe. Use 'warning' to call out backflow.
//   onPartClick     (id, event): a click on a part. Parts that can be clicked get a pointer cursor.
//   clickableParts  ids of the parts that can be clicked. Left out: all of them, if onPartClick is set.
//   onPipeClick     (id, event): a click on a pipe.
//
// What the Setup tab adds:
//   showLengths     write each pipe's length in metres on it.
//   showPorts       draw connection points, and let them be picked.
//   markLooseEnds   ring the connection points that have no pipe (with showPorts).
//   pointer         { onDown, onMove, onUp, onClick }: see DiagramPointer. Positions are given in
//                   grid squares with y up. Return true from onDown to take the gesture (a drag);
//                   otherwise a drag pans.
//   overlay         extra drawing in grid squares, y up, on top of everything (a rubber line, a ghost).
//
// The ref gives { fit(), screenToWorld(clientX, clientY), zoomBy(factor) }.
//
// Every part, connection point and pipe has a data-control-id: diagram.part.<id>,
// diagram.port.<partId>.<portId>, diagram.pipe.<id>. The buttons are diagram.fit, diagram.zoomIn
// and diagram.zoomOut.
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react'
import { CONFIG } from '../../shared/config'
import type { GridPoint, Part, PortRef, ProjectDoc } from '../../shared/model'
import { boundsOf, houseSquares, looseEnds, partLabel, pipeLengthM, pipePath, portKey, portsOf } from '../../shared/parts'
import { useLayout } from '../layout/useLayout'
import { PlacedSymbol, type PartVisual } from './symbols'
import './diagram.css'

export type { PartVisual } from './symbols'

export type PipeFlowState = 'flowing' | 'still' | 'dry'
export interface PipeVisual {
  state: PipeFlowState
  /** How much is flowing, in L/min. Sets the speed of the animation. */
  flowLMin?: number
  /** 1: water goes from the pipe's first end to its second. -1: the other way. */
  dir?: 1 | -1
}
export type HighlightKind = 'selected' | 'warning' | 'focus'
export interface Readout {
  lines: string[]
  tone?: 'normal' | 'warning'
  /** Where it sits against the part. Default: to the right. */
  side?: 'right' | 'above' | 'below'
}

export type Hit = { kind: 'background' } | { kind: 'part'; id: string } | { kind: 'port'; ref: PortRef } | { kind: 'pipe'; id: string }

export interface DiagramPointer {
  /** A press. Return true to take the gesture: you then get onMove while it lasts and onUp at the end. */
  onDown?: (hit: Hit, at: GridPoint, e: ReactPointerEvent) => boolean | void
  /** Every pointer move over the drawing, taken or not. */
  onMove?: (at: GridPoint, e: ReactPointerEvent) => void
  /** The end of a gesture you took. `moved` is true if it went further than a click. */
  onUp?: (hit: Hit, at: GridPoint, e: ReactPointerEvent, moved: boolean) => void
  /** A press and release in place that nobody took, and that did not pan. */
  onClick?: (hit: Hit, at: GridPoint, e: ReactPointerEvent) => void
}

export interface DiagramHandle {
  fit: () => void
  screenToWorld: (clientX: number, clientY: number) => GridPoint | null
  zoomBy: (factor: number) => void
}

export interface DiagramProps {
  doc: ProjectDoc
  pipeStates?: Record<string, PipeVisual>
  partStates?: Record<string, PartVisual>
  readouts?: Record<string, Readout>
  highlight?: { parts?: Record<string, HighlightKind>; pipes?: Record<string, HighlightKind> }
  onPartClick?: (id: string, e: ReactPointerEvent) => void
  clickableParts?: readonly string[]
  onPipeClick?: (id: string, e: ReactPointerEvent) => void
  showLengths?: boolean
  showPorts?: boolean
  markLooseEnds?: boolean
  pointer?: DiagramPointer
  overlay?: ReactNode
  /** Shown over an empty drawing. */
  emptyHint?: ReactNode
  ref?: Ref<DiagramHandle>
  controlId?: string
}

interface View {
  /** Where the world origin sits on the screen, in pixels. */
  x: number
  y: number
  /** Zoom: 1 is `pxPerSquare` pixels to a square. */
  k: number
}

const D = CONFIG.drawing
const S = D.pxPerSquare

const clampZoom = (k: number) => Math.max(D.zoomMin, Math.min(D.zoomMax, k))

/** The smallest box round the whole drawing, in grid squares, or null if it is empty. */
export function drawingBox(doc: ProjectDoc): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let box: { minX: number; minY: number; maxX: number; maxY: number } | null = null
  const grow = (x0: number, y0: number, x1: number, y1: number) => {
    box = box ? { minX: Math.min(box.minX, x0), minY: Math.min(box.minY, y0), maxX: Math.max(box.maxX, x1), maxY: Math.max(box.maxY, y1) } : { minX: x0, minY: y0, maxX: x1, maxY: y1 }
  }
  for (const part of doc.parts) {
    const b = boundsOf(part, doc.gridM)
    grow(b.minX, b.minY, b.maxX, b.maxY)
  }
  for (const pipe of doc.pipes) for (const p of pipePath(doc, pipe) ?? []) grow(p.x, p.y, p.x, p.y)
  return box
}

/** The view that shows a box with a margin, as large as it can be but never bigger than `maxK`. */
export function viewToFit(box: { minX: number; minY: number; maxX: number; maxY: number } | null, width: number, height: number, maxK = 1.4): View {
  if (!box) return { x: width * 0.12, y: height * 0.8, k: 1 }
  const m = D.fitMarginSquares
  // On a narrow window the room is a share of the width, not more than the drawing itself can spare.
  const cap = (px: number) => Math.min(px, width * 0.12)
  const pad = { left: cap(D.fitPadPx.left), right: cap(D.fitPadPx.right), top: D.fitPadPx.top, bottom: D.fitPadPx.bottom }
  const w = box.maxX - box.minX + 2 * m
  const h = box.maxY - box.minY + 2 * m
  const availW = Math.max(40, width - pad.left - pad.right)
  const availH = Math.max(40, height - pad.top - pad.bottom)
  const k = clampZoom(Math.min(maxK, availW / (w * S), availH / (h * S)))
  const cx = (box.minX + box.maxX) / 2
  const cy = (box.minY + box.maxY) / 2
  return { x: pad.left + availW / 2 - cx * S * k, y: pad.top + availH / 2 + cy * S * k, k }
}

/**
 * The view a drawing opens on. A small drawing opens as "fit" does. A big one, on a screen where
 * fitting it all would make the text unreadable, opens at the comfortable scale: no larger than the
 * whole drawing's height fills the window, never smaller than the whole drawing. It starts at the
 * left end, with the ground in view, and the person pans along.
 */
export function viewToOpen(box: { minX: number; minY: number; maxX: number; maxY: number } | null, width: number, height: number): View {
  const whole = viewToFit(box, width, height)
  if (!box) return whole
  const m = D.fitMarginSquares
  const padTop = D.fitPadPx.top
  const padBottom = D.fitPadPx.bottom
  const heightK = clampZoom(Math.max(40, height - padTop - padBottom) / ((box.maxY - box.minY + 2 * m) * S))
  const k = Math.max(whole.k, Math.min(heightK, D.comfortablePxPerSquare / S))
  if (k <= whole.k * 1.001) return whole
  const padLeft = Math.min(D.fitPadPx.left, width * 0.12)
  const cy = (box.minY + box.maxY) / 2
  return { x: padLeft - (box.minX - 1) * S * k, y: padTop + Math.max(40, height - padTop - padBottom) / 2 + cy * S * k, k }
}

function hitOf(target: EventTarget | null): Hit {
  const el = target instanceof Element ? target.closest('[data-hit]') : null
  if (!el) return { kind: 'background' }
  const kind = el.getAttribute('data-hit')
  if (kind === 'part') return { kind: 'part', id: el.getAttribute('data-id') ?? '' }
  if (kind === 'pipe') return { kind: 'pipe', id: el.getAttribute('data-id') ?? '' }
  if (kind === 'port') return { kind: 'port', ref: { partId: el.getAttribute('data-part') ?? '', portId: el.getAttribute('data-port') ?? '' } }
  return { kind: 'background' }
}

/** Lines at every `every` squares across the visible box, as one path. */
function gridLines(v: { x0: number; x1: number; y0: number; y1: number }, every: number): string {
  let d = ''
  for (let x = Math.ceil(v.x0 / every) * every; x <= v.x1; x += every) d += `M${x},${v.y0} V${v.y1}`
  for (let y = Math.ceil(v.y0 / every) * every; y <= v.y1; y += every) d += `M${v.x0},${y} H${v.x1}`
  return d
}

const pathD = (points: GridPoint[]) => points.map((p, i) => `${i ? 'L' : 'M'}${p.x},${p.y}`).join(' ')

/** The point half way along a path, and whether the leg it is on is level. */
function midpoint(path: GridPoint[]): { at: GridPoint; level: boolean } {
  let total = 0
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
  let left = total / 2
  for (let i = 1; i < path.length; i++) {
    const len = Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
    if (left <= len || i === path.length - 1) {
      const t = len < 1e-9 ? 0 : left / len
      return { at: { x: path[i - 1].x + (path[i].x - path[i - 1].x) * t, y: path[i - 1].y + (path[i].y - path[i - 1].y) * t }, level: Math.abs(path[i].y - path[i - 1].y) <= Math.abs(path[i].x - path[i - 1].x) }
    }
    left -= len
  }
  return { at: path[0], level: true }
}

const formatLength = (m: number) => `${Number(m.toPrecision(3))} m`

/** Break a name into lines no longer than `max` letters, at spaces. */
export function wrapName(name: string, max = 16): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of name.split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + word).length > max) {
      lines.push(line)
      line = word
    } else line = line ? line + ' ' + word : word
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

/** A box in grid squares, y up. */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
const CHAR_PX = 6.6

/** Where a part's name is written, in grid squares with y up. The text hangs down from `y`. */
export interface NamePlace {
  x: number
  y: number
  /** 'middle': centred on x. 'start': begins at x. 'end': finishes at x. */
  anchor: 'middle' | 'start' | 'end'
  /** Size of the text on the screen, in pixels, for the backing behind it. */
  wPx: number
  hPx: number
  /** Kept although it has no room: it is drawn on a backing, over what is near it. */
  forced?: boolean
}
/** Where a part's readout is written, and on which side of the part. */
export interface ReadoutPlace {
  side: 'right' | 'above' | 'below'
  wPx: number
  hPx: number
  forced?: boolean
}

/** Does the straight piece of pipe from a to b touch the box? */
function segmentTouches(a: GridPoint, b: GridPoint, box: Box): boolean {
  let t0 = 0
  let t1 = 1
  const dx = b.x - a.x
  const dy = b.y - a.y
  for (const [p, q] of [
    [-dx, a.x - box.x0],
    [dx, box.x1 - a.x],
    [-dy, a.y - box.y0],
    [dy, box.y1 - a.y],
  ]) {
    if (p === 0) {
      if (q < 0) return false
    } else {
      const t = q / p
      if (p < 0) t0 = Math.max(t0, t)
      else t1 = Math.min(t1, t)
      if (t0 > t1) return false
    }
  }
  return true
}

type Bounds = { minX: number; minY: number; maxX: number; maxY: number }
/** The box a readout fills on a side of its part, in squares (y up). `w` and `h` are in squares. */
function readoutBox(side: ReadoutPlace['side'], b: Bounds, w: number, h: number): Box {
  const x0 = side === 'right' ? b.maxX + 0.25 : (b.minX + b.maxX) / 2 - w / 2
  const y1 = side === 'right' ? b.maxY : side === 'above' ? b.maxY + 0.2 + h : b.minY - 1.4
  return { x0, y0: y1 - h, x1: x0 + w, y1 }
}

/**
 * Which names, readouts and lengths have room to be written at this zoom, and where each goes.
 * Text keeps its size on the screen, so zoomed out there is not room for all of it. This is the
 * rule map programs use for place names: labels claim room in order of importance, and a label
 * that would sit on one already placed is left out until the drawing is zoomed in. Text is never
 * drawn over other text.
 *
 * The order of claim: readouts of the parts in `firstIds` (picked, pinned, or named by a warning)
 * and of any part with a warning; then the other readouts; then names (those of `firstIds`
 * first, then the biggest parts); then pipe lengths. A part in `firstIds` is always written, on a
 * backing, even where there is no room: it is the one the person is looking at.
 *
 * A name goes under its part. If that spot is taken (another part or text is there) or a pipe
 * runs through it, the name tries the right of the part, then the left, then above. It only sits
 * on a pipe when every spot beside the part is taken as well. A readout tries the side it asks
 * for, then the others. A house outline is a picture behind the rest: it never blocks a name, and
 * its own name is written inside it.
 */
export function planLabels(
  doc: ProjectDoc,
  k: number,
  readouts: Record<string, Readout> | undefined,
  firstIds: readonly string[],
  wantLengths: boolean,
): { names: Map<string, NamePlace>; readouts: Map<string, ReadoutPlace>; lengths: Set<string>; boxes: Box[] } {
  const sq = 1 / (S * k)
  const padPx = 2
  const placed: Box[] = []
  const solid = doc.parts.filter((p) => p.type !== 'house')
  const bounds = new Map(doc.parts.map((p) => [p.id, boundsOf(p, doc.gridM)]))
  const names = new Map<string, NamePlace>()
  const readoutPlaces = new Map<string, ReadoutPlace>()
  const lengths = new Set<string>()
  const lineH = D.labelFontPx + 2
  const textW = (chars: number) => chars * CHAR_PX + 2 * padPx
  // Pipes are in the way of a name: each leg, as a thin box round it.
  const legs: [GridPoint, GridPoint, number][] = []
  for (const pipe of doc.pipes) {
    const path = pipePath(doc, pipe)
    for (let i = 1; path && i < path.length; i++) legs.push([path[i - 1], path[i], D.pipeWidthSquares[pipe.size] / 2 + D.nameClearSquares])
  }
  const onPipe = (box: Box) => legs.some(([a, b, r]) => segmentTouches(a, b, { x0: box.x0 - r, y0: box.y0 - r, x1: box.x1 + r, y1: box.y1 + r }))
  const textFree = (box: Box) => !placed.some((o) => overlaps(box, o))
  const free = (box: Box, ownId?: string) =>
    textFree(box) && !solid.some((p) => p.id !== ownId && overlaps(box, { x0: bounds.get(p.id)!.minX, y0: bounds.get(p.id)!.minY, x1: bounds.get(p.id)!.maxX, y1: bounds.get(p.id)!.maxY }))

  // A house's name is always written, so it claims its room first.
  for (const part of doc.parts) {
    if (part.type !== 'house') continue
    const b = bounds.get(part.id)!
    const { heightSq } = houseSquares(part, doc.gridM)
    const w = textW((part.name.trim() || 'House').length * 1.1) * sq
    const h = (D.labelFontPx + 4) * sq
    const y1 = b.minY + heightSq - 0.4
    placed.push({ x0: b.minX + 0.5, y0: y1 - h, x1: b.minX + 0.5 + w, y1 })
  }

  // Readouts: the ones that matter most first.
  const first = new Set(firstIds)
  const wanted = Object.entries(readouts ?? {}).filter(([id]) => bounds.has(id))
  const rank = ([id, r]: [string, Readout]) => (first.has(id) ? 0 : r.tone === 'warning' ? 1 : 2)
  wanted.sort((x, y) => rank(x) - rank(y))
  for (const [id, r] of wanted) {
    const b = bounds.get(id)!
    const wPx = textW(Math.max(...r.lines.map((l) => l.length)))
    const hPx = r.lines.length * lineH + 2 * padPx
    const want = r.side ?? 'right'
    const sides: ReadoutPlace['side'][] = [want, ...(['right', 'above', 'below'] as const).filter((s) => s !== want)]
    const fits = sides.find((s) => textFree(readoutBox(s, b, wPx * sq, hPx * sq)))
    const forced = !fits && first.has(id)
    const side = fits ?? (forced ? want : undefined)
    if (!side) continue
    readoutPlaces.set(id, { side, wPx, hPx, forced })
    placed.push(readoutBox(side, b, wPx * sq, hPx * sq))
  }

  // Names: the ones asked for first, then the biggest parts.
  const area = (id: string) => (bounds.get(id)!.maxX - bounds.get(id)!.minX) * (bounds.get(id)!.maxY - bounds.get(id)!.minY)
  const order = solid
    .filter((p) => p.type !== 'junction' || p.name.trim())
    .sort((a, b) => Number(first.has(b.id)) - Number(first.has(a.id)) || area(b.id) - area(a.id))
  for (const part of order) {
    const b = bounds.get(part.id)!
    const lines = wrapName(partLabel(part))
    const wPx = textW(Math.max(...lines.map((l) => l.length)))
    const hPx = lines.length * (D.labelFontPx + 1) + 2 * padPx
    const w = wPx * sq
    const h = hPx * sq
    const cx = (b.minX + b.maxX) / 2
    const cy = (b.minY + b.maxY) / 2
    const gap = D.nameGapSquares
    // Below, right, left, above.
    const spots: { place: NamePlace; box: Box }[] = [
      { place: { x: cx, y: b.minY - 0.4, anchor: 'middle', wPx, hPx }, box: { x0: cx - w / 2, y0: b.minY - 0.4 - h - 0.1, x1: cx + w / 2, y1: b.minY - 0.4 } },
      { place: { x: b.maxX + gap, y: cy + h / 2, anchor: 'start', wPx, hPx }, box: { x0: b.maxX + gap, y0: cy - h / 2, x1: b.maxX + gap + w, y1: cy + h / 2 } },
      { place: { x: b.minX - gap, y: cy + h / 2, anchor: 'end', wPx, hPx }, box: { x0: b.minX - gap - w, y0: cy - h / 2, x1: b.minX - gap, y1: cy + h / 2 } },
      { place: { x: cx, y: b.maxY + 0.4 + h, anchor: 'middle', wPx, hPx }, box: { x0: cx - w / 2, y0: b.maxY + 0.4, x1: cx + w / 2, y1: b.maxY + 0.4 + h } },
    ]
    const forced = first.has(part.id)
    // Off the pipes if there is a spot for it; on a pipe only as a last resort.
    const spot = spots.find((s) => free(s.box, part.id) && !onPipe(s.box)) ?? spots.find((s) => free(s.box, part.id))
    if (spot) {
      names.set(part.id, spot.place)
      placed.push(spot.box)
    } else if (forced) {
      names.set(part.id, { ...spots[0].place, forced: true })
      placed.push(spots[0].box)
    }
  }
  if (wantLengths && k >= D.lengthsMinZoom) {
    for (const pipe of doc.pipes) {
      const path = pipePath(doc, pipe)
      if (!path) continue
      const { at, level } = midpoint(path)
      const w = (formatLength(pipeLengthM(doc, pipe)).length * CHAR_PX + 2 * padPx) * sq
      const h = (D.lengthFontPx + 2 + 2 * padPx) * sq
      const box = level ? { x0: at.x - w / 2, y0: at.y + 3 * sq, x1: at.x + w / 2, y1: at.y + 3 * sq + h } : { x0: at.x + 8 * sq, y0: at.y - 1 * sq, x1: at.x + 8 * sq + w, y1: at.y - 1 * sq + h }
      if (free(box)) {
        lengths.add(pipe.id)
        placed.push(box)
      }
    }
  }
  return { names, readouts: readoutPlaces, lengths, boxes: placed }
}

/** A plate behind forced text, so it can be read over the pipes it sits on. Drawn in label pixels, y down. */
function Backing({ anchor, wPx, hPx }: { anchor: 'middle' | 'start' | 'end'; wPx: number; hPx: number }) {
  const x = anchor === 'middle' ? -wPx / 2 : anchor === 'end' ? -wPx : 0
  return <rect className="dg-label-back" x={x} y={-1} width={wPx} height={hPx} rx={3} />
}

/** Text that stays the same size on the screen however far the drawing is zoomed. y runs down inside it. */
function Label({ at, k, children, dx = 0, dy = 0 }: { at: GridPoint; k: number; children: ReactNode; dx?: number; dy?: number }) {
  const s = 1 / (S * k)
  return <g transform={`translate(${at.x},${at.y}) scale(${s},${-s}) translate(${dx},${dy})`}>{children}</g>
}

export function Diagram({ doc, pipeStates, partStates, readouts, highlight, onPartClick, clickableParts, onPipeClick, showLengths, showPorts, markLooseEnds, pointer, overlay, emptyHint, ref, controlId = 'diagram' }: DiagramProps) {
  const box = useRef<HTMLDivElement>(null)
  const svg = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View>({ x: 40, y: 400, k: 1 })
  const viewRef = useRef(view)
  viewRef.current = view
  const fitted = useRef(false)
  const docRef = useRef(doc)
  docRef.current = doc
  const sizeRef = useRef(size)
  sizeRef.current = size
  const [panning, setPanning] = useState(false)
  // The part last tapped, and the part under the mouse. Their text is always written.
  const [tapped, setTapped] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const fit = useCallback(() => {
    const { w, h } = sizeRef.current
    if (w > 0 && h > 0) setView(viewToFit(drawingBox(docRef.current), w, h))
  }, [])

  // Open once, as soon as the size is known: on a phone at a readable scale, elsewhere fitted.
  const { compact } = useLayout()
  useLayoutEffect(() => {
    if (!fitted.current && size.w > 0 && size.h > 0) {
      fitted.current = true
      if (compact) setView(viewToOpen(drawingBox(docRef.current), size.w, size.h))
      else fit()
    }
  }, [size, fit, compact])

  const toWorld = useCallback((clientX: number, clientY: number): GridPoint | null => {
    const r = svg.current?.getBoundingClientRect()
    if (!r) return null
    const v = viewRef.current
    return { x: (clientX - r.left - v.x) / (S * v.k), y: (v.y - (clientY - r.top)) / (S * v.k) }
  }, [])

  const zoomAt = useCallback((factor: number, sx: number, sy: number) => {
    setView((v) => {
      const k = clampZoom(v.k * factor)
      const ratio = k / v.k
      return { k, x: sx - (sx - v.x) * ratio, y: sy - (sy - v.y) * ratio }
    })
  }, [])

  useImperativeHandle(ref, () => ({
    fit,
    screenToWorld: toWorld,
    zoomBy: (factor: number) => zoomAt(factor, sizeRef.current.w / 2, sizeRef.current.h / 2),
  }), [fit, toWorld, zoomAt])

  // The wheel must be a native listener: React's own cannot stop the page from scrolling.
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const lines = e.deltaMode === 1 ? 33 : 1
      zoomAt(Math.pow(D.zoomPerNotch, -(e.deltaY * lines) / 100), e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  // ---- pointer
  // One finger or the mouse pans (or is taken by the tab). Two fingers pinch: zoom about the point
  // between them. A press that moved, or that was ever part of a pinch, is never a tap.
  const gesture = useRef<{ kind: 'pan' | 'claimed'; hit: Hit; startX: number; startY: number; view: View; moved: boolean; touch: boolean } | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ dist: number; midX: number; midY: number; view: View } | null>(null)

  const localPoint = (e: { x: number; y: number }) => {
    const r = svg.current?.getBoundingClientRect()
    return { x: e.x - (r?.left ?? 0), y: e.y - (r?.top ?? 0) }
  }
  const startPinch = () => {
    const [a, b] = [...pointers.current.values()]
    const pa = localPoint(a)
    const pb = localPoint(b)
    pinch.current = { dist: Math.max(1, Math.hypot(pa.x - pb.x, pa.y - pb.y)), midX: (pa.x + pb.x) / 2, midY: (pa.y + pb.y) / 2, view: viewRef.current }
  }

  /** A tap with a finger: the clickable part nearest the finger, if any is within reach. A part
   *  drawn smaller than the touch target is given a target of that size round its middle; where
   *  two such areas overlap, the nearer part wins. */
  const touchPart = (e: { clientX: number; clientY: number }): string | null => {
    const at = toWorld(e.clientX, e.clientY)
    if (!at) return null
    const reach = CONFIG.layout.targetTouchPx / (S * viewRef.current.k)
    let best: { id: string; d: number; c: number } | null = null
    for (const part of docRef.current.parts) {
      if (!canClick(part.id)) continue
      const b = boundsOf(part, docRef.current.gridM)
      const padX = Math.max(0, (reach - (b.maxX - b.minX)) / 2)
      const padY = Math.max(0, (reach - (b.maxY - b.minY)) / 2)
      const dx = Math.max(b.minX - padX - at.x, 0, at.x - (b.maxX + padX))
      const dy = Math.max(b.minY - padY - at.y, 0, at.y - (b.maxY + padY))
      if (dx > 0 || dy > 0) continue
      const ox = Math.max(b.minX - at.x, 0, at.x - b.maxX)
      const oy = Math.max(b.minY - at.y, 0, at.y - b.maxY)
      const d = Math.hypot(ox, oy)
      const c = Math.hypot((b.minX + b.maxX) / 2 - at.x, (b.minY + b.maxY) / 2 - at.y)
      if (!best || d < best.d || (d === best.d && c < best.c)) best = { id: part.id, d, c }
    }
    return best?.id ?? null
  }

  const onPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return
    const touch = e.pointerType === 'touch'
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    e.currentTarget.setPointerCapture(e.pointerId)
    if (pointers.current.size === 2 && gesture.current?.kind !== 'claimed') {
      if (gesture.current) gesture.current.moved = true
      startPinch()
      setPanning(true)
      return
    }
    if (pointers.current.size > 1) return
    const at = toWorld(e.clientX, e.clientY)
    if (!at) return
    const hit = hitOf(e.target)
    const claimed = e.button === 0 && pointer?.onDown?.(hit, at, e) === true
    gesture.current = { kind: claimed ? 'claimed' : 'pan', hit, startX: e.clientX, startY: e.clientY, view: viewRef.current, moved: false, touch }
  }
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()]
      const pa = localPoint(a)
      const pb = localPoint(b)
      const p = pinch.current
      const k = clampZoom(p.view.k * (Math.hypot(pa.x - pb.x, pa.y - pb.y) / p.dist))
      const ratio = k / p.view.k
      const mx = (pa.x + pb.x) / 2
      const my = (pa.y + pb.y) / 2
      setView({ k, x: mx - (p.midX - p.view.x) * ratio, y: my - (p.midY - p.view.y) * ratio })
      return
    }
    const at = toWorld(e.clientX, e.clientY)
    if (at) pointer?.onMove?.(at, e)
    const g = gesture.current
    if (!g) {
      if (e.pointerType === 'mouse') {
        const h = hitOf(e.target)
        setHovered(h.kind === 'part' ? h.id : null)
      }
      return
    }
    const dx = e.clientX - g.startX
    const dy = e.clientY - g.startY
    if (!g.moved && Math.hypot(dx, dy) >= (g.touch ? D.touchSlopPx : D.dragStartPx)) g.moved = true
    if (g.kind === 'pan' && g.moved) {
      setPanning(true)
      setView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy })
    }
  }
  const onPointerUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    if (pinch.current) {
      // A finger lifted from a pinch: the other carries on as a pan, never as a tap.
      pinch.current = null
      const rest = [...pointers.current.values()][0]
      if (rest && gesture.current) gesture.current = { ...gesture.current, kind: 'pan', moved: true, startX: rest.x, startY: rest.y, view: viewRef.current }
      else {
        gesture.current = null
        setPanning(false)
      }
      return
    }
    const g = gesture.current
    gesture.current = null
    setPanning(false)
    if (!g) return
    const at = toWorld(e.clientX, e.clientY)
    if (!at) return
    if (g.kind === 'claimed') pointer?.onUp?.(g.hit, at, e, g.moved)
    else if (!g.moved) {
      // A finger is wider than a part: find the part it meant.
      const hit: Hit = g.touch && g.hit.kind !== 'port' ? (() => { const id = touchPart(e); return id ? { kind: 'part' as const, id } : g.hit })() : g.hit
      pointer?.onClick?.(hit, at, e)
      setTapped(hit.kind === 'part' ? hit.id : null)
      if (hit.kind === 'part') onPartClick?.(hit.id, e)
      if (hit.kind === 'pipe') onPipeClick?.(hit.id, e)
    }
  }
  const onPointerCancel = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
    pinch.current = null
    gesture.current = null
    setPanning(false)
  }

  // ---- what to draw
  const loose = useMemo(() => new Set(markLooseEnds ? looseEnds(doc).map(portKey) : []), [doc, markLooseEnds])
  const leftWorld = -view.x / (S * view.k)
  const gridPx = S * view.k
  const visible = {
    x0: Math.floor((0 - view.x) / gridPx) - 1,
    x1: Math.ceil((size.w - view.x) / gridPx) + 1,
    y0: Math.floor((view.y - size.h) / gridPx) - 1,
    y1: Math.ceil(view.y / gridPx) + 1,
  }
  // The parts whose text is always written: picked or named by a warning, tapped, or under the mouse.
  const firstIds = useMemo(() => [...Object.keys(highlight?.parts ?? {}), ...(tapped ? [tapped] : []), ...(hovered ? [hovered] : [])], [highlight, tapped, hovered])
  // Text is re-planned when the zoom settles. While fingers are down it follows at most every
  // `replanMs`, so a pinch stays smooth.
  const [planK, setPlanK] = useState(view.k)
  useEffect(() => {
    if (planK === view.k) return
    if (pointers.current.size === 0) {
      setPlanK(view.k)
      return
    }
    const t = window.setTimeout(() => setPlanK(viewRef.current.k), D.replanMs)
    return () => window.clearTimeout(t)
  }, [view.k, planK])
  const plan = useMemo(() => planLabels(doc, planK, readouts, firstIds, !!showLengths), [doc, planK, readouts, firstIds, showLengths])
  // The word "Ground" is the least important text: it gives way to any other text at the left edge.
  const groundShown = (() => {
    const sq = 1 / gridPx
    const box = { x0: leftWorld + 0.4 - 2 * sq, y0: -(D.lengthFontPx + 8) * sq, x1: leftWorld + 0.4 + (6 * CHAR_PX + 2) * sq, y1: 0 }
    return !plan.boxes.some((o) => overlaps(box, o))
  })()
  const canClick = (id: string) => !!onPartClick && (!clickableParts || clickableParts.includes(id))

  const partNode = (part: Part) => {
    const b = boundsOf(part, doc.gridM)
    const visual = partStates?.[part.id]
    const hl = highlight?.parts?.[part.id]
    // A house outline is a picture: it can be picked in Setup (where there is a pointer), never in the Test tab.
    const pickable = part.type !== 'house' || !!pointer
    return (
      <g key={part.id} className={`dg-part dg-part-${part.type}`} data-part-state={visual ? JSON.stringify(visual) : undefined}>
        {hl && <rect x={b.minX - 0.3} y={b.minY - 0.3} width={b.maxX - b.minX + 0.6} height={b.maxY - b.minY + 0.6} rx={0.3} className={`dg-hl dg-hl-${hl}`} />}
        <PlacedSymbol part={part} gridM={doc.gridM} visual={visual} />
        {pickable && (
          <rect
            x={b.minX} y={b.minY} width={b.maxX - b.minX} height={b.maxY - b.minY}
            className={'dg-pick dg-pick-part' + (canClick(part.id) ? ' dg-clickable' : '')}
            data-hit="part" data-id={part.id} data-control-id={`diagram.part.${part.id}`}
          />
        )}
      </g>
    )
  }

  // Names and readouts sit above the pipes, so a pipe never hides them.
  const textNode = (part: Part) => {
    const b = boundsOf(part, doc.gridM)
    const readout = readouts?.[part.id]
    if (part.type === 'house') {
      // Written inside the walls, at the top left, always.
      const { heightSq } = houseSquares(part, doc.gridM)
      return (
        <g key={part.id} className="dg-text">
          <Label at={{ x: b.minX + 0.5, y: b.minY + heightSq - 0.4 }} k={view.k}>
            <text className="dg-name dg-house-name" fontSize={D.labelFontPx + 2} y={D.labelFontPx + 2} data-control-id={`diagram.name.${part.id}`}>
              {part.name.trim() || 'House'}
            </text>
          </Label>
        </g>
      )
    }
    const lines = wrapName(partLabel(part))
    const place = plan.names.get(part.id)
    const readoutPlace = plan.readouts.get(part.id)
    return (
      <g key={part.id} className="dg-text">
        {place && (
          <Label at={place} k={view.k}>
            {place.forced && <Backing anchor={place.anchor} wPx={place.wPx} hPx={place.hPx} />}
            <text className="dg-name" textAnchor={place.anchor} fontSize={D.labelFontPx}>
              {lines.map((line, i) => (
                <tspan key={i} x={0} y={D.labelFontPx + i * (D.labelFontPx + 1)}>
                  {line}
                </tspan>
              ))}
            </text>
          </Label>
        )}
        {readout && readoutPlace && <ReadoutText readout={readout} place={readoutPlace} b={b} k={view.k} />}
      </g>
    )
  }

  // Connection points sit on top of everything, so a pipe's wide pick area never covers them.
  const portNodes = (part: Part) =>
    portsOf(part, doc.gridM).map((port) => {
      const isLoose = loose.has(portKey({ partId: part.id, portId: port.id }))
      return (
        <g key={`${part.id}.${port.id}`}>
          {part.type !== 'junction' && <circle cx={port.x} cy={port.y} r={D.portRadiusSquares} className={'dg-port' + (isLoose ? ' dg-port-loose' : '')} />}
          {isLoose && <circle cx={port.x} cy={port.y} r={D.portRadiusSquares * 2.1} className="dg-loose-ring" />}
          <circle cx={port.x} cy={port.y} r={D.portPickSquares} className="dg-pick dg-pick-port" data-hit="port" data-part={part.id} data-port={port.id} data-control-id={`diagram.port.${part.id}.${port.id}`} />
        </g>
      )
    })

  const pipeNode = (pipe: ProjectDoc['pipes'][number]) => {
    const path = pipePath(doc, pipe)
    if (!path) return null
    const width = D.pipeWidthSquares[pipe.size]
    const visual = pipeStates?.[pipe.id]
    const hl = highlight?.pipes?.[pipe.id]
    const d = pathD(path)
    const mid = midpoint(path)
    const speed = visual?.state === 'flowing' ? D.flow.slowSquaresPerS + (D.flow.fastSquaresPerS - D.flow.slowSquaresPerS) * Math.min(1, Math.abs(visual.flowLMin ?? 0) / D.flow.fullFlowLMin) : 0
    return (
      <g key={pipe.id} className={`dg-pipe-group dg-pipe-${visual?.state ?? 'plain'}`} data-pipe-size={pipe.size}>
        {hl && <path d={d} className={`dg-hl-pipe dg-hl-${hl}`} strokeWidth={width + 0.34} />}
        <path d={d} className={`dg-pipe dg-pipe-${pipe.size}`} strokeWidth={width} />
        {visual?.state === 'flowing' && (
          <path d={d} className={'dg-flow' + (visual.dir === -1 ? ' dg-flow-back' : '')} strokeWidth={width * 0.5} style={{ animationDuration: `${1 / speed}s` }} />
        )}
        <path d={d} className={'dg-pick dg-pick-pipe' + (onPipeClick ? ' dg-clickable' : '')} data-hit="pipe" data-id={pipe.id} data-control-id={`diagram.pipe.${pipe.id}`} strokeWidth={D.pipePickPx * 2} vectorEffect="non-scaling-stroke" />
        {showLengths && plan.lengths.has(pipe.id) && (
          <Label at={mid.at} k={view.k} dx={mid.level ? 0 : 8} dy={mid.level ? -7 : 4}>
            <text className={'dg-length' + (pipe.lengthM !== null ? ' dg-length-typed' : '')} textAnchor={mid.level ? 'middle' : 'start'} fontSize={D.lengthFontPx} data-control-id={`diagram.length.${pipe.id}`}>
              {formatLength(pipeLengthM(doc, pipe))}
            </text>
          </Label>
        )}
      </g>
    )
  }

  return (
    <div className="dg" ref={box} data-control-id={controlId}>
      <svg
        ref={svg}
        className={'dg-svg' + (panning ? ' dg-panning' : '')}
        width={size.w} height={size.h}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
        onPointerLeave={() => setHovered(null)}
      >
        <g transform={`translate(${view.x},${view.y}) scale(${view.k * S},${-view.k * S})`}>
          <rect x={visible.x0} y={visible.y0} width={visible.x1 - visible.x0} height={Math.max(0, 0 - visible.y0)} className="dg-ground" />
          {gridPx >= 7 && <path d={gridLines(visible, 1)} className="dg-grid-minor" />}
          <path d={gridLines(visible, 4)} className="dg-grid-major" />
          <path d={`M${visible.x0},0 H${visible.x1}`} className="dg-ground-line" vectorEffect="non-scaling-stroke" />
          {groundShown && (
            <Label at={{ x: leftWorld + 0.4, y: 0 }} k={view.k}>
              <text className="dg-ground-label" fontSize={D.lengthFontPx} y={D.lengthFontPx + 3}>
                Ground
              </text>
            </Label>
          )}
          <rect x={visible.x0} y={visible.y0} width={visible.x1 - visible.x0} height={visible.y1 - visible.y0} className="dg-background" data-control-id={`${controlId}.background`} />
          {/* houses are pictures behind everything else */}
          {doc.parts.filter((p) => p.type === 'house').map(partNode)}
          {doc.parts.filter((p) => p.type !== 'house').map(partNode)}
          {doc.pipes.map(pipeNode)}
          {doc.parts.map(textNode)}
          {showPorts && doc.parts.flatMap(portNodes)}
          {overlay}
        </g>
      </svg>
      {doc.parts.length === 0 && emptyHint && <div className="dg-empty">{emptyHint}</div>}
      <div className="dg-tools">
        <button type="button" className="icon" aria-label="Zoom out" title="Zoom out" data-control-id="diagram.zoomOut" onClick={() => zoomAt(1 / 1.3, size.w / 2, size.h / 2)}>
          −
        </button>
        <button type="button" className="icon" aria-label="Zoom in" title="Zoom in" data-control-id="diagram.zoomIn" onClick={() => zoomAt(1.3, size.w / 2, size.h / 2)}>
          +
        </button>
        <button type="button" className="small" title="Fit the whole drawing in the window" data-control-id="diagram.fit" onClick={fit}>
          Fit
        </button>
      </div>
    </div>
  )
}

function ReadoutText({ readout, place, b, k }: { readout: Readout; place: ReadoutPlace; b: { minX: number; minY: number; maxX: number; maxY: number }; k: number }) {
  const side = place.side
  const at = side === 'right' ? { x: b.maxX + 0.25, y: b.maxY } : side === 'above' ? { x: (b.minX + b.maxX) / 2, y: b.maxY + 0.2 } : { x: (b.minX + b.maxX) / 2, y: b.minY - 1.4 }
  const lineH = D.labelFontPx + 2
  const anchor = side === 'right' ? 'start' : 'middle'
  // Above: the first line is the top one, so start higher by the number of lines.
  const first = side === 'above' ? -(readout.lines.length * lineH) : 0
  return (
    <Label at={at} k={k}>
      {place.forced && (
        <g transform={`translate(0,${first})`}>
          <Backing anchor={anchor} wPx={place.wPx} hPx={place.hPx} />
        </g>
      )}
      <text className={'dg-readout' + (readout.tone === 'warning' ? ' dg-readout-warning' : '')} textAnchor={anchor} fontSize={D.labelFontPx} data-control-id="diagram.readout">
        {readout.lines.map((line, i) => (
          <tspan key={i} x={0} y={first + (i + 1) * lineH}>
            {line}
          </tspan>
        ))}
      </text>
    </Label>
  )
}
