# Hand-over: step 4, the Test tab

Branch: `claude/v1-test`.

## What was built

- `src/app/test/run.ts`: the live run, plain TypeScript. Start, `tick(realMs)`, speed, play, pause, flip a switch, set a tank to empty, half or full, scrub, continue from here, back to now, reset. Every change a person makes is marked on the timeline ("Mains off", "Pump on", "Garden tap opened", "Main tank set to empty"). `runFor(doc)` keeps the run in a `WeakMap` against the document object.
- `src/app/test/view.ts`: the engine's answer turned into the Diagram's props: pipe water, part states, readouts, warning highlights, which parts can be clicked.
- `TestTab.tsx`, `Findings.tsx`, `Transport.tsx`, `test.css`: the screen.
- `tests/unit/test-run.test.ts`: 18 tests of the run and the view.
- `tests/e2e/run.mjs`: the browser test of the main story (SPEC section 8, steps 1 to 7), run by `npm run test:e2e`. It applies the migrations to a throwaway folder, starts the app on a free port, drives it with Playwright, and cleans up. Set `E2E_SHOTS=1` to keep its screenshots (they are in the throwaway folder; the folder's name is printed).

## How it behaves

- The run starts playing at 1x. Each animation frame moves simulated time on by real time times speed. One frame counts at most `CONFIG.sim.maxFrameMs` of real time. The screen is redrawn at most every `CONFIG.sim.redrawEveryMs`; the run moves on every frame. Measured in Chromium at 600x on the sample with two outlets open: 60 frames a second, longest frame 33 ms.
- Leaving the tab pauses the run. Coming back with the same document object shows the same moment, paused. A changed drawing gets a new run from its start. **Undo in Setup that brings back the very same document object also brings back its old run**, still paused. Use Reset to start again.
- Scrubbing back pauses and shows the earlier moment. Switches and tank shortcuts are locked there. "Continue from here" drops what came after and plays on. "Back to now" stays paused. Dragging the scrubber to the end is the present again. Reset clears the timeline.
- Clicking a tank opens a small menu: set to empty, half or full.
- Pipes: flowing (animated, with direction), still, and no supply (the Diagram's "dry").
- Readouts: tank litres, percent and time to full or empty; an open outlet's flow and pressure (closed: pressure only); the geyser's inlet pressure and its rating; the pump's flow when on ("no water" when dry); the mains' flow, "outage" when off, "back N L/min" on backflow.
- Warnings drawn on the drawing (amber): water back into the mains, a pump sending water round into its tank, a pump running dry, a tank overflowing. Hovering or clicking a finding highlights its parts; a click keeps it pinned.
- The findings strip shows warnings first. "Check valve is holding back water" notes are gathered under one line that opens.
- Space plays and pauses unless a field or button has the focus.
- Empty drawing: says so and links to Setup. What is not modelled is one quiet line under the transport bar.
- The same readouts are in a visually hidden list (`test.reading.<partId>`), for screen readers and the browser test.

## Changed outside my files

- `src/shared/config.ts`, `CONFIG.sim` only: `defaultSpeed`, `maxFrameMs`, `redrawEveryMs`, `tankShortcuts`.
- Nothing else. The Diagram, the engine, `tabs.ts` and the Setup tab are untouched.

## Not built

- No pass or fail checks on pressure (SPEC section 9).
- The Diagram has no view fixed to the Test tab: pan and zoom start at the Diagram's own fit each time the tab opens.
- The mains' and pump's readouts sit above the part; on a very crowded drawing a label can still sit near another.

## How to see it working

1. `npm install`, `npm run migrate:local`, `npm run dev`. Open the sample, then the Test tab.
2. Click the mains, the pump, valves and taps. Click a tank. Set the speed to 600x. Drag the scrubber back, then "Continue from here".
3. `npm run typecheck`, `npm test` and `npm run test:e2e`.

> Layout note: the findings strip, the help sentences and the "not modelled" line described above moved in the layout work: findings are a right-hand panel (a sheet on a phone), the sentences are behind the "?" in the transport bar. See [layout.md](layout.md).
