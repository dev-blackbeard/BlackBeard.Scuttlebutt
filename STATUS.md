# Status

| Step (see [`PLAN.md`](PLAN.md)) | State |
| --- | --- |
| 0. Skeleton | Done: build, Worker, site password gate, database migration, deploy script, shared contracts, app shell with the two tabs as placeholders |
| 1. Engine | Done: the solver, time stepping, findings and the timeline; agrees with EPANET to within 0.03% ([hand-over](docs/handover/engine.md)) |
| 2. Projects | Done: the API, the projects page, and the project screen's loading, saving, undo and redo ([hand-over](docs/handover/projects.md)) |
| 3. Setup tab | Done: the drawing, the parts panel, drag, join, junction, inline fit, settings, loose ends ([hand-over](docs/handover/setup.md)) |
| 4. Test tab | Not started |
| 5. Sample tuned, browser test, deploy | Not started |

## What works today

- The site password gate, with tests.
- The app shell: header, and a project screen with the left tab panel and placeholder Setup and Test tabs.
- Projects: create, open, duplicate, rename and delete, stored in the database. Changes save by themselves, with undo and redo.
- The shared model, each part's connection points, reading a document from outside, and the sample project as data, with tests.
- The Setup tab: build a system by dragging parts and clicking to join them. The drawing is ready for the Test tab to drive.
- BlackBeard branding: the mark in the header, on the password page and in the browser tab, and a splash when the app opens (`?splash` shows it again).
- The public check on every commit and push.

## Known gaps

- Nothing is simulated on screen yet: the engine is in, the Test tab is not.
