import type { PanoStripView } from './panoStripView'
import { projectSky, skyAt } from './panoProjection'
import { useT } from './i18n'

type ViewPitchHudProps = {
  /** Look pitch: 0 = horizon, + = up, − = down (deg). */
  pitchDeg: number
  stripView?: PanoStripView | null
  viewportHeight?: number
}

const PX_PER_DEG = 2.6
const TICK_STEP_DEG = 5
/** Visible ladder span around the caret (±). */
const HALF_SPAN_DEG = 45
const PITCH_MIN = -90
const PITCH_MAX = 90

function clampPitch(deg: number): number {
  return Math.min(PITCH_MAX, Math.max(PITCH_MIN, deg))
}

function tickClassName(deg: number): string {
  if (deg === 0) return 'moon-preview-pitch-tape__mark is-horizon'
  if (deg % 30 === 0) return 'moon-preview-pitch-tape__mark is-major'
  if (deg % 15 === 0) return 'moon-preview-pitch-tape__mark is-medium'
  return 'moon-preview-pitch-tape__mark is-minor'
}

const tapeDegrees = Array.from({ length: (PITCH_MAX - PITCH_MIN) / TICK_STEP_DEG + 1 }, (_, index) => {
  return PITCH_MIN + index * TICK_STEP_DEG
})
function mark(deg: number, top: number) {
  const labeled = deg % 15 === 0
  return (
    <span
      key={deg}
      className={tickClassName(deg)}
      style={{ top }}
    >
      <i />
      {labeled ? (
        <em>{deg === 0 ? '0' : deg > 0 ? `+${deg}` : String(deg)}</em>
      ) : null}
    </span>
  )
}
const tapeMarks = tapeDegrees.map(deg => mark(deg, -deg * PX_PER_DEG))

function formatPitchLabel(pitchDeg: number): string {
  const p = Math.round(clampPitch(pitchDeg))
  if (p === 0) return '0° · horizon'
  if (p > 0) return `+${p}°`
  return `${p}°`
}

/**
 * Vertical pitch ladder (aircraft-style), companion to the heading tape.
 * Track is anchored at mid-window (`top: 50%`); scroll uses px only — absolute
 * marks must not rely on `%` of the track (height collapses to 0).
 */
export function ViewPitchHud({ pitchDeg, stripView, viewportHeight = 0 }: ViewPitchHudProps) {
  const t = useT()
  const pitch = stripView ? skyAt(stripView,0,viewportHeight,0,viewportHeight/2).alt : clampPitch(pitchDeg)
  const windowH = HALF_SPAN_DEG * 2 * PX_PER_DEG

  return (
    <div
      className="moon-preview-pitch-tape"
      aria-label={t('immersive.pitch.site', {
        label: formatPitchLabel(pitch),
      })}
    >
      <div
        className="moon-preview-pitch-tape__window"
        style={{ height: windowH }}
      >
        <div
          className="moon-preview-pitch-tape__track"
          style={{
            top: '50%',
            transform: stripView ? undefined : `translateY(${pitch * PX_PER_DEG}px)`,
          }}
        >
          {stripView ? tapeDegrees.map(deg => {
            const point = projectSky(stripView, 0, viewportHeight, stripView.centerAzDeg, deg)
            return point.visible ? mark(deg, point.y - viewportHeight / 2) : null
          }) : tapeMarks}
        </div>
        <div className="moon-preview-pitch-tape__caret" aria-hidden="true" />
      </div>
      <span className="moon-preview-pitch-tape__readout">
        {formatPitchLabel(pitch)}
      </span>
    </div>
  )
}
