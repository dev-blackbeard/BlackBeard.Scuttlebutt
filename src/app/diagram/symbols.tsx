// The drawing of each part, as simple lines. Everything here is in grid squares with y running UP,
// about the part's anchor, before it is mirrored or turned: the same space parts.ts describes.
// The caller flips the page over (scale(1, -1)) and places, mirrors and turns the group.
import type { ReactNode } from 'react'
import { CONFIG } from '../../shared/config'
import { type Part, type PartOf, type PartType } from '../../shared/model'
import { PART_KINDS, houseSquares, tankSquares } from '../../shared/parts'

/** How a part looks right now. Setup leaves most of it out; the Test tab fills it from the engine. */
export interface PartVisual {
  /** Mains and pump: switched on. */
  on?: boolean
  /** Valve, tap, shower, garden tap: open. */
  open?: boolean
  /** Tank: how full, 0 to 100. */
  levelPct?: number
  /** Check valve: water is passing (true) or being held back (false). */
  passing?: boolean
  /** Pump with controller: running, standing by, in failure (stopped for lack of water), or switched off. */
  controller?: 'running' | 'standby' | 'failed' | 'off'
  /** Toilet: the cistern is refilling after a flush. */
  filling?: boolean
  /** Bladder tank: the share of the vessel that is water, 0 to 100. */
  waterPct?: number
}

const arrowHead = (x: number, y: number, dx: number): string => `M${x - dx * 0.22},${y + 0.16} L${x},${y} L${x - dx * 0.22},${y - 0.16}`

function MainsSymbol({ visual }: { visual: PartVisual }) {
  const off = visual.on === false
  return (
    <g className={off ? 'dg-dim' : undefined}>
      <circle cx={0} cy={0} r={0.62} className="dg-fill" />
      <path d="M-0.38,0.05 q0.19,-0.32 0.38,0 t0.38,0" className="dg-water-mark" />
      <path d="M-0.38,-0.25 q0.19,-0.32 0.38,0 t0.38,0" className="dg-water-mark" />
      <path d="M0.62,0 H1" />
      {off && <path d="M-0.45,-0.45 L0.45,0.45" className="dg-bar" />}
    </g>
  )
}

function TankSymbol({ part, gridM, visual }: { part: PartOf<'tank'>; gridM: number; visual: PartVisual }) {
  const { halfWidth: w, height: h } = tankSquares(part, gridM)
  const level = visual.levelPct === undefined ? part.props.startLevelPct : visual.levelPct
  const fillH = (Math.max(0, Math.min(100, level)) / 100) * h
  // +1 when the inlet is at the left; -1 when it is at the right.
  const sx = part.props.inletRight === true ? -1 : 1
  return (
    <g>
      {fillH > 0 && <rect x={-w} y={0} width={2 * w} height={fillH} className="dg-tank-water" />}
      {fillH > 0 && fillH < h && <path d={`M${-w},${fillH} H${w}`} className="dg-surface" />}
      <path d={`M${-w},${h} V0 H${w} V${h}`} className="dg-body" />
      {/* the lid, with the inlet through it at the top corner (left, or right when the inlet is on the right) and a float on the inlet */}
      <path d={`M${-w - 0.2},${h} H${w + 0.2}`} className="dg-body" />
      {part.props.floatValve && <path d={`M${sx * (-w + 0.5)},${h} V${h - 0.5} M${sx * (-w + 0.5)},${h - 0.5} h${sx * 0.45}`} className="dg-thin" />}
      {part.props.floatValve && <circle cx={sx * (-w + 1.2)} cy={h - 0.5} r={0.22} className="dg-float" />}
      {/* the outlet at the bottom right corner */}
      <path d={`M${w},0 H${w + 0.01}`} />
    </g>
  )
}

function PumpSymbol({ visual }: { visual: PartVisual }) {
  const on = visual.on === true
  return (
    <g>
      <path d="M-1,0 H-0.68 M0.68,0 H1" />
      <circle cx={0} cy={0} r={0.68} className={on ? 'dg-fill dg-on' : 'dg-fill'} />
      <path d="M-0.25,0.38 L0.45,0 L-0.25,-0.38 Z" className={on ? 'dg-solid' : 'dg-fill'} />
      <circle cx={0.0} cy={0.98} r={0.12} className={on ? 'dg-solid' : 'dg-fill'} />
    </g>
  )
}

/** A pump with its controller box on top. The box has three lights, like the real thing:
 *  Power (left), Failure (middle) and On (right). */
function AutoPumpSymbol({ visual }: { visual: PartVisual }) {
  const state = visual.controller
  const running = state === 'running'
  const failed = state === 'failed'
  const off = state === 'off'
  return (
    <g className={off ? 'dg-dim' : undefined}>
      <path d="M-1,0 H-0.68 M0.68,0 H1" />
      <circle cx={0} cy={0} r={0.68} className={running ? 'dg-fill dg-on' : 'dg-fill'} />
      <path d="M-0.25,0.38 L0.45,0 L-0.25,-0.38 Z" className={running ? 'dg-solid' : 'dg-fill'} />
      {/* the controller: a box on a short stem, with its three lights */}
      <path d="M0,0.68 V0.85" />
      <rect x={-0.8} y={0.85} width={1.6} height={0.78} rx={0.12} className={failed ? 'dg-fill dg-box-warn' : 'dg-fill'} />
      <circle cx={-0.46} cy={1.24} r={0.15} className={off ? 'dg-fill' : 'dg-solid'} />
      <circle cx={0} cy={1.24} r={0.15} className={failed ? 'dg-light-warn' : 'dg-fill'} />
      <circle cx={0.46} cy={1.24} r={0.15} className={running ? 'dg-light-run' : 'dg-fill'} />
      {off && <path d="M-0.5,-0.5 L0.5,0.5" className="dg-bar" />}
    </g>
  )
}

const bowtie = 'M-0.6,0.42 L0.6,-0.42 V0.42 L-0.6,-0.42 Z'

function ValveSymbol({ visual }: { visual: PartVisual }) {
  const closed = visual.open === false
  return (
    <g>
      <path d="M-1,0 H-0.6 M0.6,0 H1" />
      <path d={bowtie} className={closed ? 'dg-solid' : 'dg-fill'} />
      <path d="M0,0 V0.62 M-0.28,0.62 H0.28" />
    </g>
  )
}

function CheckValveSymbol({ visual }: { visual: PartVisual }) {
  const passing = visual.passing
  return (
    <g>
      <path d="M-1,0 H-0.4 M0.4,0 H1" />
      <circle cx={0} cy={0} r={0.4} className="dg-fill" />
      <path d="M-0.17,0.22 L0.17,0 L-0.17,-0.22 Z" className="dg-solid" />
      <path d="M0.2,0.27 V-0.27" />
      {/* the direction arrow */}
      <g className={passing === true ? 'dg-arrow dg-arrow-passing' : passing === false ? 'dg-arrow dg-arrow-holding' : 'dg-arrow'}>
        <path d="M-0.55,0.82 H0.55" />
        <path d={arrowHead(0.55, 0.82, 1)} />
      </g>
    </g>
  )
}

/** A valve body with a spring on top that sets the pressure it holds; the arrow shows the way water goes. */
function ReducingValveSymbol({ visual }: { visual: PartVisual }) {
  const passing = visual.passing
  return (
    <g>
      <path d="M-1,0 H-0.45 M0.45,0 H1" />
      <path d="M-0.45,0.32 V-0.32 L0,0 Z M0.45,0.32 V-0.32 L0,0 Z" className="dg-fill" />
      <path d="M0,0 V0.5 M0,0.5 l0.16,0.1 l-0.32,0.13 l0.32,0.13 l-0.32,0.13 l0.16,0.1 M-0.28,1.19 H0.28" className="dg-thin" />
      <g className={passing === true ? 'dg-arrow dg-arrow-passing' : passing === false ? 'dg-arrow dg-arrow-holding' : 'dg-arrow'}>
        <path d="M-0.55,-0.82 H0.55" />
        <path d={arrowHead(0.55, -0.82, 1)} />
      </g>
    </g>
  )
}

function StopperSymbol() {
  // The pipe arrives from the left: the cap is a bar across it.
  return (
    <g>
      <path d="M0,-0.42 V0.42" className="dg-cap" />
      <path d="M-0.18,-0.42 H0.18 M-0.18,0.42 H0.18" />
    </g>
  )
}

function JunctionSymbol() {
  return <circle cx={0} cy={0} r={0.2} className="dg-solid" />
}

function Drops({ x, y, n = 3 }: { x: number; y: number; n?: number }) {
  return (
    <g className="dg-drops">
      {Array.from({ length: n }, (_, i) => (
        <path key={i} d={`M${x + (i - (n - 1) / 2) * 0.28},${y} v-0.2`} />
      ))}
    </g>
  )
}

function TapSymbol({ visual }: { visual: PartVisual }) {
  const open = visual.open === true
  return (
    <g>
      <path d="M-1,0 H0.35 V-0.38" />
      <path d="M-0.2,0 V0.42 M-0.5,0.42 H0.1" />
      {open && <Drops x={0.35} y={-0.55} n={2} />}
    </g>
  )
}

function GardenTapSymbol({ visual }: { visual: PartVisual }) {
  const open = visual.open === true
  return (
    <g>
      <path d="M-1,0 H0.35 V-0.3" />
      <circle cx={-0.2} cy={0.3} r={0.26} className="dg-fill" />
      <path d="M-0.2,0 V0.04" />
      <path d="M0.2,-0.3 H0.5 M0.2,-0.42 H0.5" className="dg-cap" />
      {open && <Drops x={0.35} y={-0.62} n={2} />}
      <path d="M-0.55,-0.88 H0.95" className="dg-ground-mark" />
    </g>
  )
}

function ShowerSymbol({ visual }: { visual: PartVisual }) {
  const open = visual.open === true
  return (
    <g>
      <path d="M-1,0 H0 V-0.1" />
      <path d="M-0.12,-0.1 H0.12 L0.4,-0.5 H-0.4 Z" className="dg-fill" />
      {open && <Drops x={0} y={-0.66} n={4} />}
      {!open && <path d="M-0.28,-0.7 v-0.12 M0,-0.7 v-0.12 M0.28,-0.7 v-0.12" className="dg-faint" />}
    </g>
  )
}

/** A cistern on the wall and a pan below it, as simple lines. The cistern shows its water. */
function ToiletSymbol({ visual }: { visual: PartVisual }) {
  const filling = visual.filling === true
  const waterH = filling ? 0.3 : 0.62
  return (
    <g>
      <path d="M-1,0 H0.2" />
      <rect x={0.2} y={0} width={0.8} height={0.82} rx={0.08} className="dg-fill" />
      <rect x={0.2} y={0} width={0.8} height={waterH} className="dg-tank-water" />
      {filling && <Drops x={0.6} y={0.82} n={2} />}
      <path d="M0.6,0 V-0.28" />
      <path d="M-0.6,-0.32 H0.85" />
      <path d="M-0.5,-0.32 Q-0.5,-0.95 0.1,-0.95 H0.6 V-0.32" className="dg-fill" />
    </g>
  )
}

/** A house: walls and a pitched roof in a quiet line. Anchor at the bottom left corner. Its name is
 *  written by the text layer, so that it is the same size on the screen at any zoom. */
function HouseSymbol({ part, gridM }: { part: PartOf<'house'>; gridM: number }) {
  const { widthSq: w, heightSq: h, roofSq: r } = houseSquares(part, gridM)
  return (
    <g className="dg-house">
      <path d={`M0,0 V${h} L${w / 2},${h + r} L${w},${h} V0 Z`} />
      <path d={`M-0.3,${h} H${w + 0.3}`} className="dg-house-eave" />
    </g>
  )
}

function GeyserSymbol() {
  return (
    <g>
      <path d="M-2,0 H-1.25 M1.25,0 H2" />
      <rect x={-1.25} y={-0.85} width={2.5} height={1.7} rx={0.45} className="dg-fill" />
      <path d="M-0.75,-0.3 l0.25,0.6 l0.25,-0.6 l0.25,0.6 l0.25,-0.6 l0.25,0.6 l0.25,-0.6" className="dg-thin" />
    </g>
  )
}

/** A vessel on a short stub: water at the bottom, the air cushion above it. */
function BladderTankSymbol({ visual }: { visual: PartVisual }) {
  const bottom = 0.45
  const height = 2.5
  const w = 0.9
  const fillH = (Math.max(0, Math.min(100, visual.waterPct ?? 0)) / 100) * height
  const clip = 'dg-vessel-clip'
  return (
    <g>
      <clipPath id={clip}>
        <rect x={-w} y={bottom} width={2 * w} height={height} rx={0.5} />
      </clipPath>
      {fillH > 0 && <rect x={-w} y={bottom} width={2 * w} height={fillH} className="dg-tank-water" clipPath={`url(#${clip})`} />}
      {fillH > 0 && fillH < height && <path d={`M${-w},${bottom + fillH} H${w}`} className="dg-surface" clipPath={`url(#${clip})`} />}
      <rect x={-w} y={bottom} width={2 * w} height={height} rx={0.5} className="dg-body" fill="none" />
      <path d={`M0,0 V${bottom}`} />
      <path d={`M${-w + 0.35},${bottom} v-0.3 M${w - 0.35},${bottom} v-0.3`} className="dg-thin" />
    </g>
  )
}

/** The drawing of a part, about its anchor. */
export function PartSymbol({ part, gridM, visual = {} }: { part: Part; gridM: number; visual?: PartVisual }): ReactNode {
  switch (part.type) {
    case 'mains':
      return <MainsSymbol visual={visual} />
    case 'tank':
      return <TankSymbol part={part} gridM={gridM} visual={visual} />
    case 'pump':
      return <PumpSymbol visual={visual} />
    case 'autoPump':
      return <AutoPumpSymbol visual={visual} />
    case 'valve':
      return <ValveSymbol visual={visual} />
    case 'checkValve':
      return <CheckValveSymbol visual={visual} />
    case 'reducingValve':
      return <ReducingValveSymbol visual={visual} />
    case 'stopper':
      return <StopperSymbol />
    case 'junction':
      return <JunctionSymbol />
    case 'tap':
      return <TapSymbol visual={visual} />
    case 'gardenTap':
      return <GardenTapSymbol visual={visual} />
    case 'shower':
      return <ShowerSymbol visual={visual} />
    case 'toilet':
      return <ToiletSymbol visual={visual} />
    case 'bladderTank':
      return <BladderTankSymbol visual={visual} />
    case 'house':
      return <HouseSymbol part={part} gridM={gridM} />
    case 'geyser':
      return <GeyserSymbol />
  }
}

/** A part's drawing put where the part sits: moved to its anchor, turned and mirrored. In grid squares, y up. */
export function PlacedSymbol({ part, gridM, visual, ghost }: { part: Part; gridM: number; visual?: PartVisual; ghost?: boolean }) {
  const turns = PART_KINDS[part.type].turns ? part.rot : 0
  return (
    <g
      transform={`translate(${part.x},${part.y}) rotate(${90 * turns}) scale(${part.flip ? -1 : 1},1)`}
      className={'dg-symbol' + (ghost ? ' dg-ghost' : '')}
      strokeWidth={CONFIG.drawing.partStrokeSquares}
    >
      <PartSymbol part={part} gridM={gridM} visual={visual} />
    </g>
  )
}

/** Where a part's drawing needs room on the panel icon, in squares: [minX, minY, width, height] y up. */
export const ICON_BOX: Record<PartType, [number, number, number, number]> = {
  mains: [-0.9, -0.9, 2.2, 1.8],
  tank: [-1.3, -0.2, 2.6, 2.8],
  pump: [-1.1, -0.9, 2.2, 2.1],
  autoPump: [-1.1, -0.9, 2.2, 2.7],
  valve: [-1.1, -0.8, 2.2, 1.8],
  checkValve: [-1.1, -0.6, 2.2, 1.7],
  reducingValve: [-1.1, -1.1, 2.2, 2.5],
  stopper: [-0.6, -0.7, 1.2, 1.4],
  junction: [-0.6, -0.6, 1.2, 1.2],
  tap: [-1.1, -0.9, 2.2, 1.9],
  shower: [-1.1, -1.3, 2.2, 1.9],
  gardenTap: [-1.1, -1.1, 2.4, 2.1],
  toilet: [-1.1, -1.1, 2.2, 2.2],
  bladderTank: [-1.2, -0.2, 2.4, 3.6],
  house: [-0.2, -0.2, 4.4, 3.4],
  geyser: [-2.1, -1.0, 4.2, 2.0],
}
