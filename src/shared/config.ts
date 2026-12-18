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

  /** The splash shown when the app opens (src/app/brand). */
  splash: {
    /** One line under the name. */
    tagline: 'A plumbing simulator for home water backup',
    /** How long the picture takes to draw itself in. */
    runMs: 1500,
    /** How long it then rests before it clears. */
    holdMs: 550,
    /** How long it takes to clear, and to clear when someone skips it. */
    fadeMs: 350,
    /** For people who ask their device for less motion: shown still, for this long. */
    stillMs: 900,
    /** The longest the splash waits for the heading font before it starts anyway. */
    fontWaitMs: 400,
    /** Kept in the tab's own storage, so the splash shows once per tab and not on every reload. */
    seenKey: 'scuttlebutt.splash.seen',
    /** Add this to the address (`?splash`) to see the splash again. */
    replayParam: 'splash',
  },

  /** The browser tab icon: the mark on a tile of the page colour (worker/index.ts serves it). */
  brandIcon: {
    background: '#0C1E31',
    foreground: '#FFFFFF',
    cacheSeconds: 86_400,
  },

  /** Screen layout. Window classes follow Material Design 3 / Android window size classes (read at
   *  developer.android.com, "Use window size classes"). Sizes are CSS pixels. */
  layout: {
    /** Compact width is below this many px (600). */
    compactWidthBelowPx: 600,
    /** Compact height is below this many px (480); with a touch screen it also means a phone on its side. */
    compactHeightBelowPx: 480,
    /** Expanded width starts here (840). */
    expandedFromPx: 840,
    /** Large width starts here (1200); the side panels open and the tab names show by default from here. Below it they start shut, and the person's choice is remembered. */
    largeFromPx: 1200,
    /** Smallest touch target anywhere (WCAG 2.2 SC 2.5.8, level AA). */
    targetMinPx: 24,
    /** Touch target on a phone: the stricter of Apple's 44 and Material's 48. */
    targetTouchPx: 48,
    /** Top bar height, and the Test tab's transport bar height on wide screens. */
    barHeightPx: 44,
    transportHeightPx: 56,
    /** Side panel widths: open, and collapsed to a rail. */
    sidePanelWidthPx: 300,
    sidePanelRailPx: 44,
    partsPanelWidthPx: 248,
    /** Phone findings sheet: the one-line height, how much of the screen it takes when open (dvh),
     *  and the side sheet width in landscape. */
    sheetPeekPx: 48,
    sheetOpenDvh: 50,
    sideSheetWidthPx: 320,
    /** A drag on the sheet's handle this long (px) opens or closes it. A tap does the same. */
    sheetDragPx: 24,
    /** Where each panel's open or closed state is kept on the device (the panel's name follows). */
    storagePrefix: 'scuttlebutt.panel.',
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

  /** The house outline: a picture only. Sizes in metres, whole grid squares once drawn. */
  house: {
    /** What a new house outline is called. */
    defaultName: 'House',
    widthMinM: 2,
    widthMaxM: 60,
    heightMinM: 2,
    heightMaxM: 20,
    /** How far the roof rises above the walls. */
    roofRiseM: 1.5,
  },

  /** The drawing. One grid square is `gridM` metres, both across and up. */
  drawing: {
    gridM: 0.25,
    /** The smallest and largest scale a project may set. */
    gridMMin: 0.05,
    gridMMax: 2,
    /** Size of one grid square on the screen at zoom 1, in pixels. */
    pxPerSquare: 28,
    /** How far the drawing may be zoomed out and in. */
    zoomMin: 0.12,
    zoomMax: 6,
    /** Each wheel notch multiplies the zoom by this much. */
    zoomPerNotch: 1.18,
    /** Empty space left around the drawing by "fit", in grid squares. */
    fitMarginSquares: 4,
    /** Room "fit" also leaves in pixels, because names and readouts keep their size on the screen and
     *  sit beside their parts: the right side has the most (readouts sit to the right of a part). */
    fitPadPx: { left: 24, right: 120, top: 24, bottom: 40 },
    /** Line widths, in grid squares. A thick pipe must look clearly thicker than a thin one. */
    pipeWidthSquares: { thin: 0.14, thick: 0.32 },
    partStrokeSquares: 0.075,
    /** A connection point: the dot, and how close the pointer must be to pick it, in grid squares. */
    portRadiusSquares: 0.17,
    portPickSquares: 0.4,
    /** How close the pointer must be to a pipe to pick it, in pixels on the screen. */
    pipePickPx: 9,
    /** A press that moves less than this is a click, not a drag, in pixels. */
    dragStartPx: 4,
    /** The same, for a finger (Android's touch slop is 8 dp). */
    touchSlopPx: 8,
    /** Text on the drawing, in pixels on the screen. It does not shrink when zoomed out. */
    labelFontPx: 12,
    /** A name stands this far from the side of its part, and this far clear of a pipe, in squares. */
    nameGapSquares: 0.3,
    nameClearSquares: 0.1,
    lengthFontPx: 11,
    /** While fingers are down, names and readouts are re-planned at most this often, in ms. */
    replanMs: 100,
    comfortablePxPerSquare: 15,
    /** Pipe lengths are hidden when the drawing is zoomed out further than this. */
    lengthsMinZoom: 0.3,
    /** Moving water: dash speed grows with flow between these, in grid squares per second. */
    flow: { fullFlowLMin: 60, slowSquaresPerS: 1.5, fastSquaresPerS: 9 },
    /** A pipe fitted with a valve keeps at least this much on each side of it, in grid squares. */
    inlineMinSideSquares: 1,
    /** A dropped part lands on a pipe if its drop point is within this many grid squares of it. */
    inlineReachSquares: 0.7,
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
    tank: { capacityL: 2500, heightM: 1.75, startLevelPct: 50, floatValve: true, inletRight: false },
    pump: { shutOffKPa: 450, maxFlowLMin: 70, onAtStart: false },
    autoPump: { shutOffKPa: 520, maxFlowLMin: 45, startKPa: 150, stopDelayS: 10 },
    valve: { openAtStart: true },
    checkValve: {},
    reducingValve: { setKPa: 300 },
    stopper: {},
    junction: {},
    tap: { flowAtRefLMin: 12, openAtStart: false },
    shower: { flowAtRefLMin: 9, openAtStart: false },
    gardenTap: { flowAtRefLMin: 18, openAtStart: false },
    toilet: { cisternL: 6, flowAtRefLMin: 6 },
    bladderTank: { volumeL: 24, prechargeKPa: 130, ratedKPa: 1000 },
    geyser: { volumeL: 150, ratedKPa: 400 },
    house: { widthM: 10, heightM: 5 },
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
    /** The speed the Test tab starts at. */
    defaultSpeed: 1,
    /** The most real time one frame may count, in milliseconds. A stalled or hidden tab then
     *  does not leap ahead when it wakes. */
    maxFrameMs: 100,
    /** The Test tab redraws at most this often, in milliseconds. The run itself moves on every frame. */
    redrawEveryMs: 33,
    /** The tank shortcuts: the share of the capacity each sets. */
    tankShortcuts: { empty: 0, half: 0.5, full: 1 },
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
      /** A pressure reducing valve that is fully open. */
      reducingValve: 2,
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
    /** The pump's automatic controller. */
    controller: {
      /** The start pressure is set by a screw on a real controller, within this range, in kPa. */
      startKPaMin: 150,
      startKPaMax: 300,
      /** Makers advise the pump's maximum pressure be at least this far above the start pressure, in kPa. */
      minHeadroomKPa: 100,
      /** Flow through the pump below this counts as "the water has stopped", in litres per minute. */
      flowStoppedBelowLMin: 1,
      /** The stop delay is never taken as less than this, in seconds, so a zero cannot make the
       *  pump start and stop without time passing. */
      minStopDelayS: 0.5,
      /** The most times the controller may change its mind inside one instant. */
      maxRoundsPerInstant: 6,
    },
    /** The bladder tank (a pressure vessel with an air-charged bladder). */
    vessel: {
      /** Its size may be set within this range, in litres. */
      volumeMinL: 2,
      volumeMaxL: 500,
      /** Atmospheric pressure, for Boyle's law in absolute pressure, in kPa. */
      atmosphereKPa: 101.325,
      /** The time step may not move more than this share of the vessel's volume. Smaller is more
       *  accurate and slower; this keeps the answer the same to a fraction of a percent whether
       *  the time is cut up finely or coarsely. */
      stepFrac: 0.004,
      /** A vessel with less water than this is empty, in litres. */
      emptyBelowL: 1e-9,
      /** The vessel's pressure may not run past this share of its volume being water (the air
       *  is squeezed to nothing there), so the numbers stay finite while the solver is looking. */
      maxWaterFrac: 1 - 1e-4,
      /** Below empty the solver is given a stiff spring this many times as steep as the curve
       *  at empty, so a step that would draw it past empty is pushed back. */
      emptySpringFactor: 20,
      /** A pump that is about to be started by falling pressure: the step lands where the
       *  pressure reaches this far below the start pressure, in kPa. */
      landBelowStartKPa: 0.01,
    },
    /** The solver. Below this flow, losses that grow with the square of the flow are taken as
     *  growing in proportion to it instead, so the solver behaves at zero flow. */
    smoothBelowLMin: 0.01,
    maxIterations: 80,
    maxStatusRounds: 30,
    /** A pressure reducing valve changes state only when the heads pass its setting by more than
     *  this, in metres, so it cannot chatter between states. */
    reducingValve: { setMinKPa: 50, setMaxKPa: 800, bandM: 0.005 },
    /** The solver stops when no flow changes by more than this between rounds, in L/min. */
    flowToleranceLMin: 1e-6,
  },

  /** A change is saved this long after the last edit. */
  autosaveDelayMs: 800,
  /** How many steps Undo remembers. */
  undoDepth: 100,
} as const
