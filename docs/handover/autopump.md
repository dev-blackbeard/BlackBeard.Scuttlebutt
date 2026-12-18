# Hand-over: the pump with a controller

Branch: `claude/v1-autopump`. Not deployed.

The question it exists to answer: "when I cut the mains, does the pump kick in?", and in particular whether a check valve between the mains line and the pump's outlet stops the controller from seeing the pressure drop.

## What was built

- **A new part, `autoPump` ("Pump with controller").** One part with ports `in` and `out`, like the pump. It is in the Setup parts panel beside "Pump". Its settings are shut-off pressure (520 kPa), flow with the outlet open (45 L/min), start pressure (150 kPa) and stop delay (10 s), in `CONFIG.partDefaults.autoPump`. Its Test switch is its power: "auto" (the start) or "off". The plain pump is unchanged.
- **Shut-in water keeps its pressure** (engine; see below). This is what makes the question answerable.
- **The controller** (`src/shared/sim/controller.ts`), start, stop, and stop for lack of water.
- **A second sample**, "House with automatic pump", and samples as a list with keys. A migration makes the "added" mark per sample. "Add a sample project" lets the person choose.
- The pump's picture: the pump with a controller box on top. The box has three lights, like the real controller: Power (left), Failure (middle) and On (right). Running: On lit and the pump filled. Standing by: Power only. Failure: Failure lit in the warning colour, box outlined in it. Switched off: dimmed with a bar across. Readouts say the same in words ("Stopped: no water." "Click to reset."). No new colours.
- Marks on the timeline for what the controller does by itself ("Pump started by itself", "Pump stopped: no flow", "Pump stopped: no water"), drawn in the water colour, not the colour of the person's marks, with "(nobody clicked)" in the tooltip.

## How it behaves

### Shut-in water

`hydraulics.ts`, after the supply search. A point with no supply has a *way out* if water could run from it to an open end: an open tap, shower or garden tap; a tank inlet whose float valve is open (or a tank with no float valve); a mains that is off; an empty tank's outlet. The search goes back from those ends through every link that is in use: forward through anything, backward only through links that pass both ways (pipes, valves, geyser). Reaching a supplied point is not a way out.

- **No way out: shut in.** Its pressure is what it last had while supplied, kept in `SimState.heldHeadM` (head in metres, by connection point). Pipes read `still`, there is no "nothing is supplying" finding, and a check valve with such water on its outlet side is "holding".
- **A way out: run away.** No pressure, pipes `no-supply`, as before. The remembered pressure is forgotten at once, so closing the tap again does not bring it back.
- **Never supplied:** pressure `null`, pipes still.
- **Joined bodies.** Points joined by two-way links are one body of water with one head, the highest remembered in it. A check valve from one shut-in body to another lets the lower take the higher head. A check valve from shut-in water into a supplied point lets it fall to that supply's head, never above it. These rules are written down in `hydraulics.ts` and DECISIONS 14.
- **Where it is remembered.** `initialState`, `advance` and `settle` record the head of every supplied point. A switch that is flipped keeps the last record, which is why the Test tab settles after every flip.

### The controller

State, per pump, in `SimState.controllers`: `running`, `lowFlowS` (how long flow has been below 1 L/min while running), `failed`.

- **Start:** powered, not running, water at the inlet, and the pressure at its outlet (held pressure if shut in; zero if there is none or it is unknown) below the start pressure. It starts at once: the same instant is solved again.
- **Stop:** the flow stays below `CONFIG.sim.controller.flowStoppedBelowLMin` (1 L/min) for the stop delay. `advance` cuts the step so it lands exactly on that moment (tested to 1e-9 s, and for four ways of cutting up the time). Then the instant is settled again, so the pump is off and the house is shut in at the pump's pressure.
- **No water to pump:** it stops the pump and goes into **failure** ("Pump stopped: no water"). It stays stopped, even when water comes back, until Reset (`engine.resetController`, then `settle`): then it tries again, and fails again if there is still no water (marks: "Pump reset", "Pump started by itself", "Pump stopped: no water"). Switching it off and on also clears the failure. In the Test tab a click on a part in failure is Reset; any other click toggles its power.
- **Start with no water:** a pump below its start pressure starts even if no water reaches it, and then fails: that is how a real one finds out.
- **Off:** the pump rests; nothing is remembered.
- **Not running:** the pump passes nothing, in either direction (the built-in check valve). Running, it is a pump, one way.
- **Instant loops.** Each instant is settled in at most `maxRoundsPerInstant` (6) rounds. Stopping needs the delay to run out, so it cannot flip back and forth within one instant.
- **A pump too weak for its start pressure** (its shut-off pressure plus what is at its inlet is not above the start pressure) stops after the delay and starts again in the same instant, every delay. Nothing is hidden: both marks are on the timeline, and the finding says why ("keeps starting again. It can only raise the pressure to 109 kPa, which is not above its start pressure of 150 kPa…").

### Findings and readouts

`autopump-standing-by` ("Pump is standing by: the pipes after it hold 529 kPa, above its start pressure of 150 kPa. It starts when the pressure falls, for example when a tap opens."; "are at" instead of "hold" when the water is supplied rather than shut in), `autopump-failed` (warning: "Pump has stopped: no water to pump. It stays stopped until it is reset. Click it to reset."), `autopump-weak` (warning: the maximum pressure is less than 100 kPa above the start pressure, even before it cycles), `autopump-off`, `autopump-cycling` (warning). The no-water and cycling findings are drawn as warnings on the drawing. Backflow into the mains, water going round into the pump's own tank, and holding check valves work for the new part. Running dry cannot happen to it: it stops instead, so there is no `pump-running-dry` for it.

### The second sample, and the true answer to story step 4

"House with automatic pump" is the first house with the pump replaced and the pump check valve removed. Everything else is as it was. What the engine says (tested in `tests/sim/autopump.test.ts`, walked in a browser in e2e steps 8a to 8e):

1. Mains on, tap open: the pump stands by, the mains feeds the house.
2. Taps closed, mains off: the pump stands by, "the pipes after it hold 388 kPa" (what the mains held, minus nothing). A tap opens: the pump starts at once and the house runs on the tank. The tap closes: the pump stops exactly 10 s later, and the house then holds 529 kPa, the pump's pressure (not the mains').
3. Both check valves deleted, mains off: the pump starts at once; about 43 L/min goes back into the street.
4. **Only the bypass check valve deleted, mains off: the pump starts at once and keeps running, at about 26 L/min, sending water round into its own tank.** The house and the tank inlet are joined (through the bypass valve and the tank fill valve), the inlet's float valve is open, so the water has a way out and there is no held pressure for the controller to see. It runs for as long as there is flow, and the flow never stops, so it never stops. Nothing goes into the street: the mains check valve holds. The tank's level stays where it was, because the pump takes out what it puts back. **If the tank is full** the float valve is shut, the house has no way out, it holds the mains' pressure, and the pump stays off.

## What changed outside the obvious files

Contract files (`PLAN.md` lists them). Each change was needed:

- `src/shared/sim/types.ts`: `SimState` has two new required fields, `controllers` and `heldHeadM`. New `ControllerState`, `ControllerEvent`, the `autoPump` part reading, four new finding codes. `TimelineEvent` has an optional `byItself`. `Engine` has three new functions: `settle(doc, state)` (let the controllers react to the state as it is and remember what the water holds), `advanceWithEvents`, and `resetController(state, partId)`. `advance`, `solve`, `initialState` keep their meaning.
- `src/shared/model.ts`: `autoPump` in the part types, its props, its switch (`CONTROLLABLE`, `controlAtStart`).
- `src/shared/parts.ts`: its label, ports, and a taller outline for the controller box.
- `src/shared/sample.ts`: the second sample, and the list `SAMPLES` with keys. The first sample's data is unchanged. `SAMPLE_NAME`, `SAMPLE_DESCRIPTION` and `sampleDoc` are still exported.
- `src/shared/api.ts`: `CreateBody.sample` (a sample's key; the first when left out).
- `src/shared/validate.ts`: one rule added: a start pressure must be within the controller's range. Otherwise it reads properties from the defaults, so the new part reads by itself. A document with no such part reads unchanged. There is no schema version bump.
- `src/shared/config.ts`: `partDefaults.autoPump` and `sim.controller` (the 1 L/min limit, the start pressure range, the 100 kPa headroom, the smallest stop delay used, the rounds per instant).
- `worker/api.ts` and `migrations/0003_samples_added.sql`: the mark is per sample, in a new table `samples_added`. The one old mark is copied to the first sample (`tank-and-pump`), so a database that has been through the first sample keeps it marked, and the second sample is added once the next time the list is asked for. The old table `sample_added` is left in place and no longer written, so an old Worker still running while the migration is applied does not break. A later migration can drop it. `POST /projects` with `from: "blank"` no longer writes a mark (it used to write the one mark whatever it made; the list always runs first, so nothing a person can do notices).
- `src/app/pages/Projects.tsx`: "Add a sample project" opens a dialog to choose which of the missing samples; the Create dialog lists each sample.
- `src/app/test/run.ts`, `view.ts`, `TestTab.tsx`, `Transport.tsx`, `test.css`: the engine's `settle` after every switch, events marked on the timeline, the new part's states and readouts, the longer "not modelled" line.
- `src/app/diagram/symbols.tsx`, `diagram.css`; `src/app/setup/fields.ts`.

## Tests

**`npm run typecheck`, `npm test` (237 tests in 16 files), `npm run test:e2e` (13 steps) all pass.**

- `tests/sim/shutin.test.ts` (10): holds the pressure when the mains is cut; for as long as time passes; loses it with a way out and does not get it back; unknown if never supplied; each kind of way out (mains off, open float valve, empty tank); a pump that is not running; two bodies joined; the old STATUS gap.
- `tests/sim/autopump.test.ts` (21): stands by, stays off with the mains cut and taps closed, starts when a tap opens, stops exactly on the delay and at the same moment however time is cut up, the delay starts again with new flow, off, failure that survives water coming back, Reset (with and without water), power off and on clears it, the maximum-pressure warning, both check valves out, only the bypass out (with and without a full tank), a weak pump cycles and is reported, same inputs same outputs, water never created or lost, the state survives a copy.
- `tests/unit/`: the part's ports, defaults and reading; both samples; the run marks what the controller did apart from what the person did; scrubbing brings the controller back; the switch.
- `tests/api/projects.test.ts`: both samples on first visit, each once; neither comes back; either added by hand; an unknown sample refused; and a database from before the second sample, built by running migration 0003 over the old mark: the first sample is not added again, the second is added once.
- `tests/e2e/run.mjs`: step 1 now opens the first sample by name (the list holds two). Steps 8a to 8e walk the second sample's story in a browser: standing by; mains cut, taps closed; a tap opens and the pump starts, with the timeline mark; the tap closes and the pump stops 10.00 s later; both check valves out; only the bypass one out; switched off; no water.

**Existing tests that changed:** none of their expectations. The shut-in rule leaves every earlier test as it was (the old "cut off by a closed valve" tests all have an open tap behind the valve, which is a way out). The old test list in `tests/api` changed because the list now holds two samples.

Looked at running in a browser (Setup and Test): the part in the parts panel and the inspector with its four settings, and the symbol in each state.

## Not built, or worth knowing

- The pressure of joined shut-in water, and of shut-in water that could fall into a supplied pipe, follow simple rules (above). A real system's answer depends on air in the pipes, which is not modelled.
- Shut-in water kept by a check valve is held perfectly, for ever. It does not leak.
- With the mains on and a body of shut-in water at a higher pressure than the mains, joined to the mains only through a check valve that faces it (the house after the pump has stopped, the mains restored), the engine treats the house as supplied by the mains and gives it the mains' pressure at once. A real house would keep the higher pressure until a tap lowered it.
- The stop delay is counted from the flow at the start of each step. A flow that crosses 1 L/min part-way through a step is noticed at the next step. Steps are at most 30 s, and are cut shorter wherever things change quickly; in the tests it makes no difference.
- The sample's controller is named "Pump" so the words read as the brief's examples ("Pump is standing by…") and so the label does not run into the garden tap's reading. A new part dropped in Setup is called "Pump with controller".
- The timeline keeps a state at each of the controller's starts and stops, so scrubbing to one shows it. Scrubbing to a moment between two kept states shows the earlier one, as before.
