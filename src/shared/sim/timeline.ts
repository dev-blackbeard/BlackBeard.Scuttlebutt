// The history the scrubber reads. A test's state is small (tank volumes and switches), so a copy
// is kept every few simulated seconds, and one at every change the person made.
import { CONFIG } from '../config'
import type { SimState, Timeline, TimelineEvent } from './types'

export function createTimeline(initial: SimState): Timeline {
  /** Kept states, in time order. The first is never dropped. */
  const snapshots: SimState[] = [initial]
  const events: TimelineEvent[] = []
  /** The latest state recorded, kept or not. */
  let latest: SimState = initial
  /** Keep the next state recorded, whatever its time: it follows a change the person made. */
  let keepNext = false

  const keep = (state: SimState) => {
    const last = snapshots[snapshots.length - 1]
    // A second state at the same moment (a switch flipped) replaces the first.
    if (snapshots.length > 1 && last.tS === state.tS) snapshots[snapshots.length - 1] = state
    else if (state.tS >= last.tS) snapshots.push(state)
  }

  /** Index of the last kept state at or before tS, or -1. */
  const indexAt = (tS: number): number => {
    let lo = 0
    let hi = snapshots.length - 1
    if (snapshots[0].tS > tS) return -1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (snapshots[mid].tS <= tS) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  return {
    get endS() {
      return latest.tS
    },
    get events() {
      return events
    },
    record(state: SimState) {
      if (state.tS < latest.tS) return
      latest = state
      const last = snapshots[snapshots.length - 1]
      if (keepNext || state.tS - last.tS >= CONFIG.sim.snapshotEveryS || last.tS === state.tS) {
        keep(state)
        keepNext = false
      }
    },
    mark(event: TimelineEvent) {
      events.push(event)
      // The state recorded at this moment is the one to come back to.
      if (latest.tS === event.tS) keep(latest)
      keepNext = true
    },
    stateAt(tS: number): SimState {
      if (tS >= latest.tS) return latest
      const i = indexAt(tS)
      return snapshots[Math.max(0, i)]
    },
    truncateAfter(tS: number) {
      const i = Math.max(0, indexAt(tS))
      snapshots.length = i + 1
      for (let j = events.length - 1; j >= 0; j--) if (events[j].tS > tS) events.splice(j, 1)
      latest = snapshots[i]
      keepNext = false
    },
  }
}
