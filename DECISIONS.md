# Decisions

Newest last. Each entry says what was decided and why.

## 1. One shared site password, no user accounts

Everyone with the password sees the same list of projects. Version 1 is a tool for one household or one small team; accounts would add screens and no plumbing.

## 2. The drawing is a side-on view, and height on the screen is real height

Gravity matters: a tank on a stand, a tap upstairs, a second tank lower down. Making the up direction of the drawing the real up direction means none of that has to be typed. The cost is that the drawing cannot also be a floor plan. Horizontal distances are as drawn unless a length is typed on the pipe.

## 3. A real pressure and flow solver from the start

Version 1 only needs to show where water goes. A simpler "does water reach it" model would do that, but checks on geyser and shower pressure are the next thing wanted, and they cannot be added to a model with no pressures in it. So the engine solves pressures and flows properly now, and version 1 shows them without judging them.

## 4. The simulation is a live system, not a batch run

The state of the system is small: the litres in each tank and the position of each switch. The engine solves the network for that state, moves time on, and repeats. A person flips a switch whenever they like. Because the state is small, a snapshot every few simulated seconds is cheap, and that is what the scrubber reads.

## 5. Changes save by themselves

There is no Save button. Each finished action is one Undo step and starts a save a moment later. A save carries the version it was based on, so a second open tab is told it is out of date and never overwrites silently.

## 6. Nothing that belongs to one machine or one account is in this repository

The repository is public. Secrets are Worker secrets. The Cloudflare account, token and database id come from the environment and from a generated file that git ignores (`scripts/deploy.mjs`). The live address is not written down here. A check runs before every commit and every push and refuses anything that looks like a secret, an account identifier, a live address, an email address or a private word (`scripts/check-public.mjs`).

## 7. The gate slows and then refuses guessing

The gate's code is public and the site's address can be guessed, so the password is all that stands in front of the site. A wrong guess is answered slowly, and after ten wrong guesses in fifteen minutes from one address the gate refuses more until the window passes. Addresses are kept only as salted hashes. If the counter itself fails, the gate still checks the password: the counter must never be what locks the owner out.

## 8. Any number of pipes may end on any connection point

Two pipes on one point are joined there. The engine treats every connection point as a node, so it needs no special case for junctions, and the editor is free to keep drawings tidy in whatever way it likes.

## 9. A tank fills from the top and feeds from the bottom

The inlet discharges into open air above the water, so nothing can siphon back through it and the float valve can shut it. The outlet sees the weight of the water above it and lets water pass either way: that is how a lower tank fills from a higher one, and how a tank with no check valve on its outlet gets filled backwards by the mains.

## 10. The mains switched off is an outage, not a closed valve

When the supply fails, the street pipe is not sealed: it is empty and at no pressure, and a house with a pump and no check valve will push its stored water back into it. That is the case a backup system has to survive, so "mains off" in the Test tab means exactly that. Closing the supply by hand is a Valve on the drawing.

## 11. Deleting a valve or check valve closes the pipe up

"Take the check valve out and see what happens" is the most useful experiment the app offers, so it is one action: delete a valve or check valve that sits in a pipe and the two halves become one pipe again. Anything else that is deleted takes its pipes with it, because there is no one obvious way to rejoin them.

## 12. The sample has two check valves between the pump and the street

The engine showed that with the bypass check valve in place, taking out the mains check valve alone lets nothing back into the street: the bypass one still holds. The sample keeps both, because a real installation has one at the meter and one on the bypass, and the lesson is worth seeing: the story for backflow takes both out.

## 13. The splash is a page, not a curtain

The app opens with a short splash: the BlackBeard mark, faint, with two sparks for eyes; the app's name; and a pipe under the name that fills with water as the name appears. The BlackBeard mark and name sit at the foot of it. It lies over the app while the app loads underneath, so it costs no time, and it clears by fading. It shows once per browser tab, any click or key clears it, and people who ask their device for less motion get it still. A browser test never sees it, so tests neither wait for it nor click through it; `?splash` in the address shows it again.

The mark is also in the header, on the password page and in the browser tab. The tab icon is the one thing the Worker serves without the site password, because the password page needs it and it is only the logo.

## 14. The pump's controller is part of the pump, and shut-in water keeps its pressure

**One part.** A pump with a controller is one part, `autoPump`, with an inlet and an outlet, like the pump. The controller is not a second part drawn beside it. In the real thing it is bolted to the pump and has the same two connections, and a second part would offer wiring and positions that cannot exist. The plain pump stays as it was, switched by hand. The switch of the new part is its power: "auto" or "off". Its built-in check valve is not a separate link: a pump that is not running already passes nothing either way, and a running pump passes forward only.

**Shut-in water keeps its pressure.** Until now everything not reached from a supply had no pressure. That is wrong for water closed in with no way out, and it made the controller's question ("when I cut the mains, does the pump kick in?") unanswerable: the house would read zero the moment the mains went, so the pump would always start. Real pipes full of water, closed at every end, hold the pressure they had. So the engine tells two kinds of cut-off water apart. With a way out (an open tap, an open float valve, a mains that is off, an empty tank's outlet) it has run away, and has no pressure. With none, it is shut in and keeps its pressure. That pressure is a memory, so it is kept in the simulation state (`heldHeadM`, by connection point) and the scrubber carries it. Water never supplied has an unknown pressure and is drawn as still. Where two shut-in bodies of different pressure are joined and stay shut in, the higher wins: simple, and the choice cannot be checked against anything real, since the real answer depends on how much air is in the pipes.

**A controller that runs out of water fails, and waits for Reset.** The real one has a Failure light and a Reset button. With no water to pump it stops the pump and stays stopped, even when water comes back, until someone presses Reset (or switches it off and on). The model does the same: in the Test tab a click on the part in failure is "press Reset", which tries again and fails again if there is still no water. A pump left to start itself would hide the very thing the owner needs to see, that the pump has stopped and will not come back alone.

**The numbers are those of a real pump.** The part's defaults are a 520 kPa shut-off pressure and 45 L/min (a small 0.75 kW peripheral pump). The start pressure is set by a screw on this kind of controller, from 150 to 300 kPa, so that is the range the setting accepts. Makers advise the pump's maximum pressure be at least 100 kPa above the start pressure; below that the app warns before the pump cycles.

**What the controller reads.** The pressure at its own outlet, as the engine sees it: supplied, or held when shut in, or zero when there is none or it is unknown. A pump too weak to take the pressure above its start pressure starts again each time it stops, at the stop-delay rhythm; the app says why rather than hiding it.

## 15. A toilet is an outlet that shuts itself; a house outline is a picture; names look beside a part

**The toilet.** A toilet is a new part type, `toilet`, with one inlet like a tap. A cistern is not a tap with a timer: what it takes in is a volume, not a time, so the state keeps the litres still to go (`SimState.cisternToGoL`, by part id), the engine steps it like a tank volume, and the time step lands exactly on the moment it is full. While litres remain, its link is an open outlet at the fill flow; with none, it is shut. With no water reaching it, the litres do not fall, so it waits and carries on. A click while it refills does nothing, as a real cistern ignores the handle. This is also why a flush is a good test for the pump with a controller: it is a short draw of known size.

**The house outline.** It is a part so that it is saved, moved, named, resized and deleted like the rest, and so that parts can be grouped on it. It has no connection points, so the network builder, the loose-ends check and validation need no special case beyond "a part may have no ports". It is not a container: moving it does not move what is on it, because a drawing of the pipes' real heights must never shift on its own. Its corners are on the grid: its size in metres is rounded to whole squares. It ignores mirroring. In Setup it is picked by its inside only where nothing else is; parts, points and pipes are drawn after it, so they win.

**Names.** A part's name used to be tried in one place only, straight under the part, and was left out if that place fell inside another part. Parts that sit close along an upright pipe (check valves turned to point up, one above another) put each name inside the next part, so all but the lowest lost it. A name now tries under the part, then to the right, then to the left, then above, and takes the first place that is free of other names, other parts and pipes. It sits on a pipe only when every place beside the part is taken as well. A house outline never blocks a name.

**Tank inlet side.** The setting is a yes or no (`inletRight`), not a word, so it reads like the float valve setting and an old document without it reads as "no". Mirroring the tank still swaps both sides.

## 16. A bladder tank is a stiff element, so it is stepped implicitly; an empty one is a dead end

**Why it needs care.** A bladder tank holds a little water at a pressure that changes a lot with that water. Treated like a tank (take the flow at the start of the step, add it to the volume), a step of a second or a flow of 40 L/min would overshoot the pressure and then swing back, and the answer would depend on the step size. The Test tab runs from 1x to 600x, so that is not acceptable.

**What was done.** Two modes, picked by whether the engine is asked for a step.
- *Instant* (what `solve`, `settle` and the controller's decisions use; no time passes). A vessel with water in it is a held pressure, like the outlet of a tank with water: the pressure at its connection is the Boyle pressure for its litres. This is how a stretch that is shut in with a vessel takes its pressure from the vessel, and how a tap opened there draws it down.
- *Stepping* (`advance`). The vessel is a link whose flow is solved together with the pipes against its state at the end of the step: backward Euler. The step's flow is the flow that makes the vessel's water at the end of the step agree with the pressure the pipes see at the end of the step, so it cannot overshoot, whatever the step. The step is then cut so no vessel moves more than 0.4% of its size (`CONFIG.sim.vessel.stepFrac`), which keeps the first-order error well under the drawdown tolerance, lands exactly where a pump with a controller would start (outlet pressure falling to its start pressure) and where a vessel runs empty, and takes the stop-delay crossing from the flow at the two ends of the step instead of its start. The Heun average of the two end rates still covers every flow, so water stays conserved to rounding. Tested at 1x and 600x, in one call and in a thousand, and over an hour of taps opening and closing.

**Empty is a dead end.** A vessel with no water is not in the instant solve at all, and in a step it is a one-way link that opens only once the line is above its pre-charge. So a line below the pre-charge never fills it, and a pump pressurising an empty vessel's line sees a dead end until the pressure passes the pre-charge, which then fills it. The Boyle curve is continued smoothly below zero water with a stiff spring (and just under full) so the solver never meets a corner.

**Charge at the start, not by settling.** A project opens with each vessel that has a supply charged to that supply's pressure (found with the vessels left out). `settle` does not push a vessel to balance: it runs at moments when something was just switched and no time passes, and jumping the water would erase the drawdown the Test tab is meant to show. Time does that.

**Faults.** The warnings are: pressure above the rating; pre-charge at or above the start pressure of a pump with a controller that feeds it (the vessel would be empty by the time the pump starts); and a vessel emptying into a tank's inlet, which is what a vessel on the wrong side of a check valve does. The last is found by following the water out of the vessel, as the recirculation finding does for a pump.

## 17. A pressure reducing valve is solved in three states, with a dead band, starting open every time

**The states.** The standard three. *Reducing*: the point after the valve is held at the setting (at the height of that point) and the valve's flow is whatever the rest of the network draws from that point. *Open*: a plain low-loss valve. *Shut*: nothing passes. In the solver, a reducing valve has no conductance of its own: its flow from the last round is a fixed demand at its inlet point, the point after it is pinned to the setting with a very large conductance (as EPANET does), and after each round its flow is worked out again as what the other links at the outlet point carry away. That repeats with the rest of the round until nothing moves.

**Choosing the state.** After each solve the valve is tested on the head before it, the head after it and the flow. Reducing goes to shut if the flow would be backwards, and to open if the head before it has fallen below the setting. Open goes to shut on backwards flow, and to reducing when the head after it is above the setting. Shut goes to reducing when the head before is above the setting and the head after is below it, and to open when water would pass forwards and the head after is not above the setting. Every test needs the heads to pass the setting by `CONFIG.sim.reducingValve.bandM` (5 mm of head, about 0.05 kPa), so a valve cannot flip between two states on noise. The valve also starts every solve fully open, whatever state it was left in, so the answer depends only on the state given and not on the history of solves: the same at any step size and speed.

**Why this answers the owner's problem.** A pump running through a valve set below the mains pressure sees the mains return as a pressure after the valve that is higher than the setting: the valve goes shut, the pump has no flow, and the controller stops it after its stop delay. Nothing else was needed in the controller.

**Shut-in water.** A shut valve keeps the water on each side apart; each keeps its own pressure (held, or from a bladder tank). The valve does not carry the higher pressure across, as a check valve does for shut-in bodies, because the whole point of it is to keep the two apart. A vessel before the valve is not charged from the far side, since supply only passes forward through it.

## 18. Layout: the drawing is the work, and a phone is a first-class screen

**The rule the owner set.** A layout question that comes down to preference is answered from published practice, not from taste. Each figure below says where it comes from, and whether that page was read in this session. Pages that could not be reached (the network did not allow w3.org, m3.material.io, web.dev or developer.mozilla.org) are marked **not read at the source**: the figure is the widely published one, taken from search summaries, and is to be confirmed against the page named.

**Read at the source in this session**
- *Window size classes*: compact under 600, medium 600 to 839, expanded 840 to 1199, large 1200 to 1599, extra large 1600 and up (width); compact height under 480, medium 480 to 899, expanded 900 and up. Source: Android Developers, "Use window size classes", https://developer.android.com/develop/adaptive-apps/guides/use-window-size-classes . Used in `CONFIG.layout` and `src/app/layout/useLayout.ts`. That page puts "large" and "extra large" in Android's own guidance, added to Material's three, so 1200 is Android's figure.
- *Where supporting content goes*: on compact widths below the main content or in a bottom sheet; on medium and expanded widths next to it. Source: Android Developers, "Canonical layouts", https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts . This is why findings are a bottom sheet on a phone and a panel at the side on wider screens. **It differs from the brief at one point:** the page puts supporting content beside the main content from medium widths up, not only from large. The panels here still start shut below 1200 (see the unanswerable list); the side panel is available from 600.
- *Text and control sizes on Apple platforms*: iOS and iPadOS default text 17 pt, minimum 11 pt; default control size 44 x 44 pt, **minimum 28 x 28 pt**. Source: Apple Human Interface Guidelines, Accessibility, https://developer.apple.com/design/human-interface-guidelines/accessibility (read as the page's data file). **This overrules the brief**, which called 44 the minimum: 44 is Apple's default and 28 its minimum. Used: nothing on screen is text under 11 px (the browser test checks every text node), and controls are 24 px at the least (WCAG, below) and 48 px on a phone, the stricter of Apple's 44 and Material's 48.

**Not read at the source: to be confirmed**
- Target size, minimum: 24 x 24 CSS px, level AA, with exceptions for spacing, inline text and equivalent controls. WCAG 2.2 SC 2.5.8, https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html (seen in search summaries only). Used as `CONFIG.layout.targetMinPx`, applied to every button.
- Target size, enhanced: 44 x 44 CSS px, level AAA. SC 2.5.5, https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html . Phone controls are 48, which meets it.
- Reflow: no two-dimensional scrolling at 320 CSS px wide, except content that needs two dimensions such as maps and diagrams. SC 1.4.10, https://www.w3.org/WAI/WCAG22/Understanding/reflow.html . The page never scrolls sideways (the browser test checks it at 390 and 844); the drawing pans and zooms.
- Resize text to 200%, SC 1.4.4; the page no longer fixes its width (`width=1280` and `min-width: 1280px` are gone) and the viewport meta does not stop the person zooming.
- Orientation: do not lock it. SC 1.3.4, https://www.w3.org/WAI/WCAG22/Understanding/orientation.html . Both orientations work; landscape gets its own sheet.
- Pointer gestures: anything done with a pinch needs a single-pointer way. SC 2.5.1. Zoom in, zoom out and Fit are buttons. Dragging: SC 2.5.7 asks for a single-pointer way to do what a drag does. The findings sheet opens by tap as well as by drag, the scrubber is a range input that also moves by tapping its track and by the keyboard, and the tank level is a menu.
- Material touch target 48 x 48 dp with 8 dp between targets, https://m3.material.io/foundations/designing/structure . Used as `CONFIG.layout.targetTouchPx` (48); the gaps are `--s2` (8 px).
- Dynamic viewport units (`dvh`), safe-area insets (`env(safe-area-inset-*)`, `viewport-fit=cover`): web.dev and MDN. Used: `.app` is `100dvh` and pads by the four insets. **Not testable in this environment** (the desktop browser has no insets), so the insets are checked by reading the CSS only.
- Layout shift: web.dev, "Cumulative Layout Shift". The principle used is "reserve space, never push existing content". The no-shift rule is tested by measuring the drawing's box before and after.
- A phone's browser zooms into a focused field whose text is under 16 px. Only community sources were found (no WebKit or MDN page). Fields are 16 px on a phone.
- Touch slop: 8 dp (Android `ViewConfiguration`, from memory, not read). `CONFIG.drawing.touchSlopPx` is 8.
- Web app manifest: not built (see the layout hand-over).
- *Text that collides is left out, by priority.* Map programs place labels in order of importance and hide any label that would sit on one already placed; a label may try several positions (anchors) first, and if none is free it is not shown. Source: Mapbox, "Optimize map label placement", https://docs.mapbox.com/help/dive-deeper/optimize-map-label-placement/ , and the style properties `symbol-sort-key` (lower key wins) and `text-allow-overlap` (false by default). **Not read at the source:** the page came up in search results but the summary is all that was seen; to be confirmed. Used in `planLabels` (`src/app/diagram/Diagram.tsx`).

**What was decided**
- *One bar at the top.* Logo and name, then `Projects > name`, saved state, Log out. The left tab rail stays (the owner asked for left tabs) and remembers collapsed or open.
- *Nothing around the drawing changes its size because of the simulation.* Findings sit in a fixed-width right panel that scrolls inside itself, or a sheet over the drawing on a phone. The transport bar is one height. Opening or shutting the panel (the person's act) may resize the drawing.
- *Help that is read once is behind a "?"* in the toolbar of each tab (Setup: top bar of the tab; Test: the transport bar). It floats, never pushes.
- *Panels remember being open or shut* on the device (local storage). The first time, they start open from 1200 px wide and shut below, because below that the drawing needs the width; the rail still carries the counts.
- *A phone is* a compact width, or a compact height on a touch screen (a phone on its side). A small desktop window keeps the editor. Upright: bottom sheet. On its side: side sheet from the right.
- *A phone opens a project on Test.* Setup there shows the drawing only, with one sentence that editing needs a wider screen.
- *Text is never drawn over other text, at any zoom or screen size.* Names, readouts, pipe lengths, the house name and the word "Ground" are planned in screen pixels at the current zoom. Order of claim: readouts of parts that are picked, tapped, under the mouse or named by a warning; readouts that carry a warning; other readouts; names (those same parts first, then the biggest parts); pipe lengths; "Ground" last. A readout tries the side it asks for, then the other two; a name tries below, right, left, above. Text with no free place is not drawn, and comes back when the drawing is zoomed in. A part that is tapped or under the mouse (or picked by a finding) is always written, on a backing plate, even where there is no room. The plan is redone when the zoom changes: at once for a button, wheel or Fit; while fingers are down at most every 100 ms (`CONFIG.drawing.replanMs`) so a pinch stays smooth. This replaced "readouts are always kept", which let readouts sit on each other on a whole-house drawing.
- *A phone opens a big drawing at a readable size, not fitted.* Opening view: the scale that fits the drawing's height in the drawing area, but no more than `CONFIG.drawing.comfortablePxPerSquare` (15 px a square), and never less than the whole drawing; placed at the left end with the ground in view. The Fit button still shows the whole drawing. A small drawing, and every wide screen, opens fitted as before. **The 15 is derived, not chosen:** the smallest whole number of pixels per square at which the made-up whole-house test drawing (`tests/fixtures/dense-house.json`: 43 parts, 14 outlets in two rows 5 squares apart, a two-line readout on each) shows every name and every readout with none hidden (14 px hides one name). A unit test checks both: all shown at 15, not all shown at 14.
- *Touch on the drawing.* One finger pans, two pinch about the point between them, a tap is a click. A move of 8 px or more, or any pinch, is never a tap. A tap picks the nearest clickable part whose box, grown to 48 px, holds the finger; the part whose box is nearer wins, then the one whose middle is nearer.

**Questions with no correct answer in published practice, and what was chosen**
1. How tall the open sheet is. Chosen: half of the window (`sheetOpenDvh` 50), as the brief said. Apple's "medium" sheet detent is the same idea (not read).
2. Whether side panels open by default on a medium or expanded screen. Chosen: shut below 1200, so the drawing keeps the width; the Android page would put the supporting content beside the main one from 600.
3. Whether a small desktop window (under 480 high) gets the phone layout. Chosen: not unless the screen is touch.
4. What the collapsed sheet line shows once a finding is pinned. Chosen: the pinned finding (so a person can see what is highlighted); otherwise the most serious one.
5. The side sheet's width (320, at most 60% of the width) and the one-line height (48).
6. Speed on a phone is a select box (the phone's own picker) rather than four buttons.
7. Panel widths: 300 for the right panel, 248 for the parts, 44 for a rail; and the top bar 44 and transport bar 56 high.
8. That a phone opens at a readable scale rather than at "Fit" (an opening view is not something a published guideline fixes), and that the scale is the one where the densest test drawing loses no text. Height-fit, left end and ground in view are our choice too.
9. How much room text keeps from other text (2 px each side) and the order of sides a name or readout tries.
