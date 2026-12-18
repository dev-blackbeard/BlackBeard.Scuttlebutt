// The project document: the whole drawing as plain data. This file is the contract between the
// editor, the engine and the API. Change it only with care, and bump SCHEMA_VERSION when a stored
// document would no longer read.
//
// Coordinates. The drawing is a side-on view. `x` runs to the right and `y` runs UP, both in grid
// squares, and y = 0 is the ground line. One square is `doc.gridM` metres. So a part's height
// above the ground in metres is y * gridM: height on the drawing is real height.
import { CONFIG } from './config'

export const SCHEMA_VERSION = 1

export type PartType = 'mains' | 'tank' | 'pump' | 'autoPump' | 'valve' | 'checkValve' | 'reducingValve' | 'stopper' | 'junction' | 'tap' | 'shower' | 'gardenTap' | 'toilet' | 'bladderTank' | 'geyser' | 'house'
export const PART_TYPES: readonly PartType[] = ['mains', 'tank', 'pump', 'autoPump', 'valve', 'checkValve', 'reducingValve', 'stopper', 'junction', 'tap', 'shower', 'gardenTap', 'toilet', 'bladderTank', 'geyser', 'house']

/** The three kinds of outlet share one set of settings. */
export type OutletType = 'tap' | 'shower' | 'gardenTap'
export const OUTLET_TYPES: readonly OutletType[] = ['tap', 'shower', 'gardenTap']

export interface MainsProps {
  /** Pressure the supply holds at its connection, in kPa. */
  pressureKPa: number
  onAtStart: boolean
}
export interface ReducingValveProps {
  /** The pressure it holds after itself, in kPa. */
  setKPa: number
}
export interface TankProps {
  capacityL: number
  /** Height of the water when full, in metres. The tank is a plain upright cylinder. */
  heightM: number
  /** Level when the test starts, 0 to 100. */
  startLevelPct: number
  /** A float valve on the inlet shuts it when the tank is full. Without one, the tank overflows. */
  floatValve: boolean
  /** The inlet (and its float valve) is at the top right, on the same side as the outlet. Left when false. */
  inletRight: boolean
}
export interface PumpProps {
  /** Pressure the pump adds with its outlet shut, in kPa. */
  shutOffKPa: number
  /** Flow with nothing to push against, in litres per minute. */
  maxFlowLMin: number
  onAtStart: boolean
}
/** A pump with a controller on it. The controller starts and stops the pump by itself. */
export interface AutoPumpProps {
  /** Pressure the pump adds with its outlet shut, in kPa. */
  shutOffKPa: number
  /** Flow with nothing to push against, in litres per minute. */
  maxFlowLMin: number
  /** The controller starts the pump when the pressure at its outlet falls below this, in kPa. */
  startKPa: number
  /** After the flow has stopped, the controller waits this long before it stops the pump, in seconds. */
  stopDelayS: number
}
export interface ValveProps {
  openAtStart: boolean
}
export interface OutletProps {
  /** Flow when fully open at CONFIG.outletReferenceKPa, in litres per minute. */
  flowAtRefLMin: number
  openAtStart: boolean
}
export interface GeyserProps {
  volumeL: number
  /** The pressure the geyser is rated for, in kPa. Shown beside its inlet pressure. */
  ratedKPa: number
}
/** A toilet: a click flushes it, and the cistern then takes in its volume of water and shuts itself. */
export interface ToiletProps {
  /** What the cistern holds, in litres. */
  cisternL: number
  /** Flow while it fills, at CONFIG.outletReferenceKPa, in litres per minute. */
  flowAtRefLMin: number
}
/** A pressure vessel with an air-charged bladder, teed into a pressurised line. */
export interface BladderTankProps {
  /** Total volume of the vessel, in litres: the air and the water together. */
  volumeL: number
  /** Air pressure with no water in the vessel, gauge, in kPa. */
  prechargeKPa: number
  /** The highest pressure the vessel is made for, gauge, in kPa. */
  ratedKPa: number
}
/** A picture of a house. It has no connection points and the engine ignores it. */
export interface HouseProps {
  widthM: number
  /** Height of the walls in metres. The roof rises above this. */
  heightM: number
}
export type NoProps = Record<string, never>

export interface PropsByType {
  mains: MainsProps
  tank: TankProps
  pump: PumpProps
  autoPump: AutoPumpProps
  valve: ValveProps
  checkValve: NoProps
  reducingValve: ReducingValveProps
  stopper: NoProps
  junction: NoProps
  tap: OutletProps
  shower: OutletProps
  gardenTap: OutletProps
  toilet: ToiletProps
  bladderTank: BladderTankProps
  geyser: GeyserProps
  house: HouseProps
}

export type Rotation = 0 | 1 | 2 | 3

interface PartBase<T extends PartType> {
  id: string
  type: T
  /** Where the part's anchor sits, in grid squares. See parts.ts for each part's anchor. */
  x: number
  y: number
  /** Quarter turns anticlockwise. Tanks do not turn. */
  rot: Rotation
  /** Mirrored left to right, before turning. */
  flip: boolean
  /** A name the user gave it. Empty means "use the part's ordinary name". */
  name: string
  props: PropsByType[T]
}
export type Part = { [T in PartType]: PartBase<T> }[PartType]
export type PartOf<T extends PartType> = Extract<Part, { type: T }>

export type PipeSize = 'thin' | 'thick'
export const PIPE_SIZES: readonly PipeSize[] = ['thin', 'thick']

/** One connection point on one part. Port ids for each part type are listed in parts.ts. */
export interface PortRef {
  partId: string
  portId: string
}
export interface GridPoint {
  x: number
  y: number
}
export interface Pipe {
  id: string
  a: PortRef
  b: PortRef
  size: PipeSize
  /** Corners the pipe passes through between its ends, in order from a to b. */
  via: GridPoint[]
  /** A typed length in metres. Null means "use the length as drawn". */
  lengthM: number | null
}

export interface PipeSizeSpec {
  /** The size as it is named in the shop, in mm. */
  nominalMm: number
  /** Inside diameter, in mm. */
  boreMm: number
}

export interface ProjectDoc {
  schemaVersion: number
  /** Metres per grid square. */
  gridM: number
  pipeSizes: Record<PipeSize, PipeSizeSpec>
  parts: Part[]
  pipes: Pipe[]
}

export interface ProjectSummary {
  id: string
  name: string
  description: string
  /** Rises by one on every save. A save must carry the version it was based on. */
  version: number
  createdAt: string
  updatedAt: string
}
export interface Project extends ProjectSummary {
  doc: ProjectDoc
}

export function blankDoc(): ProjectDoc {
  return {
    schemaVersion: SCHEMA_VERSION,
    gridM: CONFIG.drawing.gridM,
    pipeSizes: { thin: { ...CONFIG.pipeSizes.thin }, thick: { ...CONFIG.pipeSizes.thick } },
    parts: [],
    pipes: [],
  }
}

export function defaultProps<T extends PartType>(type: T): PropsByType[T] {
  return { ...CONFIG.partDefaults[type] } as PropsByType[T]
}

export function newPart<T extends PartType>(type: T, id: string, x: number, y: number, patch: Partial<Omit<PartBase<T>, 'id' | 'type' | 'x' | 'y'>> = {}): PartOf<T> {
  return { id, type, x, y, rot: 0, flip: false, name: type === 'house' ? CONFIG.house.defaultName : '', props: defaultProps(type), ...patch } as unknown as PartOf<T>
}

/** A part that is only a picture: no connection points, and the engine ignores it. */
export const isPicture = (part: Part): boolean => part.type === 'house'

export const isOutlet = (part: Part): part is PartOf<OutletType> => (OUTLET_TYPES as readonly string[]).includes(part.type)

/** The parts a person can switch in the Test tab, and what "true" means for each. */
export const CONTROLLABLE: Partial<Record<PartType, { on: string; off: string }>> = {
  mains: { on: 'On', off: 'Off' },
  pump: { on: 'On', off: 'Off' },
  autoPump: { on: 'Auto', off: 'Off' },
  valve: { on: 'Open', off: 'Closed' },
  tap: { on: 'Open', off: 'Closed' },
  shower: { on: 'Open', off: 'Closed' },
  gardenTap: { on: 'Open', off: 'Closed' },
}

/** The position of each switch when a test starts, taken from the settings made in Setup. */
export function controlAtStart(part: Part): boolean | null {
  switch (part.type) {
    case 'mains':
    case 'pump':
      return part.props.onAtStart
    case 'autoPump':
      // Its switch is its power, and it starts on "auto".
      return true
    case 'valve':
    case 'tap':
    case 'shower':
    case 'gardenTap':
      return part.props.openAtStart
    default:
      return null
  }
}
