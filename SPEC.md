# Scuttlebutt: what to build

A scuttlebutt is the cask of fresh water a ship's crew drew from: a backup tank with a tap.

Scuttlebutt is a plumbing simulator for home water backup systems. You lay out the mains, a tank, a pump, valves, check valves and the taps in the house, then run it live and see where the water goes.

## 1. Version 1

A private website. You enter the site password, see a list of projects, open one, and work in two tabs down the left edge:

- **Setup**: build the plumbing by dragging parts from a side panel and clicking to join them with pipe.
- **Test**: the same drawing, live. Click the mains, the pump switch, valves and taps, and watch the water move and the tanks fill or drain.

Version 1 answers plumbing questions. Does the tank fill from the mains? Does the house keep water when the mains is off and the pump is on? Does anything flow backwards? Can I drain to the garden, or transfer to the lower tank?

Pass or fail checks on geyser and shower pressure come later (section 9). The pressures are calculated and shown from the start, so those checks are an addition, not a rebuild.

## 2. Screens

**Password page.** One field. A correct password keeps you signed in for 30 days. The header has a Log out button.

**Projects.** A table of projects: name, description, last changed. Create a project (blank, or a copy of the sample), duplicate, rename, delete. The sample projects (section 6) are there on first visit. They can be edited or deleted, and "Add a sample project" brings back a fresh copy of the one the person chooses. There are no user accounts: everyone with the password shares the one list.

**Project.** One slim bar at the top (name, `Projects > project name`, saved state, Log out), a collapsible tab panel on the left with **Setup** and **Test**, and the open tab filling the rest. The drawing is the work: nothing beside it changes its size because of what the simulation is doing (section 2.3). Changes save by themselves, with undo and redo.

### 2.1 Setup tab

- Left: the parts panel. Mains, Tank, Pump, Pump with controller, Valve, Check valve, Stopper, Tap, Shower, Garden tap, Toilet, Bladder tank, Geyser, and under "Layout" the House outline. Above it, a two-way pipe size switch: thin or thick.
- Middle: the drawing, on a grid, with pan and zoom.
  - Drag a part from the panel onto the drawing.
  - Click a connection point on one part, then a connection point on another: a pipe is drawn between them in the chosen size, with square corners.
  - Click a connection point, then anywhere along an existing pipe: a junction is made there.
  - Drop a valve, check valve or stopper onto a pipe: it is fitted inline.
  - Check valves show their direction arrow; one click reverses it.
  - Parts can be moved, turned, mirrored, renamed and deleted. Pipes follow the parts they join. Deleting a valve or check valve fitted in a pipe closes the pipe up; deleting anything else removes its pipes.
- Left: the parts as a grid of tiles (symbol and name; the description on hover and focus), with the pipe size choice above them. Right: a collapsible panel with the selected part's few settings, all with sensible defaults. Nothing needs typing for a working system.
- **The drawing is a side-on view. Height on the screen is real height.** A tank drawn higher is higher; a lower tank is drawn lower; there is a ground line. Gravity needs no typed input. Pipe length is the drawn length at the grid scale (default: one square is 0.25 m), shown on each pipe, and can be typed over for a long run.
- Loose ends are flagged, not blocked: a connection point with no pipe is treated as capped and marked.

### 2.2 Test tab

(Layout: the drawing fills the space above one fixed-height transport bar. Findings are a collapsible panel at the right, a rail with counts when shut; help and "not modelled" are behind a "?" in the transport bar. See section 2.3.)

- The same drawing. The parts are now controls: mains on or off, pump switch (with an on or off light), a pump with a controller on auto or off, valves open or closed, taps open or closed.
- Water is shown moving: pipes animate in the direction of flow, faster for more flow. Three pipe states are told apart: flowing, full but still, no supply.
- Tanks show their level, litres and percent, and the time to full or empty at the present rate.
- Each tap, shower and the geyser shows its flow (L/min) and pressure (kPa).
- Backflow is called out: water going back into the mains, or the wrong way round a loop, is highlighted and named. This is the main test of where check valves belong.
- A strip of findings in plain words: "Main tank is filling at 14 L/min and will be full in 2 h 50 min", "Shower has no water: the mains is off and the pump is off", "Water is going back into the mains".
- **Time.** The system runs live, as it would in the real world. There is no "run simulation" button that works on a frozen copy. A transport bar under the drawing has:
  - Play and pause, and a speed: 1x, 10x, 60x, 600x.
  - The clock, and a timeline of everything so far with a mark at each thing the person changed.
  - A scrubber: drag back to look at any earlier moment. "Continue from here" carries on from that moment and drops what came after.
  - Reset, back to the starting state set in Setup.
- Shortcuts so nobody has to wait: set a tank to empty, half or full.

### 2.3 Layout and phones

- Wide screens (600 px and up): the top bar, the left tab rail, the open tab. Each tab has a fixed right-hand slot (Test: findings; Setup: settings) that is a fixed width and scrolls inside itself, or a narrow rail showing counts. A panel's open or shut state is remembered on the device. Help that is read once sits behind a "?".
- Phones (under 600 px wide, or under 480 px high on a touch screen): the sign-in page, the project list and the Test tab are fully usable. A project opens on Test. One finger pans the drawing, two pinch, a tap is a click; zoom and Fit are buttons. Findings are a bottom sheet (a side sheet on its side) over the drawing. The transport docks at the foot. Setup shows the drawing read-only with a sentence that editing needs a wider screen.
- Sizes and where they come from: [`docs/handover/layout.md`](docs/handover/layout.md), `DECISIONS.md` section 18, `CONFIG.layout`.

## 3. The parts

| Part | Settings (defaults) | In Test |
| --- | --- | --- |
| Mains | Pressure (400 kPa), on at start (yes) | Click on or off |
| Tank | Capacity (2500 L), height (1.75 m), level at start (50%), float valve on the inlet (yes), inlet on the right (no: the inlet is at the top left) | Level; set empty, half, full |
| Pump | Shut-off pressure (450 kPa), flow at open outlet (70 L/min), on at start (no) | Switch, with light |
| Pump with controller | The pump's two settings (520 kPa, 45 L/min), start pressure (150 kPa, set from 150 to 300), stop delay (10 s) | Switch between auto (at the start) and off; in failure a click is Reset. The picture has Power, Failure and On lights, and the readout says running, standing by, failed or off |
| Pressure reducing valve | Holds the pressure after it at (300 kPa, from 50 to 800) | Nothing to click. Readout: reducing, open or shut, the pressure before and after, and the flow |
| Valve | Open at start (yes) | Click open or closed |
| Check valve | Direction | Shows passing or holding |
| Stopper | None | None |
| Pipe, thin and thick | Size (15 mm and 22 mm, changeable per project), length (drawn, or typed) | Flow and direction |
| Tap, Shower, Garden tap | Flow when fully open at 300 kPa (12, 9, 18 L/min), open at start (no) | Click open or closed; flow and pressure |
| Toilet | Cistern volume (6 L), fill flow at 300 kPa (6 L/min) | Click to flush; the cistern then refills and shuts. A click while it refills does nothing. Readout: flow, pressure, litres to go |
| Bladder tank | Size (24 L, from 2 to 500), air pre-charge (130 kPa, measured with no water in it), rated pressure (1000 kPa) | Nothing to click. Drawn with its water level; readout: litres held, pressure, and the flow in or out while it moves |
| House outline | Width (10 m), height of the walls (5 m); its name ("House") | Nothing: a picture only |
| Geyser | Volume (150 L), rated pressure (400 kPa) | Water passes through; inlet pressure shown beside its rating |

- A toilet is an outlet with one `in` point, drawn as a cistern and a pan. It is shut until it is flushed. A flush gives its cistern its whole volume to take in; while it takes it in, it is an open outlet at its fill flow, and it shuts itself the moment the litres are in. With no water reaching it, it waits and carries on when water returns. The litres still to go are kept in the simulation state, so the scrubber carries them. The timeline marks the flush, not the finish.
- A pressure reducing valve has the points of a check valve, `in` and `out`, and passes water from `in` to `out` only. It is in one of three states. Reducing: the pressure before it is above its setting and water is wanted after it, so it passes whatever flow holds the pressure after it (at the height of its outlet point) at the setting. Open: the pressure before it is at or below the setting, so it passes freely with a small fitting loss and the pressure after it is lower than the setting. Shut: the pressure after it is at or above the setting from somewhere else, or higher than before it; nothing passes. With nothing drawing after it, the stretch after it sits at the setting when the valve is its only supply. Shut-in water on each side of a shut valve keeps its own pressure.
- A bladder tank has one connection point, `port`, at the bottom, and its pipe leaves downward. Its water follows Boyle's law in absolute pressure (gauge plus 101.325 kPa): it holds `size × (1 − (pre-charge + 101.325) / (pressure + 101.325))` litres, and none at or below the pre-charge. An empty one is a dead end: it takes water only once the line is above its pre-charge. The pressure used is the pressure at its connection, at its drawn height. The litres held are kept in the simulation state, so the scrubber carries them.
- A house outline is only a picture: no connection points, ignored by the engine, the findings and the loose-ends check. It is drawn behind everything, with its name written inside. Moving it does not move what is drawn inside it. In Test it cannot be clicked and has no readout.
- A tank's inlet is at the top: water falls in, so nothing siphons back out through it, and the float valve shuts it when the tank is full. Its outlet is at the bottom, and water can go either way through it.
- A pump that is off lets nothing through. A bypass is a pipe the person draws.
- A pump with a controller is one part with an inlet and an outlet, drawn as a pump with a small controller box on top. Its switch is its power. While powered, the controller decides whether the pump runs (section 4). It has a check valve built in: whether running or not, nothing flows backwards through it.
- The mains switched off is an outage, not a closed valve: the street pipe has no pressure, gives no water, and takes water back if nothing stops it. Shutting the supply off by hand is done with a Valve.
- Units are metric throughout: metres, litres, L/min, kPa.

All defaults are in `src/shared/config.ts`. The data model is in `src/shared/model.ts` and `src/shared/parts.ts`.

## 4. The engine

- A real pressure and flow solver, in plain TypeScript in `src/shared/sim/`, with no screen code in it. Its contract is `src/shared/sim/types.ts`.
- Each instant it solves the whole network at once. The mains and each tank's water surface set the pressure. Every pipe loses pressure with flow according to its bore and length. A tap lets out more water the more pressure is behind it. A check valve passes one way only. The pump adds pressure that falls away as flow rises.
- Then it moves time on by a small step and updates the tank volumes from the flows. Speeding up is more steps, never bigger careless ones: 600x gives the same answer as 1x.
- Height counts everywhere. A tap above the tank's water level gets nothing by gravity. A lower tank fills from a higher one without a pump.
- **A bladder tank is stepped with time.** Its water is a state like a tank's volume, but the pressure moves very fast with a little water, so the step treats it implicitly (backward Euler on the vessel's own link) and is cut so no vessel moves more than 0.4% of its size in one step. The answers do not depend on how time is cut up, and every litre is accounted for. Where water is shut in with a vessel holding water, the vessel sets the pressure, not the remembered pressure: open a tap there and the pressure falls along the Boyle curve. A pump with a controller then starts at its start pressure, feeds the tap and refills the vessel, and stops after its stop delay once the flow into the vessel has fallen below 1 L/min. A fresh project starts with every vessel that has a supply charged to that supply's pressure.
- **Shut-in water keeps its pressure.** Water with no supply and no way out (every route from it ends at a closed valve, a stopper, a closed outlet, a check valve facing it, a pump that is not running, or a full tank's shut float valve) stays where it is, at the pressure it last had while it was supplied. Its pipes are drawn as still water and nothing says it has no supply. If it was never supplied its pressure is unknown. Water with a way out (an open tap, a float valve that is open, a mains that is off, an empty tank's outlet) has run away: no pressure, as before. Where two bodies of shut-in water at different pressures are joined and stay shut in, the higher pressure is used. The pressure is remembered in the simulation state, so the scrubber carries it.
- **The pump controller.** It reads the pressure at its pump's outlet (the held pressure, if that water is shut in). It starts the pump at once when that is below the start pressure and water reaches the inlet. It keeps it running while the flow through it is at least 1 L/min; when the flow has stayed below that for the stop delay, it stops the pump, and the time steps land exactly on that moment. With no water to pump it stops the pump and goes into failure: it stays stopped, even when water comes back, until someone presses Reset (a click on the part in the Test tab, which then tries again and fails again if there is still no water) or switches it off and on. A pump that cannot raise the pressure above its start pressure starts again every time it stops, at the rhythm of the stop delay, and the app says why. A pump whose maximum pressure is less than 100 kPa above its start pressure (the makers' advice) is warned about even before it cycles. The controller's state (running, how long the flow has been low, stopped for lack of water) is in the simulation state. What it starts or stops by itself is marked on the timeline apart from what a person did.
- Handled: closed valves, sections cut off from any supply, a tank running empty, the float valve closing, a tank with no float valve overflowing, a pump running with no water behind it.
- Not modelled in version 1, and said so in the app: air in pipes and priming, pipes draining down, water hammer, hot water. A pipe is either supplied or not.
- How it is checked: hand-worked cases, a test that water is never created or lost, and the same networks run through EPANET (the standard open water-network program) with the answers compared.

## 5. Data and API

- One D1 database with one table of projects (`migrations/0001_init.sql`). `doc` is the whole drawing as one JSON document with a schema version.
- The API is listed in `src/shared/api.ts`. Every path is behind the site password. A save carries the version it was based on, so two open tabs cannot silently overwrite each other.
- The simulation runs in the browser. The Worker stores projects and serves the site.

## 6. The sample projects

Defined in `src/shared/sample.ts`, as a list with a key for each. A database remembers which were added (`migrations/0003_samples_added.sql`), so each is added once and never again by itself.

### 6.1 "House with tank and pump"

Mains comes in through a stop valve and a check valve, then splits:

1. To the tank inlet (float valve), through a valve.
2. Straight to the house, through a bypass valve and its own check valve.

The tank outlet feeds the pump through a valve; the pump delivers through a third check valve into the house line. The house line feeds the geyser (then a shower and a hot tap) and a cold kitchen tap. Below the tank outlet a garden tap drains the tank by gravity, and a valved line runs down to a second tank at a lower level, whose outlet ends in a stopper. Main runs are thick pipe; drops to taps are thin.

Things to try: mains on (the tank fills, the house runs on the mains); mains off and pump on (the house runs on the tank); take out the bypass check valve and watch the pump send water round into its own tank; take out the mains check valve as well and watch the pump push water back into the street (with only one of the two gone, the other still protects the street); drain to the garden; transfer to the lower tank.

### 6.2 "House with automatic pump"

The first sample's house with its pump replaced by a pump with a controller, and the pump's own check valve left out (the controller has one built in). The mains check valve and the bypass check valve stay. Things to try: with the mains on the pump stands by; with the mains cut and every tap closed it still stands by, because the bypass check valve holds the pressure in; opening a tap starts it at once, closing the tap stops it about 10 s later and leaves the house holding the pump's pressure; with both check valves deleted the pump starts the moment the mains goes and water runs back into the street; with only the bypass check valve deleted it starts at once and keeps running, sending water round into its own tank (with the tank full, its float valve is shut, the water has no way out, and the pump stays off).

## 7. Look

A dark theme, defined once as tokens at the top of `src/app/app.css`. Barlow for text, Barlow Condensed for headings, both bundled. Buttons are secondary unless they are the one main action on the screen. Each feature keeps its styles in its own file and uses the tokens.

The BlackBeard mark (`src/shared/brand.ts`) is in the header, on the password page and in the browser tab. A short splash shows the mark and the app's name when the app opens, once per tab; see decision 13.

Every control carries a `data-control-id` so a browser test can find it.

## 8. Done means

The main story passes in a real browser on the deployed site:

1. Sign in with the site password. Open the sample.
2. In Test: the mains is on, the tank is filling, a house tap runs.
3. Turn the mains off: the tap stops. Turn the pump on: the tap runs again, and nothing goes back into the mains.
4. In Setup, delete the bypass check valve. In Test, with the mains off and the pump on, the water going round into the tank is called out. Delete the mains check valve as well: now the water going back into the mains is called out.
5. Undo both. Open the garden tap: the tank drains. Open the transfer valve: the lower tank fills.
6. Scrub back to an earlier moment and continue from there.
7. Create a blank project, build mains, valve and tap from the parts panel, and run it.

## 9. Later, not version 1

- Pass or fail checks: geyser rated pressure, minimum working pressure for showers and taps, whether the pump can carry the load.
- A pressure-reducing valve.
- Hot and cold as separate circuits.
- Air, priming and drain-down.
- Parts list, export, user accounts.
