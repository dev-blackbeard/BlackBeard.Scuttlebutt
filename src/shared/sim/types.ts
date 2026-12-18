// The engine's contract: what the Test tab gives the engine and what it gets back. The engine is
// plain TypeScript with no screen code, and everything it returns is plain data.
//
// The shape of a run:
//
//   let state = initialState(doc)            // tank levels and switches as set in Setup
//   const now = solve(doc, state)            // flows and pressures at this instant
//   state = advance(doc, state, seconds)     // let simulated time pass
//   state = setControl(state, partId, true)  // a person flips a switch
//
// `solve` is a pure function of (doc, state): the same inputs give the same answer, so the
// scrubber can show any earlier moment by solving a stored state again.
//
// Signs. A pipe's flow is positive from its `a` end to its `b` end. A part's flow is positive in
// its ordinary direction: out of the mains, into a tank, through a pump or check valve from `in`
// to `out`, through a valve from `a` to `b`, out of a tap, through a geyser from `in` to `out`.
// Pressures are gauge pressures in kPa: 0 is open air.
//
// The mains switched off is an outage, not a closed valve: the street pipe has no pressure, gives
// no water, and takes water back if nothing stops it. That backflow is what a check valve on the
// mains is for, and the engine reports it. A closed valve is the Valve part.
import type { ProjectDoc } from '../model'

/** What a pump's controller remembers. */
export interface ControllerState {
  /** The controller has the pump running. */
  running: boolean
  /** How long the flow has been below the "flow has stopped" limit while running, in seconds. */
  lowFlowS: number
  /** Failure: the controller stopped the pump for lack of water. It stays stopped, even when water
   *  comes back, until it is reset or switched off and on. */
  failed: boolean
}

/** Everything that changes while a test runs. Small on purpose: it is what the scrubber stores. */
export interface SimState {
  /** Simulated seconds since the test started. */
  tS: number
  /** Litres in each tank, by part id. */
  tankVolumeL: Record<string, number>
  /** The position of each switch, by part id. True is on (mains, pump) or open (valve, outlet). */
  controls: Record<string, boolean>
  /**
   * The controller of each pump with a controller, by part id. The pump's own switch (in
   * `controls`) is the controller's power.
   */
  controllers: Record<string, ControllerState>
  /**
   * The head of water, in metres above the ground, that each connection point last had while
   * water reached it, by portKey. Water that is shut in (closed in with no way out) keeps its
   * pressure, and this is where that pressure is remembered. Points that were never supplied, or
   * whose water has since run away, have no entry.
   */
  heldHeadM: Record<string, number>
  /** Litres each toilet's cistern still has to take in, by part id. Zero (or no entry) when it is full. */
  cisternToGoL: Record<string, number>
  /** Litres of water each bladder tank holds, by part id. Zero (or no entry) when it is empty. */
  vesselWaterL: Record<string, number>
}

export type PipeStatus =
  /** Water is moving. */
  | 'flowing'
  /** Full and under pressure, but nothing is moving. */
  | 'still'
  /** Cut off from every supply: no pressure, no water to give. */
  | 'no-supply'

export interface PipeReading {
  /** Litres per minute, positive from the pipe's `a` end to its `b` end. */
  flowLMin: number
  /** Metres per second, same sign as the flow. */
  velocityMS: number
  status: PipeStatus
}

/** Pressure at a connection point, by portKey(ref). Null where there is no supply. */
export type PortPressures = Record<string, number | null>

export type PartReading =
  | { type: 'mains'; on: boolean; flowLMin: number; /** Water is coming back into the street. */ backflow: boolean }
  | {
      type: 'tank'
      volumeL: number
      levelPct: number
      /** In through the top inlet. */
      inletFlowLMin: number
      /** Out through the bottom outlet. Negative when water comes in through the outlet. */
      outletFlowLMin: number
      /** Net gain in litres per minute. */
      netFlowLMin: number
      /** The float valve has shut the inlet. */
      floatShut: boolean
      /** Spilling over the top, litres per minute. Only without a float valve. */
      overflowLMin: number
      /** Seconds until full or empty at the present rate. Null when the level is steady. */
      secondsToFull: number | null
      secondsToEmpty: number | null
    }
  | { type: 'pump'; on: boolean; flowLMin: number; /** Pressure added across the pump. */ boostKPa: number; /** On, with no water to pump. */ runningDry: boolean }
  | {
      type: 'autoPump'
      /** The switch: "auto" (true) or off (false). */
      power: boolean
      /** The pump is running. */
      running: boolean
      /** Powered, not in failure, and not running because the pressure is high enough. */
      standingBy: boolean
      /** In failure: it stopped for lack of water and waits for a reset. */
      failed: boolean
      flowLMin: number
      /** Pressure added across the pump. */
      boostKPa: number
      /** Pressure at its outlet. Null where there is none to read. */
      outletKPa: number | null
      /** The pressure at its outlet is shut-in water holding its pressure, not water being supplied. */
      holding: boolean
      startKPa: number
      stopDelayS: number
    }
  | { type: 'valve'; open: boolean; flowLMin: number }
  | {
      type: 'reducingValve'
      /** reducing: holding the pressure after it at its setting; open: passing freely, the pressure after it below its setting; shut: nothing passes. */
      state: 'reducing' | 'open' | 'shut'
      flowLMin: number
      /** Pressure at its inlet and outlet points; null where there is none to read. */
      beforeKPa: number | null
      afterKPa: number | null
      setKPa: number
    }
  | { type: 'checkValve'; flowLMin: number; /** Holding back water that is pushing the wrong way. */ holding: boolean }
  | { type: 'outlet'; open: boolean; flowLMin: number; /** Pressure behind the outlet. Null with no supply. */ pressureKPa: number | null }
  | {
      type: 'toilet'
      /** The cistern is refilling after a flush. */
      filling: boolean
      /** Litres the cistern still has to take in. Zero when it is full. */
      toGoL: number
      /** Flow into the cistern, litres per minute. Zero when it is full or no water reaches it. */
      flowLMin: number
      /** Pressure behind the toilet. Null with no supply. */
      pressureKPa: number | null
    }
  | {
      type: 'bladderTank'
      /** Litres of water held. */
      waterL: number
      volumeL: number
      /** The share of the vessel that is water, 0 to 100. */
      levelPct: number
      /** Pressure at its connection. Null where there is none to read (empty and nothing feeding it). */
      pressureKPa: number | null
      /** Flow into the vessel, litres per minute; negative when it is giving water out. */
      flowLMin: number
      prechargeKPa: number
      ratedKPa: number
    }
  | { type: 'house' }
  | { type: 'geyser'; flowLMin: number; inletPressureKPa: number | null }
  | { type: 'stopper' }
  | { type: 'junction' }

export type FindingCode =
  | 'tank-filling'
  | 'tank-draining'
  | 'tank-full'
  | 'tank-empty'
  | 'tank-overflowing'
  | 'mains-backflow'
  | 'check-valve-holding'
  | 'pump-running-dry'
  | 'pump-recirculating'
  | 'autopump-standing-by'
  | 'autopump-failed'
  | 'autopump-weak'
  | 'autopump-off'
  | 'autopump-cycling'
  | 'outlet-no-water'
  | 'toilet-waiting'
  | 'reducing-valve-holding'
  | 'reducing-valve-shut'
  | 'vessel-holding'
  | 'vessel-over-rated'
  | 'vessel-precharge-high'
  | 'vessel-draining'
  | 'vessel-empty'
  | 'no-supply'

/** One thing worth telling the person, in plain words, with the parts and pipes it is about. */
export interface Finding {
  code: FindingCode
  level: 'note' | 'warning'
  /** A full sentence, ready to show. */
  text: string
  partIds: string[]
  pipeIds: string[]
}

/** The whole system at one instant. */
export interface Solution {
  tS: number
  pipes: Record<string, PipeReading>
  parts: Record<string, PartReading>
  pressuresKPa: PortPressures
  findings: Finding[]
}

/** The engine. Implemented in src/shared/sim/index.ts. */
export interface Engine {
  /** Tank levels and switch positions as set in Setup, at time zero. */
  initialState(doc: ProjectDoc): SimState
  /** Flows and pressures for this state. Pure: no clock, no memory. */
  solve(doc: ProjectDoc, state: SimState): Solution
  /** Let `seconds` of simulated time pass. Steps are small inside, so the answer does not depend on how the time is cut up by the caller. */
  advance(doc: ProjectDoc, state: SimState, seconds: number): SimState
  /**
   * Let the controllers react to the state as it is now (a switch was just flipped, say), and
   * remember the pressure of any water now shut in. Returns the new state and what the
   * controllers did.
   */
  settle(doc: ProjectDoc, state: SimState): { state: SimState; events: ControllerEvent[] }
  /** Like `advance`, and also says when a controller started or stopped a pump by itself. */
  advanceWithEvents(doc: ProjectDoc, state: SimState, seconds: number): { state: SimState; events: ControllerEvent[] }
  /** Press the controller's Reset button. Only a controller in failure is changed; settle it afterwards. */
  resetController(state: SimState, partId: string): SimState
  /** Flush a toilet: its cistern now has its whole volume to take in. Does nothing while it is still refilling. */
  flushToilet(doc: ProjectDoc, state: SimState, partId: string): SimState
  /** Flip a switch. Returns a new state; unknown or unswitchable parts leave it unchanged. */
  setControl(state: SimState, partId: string, value: boolean): SimState
  /** Set a tank's volume, for "set to empty, half or full". Clamped to the tank's capacity. */
  setTankVolume(doc: ProjectDoc, state: SimState, partId: string, volumeL: number): SimState
}

// ------------------------------------------------------------------------- history for the scrubber

/** Something the person did, marked on the timeline. */
export interface TimelineEvent {
  tS: number
  /** For example "Mains off" or "Pump on". */
  label: string
  partId: string | null
  /** Nobody clicked: a pump's controller did it by itself. */
  byItself?: boolean
}

/** A controller started or stopped a pump by itself. `state` is the system just after. */
export interface ControllerEvent extends TimelineEvent {
  state: SimState
}

/** Everything that has happened in a test so far. Implemented in src/shared/sim/timeline.ts. */
export interface Timeline {
  /** The latest moment recorded. */
  readonly endS: number
  readonly events: readonly TimelineEvent[]
  /** Keep this state. States arrive in time order. */
  record(state: SimState): void
  /** Mark something the person did. */
  mark(event: TimelineEvent): void
  /** The stored state at or just before `tS`. */
  stateAt(tS: number): SimState
  /** Forget everything after `tS`: the person chose "Continue from here". */
  truncateAfter(tS: number): void
}
