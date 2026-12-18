// The bar under the drawing: play, speed, clock, timeline with the changes marked, scrubber, reset.
import { CONFIG } from '../../shared/config'
import type { SimState } from '../../shared/sim/types'
import * as R from './run'

interface Props {
  run: R.Run
  /** The state on show: the present, or the past when scrubbed back. */
  state: SimState
  onChange: () => void
}

export function Transport({ run, state, onChange }: Props) {
  const act = (fn: () => void) => {
    fn()
    onChange()
  }
  const end = run.timeline.endS
  const looking = R.isLooking(run)
  const pct = (tS: number) => (end > 0 ? Math.min(100, Math.max(0, (tS / end) * 100)) : 0)
  return (
    <div className="test-transport" data-control-id="test.transport">
      <button type="button" className="primary test-play" data-control-id="test.play" disabled={looking} onClick={() => act(() => R.togglePlay(run))}>
        {run.playing ? 'Pause' : 'Play'}
      </button>
      <div className="test-speeds" role="group" aria-label="Speed">
        {CONFIG.sim.speeds.map((s) => (
          <button key={s} type="button" className={'small' + (run.speed === s ? ' toggled' : '')} data-control-id={`test.speed.${s}`} aria-pressed={run.speed === s} onClick={() => act(() => R.setSpeed(run, s))}>
            {s}x
          </button>
        ))}
      </div>
      <span className="test-clock" data-control-id="test.clock" data-seconds={state.tS.toFixed(1)}>
        {R.clockText(state.tS)}
      </span>
      <div className="test-timeline">
        <input
          type="range"
          className="test-scrubber"
          data-control-id="test.scrubber"
          aria-label="Time"
          min={0}
          max={end}
          step="any"
          disabled={end <= 0}
          value={looking ? Math.min(end, state.tS) : end}
          onChange={(e) => act(() => R.scrubTo(run, Number(e.target.value)))}
        />
        <div className="test-marks" aria-hidden="false">
          {run.timeline.events.map((ev, i) => (
            <span
              key={i}
              className={'test-mark' + (ev.byItself ? ' test-mark-itself' : '')}
              style={{ left: `${pct(ev.tS)}%` }}
              title={`${R.clockText(ev.tS)}  ${ev.label}${ev.byItself ? ' (nobody clicked)' : ''}`}
              data-control-id={`test.mark.${i}`}
              data-label={ev.label}
              data-seconds={ev.tS.toFixed(2)}
              data-by-itself={ev.byItself ? 'true' : undefined}
            />
          ))}
        </div>
      </div>
      {looking && (
        <>
          <button type="button" className="primary" data-control-id="test.continue" onClick={() => act(() => R.continueFromHere(run))}>
            Continue from here
          </button>
          <button type="button" data-control-id="test.now" onClick={() => act(() => R.backToNow(run))}>
            Back to now
          </button>
        </>
      )}
      <button type="button" data-control-id="test.reset" onClick={() => act(() => R.reset(run))}>
        Reset
      </button>
    </div>
  )
}
