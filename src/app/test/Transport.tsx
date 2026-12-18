// The bar under the drawing: play, speed, clock, timeline with the changes marked, scrubber, reset.
// It is always the same height. On a phone it is two rows: the buttons, then the scrubber alone.
import type { ReactNode } from 'react'
import { CONFIG } from '../../shared/config'
import type { SimState } from '../../shared/sim/types'
import { HelpButton } from '../layout/HelpButton'
import * as R from './run'

interface Props {
  run: R.Run
  /** The state on show: the present, or the past when scrubbed back. */
  state: SimState
  onChange: () => void
  compact: boolean
  help: ReactNode
}

export function Transport({ run, state, onChange, compact, help }: Props) {
  const act = (fn: () => void) => {
    fn()
    onChange()
  }
  const end = run.timeline.endS
  const looking = R.isLooking(run)
  const pct = (tS: number) => (end > 0 ? Math.min(100, Math.max(0, (tS / end) * 100)) : 0)

  const play = (
    <button type="button" className={'primary test-play' + (compact ? ' test-play-icon' : '')} data-control-id="test.play" aria-label={run.playing ? 'Pause' : 'Play'} disabled={looking} onClick={() => act(() => R.togglePlay(run))}>
      {compact ? (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
          {run.playing ? <path d="M7 5h3.500v14H7zM13.500 5H17v14h-3.500z" /> : <path d="M8 5l11 7-11 7z" />}
        </svg>
      ) : run.playing ? (
        'Pause'
      ) : (
        'Play'
      )}
    </button>
  )
  const speeds = compact ? (
    <select className="test-speed-select" aria-label="Speed" data-control-id="test.speed.select" value={run.speed} onChange={(e) => act(() => R.setSpeed(run, Number(e.target.value)))}>
      {CONFIG.sim.speeds.map((s) => (
        <option key={s} value={s}>
          {s}x
        </option>
      ))}
    </select>
  ) : (
    <div className="test-speeds" role="group" aria-label="Speed">
      {CONFIG.sim.speeds.map((s) => (
        <button key={s} type="button" className={'small' + (run.speed === s ? ' toggled' : '')} data-control-id={`test.speed.${s}`} aria-pressed={run.speed === s} onClick={() => act(() => R.setSpeed(run, s))}>
          {s}x
        </button>
      ))}
    </div>
  )
  const clock = (
    <span className="test-clock" data-control-id="test.clock" data-seconds={state.tS.toFixed(1)}>
      {R.clockText(state.tS)}
    </span>
  )
  const scrubber = (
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
  )
  const lookingButtons = looking && (
    <>
      <button type="button" className="primary" data-control-id="test.continue" onClick={() => act(() => R.continueFromHere(run))}>
        {compact ? 'Continue' : 'Continue from here'}
      </button>
      <button type="button" data-control-id="test.now" aria-label="Back to now" onClick={() => act(() => R.backToNow(run))}>
        {compact ? 'Now' : 'Back to now'}
      </button>
    </>
  )
  const reset = (
    <button type="button" data-control-id="test.reset" onClick={() => act(() => R.reset(run))}>
      Reset
    </button>
  )
  const helpButton = (
    <HelpButton controlId="test.help" title="Help with the test" placement="above">
      {help}
    </HelpButton>
  )

  if (compact)
    return (
      <div className="test-transport is-compact" data-control-id="test.transport">
        <div className="test-transport-row">
          {looking ? lookingButtons : (
            <>
              {play}
              {speeds}
              {clock}
            </>
          )}
          <span className="spacer" />
          {reset}
          {helpButton}
        </div>
        {scrubber}
      </div>
    )
  return (
    <div className="test-transport" data-control-id="test.transport">
      {play}
      {speeds}
      {clock}
      {scrubber}
      {lookingButtons}
      {reset}
      {helpButton}
    </div>
  )
}
