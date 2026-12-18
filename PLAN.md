# How version 1 is built

What to build is in [`SPEC.md`](SPEC.md). Where it stands is in [`STATUS.md`](STATUS.md). Why things are the way they are is in [`DECISIONS.md`](DECISIONS.md).

## Steps

| Step | What | Depends on |
| --- | --- | --- |
| 0 | Skeleton: build, Worker, site password gate, database, deploy script, the shared contracts, first deploy (locked) | |
| 1 | Engine: solver, time stepping, timeline for the scrubber, tests, EPANET comparison | 0 |
| 2 | Projects: list, create, duplicate, rename, delete, the project screen's loading and saving, undo and redo | 0 |
| 3 | Setup tab: parts panel, drawing, drag, join, junction, inline fit, settings. Includes the drawing component the Test tab reuses | 0 |
| 4 | Test tab: live drawing, controls, flow animation, transport bar and scrubber, findings | 1, 3 |
| 5 | Sample project tuned against the engine, the browser test of the main story, README, deploy | 2, 3, 4 |

Steps 1, 2 and 3 run side by side, each on its own branch and in its own folders.

## Who owns which files

Work on a step stays inside its own files. A change outside them is kept as small as it can be and is named in the step's hand-over note.

| Step | Owns |
| --- | --- |
| 0 | `src/shared/*.ts` (the contracts), `worker/gate.ts`, `worker/index.ts`, `src/app/App.tsx`, `src/app/core.ts`, `src/app/app.css`, `scripts/`, the documents |
| 1 | `src/shared/sim/` (all but a careful hand on `types.ts`), `tests/sim/` |
| 2 | `worker/api.ts`, `migrations/` (new files only), `src/app/pages/`, `src/app/project/` (all but `tabs.ts`), `src/app/api.ts`, `tests/api/` |
| 3 | `src/app/setup/`, `src/app/diagram/`, `tests/unit/` for its own logic |
| 4 | `src/app/test/` |

## The contracts

These files are what lets the steps be built apart. They change only when a step cannot be done without it, and the change is named in the hand-over note.

- `src/shared/model.ts`: the project document.
- `src/shared/parts.ts`: each part's connection points and outline, and pipe lengths.
- `src/shared/validate.ts`: reading a document from outside.
- `src/shared/api.ts`: the API.
- `src/shared/sim/types.ts`: the engine and the timeline.
- `src/app/project/tabs.ts`: what the project screen hands to the Setup and Test tabs.
- `src/shared/sample.ts`: the sample project, used by tests as a fixture.

## Rules for every step

1. This repository is public. Read the section on that in [`CLAUDE.md`](CLAUDE.md) before the first commit.
2. `npm run typecheck` and `npm test` pass before anything is handed over.
3. Anything with a screen is looked at running in a browser before it is called done.
4. No values typed into the code that belong in `src/shared/config.ts`.
5. A hand-over note says what was built, what was not, what was changed outside the step's own files, and how to see it working.
