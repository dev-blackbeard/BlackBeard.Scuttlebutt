# Hand-over: the bladder tank

Branch: `claude/v1-autopump`, brought up to date with `claude/v1-skeleton` first. Not deployed.

## Exact names, for writing a document by hand

| Part type | Connection point | Footprint | Settings (`props`), with defaults |
| --- | --- | --- | --- |
| `bladderTank` | `port`, at the anchor (the bottom of the vessel) | 2 squares wide and 3 high: x from -1 to +1, y from 0 up to 3, about the anchor. The pipe leaves downward. Does not turn; mirroring does nothing visible | `volumeL` 24 (2 to 500), `prechargeKPa` 130, `ratedKPa` 1000 |

On screen it is "Bladder tank", with the settings "Size", "Air pre-charge" and "Rated pressure". Limits and extra numbers are in `CONFIG.sim.vessel`. `SimState` gains `vesselWaterL` (litres held, by part id). The `Engine` functions are unchanged; `PartReading` gains a `bladderTank` reading; `FindingCode` gains `vessel-holding`, `vessel-empty`, `vessel-over-rated`, `vessel-precharge-high` and `vessel-draining`.

## What it does

- Water held follows Boyle's law in absolute pressure, zero at or below the pre-charge. The pressure is the one at its connection, at its drawn height.
- Instant solves treat a vessel with water as a held pressure; a step treats it implicitly. See DECISIONS 16 for why and what was proved.
- A fresh project starts with each supplied vessel charged to its supply.
- Timeline: `<name> ran empty` when it goes empty; `<pump> started by itself` as before when pressure falls to the start pressure.
- Readout in Test: `12.9 L held`, the pressure, and `filling` or `giving` with the flow while it moves. Not clickable.
- Findings: a note with what it holds (or that it is empty), and warnings for pressure above the rating, pre-charge not below the start pressure of the pump that feeds it, and a vessel emptying into a tank's inlet.

## Tests

`tests/sim/vessel.test.ts` (Boyle within 0.1% at five sizes and pressures, drawdown within 2%, conservation over 400 taps opening and closing to 1e-3 L, one call against many, 1x against 600x in the Test tab's own stepping, the full cycle then an hour of standing by with no events, a flush from a 24 L vessel with the pump never starting, an empty vessel being a dead end, the wrong-side drain reported), `tests/unit/bladder.test.ts`, and step 10 of `npm run test:e2e`.

## Not done

- Air temperature and the slow loss of pre-charge are not modelled. A vessel is a fixed bag of air at one pre-charge.
- No sample project uses one yet.
