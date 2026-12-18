# Status

| Step (see [`PLAN.md`](PLAN.md)) | State |
| --- | --- |
| 0. Skeleton | Done: build, Worker, site password gate, database migration, deploy script, shared contracts, app shell with the two tabs as placeholders |
| 1. Engine | Done: the solver, time stepping, findings and the timeline; agrees with EPANET to within 0.03% ([hand-over](docs/handover/engine.md)) |
| 2. Projects | Done: the API, the projects page, and the project screen's loading, saving, undo and redo ([hand-over](docs/handover/projects.md)) |
| 3. Setup tab | Done: the drawing, the parts panel, drag, join, junction, inline fit, settings, loose ends ([hand-over](docs/handover/setup.md)) |
| 4. Test tab | Done: the live run on the drawing, switches, tank shortcuts, speeds, the scrubber, findings in plain words ([hand-over](docs/handover/test.md)) |
| 5. Sample tuned, browser test, deploy | Done: `npm run test:e2e` walks the main story in a browser (8 steps); version 1 is deployed |
| 6. Pump with a controller | Done on branch `claude/v1-autopump`, not deployed: the new part, shut-in water that keeps its pressure, a second sample, the browser test has 13 steps ([hand-over](docs/handover/autopump.md)) |
| 7. Whole houses | Done on branch `claude/v1-autopump`, not deployed: the toilet, the house outline, names beside parts that are turned, the tank's inlet side ([hand-over](docs/handover/house.md)) |
| 8. Bladder tank | Done on branch `claude/v1-autopump`, not deployed: the part, Boyle's law, time stepping that is stable at any speed, findings, the browser test has 15 steps ([hand-over](docs/handover/bladder.md)) |
| 9. Pressure reducing valve | Done on branch `claude/v1-autopump`, not deployed: the part, its three states, the pump dropping out when the mains returns, the browser test has 16 steps ([hand-over](docs/handover/reducing-valve.md)) |
| 9. Layout and phones | Done on branch `claude/v1-layout`, not deployed: one top bar, a fixed slot for findings and settings, compact Setup tiles, a phone layout for the sign-in page, project list and Test, text never overlaps text and a phone opens big drawings readable; the browser test has 20 steps ([hand-over](docs/handover/layout.md)) |

## What works today

- The site password gate, with tests.
- The app shell: header, and a project screen with the left tab panel and the Setup and Test tabs.
- Projects: create, open, duplicate, rename and delete, stored in the database. Changes save by themselves, with undo and redo.
- The shared model, each part's connection points, reading a document from outside, and the sample project as data, with tests.
- The Setup tab: build a system by dragging parts and clicking to join them.
- The Test tab: the system runs live. Click the mains, the pump, valves and taps to switch them; click a tank to set its level; speed time up to 600x; drag the scrubber back and carry on from any earlier moment. Findings say in plain words what the water is doing and what is wrong.
- A pump with a controller: it starts itself when the pressure falls and stops itself when the flow has stopped; the second sample ("House with automatic pump") tells the story; "Add a sample project" lets the person choose.
- A toilet that flushes on a click and refills; a house outline to group parts in; a tank whose inlet may be on the right.
- A pressure reducing valve that holds the pipes after it at a setting, so a pump gives way when the mains comes back.
- A bladder tank (air-cushion pressure vessel): charges from its supply, serves the taps as pressure falls, and lets the pump with a controller start late and rest between uses.
- Water shut in with no way out keeps its pressure and is drawn as still.
- BlackBeard branding: the mark in the header, on the password page and in the browser tab, and a splash when the app opens (`?splash` shows it again).
- The public check on every commit and push.

## Known gaps

- Layout: several published sources could not be read in the build environment and are listed as to-be-confirmed in `DECISIONS.md` section 18. The phone layout has not been tried on a real phone (safe areas, field zoom). No home-screen manifest yet.

- No pass or fail checks on pressure at the geyser and showers yet (SPEC section 9). The pressures are shown; nothing judges them.
- The geyser is a pass-through: its volume and heating are not modelled.
- The Test tab's view starts at the fitted drawing each time the tab opens; pan and zoom are not remembered.
- `?diagramDemo` in the address still shows the drawing's development page.
