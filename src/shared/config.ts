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
    /** The largest step of simulated time the engine takes at once, in seconds. */
    maxStepS: 1,
    /** Speeds offered on the transport bar: simulated seconds per real second. */
    speeds: [1, 10, 60, 600],
    /** A snapshot is kept for the scrubber this often, in simulated seconds. */
    snapshotEveryS: 5,
    /** Flows smaller than this are shown as still, in litres per minute. */
    stillBelowLMin: 0.05,
  },

  /** A change is saved this long after the last edit. */
  autosaveDelayMs: 800,
  /** How many steps Undo remembers. */
  undoDepth: 100,
} as const
