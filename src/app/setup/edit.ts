// Editing the drawing, as plain functions on a ProjectDoc. Each one takes a document and returns a
// new one (never changing the old), or throws an EditError whose message is plain enough to show
// to a person. Nothing here knows about the screen, so every result can be checked with parseDoc.
import { CONFIG } from '../../shared/config'
import { newPart, type GridPoint, type Part, type PartType, type Pipe, type PipeSize, type PipeSizeSpec, type PortRef, type ProjectDoc, type PropsByType, type Rotation } from '../../shared/model'
import { propRange } from '../../shared/validate'
import { PART_KINDS, drawnLengthM, pipeLengthM, pipePath, portPosition, portsOf } from '../../shared/parts'

/** A refused edit. The message says why, in words that can be shown as they are. */
export class EditError extends Error {}

export type Rand = () => number

const EPS = 1e-6
const NAME_MAX = CONFIG.limits.nameMax

// ------------------------------------------------------------------------------------- ids

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789'

/** A short random id that no part or pipe in the document already has. */
export function newId(doc: ProjectDoc, rand: Rand = Math.random): string {
  const used = new Set([...doc.parts.map((p) => p.id), ...doc.pipes.map((p) => p.id)])
  for (let attempt = 0; ; attempt++) {
    let id = ''
    for (let i = 0; i < 8; i++) id += ID_CHARS[Math.min(ID_CHARS.length - 1, Math.floor(rand() * ID_CHARS.length))]
    // A stuck random source must not loop for ever: after some tries, count up instead.
    if (attempt > 20) id += String(attempt)
    if (!used.has(id)) return id
  }
}

// ------------------------------------------------------------------------------------- points

const near = (a: GridPoint, b: GridPoint) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS
const add = (a: GridPoint, b: GridPoint): GridPoint => ({ x: a.x + b.x, y: a.y + b.y })
const sub = (a: GridPoint, b: GridPoint): GridPoint => ({ x: a.x - b.x, y: a.y - b.y })
const dot = (a: GridPoint, b: GridPoint) => a.x * b.x + a.y * b.y
const unit = (a: GridPoint): GridPoint => {
  const len = Math.hypot(a.x, a.y)
  return len < EPS ? { x: 0, y: 0 } : { x: a.x / len, y: a.y / len }
}
const snap = (p: GridPoint): GridPoint => ({ x: Math.round(p.x) + 0, y: Math.round(p.y) + 0 })

/** Drop repeated points and points in the middle of a straight run. A fold back on itself stays. */
export function tidyPath(points: GridPoint[]): GridPoint[] {
  const out: GridPoint[] = []
  for (const p of points) if (!out.length || !near(out[out.length - 1], p)) out.push(p)
  for (let i = out.length - 2; i >= 1; i--) {
    const before = sub(out[i], out[i - 1])
    const after = sub(out[i + 1], out[i])
    if (Math.abs(before.x * after.y - before.y * after.x) < EPS && dot(before, after) > 0) out.splice(i, 1)
  }
  return out
}

export function pathLength(path: GridPoint[]): number {
  let total = 0
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
  return total
}

export interface Nearest {
  point: GridPoint
  distance: number
  /** The path leg it lies on: between path[index] and path[index + 1]. */
  index: number
}

/** The point on a path closest to `p`. */
export function nearestOnPath(path: GridPoint[], p: GridPoint): Nearest | null {
  let best: Nearest | null = null
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]
    const b = path[i + 1]
    const ab = sub(b, a)
    const len2 = dot(ab, ab)
    const t = len2 < EPS ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2))
    const point = { x: a.x + ab.x * t, y: a.y + ab.y * t }
    const distance = Math.hypot(p.x - point.x, p.y - point.y)
    if (!best || distance < best.distance - EPS) best = { point, distance, index: i }
  }
  return best
}

/** Which leg of a path a point lies on, or -1. The first leg wins at a corner. */
function legAt(path: GridPoint[], at: GridPoint): number {
  for (let i = 0; i + 1 < path.length; i++) {
    const n = nearestOnPath([path[i], path[i + 1]], at)
    if (n && n.distance < EPS) return i
  }
  return -1
}

// ------------------------------------------------------------------------------------- routing

/**
 * Corners for a pipe between two points, using level and upright legs only. A pipe leaves a
 * connection point straight away from its part (`aDir`, `bDir`: a unit step, or null for none),
 * then turns at most twice. Returns the corners between the ends, not the ends themselves.
 */
export function routeBetween(a: GridPoint, aDir: GridPoint | null, b: GridPoint, bDir: GridPoint | null): GridPoint[] {
  const a1 = aDir ? add(a, aDir) : a
  const b1 = bDir ? add(b, bDir) : b
  let best: GridPoint[] = []
  let bestScore = Infinity
  for (const stubA of aDir ? [true, false] : [false]) {
    for (const stubB of bDir ? [true, false] : [false]) {
      const from = stubA ? a1 : a
      const to = stubB ? b1 : b
      for (const middle of [{ x: to.x, y: from.y }, { x: from.x, y: to.y }]) {
        const full = tidyPath([a, ...(stubA ? [a1] : []), middle, ...(stubB ? [b1] : []), b])
        let score = pathLength(full) + 1.5 * (full.length - 2)
        for (let i = 1; i + 1 < full.length; i++) if (dot(sub(full[i], full[i - 1]), sub(full[i + 1], full[i])) < 0) score += 50
        const first = unit(sub(full[1], full[0]))
        const last = unit(sub(full[full.length - 1], full[full.length - 2]))
        // Leave and arrive along the part's own axis: a pipe running sideways into a valve looks wrong.
        // Going out backwards through the part's body is worse still.
        if (aDir) score += dot(first, aDir) < -EPS ? 30 : Math.abs(dot(first, aDir)) < EPS ? 8 : 0
        if (bDir) score += dot(last, bDir) > EPS ? 30 : Math.abs(dot(last, bDir)) < EPS ? 8 : 0
        if (score < bestScore - EPS) {
          bestScore = score
          best = full.slice(1, -1)
        }
      }
    }
  }
  return best
}

/** The way a pipe should leave a connection point: straight away from its part. Null if it has no side. */
export function portDirection(doc: ProjectDoc, ref: PortRef): GridPoint | null {
  const part = doc.parts.find((p) => p.id === ref.partId)
  const port = part && portsOf(part, doc.gridM).find((p) => p.id === ref.portId)
  if (!part || !port || part.type === 'junction' || part.type === 'stopper') return null
  // A bladder tank's one point is at the bottom of the vessel: its pipe leaves downward.
  if (part.type === 'bladderTank') return { x: 0, y: -1 }
  const d = { x: port.x - part.x, y: port.y - part.y }
  // A tank's points sit in its corners: its pipes leave sideways.
  if (part.type === 'tank' || Math.abs(d.x) >= Math.abs(d.y)) return { x: Math.sign(d.x) || 1, y: 0 }
  return { x: 0, y: Math.sign(d.y) }
}

/** Corners for a pipe between two connection points of the document. */
export function routePipe(doc: ProjectDoc, a: PortRef, b: PortRef, bDirOverride?: GridPoint | null): GridPoint[] {
  const pa = portPosition(doc, a)
  const pb = portPosition(doc, b)
  if (!pa || !pb) return []
  return routeBetween(pa, portDirection(doc, a), pb, bDirOverride === undefined ? portDirection(doc, b) : bDirOverride)
}

/** After an edit moved some connection points: re-route the pipes whose ends moved, leave the rest. */
function rerouteMoved(before: ProjectDoc, after: ProjectDoc): ProjectDoc {
  const pipes = after.pipes.map((pipe) => {
    const old = before.pipes.find((p) => p.id === pipe.id)
    if (!old) return pipe
    const moved = (r: PortRef) => {
      const x = portPosition(before, r)
      const y = portPosition(after, r)
      return !x || !y || !near(x, y)
    }
    return moved(pipe.a) || moved(pipe.b) ? { ...pipe, via: routePipe(after, pipe.a, pipe.b) } : pipe
  })
  return { ...after, pipes }
}

// ------------------------------------------------------------------------------------- finding things

const find = (doc: ProjectDoc, id: string): Part => {
  const part = doc.parts.find((p) => p.id === id)
  if (!part) throw new EditError('That part is no longer on the drawing.')
  return part
}
const findPipe = (doc: ProjectDoc, id: string): Pipe => {
  const pipe = doc.pipes.find((p) => p.id === id)
  if (!pipe) throw new EditError('That pipe is no longer on the drawing.')
  return pipe
}
const replacePart = (doc: ProjectDoc, part: Part): ProjectDoc => ({ ...doc, parts: doc.parts.map((p) => (p.id === part.id ? part : p)) })

/** The pipe closest to a point, within `reach` grid squares, and the nearest spot on it. */
export function nearestPipe(doc: ProjectDoc, p: GridPoint, reach: number): { pipe: Pipe; near: Nearest } | null {
  let best: { pipe: Pipe; near: Nearest } | null = null
  for (const pipe of doc.pipes) {
    const path = pipePath(doc, pipe)
    const n = path && nearestOnPath(path, p)
    if (n && n.distance <= reach && (!best || n.distance < best.near.distance)) best = { pipe, near: n }
  }
  return best
}

// ------------------------------------------------------------------------------------- parts

function checkRoom(doc: ProjectDoc) {
  if (doc.parts.length >= CONFIG.limits.maxParts) throw new EditError(`A project may hold at most ${CONFIG.limits.maxParts} parts.`)
}

/** Put a new part on the drawing, on the grid. */
export function addPart(doc: ProjectDoc, type: PartType, at: GridPoint, rand?: Rand): { doc: ProjectDoc; id: string } {
  checkRoom(doc)
  const id = newId(doc, rand)
  const p = snap(at)
  return { doc: { ...doc, parts: [...doc.parts, newPart(type, id, p.x, p.y)] }, id }
}

export function movePart(doc: ProjectDoc, id: string, to: GridPoint): ProjectDoc {
  const part = find(doc, id)
  const p = snap(to)
  if (p.x === part.x && p.y === part.y) return doc
  return rerouteMoved(doc, replacePart(doc, { ...part, x: p.x, y: p.y }))
}

/** A quarter turn anticlockwise. */
export function turnPart(doc: ProjectDoc, id: string): ProjectDoc {
  const part = find(doc, id)
  if (!PART_KINDS[part.type].turns) throw new EditError(part.type === 'tank' ? 'A tank does not turn. Mirror it instead.' : 'That part does not turn.')
  return rerouteMoved(doc, replacePart(doc, { ...part, rot: ((part.rot + 1) % 4) as Rotation }))
}

/** Mirror left to right. The pipes follow the connection points. */
export function mirrorPart(doc: ProjectDoc, id: string): ProjectDoc {
  const part = find(doc, id)
  if (part.type === 'house') throw new EditError('A house outline cannot be mirrored.')
  return rerouteMoved(doc, replacePart(doc, { ...part, flip: !part.flip }))
}

/**
 * Turn a check valve round, so water passes the other way. The part is mirrored and the pipes
 * swap points with it, so every pipe stays exactly where it is on the drawing.
 */
export function reverseCheckValve(doc: ProjectDoc, id: string): ProjectDoc {
  const part = find(doc, id)
  if (part.type !== 'checkValve' && part.type !== 'reducingValve') throw new EditError('Only a check valve or a pressure reducing valve has a direction to reverse.')
  const swap = (r: PortRef): PortRef => (r.partId === id ? { partId: id, portId: r.portId === 'in' ? 'out' : 'in' } : r)
  const next = replacePart(doc, { ...part, flip: !part.flip })
  return { ...next, pipes: next.pipes.map((p) => ({ ...p, a: swap(p.a), b: swap(p.b) })) }
}

/** Junctions that no pipe reaches any more are removed: they are only left over from pipes. */
function dropOrphanJunctions(doc: ProjectDoc, candidates: Set<string>): ProjectDoc {
  const used = new Set(doc.pipes.flatMap((p) => [p.a.partId, p.b.partId]))
  const gone = doc.parts.filter((p) => p.type === 'junction' && candidates.has(p.id) && !used.has(p.id)).map((p) => p.id)
  return gone.length ? { ...doc, parts: doc.parts.filter((p) => !gone.includes(p.id)) } : doc
}

/** A valve or check valve with one pipe on each side: the pipe it sits in, as its two halves. */
function inlinePipes(doc: ProjectDoc, part: Part): [Pipe, Pipe] | null {
  if (part.type !== 'valve' && part.type !== 'checkValve' && part.type !== 'reducingValve') return null
  const ports = portsOf(part, doc.gridM)
  const on = ports.map((port) => doc.pipes.filter((p) => (p.a.partId === part.id && p.a.portId === port.id) || (p.b.partId === part.id && p.b.portId === port.id)))
  if (on.length !== 2 || on[0].length !== 1 || on[1].length !== 1 || on[0][0] === on[1][0]) return null
  return [on[0][0], on[1][0]]
}

/** Delete a part. A valve or check valve fitted in a pipe is taken out and the pipe closes up;
 *  anything else goes with every pipe on it. */
export function deletePart(doc: ProjectDoc, id: string): ProjectDoc {
  const part = find(doc, id)
  const inline = inlinePipes(doc, part)
  if (inline) {
    const [first, second] = inline
    // Each half as a path leading away from the part, so the joined pipe runs far end to far end.
    const away = (pipe: Pipe) => {
      const path = pipePath(doc, pipe)!
      return pipe.a.partId === id ? path : [...path].reverse()
    }
    const farEnd = (pipe: Pipe) => (pipe.a.partId === id ? pipe.b : pipe.a)
    const a = farEnd(first)
    const b = farEnd(second)
    if (!sameRef(a, b)) {
      const path = tidyPath([...away(first).reverse(), ...away(second)])
      const typed = first.lengthM !== null || second.lengthM !== null
      const joined: Pipe = { id: first.id, a, b, size: first.size, via: path.slice(1, -1), lengthM: typed ? pipeLengthM(doc, first) + pipeLengthM(doc, second) : null }
      return { ...doc, parts: doc.parts.filter((p) => p.id !== id), pipes: doc.pipes.filter((p) => p !== second).map((p) => (p === first ? joined : p)) }
    }
  }
  const touched = doc.pipes.filter((p) => p.a.partId === id || p.b.partId === id)
  const next = { ...doc, parts: doc.parts.filter((p) => p.id !== id), pipes: doc.pipes.filter((p) => !touched.includes(p)) }
  return dropOrphanJunctions(next, new Set(touched.flatMap((p) => [p.a.partId, p.b.partId])))
}

export function deletePipe(doc: ProjectDoc, id: string): ProjectDoc {
  const pipe = findPipe(doc, id)
  const next = { ...doc, pipes: doc.pipes.filter((p) => p.id !== id) }
  return dropOrphanJunctions(next, new Set([pipe.a.partId, pipe.b.partId]))
}

// ------------------------------------------------------------------------------------- joining

function pipeBetween(doc: ProjectDoc, a: PortRef, b: PortRef, size: PipeSize, rand: Rand | undefined, bDir?: GridPoint | null): { doc: ProjectDoc; id: string } {
  const pa = portPosition(doc, a)
  const pb = portPosition(doc, b)
  if (!pa || !pb) throw new EditError('One of those connection points is no longer on the drawing.')
  if (a.partId === b.partId && a.portId === b.portId) throw new EditError('A pipe needs two different connection points.')
  if (near(pa, pb)) throw new EditError('Those two points are on top of each other. Move one of the parts first.')
  const joined = doc.pipes.some((p) => (sameRef(p.a, a) && sameRef(p.b, b)) || (sameRef(p.a, b) && sameRef(p.b, a)))
  if (joined) throw new EditError('Those two points are already joined by a pipe.')
  if (doc.pipes.length >= CONFIG.limits.maxPipes) throw new EditError(`A project may hold at most ${CONFIG.limits.maxPipes} pipes.`)
  const id = newId(doc, rand)
  const pipe: Pipe = { id, a, b, size, via: routePipe(doc, a, b, bDir), lengthM: null }
  return { doc: { ...doc, pipes: [...doc.pipes, pipe] }, id }
}
const sameRef = (a: PortRef, b: PortRef) => a.partId === b.partId && a.portId === b.portId

/** Join two connection points with a pipe, with square corners. */
export function joinPorts(doc: ProjectDoc, a: PortRef, b: PortRef, size: PipeSize, rand?: Rand): { doc: ProjectDoc; pipeId: string } {
  const out = pipeBetween(doc, a, b, size, rand)
  return { doc: out.doc, pipeId: out.id }
}

/** The pipe's corners split into the two halves either side of `at`, each with `at` at its end. */
function halves(path: GridPoint[], at: GridPoint, leg: number): { first: GridPoint[]; second: GridPoint[] } {
  return { first: tidyPath([...path.slice(0, leg + 1), at]), second: tidyPath([at, ...path.slice(leg + 1)]) }
}

/** A typed length is shared out between the two pieces of a cut pipe, in proportion to their drawn length. */
function shareLength(lengthM: number | null, first: GridPoint[], second: GridPoint[]): [number | null, number | null] {
  if (lengthM === null) return [null, null]
  const a = pathLength(first)
  const b = pathLength(second)
  const share = a + b < EPS ? 0.5 : a / (a + b)
  return [Math.max(0.01, lengthM * share), Math.max(0.01, lengthM * (1 - share))]
}

/** Cut a pipe at `at` (a point on it) and put a junction there. The first piece keeps the pipe's id. */
export function splitPipe(doc: ProjectDoc, pipeId: string, at: GridPoint, rand?: Rand): { doc: ProjectDoc; junctionId: string; legDir: GridPoint } {
  const pipe = findPipe(doc, pipeId)
  const path = pipePath(doc, pipe)
  const spot = path && onPathSpot(path, at)
  if (!path || !spot) throw new EditError('That spot is not on the pipe.')
  const { point, leg } = spot
  if (near(point, path[0]) || near(point, path[path.length - 1])) throw new EditError('A junction cannot go at the very end of a pipe. Click a little further along it.')
  checkRoom(doc)
  const junctionId = newId(doc, rand)
  const secondId = newId({ ...doc, parts: [...doc.parts, newPart('junction', junctionId, 0, 0)] }, rand)
  const { first, second } = halves(path, point, leg)
  const [l1, l2] = shareLength(pipe.lengthM, first, second)
  const ref: PortRef = { partId: junctionId, portId: 'j' }
  const one: Pipe = { ...pipe, b: ref, via: first.slice(1, -1), lengthM: l1 }
  const two: Pipe = { id: secondId, a: ref, b: pipe.b, size: pipe.size, via: second.slice(1, -1), lengthM: l2 }
  const pipes = doc.pipes.flatMap((p) => (p.id === pipeId ? [one, two] : [p]))
  const legDir = unit(sub(path[leg + 1], path[leg]))
  return { doc: { ...doc, parts: [...doc.parts, newPart('junction', junctionId, point.x, point.y)], pipes }, junctionId, legDir }
}

/** `at` moved onto the grid where that keeps it on the path, and the leg it lies on. */
function onPathSpot(path: GridPoint[], at: GridPoint): { point: GridPoint; leg: number } | null {
  const near1 = nearestOnPath(path, at)
  if (!near1) return null
  const snapped = snap(near1.point)
  const leg = legAt(path, snapped)
  if (leg >= 0) return { point: snapped, leg }
  const exact = legAt(path, near1.point)
  return exact >= 0 ? { point: near1.point, leg: exact } : null
}

/** Join a connection point to a place along an existing pipe: the pipe is cut there and a junction put in. */
export function joinToPipe(doc: ProjectDoc, from: PortRef, pipeId: string, at: GridPoint, size: PipeSize, rand?: Rand): { doc: ProjectDoc; pipeId: string; junctionId: string } {
  const here = portPosition(doc, from)
  if (!here) throw new EditError('That connection point is no longer on the drawing.')
  const cut = splitPipe(doc, pipeId, at, rand)
  const junction = cut.doc.parts.find((p) => p.id === cut.junctionId)!
  // The new pipe meets the old one side-on, on whichever side the connection point is.
  const side = { x: -cut.legDir.y, y: cut.legDir.x }
  const toward = sub(here, junction)
  const dir = dot(side, toward) >= 0 ? side : { x: -side.x, y: -side.y }
  // Its pipe leaves the junction on that side, so the stub is what the route should arrive along.
  const out = pipeBetween(cut.doc, from, { partId: cut.junctionId, portId: 'j' }, size, rand, dir)
  return { doc: out.doc, pipeId: out.id, junctionId: cut.junctionId }
}

// ------------------------------------------------------------------------------------- fitting inline

export const INLINE_TYPES: readonly PartType[] = ['valve', 'checkValve', 'reducingValve', 'stopper']
export const isInlineType = (t: PartType) => INLINE_TYPES.includes(t)

const rotFor = (d: GridPoint): Rotation => (d.x > 0.5 ? 0 : d.y > 0.5 ? 1 : d.x < -0.5 ? 2 : 3)
const axisAligned = (d: GridPoint) => Math.abs(d.x) < EPS || Math.abs(d.y) < EPS

/**
 * Fit a valve, check valve or stopper into a pipe at `at`, lying along that leg of the pipe.
 * A valve or check valve is two squares long: the pipe is cut either side of it. A stopper is
 * one point: the pipe is made to end on it, and the piece of pipe beyond it is dropped.
 */
export function fitInline(doc: ProjectDoc, type: PartType, pipeId: string, at: GridPoint, rand?: Rand): { doc: ProjectDoc; id: string } {
  if (!isInlineType(type)) throw new EditError('That part cannot be fitted into a pipe.')
  const pipe = findPipe(doc, pipeId)
  const path = pipePath(doc, pipe)
  const spot = path && onPathSpot(path, at)
  if (!path || !spot) throw new EditError('That spot is not on the pipe.')
  const { point, leg } = spot
  const d = unit(sub(path[leg + 1], path[leg]))
  if (!axisAligned(d)) throw new EditError('That piece of pipe is on a slant. Fit it on a level or upright piece.')
  checkRoom(doc)
  const id = newId(doc, rand)
  const size = pipe.size
  const room = CONFIG.drawing.inlineMinSideSquares
  const noRoom = new EditError('There is no room on that pipe for it. Try a longer, straight piece.')

  if (type === 'stopper') {
    if (near(point, path[0]) || near(point, path[path.length - 1])) throw new EditError('Drop the stopper along the pipe, not on its end.')
    const { first, second } = halves(path, point, leg)
    const [l1] = shareLength(pipe.lengthM, first, second)
    const part = newPart('stopper', id, point.x, point.y, { rot: rotFor(d) })
    const kept: Pipe = { ...pipe, b: { partId: id, portId: 'a' }, via: first.slice(1, -1), lengthM: l1 }
    return { doc: { ...doc, parts: [...doc.parts, part], pipes: doc.pipes.map((p) => (p.id === pipeId ? kept : p)) }, id }
  }

  // The part's own two points sit one square either side of `at`, on the same leg.
  const before = sub(point, d)
  const after = add(point, d)
  if (legAt(path, before) !== leg || legAt(path, after) !== leg) throw noRoom
  const firstPath = tidyPath([...path.slice(0, leg + 1), before])
  const secondPath = tidyPath([after, ...path.slice(leg + 1)])
  if (pathLength(firstPath) < room - EPS || pathLength(secondPath) < room - EPS) throw noRoom
  const [inPort, outPort] = type === 'valve' ? (['a', 'b'] as const) : (['in', 'out'] as const)
  const part = newPart(type, id, point.x, point.y, { rot: rotFor(d) })
  const withPart = { ...doc, parts: [...doc.parts, part] }
  const secondId = newId(withPart, rand)
  const [l1, l2] = shareLength(pipe.lengthM, firstPath, secondPath)
  const one: Pipe = { ...pipe, b: { partId: id, portId: inPort }, via: firstPath.slice(1, -1), lengthM: l1 }
  const two: Pipe = { id: secondId, a: { partId: id, portId: outPort }, b: pipe.b, size, via: secondPath.slice(1, -1), lengthM: l2 }
  return { doc: { ...withPart, pipes: doc.pipes.flatMap((p) => (p.id === pipeId ? [one, two] : [p])) }, id }
}

/**
 * Where a valve, check valve or stopper dropped at `raw` would be fitted: the pipe and the spot
 * on it. Null if the drop is not near a pipe. Throws EditError if it is near one with no room.
 */
export function inlineSpot(doc: ProjectDoc, type: PartType, raw: GridPoint, reach: number = CONFIG.drawing.inlineReachSquares): { pipeId: string; at: GridPoint } | null {
  if (!isInlineType(type)) return null
  const hit = nearestPipe(doc, raw, reach)
  if (!hit) return null
  const path = pipePath(doc, hit.pipe)!
  const leg = hit.near.index
  const d = unit(sub(path[leg + 1], path[leg]))
  // Try the spot under the drop first, then slide along the leg to the nearest spot with room.
  const base = snap(hit.near.point)
  const tries = [0, 1, -1, 2, -2, 3, -3].map((k) => add(base, { x: d.x * k, y: d.y * k }))
  let last: EditError | null = null
  for (const at of tries) {
    try {
      fitInline(doc, type, hit.pipe.id, at, () => 0.5)
      return { pipeId: hit.pipe.id, at }
    } catch (e) {
      if (e instanceof EditError) last = e
      else throw e
    }
  }
  throw last ?? new EditError('There is no room on that pipe for it. Try a longer, straight piece.')
}

/**
 * Drop a part from the parts panel at a point. A valve, check valve or stopper dropped on a pipe is
 * fitted into it; anything else lands on the nearest grid point.
 */
export function dropPart(doc: ProjectDoc, type: PartType, raw: GridPoint, rand?: Rand): { doc: ProjectDoc; id: string; inline: boolean } {
  const spot = inlineSpot(doc, type, raw)
  if (spot) return { ...fitInline(doc, type, spot.pipeId, spot.at, rand), inline: true }
  return { ...addPart(doc, type, raw, rand), inline: false }
}

/** What dropping a part at `raw` would do, without doing it: the part as it would sit, and the pipe it joins. */
export function previewDrop(doc: ProjectDoc, type: PartType, raw: GridPoint): { part: Part; pipeId: string | null; error: string | null } {
  try {
    const out = dropPart(doc, type, raw, () => 0.5)
    const part = out.doc.parts.find((p) => p.id === out.id)!
    return { part, pipeId: out.inline ? (inlineSpot(doc, type, raw)?.pipeId ?? null) : null, error: null }
  } catch (e) {
    if (!(e instanceof EditError)) throw e
    const p = snap(raw)
    return { part: newPart(type, 'ghost', p.x, p.y), pipeId: null, error: e.message }
  }
}

// ------------------------------------------------------------------------------------- settings

export function setPartName(doc: ProjectDoc, id: string, name: string): ProjectDoc {
  const part = find(doc, id)
  if (name.length > NAME_MAX) throw new EditError(`A name may have at most ${NAME_MAX} letters.`)
  return replacePart(doc, { ...part, name: name.trim() })
}

export function setPartProps<T extends PartType>(doc: ProjectDoc, id: string, patch: Partial<PropsByType[T]>): ProjectDoc {
  const part = find(doc, id)
  for (const [key, value] of Object.entries(patch)) {
    if (typeof value !== 'number') continue
    const [lo, hi] = propRange(part.type, key)
    if (!Number.isFinite(value) || value < lo || value > hi) {
      throw new EditError(key === 'startLevelPct' ? 'A level must be from 0 to 100 percent.' : lo > 1e-3 ? `That setting must be from ${lo} to ${hi}.` : 'That setting must be a number more than 0.')
    }
  }
  const next = { ...part, props: { ...part.props, ...patch } } as Part
  // A tank's size sets where its connection points are, so its pipes follow.
  return rerouteMoved(doc, replacePart(doc, next))
}

export function setPipeSize(doc: ProjectDoc, id: string, size: PipeSize): ProjectDoc {
  const pipe = findPipe(doc, id)
  return { ...doc, pipes: doc.pipes.map((p) => (p.id === pipe.id ? { ...p, size } : p)) }
}

/** Set the pipe's length in metres, or null to go back to the drawn length. */
export function setPipeLength(doc: ProjectDoc, id: string, lengthM: number | null): ProjectDoc {
  const pipe = findPipe(doc, id)
  if (lengthM !== null && !(Number.isFinite(lengthM) && lengthM >= 0.01 && lengthM <= 10000)) throw new EditError('A length must be between 0.01 and 10000 metres.')
  return { ...doc, pipes: doc.pipes.map((p) => (p.id === pipe.id ? { ...p, lengthM } : p)) }
}

export function setGridM(doc: ProjectDoc, gridM: number): ProjectDoc {
  const { gridMMin, gridMMax } = CONFIG.drawing
  if (!(Number.isFinite(gridM) && gridM >= gridMMin && gridM <= gridMMax)) throw new EditError(`One square must be between ${gridMMin} and ${gridMMax} metres.`)
  // Tank sizes are counted in squares, so a new scale can move their connection points.
  return rerouteMoved(doc, { ...doc, gridM })
}

export function setPipeSizeSpec(doc: ProjectDoc, size: PipeSize, patch: Partial<PipeSizeSpec>): ProjectDoc {
  const next = { ...doc.pipeSizes[size], ...patch }
  for (const v of [next.nominalMm, next.boreMm]) if (!(Number.isFinite(v) && v >= 1 && v <= 1000)) throw new EditError('A pipe size must be between 1 and 1000 millimetres.')
  return { ...doc, pipeSizes: { ...doc.pipeSizes, [size]: next } }
}

/** The pipe's length as it will be used: typed, or drawn. */
export const shownLengthM = (doc: ProjectDoc, pipe: Pipe): number => pipe.lengthM ?? drawnLengthM(doc, pipe)

// ------------------------------------------------------------------------------------- typed numbers

export interface NumberRule {
  min?: number
  max?: number
  /** The number must be more than `min`, not just at least `min`. */
  moreThanMin?: boolean
}
export type NumberResult = { ok: true; value: number } | { ok: false; message: string }

/** Read a number a person typed. Says what is wrong in plain words; never throws. */
export function readTypedNumber(text: string, rule: NumberRule = {}): NumberResult {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return { ok: false, message: 'Type a number.' }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(trimmed)) return { ok: false, message: `"${text.trim()}" is not a number.` }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, message: `"${text.trim()}" is not a number.` }
  if (rule.min !== undefined && (rule.moreThanMin ? value <= rule.min : value < rule.min)) {
    return { ok: false, message: rule.moreThanMin ? `It must be more than ${rule.min}.` : `It must be at least ${rule.min}.` }
  }
  if (rule.max !== undefined && value > rule.max) return { ok: false, message: `It must be at most ${rule.max}.` }
  return { ok: true, value }
}
