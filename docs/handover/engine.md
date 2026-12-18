# Hand-over: step 1, the engine

Branch: `claude/v1-engine`.

## What was built

Everything is in `src/shared/sim/`. It is plain TypeScript: no DOM, no timers, no clock, no randomness.

| File | What it does |
| --- | --- |
| `index.ts` | `engine` (the `Engine` in `types.ts`), and the same functions by name: `initialState`, `solve`, `advance`, `setControl`, `setTankVolume`. Also `advanceWithTotals` and `createTimeline`. |
| `network.ts` | Turns a drawing into nodes and links, once per document object (kept in a `WeakMap`). Darcy-Weisbach friction and every other link's loss law. |
| `hydraulics.ts` | The solver for one state: heads at every connection point, flows in every link. |
| `linear.ts` | The linear solve inside it: reverse Cuthill-McKee numbering and a profile Cholesky factorisation. |
| `advance.ts` | Moves time on and changes the tank volumes. |
| `solution.ts` | Turns heads and flows into the `Solution`: pipe and part readings, pressures, findings. |
| `words.ts` | Flows, times and lists in plain words. |
| `timeline.ts` | `createTimeline(initial)` for the scrubber. |

### The model

- Every connection point is a node at its real height (`portElevationM`).
- **Pipe.** Darcy-Weisbach, using the bore from `doc.pipeSizes`, the length from `pipeLengthM` (never less than `CONFIG.sim.minPipeLengthM`) and the roughness from `CONFIG`. The friction factor is 64/Re up to Re 2000 and Swamee-Jain from Re 4000. Between the two it follows a cubic that matches both in value and in slope. At low flow the loss is exactly the laminar one, so it behaves all the way down to zero flow.
- **Valve** (a to b): when open, a loss of K = 0.3. When closed, the link is not there.
- **Check valve** (in to out): K = 2, and water passes forward only.
- **Geyser** (in to out): K = 5, in either direction.
- **Pump** (in to out): when on, it adds h = H0 (1 − (Q/Qmax)²) and passes forward only. When off, the link is not there.
- **Mains.** When on, its point is held at `pressureKPa`. When off, it is a one-way exit at its own height and zero pressure: it takes water back but gives none (DECISIONS 10).
- **Tank outlet.** While the tank has water in it, the outlet point is held at the head of the water surface, and water can go either way. An empty tank's outlet only receives water.
- **Tank inlet.** Discharges into open air at the height of the top, so it only takes water in.
  - With a float valve, it passes like a tap: `floatValveFlowAtRefLMin` (25 L/min) at 300 kPa. Over the last `floatTaperFrac` (2 %) of the capacity it closes evenly, to nothing at full.
  - Without a float valve, it is an open pipe end (K = 1). The surplus of a full tank is `overflowLMin`.
- **Tap, shower and garden tap.** Q = flowAtRefLMin × sqrt(p / 300 kPa) into open air at their own height. They never take water in.
- **K losses** are taken at the bore of the largest pipe joined to the part. All K values are in `CONFIG.sim.lossK`.
- **Supply.** Before solving, the engine finds every point that water can reach from a held head. It goes through links that would pass water that way: a check valve or pump forwards only, a pump only when it is on. Everything else has pressure `null`, zero flow and pipe status `no-supply`. Supplied pipes where nothing moves (below `stillBelowLMin`) are `still`.
- **The solver** is the global gradient method that EPANET uses.
  - Each link's loss is straightened at its present flow.
  - The flow balance at every node then becomes linear equations in the heads. Solve, update the flows, and repeat.
  - After that, every one-way element (check valve, pump, outlet, tank inlet, a mains that is off, an empty tank's outlet) is checked against the heads it sits between, opened or shut, and the solve is repeated until none changes.
  - A shut link keeps a tiny conductance (EPANET does the same), so a section held only by shut links still has a defined head.
  - Losses that go with the square of the flow are made straight below 0.01 L/min, so nothing divides by zero at zero flow.
  - The last answer for each network is the first guess for the next. This changes only how fast the answer is found, not the answer beyond the tolerance (1e-6 L/min).
- **Points above the water.** Air is not modelled. A point above the water that feeds it, with nothing moving through it, is shown with pressure `null` (no water reaches it), not as suction. If water is moving through such a point (a siphon, a pump's suction), its pressure is shown as 0.

### Time

- `advance` uses Heun's method: it solves at both ends of a step and takes the average.
- The difference between the two ends measures the step's error. A step is retaken shorter if that error is more than `stepErrorFrac` (2e-6) of a tank's capacity. Otherwise the next step may be up to four times longer, but never more than `maxStepS` (30 s).
- A step that would carry a tank past empty, past full, or into the band where its float valve closes is cut short to land exactly there. So events are never stepped over.
- Volumes never leave 0 to capacity. Anything a step carries past full is counted as overflow.
- `advanceWithTotals` also returns the litres that came in from the mains, went back into it, left through outlets and overflowed. The water-balance test uses it.

### Findings

Each finding is a sentence that names parts by `partLabel`:

- "Water is going back into the mains at 57 L/min." (`mains-backflow`, warning)
- "Pump is on but has no water to pump." (`pump-running-dry`, warning)
- "Pump is sending water round into Main tank, the tank it draws from, at 25 L/min." (`pump-recirculating`, warning). This is found by following the moving water upstream from the pump's inlet to the tanks it comes out of, and downstream from its outlet to see if it reaches one of them, through the inlet or the outlet.
- "Shower has no water." (`outlet-no-water`, warning, for an open outlet)
- "Main tank is filling at 28 L/min and will be full in 45 min." and "… is emptying at 14 L/min and will be empty in 1 h 28 min." (`tank-filling`, `tank-draining`)
- "Main tank is full." or "… is full and its float valve has shut." (`tank-full`), "Main tank is empty." (`tank-empty`, warning), "Main tank is overflowing at 3 L/min." (`tank-overflowing`, warning)
- "Bypass check valve is holding back water." (`check-valve-holding`). Holding means: shut, with water at a positive pressure on the outlet side, and the inlet side either without supply or at a lower head.
- "Nothing is supplying Shower, Basin hot tap and Kitchen cold tap." (`no-supply`, one finding listing the cut-off parts, with every such pipe in `pipeIds`)

## Tests (`tests/sim/`, 80 tests)

- `handworked.test.ts`: the cases asked for, with the arithmetic in comments:
  - one pipe from the mains to a tap;
  - gravity feed to a tap below a tank, and nothing to a tap above the water;
  - two tanks levelling, and a higher tank emptying into a lower one and stopping;
  - a check valve passing and holding;
  - a pump lifting to a tap 40 m up, reaching its shut-off head against a closed valve and no further, failing to reach a tap above that, and running dry;
  - a float valve shutting, checked at the moment it starts to close;
  - a tank with no float valve overflowing;
  - a section cut off by a closed valve.
- `sample.test.ts`: the seven stories (story 5 as it really is: see below).
- `time.test.ts`:
  - water balance over six hours with every kind of water in and out, closing to 1e-6 of the water moved;
  - an independent check against adding up `solve` flows second by second;
  - step independence on five networks, comparing one hour at once with 3600 calls of 1 s and 500 calls of 7.2 s;
  - speed.
- `awkward.test.ts`: dead ends, loops, the same pipe drawn twice, closed valves splitting the network, zero flow, a pump against a closed valve, a pump round its own bypass, pumps in series and side by side, tanks joined at the bottom (level, empty, full, cascading), gravity backflow into a mains that is off, zero-length and broken pipes, and every switch of the sample flipped. For each one it checks that the flow balances at every point to 1e-9 m³/s, and that every shut one-way element really is pushed backwards.
- `epanet.test.ts` with `epanet.ts`: the comparison below.
- `timeline.test.ts`: `record`, `mark` (in either order around `record`), `stateAt`, `truncateAfter`.

## Measured speed

Measured in the test run on this machine, averaged.

| Sample state | advance 10 s | advance 600 s |
| --- | --- | --- |
| At the start (mains filling the tank) | 0.19 ms | 2.2 ms |
| On the pump, two taps open | 0.16 ms | 1.4 ms |
| Transfer valve and garden tap open | 0.18 ms | 3.2 ms |

The limits are 4 ms and 50 ms. The test fails above 2 ms and 50 ms.

Larger drawings, measured with a one-off script (not a test). One solve, and an advance of 600 s, which includes the slow approach to full:

| Drawing | Solve | Advance 600 s |
| --- | --- | --- |
| A chain of 403 points | 0.7 ms | 16 ms |
| A 20 × 20 grid of junctions (421 points) | 0.8 ms | 16 ms |

Step independence on the sample: one hour at once and 3600 single seconds differ by at most 1.2e-5 % of a tank's capacity. The limit is 0.1 %.

## Compared with EPANET

`epanet-js` 0.9 (the OWA EPANET 2.2 toolkit) runs under vitest in Node without trouble. It is a dev dependency, used in tests only.

`tests/sim/epanet.ts` writes the engine's own compiled network out as an EPANET input file:

- held points become reservoirs;
- pipes become pipes;
- fittings become 1 mm pipes with the same minor loss, and check valves become CV pipes;
- pumps get a one-point curve, which EPANET fits to exactly the engine's curve;
- outlets and float-valve inlets become emitters.

It then compares every pipe flow and every pressure. The networks compared:

- one pipe and a tap;
- gravity feed;
- a loop with three outlets;
- a pump lifting 30 m;
- two mains, one shut out by a check valve (and then let in);
- two tanks joined at the bottom;
- the sample in four states: filling with all taps open, on the pump, mains and pump both on with the transfer open, and without its bypass check valve.

**The largest difference anywhere was 0.026 % of a flow (0.017 L/min) and 0.018 kPa.** The test allows 0.5 % or 0.02 L/min, and 0.5 kPa.

## Changed outside `src/shared/sim/` and `tests/sim/`

- `src/shared/config.ts`, `CONFIG.sim` only:
  - `maxStepS` is now 30 (it was 1). It still means the largest step the engine takes.
  - Added `minStepS`, `stepErrorFrac`, `minPipeLengthM`, `lossK`, `floatValveFlowAtRefLMin`, `floatTaperFrac`, `smoothBelowLMin`, `maxIterations`, `maxStatusRounds` and `flowToleranceLMin`.
- `package.json` and `package-lock.json`: `epanet-js` as a dev dependency.
- No change to `types.ts` or any other contract.

## The sample project: story 5 cannot be true of it

**Story 5 ("take out the mains check valve: the pump pushes water back into the street") does not happen in the sample as drawn.** SPEC section 8, step 4, will fail in the browser for the same reason.

- The bypass check valve `c-bypass` is drawn with `in` on the bypass valve side and `out` on the house side. It passes water from the mains towards the house only.
- The tank's inlet takes water in only, and the pump's suction comes from the tank.
- So with `c-mains` taken out, nothing the pump delivers into the house line can reach the mains side. `c-bypass` holds, and the engine reports exactly that: no backflow, and "Bypass check valve is holding back water."
- Backflow happens only with **both** `c-mains` and `c-bypass` taken out. Then, with the mains off and the pump on, about 57 L/min goes back into the street. This is test 5b.

The sample itself was not changed. The fix belongs to step 5 (sample tuning). Either the story and SPEC step 4 say to take out both check valves, or the sample gets a path from the house line to the mains side that `c-bypass` does not guard.

Other things noticed about the sample, all true to the plumbing:

- At the start the main tank fills at about 28 L/min: the float valve at about 380 kPa. It is full in about 45 min, not the "14 L/min, 2 h 50 min" used as an example in the brief. To change this, change `floatValveFlowAtRefLMin`.
- At the start the pump check valve shows as holding (the mains presses on its outlet side while the pump is off), so the findings strip shows "Pump check valve is holding back water." from the first moment. The Test tab may want to show check-valve notes more quietly.
- With the mains off, the main tank drains through the garden tap to empty in about 6 h. With the transfer valve open, the lower tank's float valve shuts after about 1 h 50 min.

## Not done, or worth knowing

- The geyser's volume and rated pressure are not used. Water passes straight through it. There is no hot water (SPEC section 4).
- A check valve opens at any forward push (no opening pressure). The mains has no supply-pipe loss: its point is held at exactly its pressure.
- When the pump is on but shut against a higher pressure, `boostKPa` shows its shut-off pressure.
- `setControl` only flips switches that are in `state.controls`, as the contract asks. `initialState` lists every one.
  - If the drawing changes during a test, a part added since `initialState` cannot be switched.
  - A new tank has no volume, so it counts as empty.
  - The Test tab should start from `initialState` again after an edit, or merge the new parts in.
- The warm start for `solve` keeps a little memory per compiled network. Results stay the same within the solver's tolerance (1e-6 L/min).
- Nothing with a screen was built, so nothing was looked at in a browser.
