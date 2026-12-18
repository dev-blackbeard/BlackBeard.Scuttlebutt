// The splash: shown over the app for a moment when it opens, once per tab. The app loads
// underneath, so the splash costs no time. Any click or key clears it at once.
//
// The picture: the BlackBeard mark, faint, with two sparks for eyes; the app's name; and a pipe
// under the name that fills with water as the name appears. The BlackBeard mark and name sit at
// the foot of the page.
import { useEffect, useState, type CSSProperties } from 'react'
import { BRAND } from '../../shared/brand'
import { CONFIG } from '../../shared/config'
import { BrandMark } from './BrandMark'
import { planSplash, readSplashFacts, rememberSplashSeen, type SplashPlan } from './splash'
import './splash.css'

// The stage the picture is drawn on. It scales to fit the window. A window taller than it is wide
// gets a tall stage, so the picture fills the width and the name and tagline stay readable.
const WIDE = { stage: { width: 1280, height: 720 }, mark: { height: 520, top: 34 }, word: { baseline: 530, size: 150 }, pipe: { y: 580, left: 226, right: 1054 }, tagline: 24 }
const TALL = { stage: { width: 720, height: 1280 }, mark: { height: 374, top: 320 }, word: { baseline: 677, size: 108 }, pipe: { y: 715, left: 62, right: 658 }, tagline: 30 }

type Phase = 'waiting' | 'showing' | 'leaving' | 'gone'

export function Splash() {
  const [plan] = useState<SplashPlan>(() => planSplash(readSplashFacts()))
  const [spec] = useState(() => (window.innerHeight > window.innerWidth ? TALL : WIDE))
  const { stage: STAGE, mark: MARK, word: WORD, pipe: PIPE } = spec
  const [phase, setPhase] = useState<Phase>(plan.show ? 'waiting' : 'gone')

  // Start once the heading font is in, so the name does not jump from one typeface to another.
  useEffect(() => {
    if (phase !== 'waiting') return
    rememberSplashSeen()
    let live = true
    const start = () => live && setPhase((p) => (p === 'waiting' ? 'showing' : p))
    const timer = window.setTimeout(start, CONFIG.splash.fontWaitMs)
    document.fonts.load("700 1em 'Barlow Condensed'").then(start, start)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [phase])

  useEffect(() => {
    if (phase !== 'showing') return
    const timer = window.setTimeout(() => setPhase('leaving'), plan.showMs)
    return () => window.clearTimeout(timer)
  }, [phase, plan.showMs])

  useEffect(() => {
    if (phase !== 'leaving') return
    const timer = window.setTimeout(() => setPhase('gone'), plan.fadeMs)
    return () => window.clearTimeout(timer)
  }, [phase, plan.fadeMs])

  // Any key clears it; a click on it does too (the splash covers the page, so the click lands on it).
  useEffect(() => {
    if (phase === 'gone' || phase === 'leaving') return
    const skip = () => setPhase('leaving')
    window.addEventListener('keydown', skip)
    return () => window.removeEventListener('keydown', skip)
  }, [phase])

  if (phase === 'gone') return null

  const { width, height, eyes, path } = BRAND.mark
  const scale = MARK.height / height
  const markLeft = (STAGE.width - width * scale) / 2
  const style = { '--splash-run': `${CONFIG.splash.runMs}ms`, '--splash-fade': `${plan.fadeMs}ms` } as CSSProperties

  return (
    <div
      className={`splash is-${phase}${plan.animate ? '' : ' is-still'}`}
      style={style}
      role="img"
      aria-label={`${CONFIG.appName}, by ${BRAND.name}`}
      data-control-id="splash"
      onPointerDown={() => setPhase('leaving')}
    >
      <svg className="splash-stage" viewBox={`0 0 ${STAGE.width} ${STAGE.height}`} aria-hidden="true">
        <g transform={`translate(${markLeft} ${MARK.top}) scale(${scale})`}>
          <g className="splash-mark">
            <path fillRule="evenodd" d={path} />
          </g>
          {eyes.map((eye) => (
            <g key={eye.x} className="splash-spark">
              <circle className="splash-spark-glow" cx={eye.x} cy={eye.y} r={34} />
              <circle cx={eye.x} cy={eye.y} r={13} />
            </g>
          ))}
        </g>
        <text className="splash-word" x={STAGE.width / 2} y={WORD.baseline} fontSize={WORD.size} textAnchor="middle">
          {CONFIG.appName.toUpperCase()}
        </text>
        <line className="splash-pipe" x1={PIPE.left} y1={PIPE.y} x2={PIPE.right} y2={PIPE.y} />
        <line className="splash-water" x1={PIPE.left} y1={PIPE.y} x2={PIPE.right} y2={PIPE.y} pathLength={1} />
        <text className="splash-tagline" x={STAGE.width / 2} y={PIPE.y + 44} textAnchor="middle" fontSize={spec.tagline}>
          {CONFIG.splash.tagline}
        </text>
      </svg>
      <div className="splash-brand">
        <BrandMark className="splash-brand-mark" />
        <span>{BRAND.name.toUpperCase()}</span>
      </div>
    </div>
  )
}
