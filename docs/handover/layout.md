# Hand-over: layout for wide screens and phones

Branch: `claude/v1-layout`. Reasons and sources: [`DECISIONS.md`](../../DECISIONS.md) section 18. Pictures: [`docs/handover/layout/`](layout/) (the sample project only).

## What changed

| Before | Now |
| --- | --- |
| Two full-width bars (name and Log out; Projects, project name, Saved) | One 44 px bar: logo and name, `Projects > project name`, saved state, Log out. The project screen puts its part into the bar through a slot (`src/app/layout/headerSlot.ts`). |
| Test: a help sentence, finding chips, a "holding back" line, the transport bar and a "not modelled" line under the drawing, all growing and shrinking | Test: the drawing fills the space between the bar and the transport bar. Findings are a 300 px panel at the right (`FindingsPanel`), scrolling inside itself: warnings, then notes, then the "holding back" detail. Shut, it is a 44 px rail with the warning and note counts. The transport bar is 56 px high always. The help and "not modelled" text are behind the "?" at the right of the transport bar. |
| Setup: a wide list of two-line cards, a toolbar, a permanent help line, a settings panel always open | Setup: a 3-column tile grid (symbol and name; the description shows beside the tile on hover and keyboard focus, and is the tile's accessible description), the pipe size choice at the top, a 44 px toolbar with Undo, Redo, Turn, Mirror, Delete and a "?". The settings panel is the same `SidePanel` as the findings: 300 px or a rail, with the loose-end count on the rail. What the drawing says right now (ghost, joining, errors) floats over the drawing and no longer takes a row. |
| The page was the desktop layout squeezed | A phone layout (below). |

Everything that is open or shut is remembered on the device: the tab rail, the findings panel, the settings panel (`usePersistedFlag`, local storage, key prefix in `CONFIG.layout.storagePrefix`).

## Where things are

- `src/app/layout/`: `useLayout.ts` (the window classes), `SidePanel.tsx`, `HelpButton.tsx`, `OverflowMenu.tsx` (the phone menu), `usePersisted.ts`, `headerSlot.ts`, `layout.css`.
- `src/app/test/`: `Findings.tsx` (`FindingsList`, `FindingsPanel`, `FindingsSheet`), `Transport.tsx` (wide and phone variants), `TestTab.tsx`, `test.css`.
- `src/app/setup/`: `PartsPanel.tsx` (tiles), `Inspector.tsx` (now inside `SidePanel`), `SetupTab.tsx` (help button, floating status, read-only phone view `ReadOnly`).
- `src/app/diagram/Diagram.tsx`: pinch, two-pointer tracking, touch slop, touch target for parts, "fit" padding in pixels.
- `src/shared/config.ts`: `CONFIG.layout` (every breakpoint and size), `CONFIG.drawing.touchSlopPx`, `CONFIG.drawing.fitPadPx`.
- `src/app/app.css`: the sizes from `CONFIG.layout` arrive as CSS variables set by `App.tsx` (`--bar-h`, `--target-min`, `--target`, `--target-touch`, `--side-panel-w`, ...). Spacing still uses `--s1..3`.

## Breakpoints and sizes

| Name | Value | Source |
| --- | --- | --- |
| Compact width (phone) | under 600 px | Android window size classes (read) |
| Medium / expanded / large | 600 / 840 / 1200 px | the same (read) |
| Compact height | under 480 px, with a touch screen: a phone on its side | the same (read); the touch condition is our choice |
| Smallest control | 24 px | WCAG 2.5.8 (not read) |
| Phone control | 48 px | Material 48 dp, Apple 44 pt (Apple's page read; Material not) |
| Text | nothing under 11 px | Apple minimum 11 pt (read); tested |
| Fields on a phone | 16 px | community sources only |
| Touch slop | 8 px | Android (not read) |
| Sheet open height | 50 dvh; peek 48 px; side sheet 320 px | our choice (list in DECISIONS 18) |

**Where a source overruled the brief:** Apple's minimum control is 28 pt (44 is its default), so 44 is not "the published minimum".

## Phone

- Opens a project on Test (`Projects.tsx` links to `/test`; `App.tsx` also redirects a bare project address).
- Top bar: back arrow, the project name (tap to rename), saved state, and a menu with Test, Setup (view only), Projects and Log out. The brand name is dropped from the bar inside a project to make room.
- Drawing: the whole screen between the bar and the transport. Zoom out, zoom in and Fit are 48 px buttons at the top left, where neither the bottom sheet nor the right-hand sheet covers them. A drawing too big to read when fitted opens at a readable size (`viewToOpen`: height fits, at most 15 px a square, left end, ground in view); Fit shows the whole drawing.
- Touch: one finger pans, two pinch about their midpoint, a tap is a click. The page does not scroll or zoom under the drawing (`touch-action: none` on the drawing, `overscroll-behavior: none` on the page, `100dvh`, safe-area padding).
- Transport: row one is Play or Pause (icon), a speed select, the clock, Reset and "?"; row two is the scrubber alone with a 28 px thumb in a 48 px target. When looking back, row one becomes Continue, Now, Reset, "?".
- Findings sheet: one line when shut (counts and the most serious finding, or the pinned one); a tap or a drag up opens it to half the window as a scrolling list; a tap on a finding pins it and shuts the sheet to the line. On its side it is a side sheet from the right (a small chip when shut). It overlays the drawing and never resizes it.
- Tank level: the tap opens a sheet at the foot with three 48 px buttons and Cancel.
- Setup on a phone: the drawing read-only with pan and zoom, and "Editing needs a wider screen."
- Project list: one column of cards, each with a 48 px name link and three equal buttons. The sign-in page (`worker/gate.ts`) fits 360 px, with 16 px / 48 px fields. The splash picks a tall stage on a portrait window so the name is large and not cut off.

## Text on the drawing, and the opening view

- `planLabels` (in `Diagram.tsx`) no longer keeps every readout. Names, readouts, lengths, house name and "Ground" claim room in priority order and anything that would sit on other text is left out until zoomed in; a tapped or hovered part is always written on a backing. Order and sources: DECISIONS 18.
- `viewToOpen` gives the phone opening view; `CONFIG.drawing.comfortablePxPerSquare` is 15 (smallest scale at which the made-up whole-house drawing in `tests/fixtures/dense-house.json` shows all text).
- Tests: `tests/unit/labels.test.ts` (no two boxes intersect at fourteen zooms; priority; everything back when zoomed in; the 15 is the least that works), `tests/unit/diagram.test.ts` (opening view), e2e step 15 (the whole house at 390 x 844, 844 x 390 and 1280 x 720: no two text boxes intersect as opened, at Fit and at twelve zoom steps; opening scale and ground in view on a phone; a clicked part is named) and step 13 (the sample opens at 15 px a square with the left end and ground in view; Fit shows more).
- Small fixes: a wrapped project name on the phone list keeps a 48 px target with normal line spacing; the zoom buttons all have the same backing plate.
- New pictures: `test-whole-house-opening-390x844.png`, `test-whole-house-fit-390x844.png`; the phone pictures were retaken (the whole-house one is the made-up fixture).

## Checks

- `npm run check:public`, `npm run typecheck`, `npm test` (313 tests), `npm run test:e2e` (20 steps) pass.
- New browser steps: 12 (wide: the drawing's box does not change when findings change, the transport bar keeps its height, panel collapse with the keyboard and Escape, remembered after a reload, help opens and closes, Setup tiles, no permanent help line); 13 (phone, 390 x 844, real touch events through the browser's debugging protocol: open the sample on Test, finger-sized targets, text size, mains off by a tap a little off centre, a tap open, flow, finding in the collapsed sheet, open sheet about half the screen, tap a finding, drag the handle, zoom button, pinch, pan not a tap, Fit, tank level by touch, drag the scrubber, Continue, Setup read-only, Log out in the menu; the drawing's box is compared throughout); 14 (844 x 390: side sheet, box unchanged).
- One thing the browser does on its own: a tap sent straight after a scripted drag gets no click, so the test waits 0.7 s between them. Real fingers do not do this.
- Keyboard on a wide screen: the panels' toggles have names ("Hide findings", "Show settings"...) and `aria-expanded`; Escape inside an open panel shuts it and returns focus to its toggle; Escape closes help, the phone menu and the sheet; focus rings are the existing white outline.

## Not done, and for the parent to look at

- **Not read at the source:** WCAG 2.2 (all criteria), Material 3, web.dev, MDN, Apple safe areas and sheets (the network did not allow them). See the list in DECISIONS 18; none were guessed, but all need confirming.
- Safe-area insets and the browser bars cannot be exercised here; the CSS is in place (`viewport-fit=cover`, `env(safe-area-inset-*)`, `dvh`) and untested on a real phone. Real-device check wanted: iPhone Safari (notch, home bar, field zoom) and Android Chrome (pinch, scrubber).
- No manifest or home-screen icon (the optional last item): not started.
- Touch editing in Setup is not built, as asked.
- On a phone the whole-drawing view of a big house is small (text is hidden by the label planner until zoomed in). That is the intended overview; the opening view is the readable one.
- Changes outside the layout files: `src/shared/config.ts` (new `layout` block and two drawing values), `worker/gate.ts` (the sign-in page's CSS and viewport), `index.html` (the viewport), `src/app/diagram/Diagram.tsx` (pointer handling, fit), `src/app/brand/Splash.tsx`.
