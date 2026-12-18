// What each part is: its name, where it sits in the parts panel, its connection points and its
// outline on the grid. The editor, the engine and the drawing all read connection points from
// here, so a pipe ends in the same place for all three.
//
// A part's anchor (its x, y) and its points before turning or mirroring:
//
//   mains        anchor at its middle; `out` one square to the right
//   tank         anchor at the middle of its base; `inlet` at the top left corner, `outlet` at
//                the bottom right corner. With the tank setting "inlet on the right" the inlet is
//                at the top right corner. Mirroring swaps the sides. A tank does not turn.
//   pump, autoPump  anchor at its middle; `in` one square left, `out` one square right
//                (an autoPump is drawn with its controller box on top)
//   valve        anchor at its middle; `a` one square left, `b` one square right
//   checkValve   anchor at its middle; `in` one square left, `out` one square right.
//                Water passes from `in` to `out` only.
//   reducingValve  the same points as a check valve.
//   stopper      anchor at its one point, `a`
//   junction     anchor at its one point, `j`. Any number of pipes may meet there.
//   tap, shower, gardenTap, toilet   anchor at the middle of the body; `in` one square left
//   house        a picture with no connection points. Anchor at its bottom left corner; it
//                grows right and up, in whole squares. It does not turn.
//   bladderTank  anchor at its one connection point, `port`, at the bottom of the vessel; the
//                vessel stands on feet above it, 2 squares wide and 3 high. It does not turn.
//   geyser       anchor at its middle; `in` (cold) two squares left, `out` (hot) two squares right
//
// Any number of pipes may end on any point: two pipes on one point are simply joined there.
import { CONFIG } from './config'
import type { GridPoint, Part, PartOf, PartType, Pipe, PortRef, ProjectDoc } from './model'

export type PartGroup = 'supply' | 'storage' | 'control' | 'outlets' | 'layout'
export const PART_GROUPS: { id: PartGroup; label: string }[] = [
  { id: 'supply', label: 'Supply' },
  { id: 'storage', label: 'Storage' },
  { id: 'control', label: 'Valves and fittings' },
  { id: 'outlets', label: 'In the house' },
  { id: 'layout', label: 'Layout' },
]

export interface PartKind {
  type: PartType
  label: string
  /** One line for the parts panel. */
  hint: string
  /** Null: not offered in the parts panel (junctions are made by joining pipes). */
  group: PartGroup | null
  /** May the part be turned? Tanks may only be mirrored. */
  turns: boolean
}

export const PART_KINDS: Record<PartType, PartKind> = {
  mains: { type: 'mains', label: 'Mains', hint: 'The supply from the street', group: 'supply', turns: true },
  pump: { type: 'pump', label: 'Pump', hint: 'Pushes water from its inlet to its outlet', group: 'supply', turns: true },
  autoPump: { type: 'autoPump', label: 'Pump with controller', hint: 'A pump that starts and stops itself', group: 'supply', turns: true },
  tank: { type: 'tank', label: 'Tank', hint: 'Fills from the top, feeds from the bottom', group: 'storage', turns: false },
  bladderTank: { type: 'bladderTank', label: 'Bladder tank', hint: 'A vessel with an air cushion that holds pressure', group: 'storage', turns: false },
  geyser: { type: 'geyser', label: 'Geyser', hint: 'Cold in, hot out', group: 'storage', turns: true },
  valve: { type: 'valve', label: 'Valve', hint: 'Opens or shuts a pipe', group: 'control', turns: true },
  checkValve: { type: 'checkValve', label: 'Check valve', hint: 'Lets water through one way only', group: 'control', turns: true },
  reducingValve: { type: 'reducingValve', label: 'Pressure reducing valve', hint: 'Holds the pressure after it down to a setting', group: 'control', turns: true },
  stopper: { type: 'stopper', label: 'Stopper', hint: 'Caps the end of a pipe', group: 'control', turns: true },
  junction: { type: 'junction', label: 'Junction', hint: 'Where pipes meet', group: null, turns: false },
  tap: { type: 'tap', label: 'Tap', hint: 'A tap in the house', group: 'outlets', turns: true },
  shower: { type: 'shower', label: 'Shower', hint: 'A shower head', group: 'outlets', turns: true },
  gardenTap: { type: 'gardenTap', label: 'Garden tap', hint: 'An outside tap or drain point', group: 'outlets', turns: true },
  toilet: { type: 'toilet', label: 'Toilet', hint: 'A click flushes it; the cistern then refills', group: 'outlets', turns: true },
  house: { type: 'house', label: 'House outline', hint: 'A picture of a house to group parts in', group: 'layout', turns: false },
}

export const partLabel = (part: Part): string => part.name.trim() || PART_KINDS[part.type].label

// ------------------------------------------------------------------------------------- geometry

/** A tank's size in grid squares: whole squares, so its corners land on the grid. */
export function tankSquares(tank: PartOf<'tank'>, gridM: number): { halfWidth: number; height: number } {
  const diameterM = tankDiameterM(tank)
  return { halfWidth: Math.max(1, Math.round(diameterM / 2 / gridM)), height: Math.max(2, Math.round(tank.props.heightM / gridM)) }
}

/** Inside diameter of the tank in metres, from its capacity and height. */
export function tankDiameterM(tank: PartOf<'tank'>): number {
  const volumeM3 = tank.props.capacityL / 1000
  return Math.sqrt((4 * volumeM3) / (Math.PI * tank.props.heightM))
}

/** A tank's real measurements for the engine: base and top above the ground, and plan area. */
export function tankGeometry(tank: PartOf<'tank'>, gridM: number): { baseM: number; topM: number; areaM2: number } {
  const baseM = tank.y * gridM
  return { baseM, topM: baseM + tank.props.heightM, areaM2: tank.props.capacityL / 1000 / tank.props.heightM }
}

/** A house outline's size in whole grid squares: the walls, and the roof above them. */
export function houseSquares(house: PartOf<'house'>, gridM: number): { widthSq: number; heightSq: number; roofSq: number } {
  return {
    widthSq: Math.max(1, Math.round(house.props.widthM / gridM)),
    heightSq: Math.max(1, Math.round(house.props.heightM / gridM)),
    roofSq: Math.max(1, Math.round(CONFIG.house.roofRiseM / gridM)),
  }
}

interface LocalPoint {
  id: string
  dx: number
  dy: number
}

function localPoints(part: Part, gridM: number): LocalPoint[] {
  switch (part.type) {
    case 'mains':
      return [{ id: 'out', dx: 1, dy: 0 }]
    case 'tank': {
      const { halfWidth, height } = tankSquares(part, gridM)
      return [
        { id: 'inlet', dx: part.props.inletRight === true ? halfWidth : -halfWidth, dy: height },
        { id: 'outlet', dx: halfWidth, dy: 0 },
      ]
    }
    case 'pump':
    case 'autoPump':
    case 'checkValve':
    case 'reducingValve':
      return [
        { id: 'in', dx: -1, dy: 0 },
        { id: 'out', dx: 1, dy: 0 },
      ]
    case 'valve':
      return [
        { id: 'a', dx: -1, dy: 0 },
        { id: 'b', dx: 1, dy: 0 },
      ]
    case 'stopper':
      return [{ id: 'a', dx: 0, dy: 0 }]
    case 'junction':
      return [{ id: 'j', dx: 0, dy: 0 }]
    case 'tap':
    case 'shower':
    case 'gardenTap':
    case 'toilet':
      return [{ id: 'in', dx: -1, dy: 0 }]
    case 'bladderTank':
      return [{ id: 'port', dx: 0, dy: 0 }]
    case 'house':
      return []
    case 'geyser':
      return [
        { id: 'in', dx: -2, dy: 0 },
        { id: 'out', dx: 2, dy: 0 },
      ]
  }
}

/** Mirror, then turn anticlockwise by quarter turns. y runs up. */
function place(part: Part, dx: number, dy: number): GridPoint {
  // A house is a picture: mirroring it would swap its sides about its corner, so it ignores that.
  let x = part.flip && part.type !== 'house' ? -dx : dx
  let y = dy
  const turns = PART_KINDS[part.type].turns ? part.rot : 0
  for (let i = 0; i < turns; i++) [x, y] = [-y, x]
  return { x: part.x + x, y: part.y + y }
}

export interface PlacedPort extends GridPoint {
  /** The port's id on its part: see the list at the top of this file. */
  id: string
}

/** Every connection point of a part, where it sits on the grid. */
export function portsOf(part: Part, gridM: number): PlacedPort[] {
  return localPoints(part, gridM).map((p) => ({ id: p.id, ...place(part, p.dx, p.dy) }))
}

/** The part's outline on the grid, for drawing and for picking it with the pointer. */
export function boundsOf(part: Part, gridM: number): { minX: number; minY: number; maxX: number; maxY: number } {
  let corners: [number, number][]
  switch (part.type) {
    case 'tank': {
      const { halfWidth, height } = tankSquares(part, gridM)
      corners = [
        [-halfWidth, 0],
        [halfWidth, height],
      ]
      break
    }
    case 'autoPump':
      // The controller box sits on top, so the part is taller than a plain pump.
      corners = [
        [-1, -1],
        [1, 1.7],
      ]
      break
    case 'bladderTank':
      corners = [
        [-1, 0],
        [1, 3],
      ]
      break
    case 'house': {
      const { widthSq, heightSq, roofSq } = houseSquares(part, gridM)
      corners = [
        [0, 0],
        [widthSq, heightSq + roofSq],
      ]
      break
    }
    case 'geyser':
      corners = [
        [-2, -1],
        [2, 1],
      ]
      break
    case 'stopper':
    case 'junction':
      corners = [
        [-0.5, -0.5],
        [0.5, 0.5],
      ]
      break
    default:
      corners = [
        [-1, -1],
        [1, 1],
      ]
  }
  const placed = corners.map(([dx, dy]) => place(part, dx, dy))
  return {
    minX: Math.min(...placed.map((p) => p.x)),
    minY: Math.min(...placed.map((p) => p.y)),
    maxX: Math.max(...placed.map((p) => p.x)),
    maxY: Math.max(...placed.map((p) => p.y)),
  }
}

export const portKey = (ref: PortRef): string => `${ref.partId}:${ref.portId}`

/** Where a pipe end sits on the grid, or null if the part or the point is gone. */
export function portPosition(doc: ProjectDoc, ref: PortRef): GridPoint | null {
  const part = doc.parts.find((p) => p.id === ref.partId)
  const port = part && portsOf(part, doc.gridM).find((p) => p.id === ref.portId)
  return port ? { x: port.x, y: port.y } : null
}

/** Height of a connection point above the ground line, in metres. */
export function portElevationM(doc: ProjectDoc, ref: PortRef): number | null {
  const at = portPosition(doc, ref)
  return at ? at.y * doc.gridM : null
}

/** The pipe's path on the grid: its two ends with its corners between them. Null if an end is gone. */
export function pipePath(doc: ProjectDoc, pipe: Pipe): GridPoint[] | null {
  const a = portPosition(doc, pipe.a)
  const b = portPosition(doc, pipe.b)
  return a && b ? [a, ...pipe.via, b] : null
}

/** Length as drawn, in metres. */
export function drawnLengthM(doc: ProjectDoc, pipe: Pipe): number {
  const path = pipePath(doc, pipe)
  if (!path) return 0
  let squares = 0
  for (let i = 1; i < path.length; i++) squares += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y)
  return squares * doc.gridM
}

/** The length the engine uses: the typed length if there is one, otherwise the drawn length. */
export function pipeLengthM(doc: ProjectDoc, pipe: Pipe): number {
  return pipe.lengthM ?? drawnLengthM(doc, pipe)
}

/** Connection points with no pipe on them. They are treated as capped, and flagged in Setup. */
export function looseEnds(doc: ProjectDoc): PortRef[] {
  const used = new Set(doc.pipes.flatMap((p) => [portKey(p.a), portKey(p.b)]))
  const loose: PortRef[] = []
  for (const part of doc.parts) {
    // A stopper is an end on purpose; a mains or an outlet with no pipe is still worth flagging.
    for (const port of portsOf(part, doc.gridM)) {
      const ref = { partId: part.id, portId: port.id }
      if (!used.has(portKey(ref))) loose.push(ref)
    }
  }
  return loose
}
