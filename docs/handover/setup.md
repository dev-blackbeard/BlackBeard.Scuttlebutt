# Hand-over: step 3, the drawing and the Setup tab

Branch: `claude/v1-setup`.

## What was built

**The drawing** (`src/app/diagram/`)

- `Diagram.tsx`: one SVG component that draws a `ProjectDoc`, used by Setup now and by the Test tab later. Side-on view, y up, grid, ground line at y = 0, pan (drag the background), zoom (wheel, towards the pointer, plus `+` and `-` buttons), and `Fit`.
- `symbols.tsx`: a line drawing for every part (mains, tank with water level, pump on or off, valve open or closed, check valve with its arrow, stopper, junction, tap, shower, garden tap, geyser). Also used for the parts panel icons.
- Pipes follow `pipePath`; thin and thick are clearly different widths (`CONFIG.drawing.pipeWidthSquares`).
- Names and pipe lengths keep their size on the screen at any zoom. When there is no room at the present zoom a label that would sit on another is left out until you zoom in (`planLabels`). Readouts are never left out.
- `DiagramDemo.tsx`: made-up state for the sample project showing every Test-tab prop. See it at `/project/sample/setup?diagramDemo`.

**The Setup tab** (`src/app/setup/`)

- `edit.ts`: all editing as pure functions on `ProjectDoc`: add, drop, move, turn, mirror, reverse a check valve, delete, join, split a pipe with a junction, fit inline, route, settings, and reading typed numbers. Every result passes `parseDoc` (tests check this). Refusals throw `EditError` with a plain sentence.
- `SetupTab.tsx`: the three columns and all the pointer and key handling. Keeps a local draft while a part is dragged; `onChange` is called once per finished action.
- `PartsPanel.tsx`: the pipe size switch and the parts, grouped by `PART_GROUPS`, with drawing, label and hint.
- `Inspector.tsx`: settings of the selected part or pipe, or the project's grid scale and pipe sizes with nothing selected. Also the loose ends list.
- `fields.ts`: each part's settings with plain labels, units and limits.

**How it behaves**

- Drag a part from the panel onto the drawing; it lands on the grid. A click on a panel item (no drag) adds it in the middle of the view.
- Click a connection point, then another: a pipe in the chosen size, with square corners (stored in `via`). A rubber line follows the pointer and snaps to a nearby point. Click a point then a place along a pipe: the pipe is cut, a junction added, the new pipe ends on it. Esc, the Cancel pipe button, or a click on empty background cancels.
- A valve, check valve or stopper dropped on a pipe is fitted inline, turned to lie along that leg and facing the way the pipe runs (first end to second end). While dragging, the pipe lights up and the part is shown where it will go; if there is no room, the status line says so and the drop is refused.
- Select by clicking. Move by dragging (pipes follow and are re-routed). Turn (button, R), Mirror (button, F), Delete (button, Delete or Backspace), Reverse for a check valve. Undo and redo buttons use the props; the Ctrl+Z keys are not handled here.
- Typed numbers are checked when you leave the box or press Enter. Nonsense (negative, zero, not a number, too big) shows a sentence under the box and what was typed stays in it.
- Every pipe shows its length in metres (typed lengths are bold). Connection points with no pipe get a warning ring and are listed on the right; they are not errors.

## Choices worth knowing

- **Stopper dropped on a pipe.** The pipe ends at the stopper and the piece beyond it (towards the pipe's second end) is removed, because a stopper has one point and cannot cap both halves. The far part keeps its point and shows as a loose end. Undo brings it back.
- **Reverse a check valve** mirrors it and swaps its two points on the pipes, so no pipe moves on the drawing. **Mirror** (F) is different: the points swap sides and the pipes follow.
- **Junctions are tidied.** A junction left with no pipe after a delete is removed. Deleting a part removes its pipes, as asked; deleting a junction therefore removes its pipes too.
- A pipe is never made zero length: joining two points on top of each other, and fitting a valve so that a piece of pipe would have no length, are refused with a sentence.
- A single-point part (junction, stopper): click it to select it and also start a pipe from it; drag it to move it.
- A typed pipe length is shared out between the two pieces when a pipe is cut, in proportion to their drawn length.

## What was not built

- Touch gestures (pinch zoom, two-finger pan). Mouse and keyboard only.
- Multi-select, copy and paste, and a snap that moves a part onto a pipe it is dragged over (only parts dragged in from the panel fit inline).
- Editing the corners of a pipe by hand. Corners are always chosen by the router; pipes that touch a moved part are re-routed, others are left as they are.
- A browser test file. It was checked by hand in Chromium (sample, blank build from the parts panel, dragging, joining, inline fit, junction, moving, nonsense input, keys, zoom and pan) and by the unit tests.

## Changed outside my own files

- `src/shared/config.ts`: new values inside `CONFIG.drawing` only (pixels per square, zoom limits, line widths, picking sizes, label sizes, flow animation speeds, inline-fit room). Nothing else in it changed.
- No contract file (`model.ts`, `parts.ts`, `validate.ts`, `tabs.ts`) was touched. Nothing in `src/app/project/`, `src/app/pages/`, `worker/`, `src/app/test/` or `src/shared/sim/` was touched.

## Diagram props for the Test tab

Documented at the top of `src/app/diagram/Diagram.tsx`. In short:

| Prop | Use |
| --- | --- |
| `doc` | The project. Required. |
| `pipeStates` | By pipe id: `{ state: 'flowing' \| 'still' \| 'dry', flowLMin?, dir? }`. Flowing pipes show moving water, faster for more flow; `dir` 1 is first end to second end, -1 the other way. |
| `partStates` | By part id: `{ on?, open?, levelPct?, passing? }`. `on` for mains and pump, `open` for valve, tap, shower, garden tap, `levelPct` for a tank (0 to 100), `passing` for a check valve. |
| `readouts` | By part id: `{ lines, tone?: 'warning', side?: 'right' \| 'above' \| 'below' }`. |
| `highlight` | `{ parts?, pipes? }` by id, kind `'selected' \| 'warning' \| 'focus'`. Use `'warning'` for backflow. |
| `onPartClick`, `clickableParts`, `onPipeClick` | Clicks. Clickable parts get a pointer cursor. |
| `ref` | `{ fit(), screenToWorld(x, y), zoomBy(f) }`. |

Setup-only props the Test tab can ignore: `showLengths`, `showPorts`, `markLooseEnds`, `pointer`, `overlay`, `emptyHint`. Use the water colour tokens only for water and the warning token only for warnings; the drawing already does.

Control ids: `diagram.part.<id>`, `diagram.port.<partId>.<portId>`, `diagram.pipe.<id>`, `diagram.length.<pipeId>`, `diagram.fit`, `diagram.zoomIn`, `diagram.zoomOut`. Setup: `setup.part.<type>`, `setup.pipeSize.thin|thick`, `setup.undo`, `setup.redo`, `setup.turn`, `setup.mirror`, `setup.reverse`, `setup.delete`, `setup.status`, `setup.prop.<key>` (and `.error`), `setup.part.name`, `setup.pipe.length`, `setup.pipe.useDrawn`, `setup.pipe.size.thin|thick`, `setup.grid`, `setup.loose`, `setup.loose.count`.

## How to see it working

1. `npm install`, then `npm run dev`.
2. `/project/sample/setup`: the sample. Click parts and pipes, zoom with the wheel, press Fit.
3. `/project/blank/setup`: an empty project. Drag Mains and Tap onto the drawing, click the mains point then the tap point, then drag a Valve onto the pipe. Click a tank's inlet then a place on a pipe to make a junction.
4. `/project/sample/setup?diagramDemo`: the Test-tab props on the sample.
5. `npm run typecheck` and `npm test` both pass (`tests/unit/edit.test.ts` for the editing, `tests/unit/diagram.test.ts` for the view and labels).

In the dev app the project screen's undo and redo are placeholders, so the Undo and Redo buttons stay greyed there until the projects work lands.

> Layout note: the parts panel is now a tile grid, the help sentence is behind a "?", and the settings panel collapses. See [layout.md](layout.md).
