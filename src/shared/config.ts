// Every tunable value in one place. Nothing here is a secret, and nothing here belongs to one
// machine or one account: those live in Worker secrets and in ignored local files.
export const CONFIG = {
  appName: 'Scuttlebutt',

  /** The site password gate (worker/gate.ts). */
  gate: {
    cookieName: 'scuttlebutt_gate',
    maxAgeDays: 30,
    /** A wrong guess costs this long before the answer comes back. */
    wrongPasswordDelayMs: 700,
    /** After this many wrong guesses from one address inside the window, guesses are refused. */
    maxWrongAttempts: 10,
    attemptWindowMinutes: 15,
  },

  /** Limits the API enforces on what it stores. */
  limits: {
    nameMax: 80,
    descriptionMax: 600,
    maxParts: 400,
    maxPipes: 600,
    maxDocBytes: 400_000,
    maxProjects: 200,
  },

  /** The drawing. One grid square is `gridM` metres, both across and up. */
  drawing: {
    gridM: 0.25,
    /** The smallest and largest scale a project may set. */
    gridMMin: 0.05,
    gridMMax: 2,
  },

  /** The two pipe sizes a project starts with. Bore is the inside diameter the water sees. */
  pipeSizes: {
    thin: { nominalMm: 15, boreMm: 13.6 },
    thick: { nominalMm: 22, boreMm: 20.2 },
  },
  /** Smooth pipe (copper or plastic): roughness of the inside wall. */
  pipeRoughnessMm: 0.0015,

  /** What a part is given when it is dropped onto the drawing. */
  partDefaults: {
    mains: { pressureKPa: 400, onAtStart: true },
    tank: { capacityL: 2500, heightM: 1.75, startLevelPct: 50, floatValve: true },
    pump: { shutOffKPa: 450, maxFlowLMin: 70, onAtStart: false },
    valve: { openAtStart: true },
    checkValve: {},
    stopper: {},
    junction: {},
    tap: { flowAtRefLMin: 12, openAtStart: false },
    shower: { flowAtRefLMin: 9, openAtStart: false },
    gardenTap: { flowAtRefLMin: 18, openAtStart: false },
    geyser: { volumeL: 150, ratedKPa: 400 },
  },
  /** A tap's "flow when fully open" is quoted at this pressure. */
  outletReferenceKPa: 300,

  /** Water, and the pull of the earth. */
  physics: {
    densityKgM3: 998,
    gravityMS2: 9.81,
    kinematicViscosityM2S: 1.0e-6,
  },

  /** The live simulation. */
  sim: {
    /** The largest step of simulated time the engine takes at once, in seconds. Steps are made
     *  smaller wherever levels change quickly, and land exactly on a tank becoming full or empty. */
    maxStepS: 30,
    /** The smallest step the engine will take, in seconds. */
    minStepS: 0.001,
    /** How far one step's estimate of a tank's volume may be out, as a fraction of its capacity. */
    stepErrorFrac: 2e-6,
    /** Speeds offered on the transport bar: simulated seconds per real second. */
    speeds: [1, 10, 60, 600],
    /** A snapshot is kept for the scrubber this often, in simulated seconds. */
    snapshotEveryS: 5,
    /** Flows smaller than this are shown as still, in litres per minute. */
    stillBelowLMin: 0.05,
    /** A pipe shorter than this is treated as this long, so a zero length cannot divide by zero. */
    minPipeLengthM: 0.05,
    /** Pressure loss through fittings, as a number of velocity heads (K), at the bore of the
     *  largest pipe joined to the part. */
    lossK: {
      valveOpen: 0.3,
      checkValve: 2,
      geyser: 5,
      /** A pipe end pouring into open air: a tank inlet with no float valve, an empty tank, or
       *  water going back into a mains that is off. */
      openEnd: 1,
    },
    /** A float valve fully open passes this flow at CONFIG.outletReferenceKPa, like a tap. */
    floatValveFlowAtRefLMin: 25,
    /** The float valve closes gradually over this last part of the tank's capacity, so it does
     *  not chatter open and shut. */
    floatTaperFrac: 0.02,
    /** The solver. Below this flow, losses that grow with the square of the flow are taken as
     *  growing in proportion to it instead, so the solver behaves at zero flow. */
    smoothBelowLMin: 0.01,
    maxIterations: 80,
    maxStatusRounds: 30,
    /** The solver stops when no flow changes by more than this between rounds, in L/min. */
    flowToleranceLMin: 1e-6,
  },

  /** A change is saved this long after the last edit. */
  autosaveDelayMs: 800,
  /** How many steps Undo remembers. */
  undoDepth: 100,
} as const
