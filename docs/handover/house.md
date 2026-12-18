# Hand-over: whole houses

Branch: `claude/v1-autopump` (the pump-with-controller branch, brought up to date with `claude/v1-skeleton` first). Not deployed.

The aim: draw a whole house, with several toilets, showers, taps and a geyser, grouped inside a picture of a house so they sit out of the way of the supply side. Four things were added.

## Exact names, for writing a document by hand

All documents keep `schemaVersion` 1. A part is `{ id, type, x, y, rot, flip, name, props }`.

| Part type | Connection point ids | Settings (`props`), with defaults |
| --- | --- | --- |
| `toilet` | `in` (one square left of the anchor, like a tap) | `cisternL` 6, `flowAtRefLMin` 6 |
| `house` | none | `widthM` 10, `heightM` 5 |
| `tank` (changed) | `inlet`, `outlet` | the old four, and `inletRight` false |

- `toilet`: a click in the Test tab flushes it. `flowAtRefLMin` is the fill flow at `CONFIG.outletReferenceKPa` (300 kPa), like a tap's. It turns and mirrors like a tap.
- `house`: the anchor `(x, y)` is its **bottom left corner**. It grows to the right and up, in whole grid squares: `round(widthM / gridM)` across and `round(heightM / gridM)` up for the walls, and a roof above that rises `CONFIG.house.roofRiseM` (1.5 m). So at the usual 0.25 m grid the default house is 40 squares wide and 20 high, plus 6 for the roof. `heightM` is the height of the walls. Width may be 2 to 60 m and height 2 to 20 m (`CONFIG.house`). It does not turn and ignores `flip`. Its `name` is written inside it; a new one is named "House" (an empty name is drawn as "House" too).
- `tank.inletRight`: false puts `inlet` at the top left corner, as before. True puts it at the top right corner, on the same side as `outlet`. A document with no `inletRight` in a tank's settings is read as false, so every old document is unchanged. Mirroring a tank still swaps both sides.
- Test-tab state: `SimState.cisternToGoL` (litres still to go, by toilet id). It is an engine state field, never in the document.
- Engine: `engine.flushToilet(doc, state, partId)`. This is a change to the `Engine` contract, and `SimState` gains `cisternToGoL`.

## The toilet

- **Engine.** `network.ts` makes the toilet an `outlet` link with `cistern: true`. `hydraulics.ts` switches that link on while its litres to go are above zero (a tap is switched on by its own switch), and everything else about outlets applies: it needs a supply to pass anything, and an open outlet with no water lets shut-in water behind it run away.
- **Time.** `advance.ts` steps the litres to go like a tank volume. It lands exactly on the moment the cistern is full, takes the same litres however the time is cut up, and counts the error of the step against the cistern's volume. With no water reaching it the litres do not fall.
- **Click.** `flushToilet` gives a full cistern its whole volume to take in. While it is still refilling it returns the state it was given, and the Test tab adds no mark.
- **Words.** Readout while refilling: `filling, 3.2 L to go`, then the flow and the pressure behind it. With no water it reads `waiting for water` in the warning colour, and a finding `toilet-waiting` says so. When it is full the readout shows only the pressure. The timeline gets `Toilet flushed`; nothing when it finishes.
- **The pump with a controller.** A flush is a short draw: the pump starts in the same instant, runs while the cistern fills, and stops the stop delay after it is full, to the moment (`tests/sim/toilet.test.ts`).
- **Picture.** A cistern on the wall and a pan below it, in theme tokens only. The cistern shows its water, lower while it refills, with drops falling.

## The house outline

- **A picture only.** No connection points. `compile` makes no nodes for it, `looseEnds` finds nothing, the solution has `{ type: 'house' }` for it, and the findings never mention it. A test solves the sample with and without a house and gets the same pressures, pipes and findings.
- **Drawn first.** `Diagram.tsx` draws houses before every other part, and pipes, parts' names and connection points come after, so a house is behind everything.
- **Picking.** A house has a pick area over its whole outline, drawn before the other parts. Parts, points and pipes are drawn later, so a click inside the outline on one of them goes to it, and the house is picked only where nothing else is. Its name is inside, on the top left, in the text layer.
- **In the Test tab** it has no pick area at all, no readout and no switch.
- **Moving it does not move what is drawn inside it.** This is on purpose: the drawing shows real heights, and a part must never shift because a picture was moved. Move the house, then the parts, if you want them to follow.
- **Editing.** Dragged from the parts panel (group "Layout"), dragged on the drawing, selected, renamed, resized in Settings (limits as above, checked on screen and on saving), deleted. Turn is off for it (as for a tank), and Mirror is off. The key R does nothing, F says it cannot.
- **Limits.** `CONFIG.house` holds the size limits, the roof rise and the default name.

## Names of parts that are turned

**Cause.** `planLabels` tried one place for a name only, straight under the part, and left the name out when that place was inside any other part's outline. Parts two squares long that sit end to end along an upright pipe (check valves turned to point up, with their outlines touching) have the next part right under them, so every name but the lowest was left out. Turned parts made it likely, because an upright pipe puts the parts above one another and the name space is below. Pipes were not looked at at all, so a name could sit on a pipe that ran under the part.

**Fix.** A name tries four places in turn: under the part, to its right, to its left, above it. It takes the first that is free of other names, other parts, readouts and pipes (a pipe counts with its width and `CONFIG.drawing.nameClearSquares` to spare). Only if all four touch a pipe does it settle for the first that is free of names and parts, on the pipe. If none is free it is left out when zoomed out, as before; names asked for first (selected parts, parts with readouts) are always written. House outlines never block a name. The drawing stores no positions: `planLabels` returns, for each name, where it goes and which way the text runs from there.

Check valves in the sample are written exactly as before where nothing is in the way.

## The tank's inlet side

`tank.props.inletRight` (a yes or no, like `floatValve`). The inlet point moves to the top right, the float valve and its float are drawn on that side, and the pipes on the inlet follow when the setting is changed. The settings panel has "Inlet on the right (the same side as the outlet)".

## Checks

`npm run typecheck`, `npm test` and `npm run test:e2e` pass. New: `tests/sim/toilet.test.ts`, `tests/unit/house.test.ts`, three run tests in `tests/unit/test-run.test.ts`, and browser step 9 (drop a house outline and a toilet and a mains, join them, flush, see it fill and stop, with the house and the toilet picked inside the outline). Looked at in a browser: the toilet filling, a house with parts inside it, three stacked check valves turned up and left with every name written, and a tank with its inlet on the right.

## Not done, on purpose

- No sample project for this.
- A toilet cannot leak, run on or be left half flushed; it is flush, fill, shut.
- Parts do not belong to a house: no grouping, and no moving them together.

## A fix found afterwards: a full tank's float valve

A pump with a controller beside a full tank, with the mains then cut, started "by itself" at the end of any stretch of time with nothing touched. Cause: stepping time left the full tank a hair short of full (4e-10 L of rounding), and `floatOpening` then reported the float valve open by a hair. An open float valve is an open end, so the shut-in riser behind it counted as having a way out, lost its held pressure, and the controller read zero. Fix: a tank within 1e-9 of its capacity (as a fraction) has its float valve shut (`FLOAT_SHUT_FRAC` in `hydraulics.ts`). Test: `tests/sim/standby.test.ts` (it also checks that a half-full tank still makes the pump start at once).
