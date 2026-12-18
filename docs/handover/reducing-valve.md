# Hand-over: the pressure reducing valve

Branch: `claude/v1-autopump`, brought up to date with `claude/v1-skeleton` first. Not deployed.

## Exact names

| Part type | Connection points | Footprint | Settings (`props`) |
| --- | --- | --- | --- |
| `reducingValve` | `in` one square left of the anchor, `out` one square right (the same as a check valve; it turns and mirrors) | 2 squares wide, about the anchor | `setKPa` 300 (50 to 800, `CONFIG.sim.reducingValve`) |

On screen: "Pressure reducing valve", setting "Holds the pressure after it at" (kPa). It sits with the valves, can be dropped onto a pipe like a check valve, and has the Reverse button.

- Reading (`PartReading`, type `reducingValve`): `state` (`reducing`, `open`, `shut`), `flowLMin`, `beforeKPa`, `afterKPa`, `setKPa`.
- Test readout lines: the state, `before 400 kPa`, `after 300 kPa`, the flow. Not clickable.
- Finding codes: `reducing-valve-holding` (note), `reducing-valve-shut` (note, only when the pressure after it is already at or above the setting). The optional warning for a valve that can never act was not done.
- Config: `CONFIG.partDefaults.reducingValve`, `CONFIG.sim.lossK.reducingValve` (2), `CONFIG.sim.reducingValve` (limits and `bandM`).
- Contract changes: `Hydraulics.prvState`, `Link.setKPa`, the `reducingValve` part type, reading and finding codes. No `Engine` function changed.

## How the state is kept stable

See DECISIONS 17. Three tests (head before, head after, flow direction), each with a 5 mm dead band, and every solve starts the valve open, so the answer never depends on the history of solves.

## Tests

`tests/sim/reducing-valve.test.ts` (regulation within 1 kPa at three flows from a mains and from a pump; open below the setting; shut with no reverse flow; no chatter; the pump starting with no bladder tank; the mains returning with and without a bladder tank, then an hour of taps with no pump start; the drawdown with a vessel before the valve; charging with a vessel after or before the valve; conservation; one call, many calls, 1x and 600x), `tests/unit/reducing-valve.test.ts`, and step 11 of `npm run test:e2e`.
