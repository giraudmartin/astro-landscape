import type { PanoStripView } from './panoStripView'
import { projectSky, skyAt } from './panoProjection'
import { stelProjectEye } from './stelProjector'
import { useT } from './i18n'
import { memo } from 'react'

type ViewPitchHudProps = {
  pitchDeg: number
  stageVfovDeg: number
  stripView?: PanoStripView | null
  viewportHeight: number
}

const windowH = 234
const rad = Math.PI / 180
// Hundredths of a degree keep tick positions stable across zero.
const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 1500, 3000]

export function pitchTape({ pitchDeg, stageVfovDeg, stripView, viewportHeight: h }: ViewPitchHudProps) {
  const pitch = stripView ? skyAt(stripView, 0, h, 0, h / 2).alt : pitchDeg
  const ticks: { value: number; top: number; kind: string }[] = []
  const rounded = Math.round(pitch * 100) / 100
  const label = rounded === 0 ? '0° · horizon' : (rounded > 0 ? '+' : '') + rounded.toFixed(2) + '°'
  if (h <= 0 || !Number.isFinite(pitch)) return { ticks, label }

  // Measure along the meridian through the aim point, not at the curved image edge.
  function offset(deg: number) {
    if (stripView) {
      const p = projectSky(stripView, 0, h, stripView.centerAzDeg, deg)
      return p.visible ? p.y - h / 2 : NaN
    }
    const a = (deg - pitch) * rad
    const p = stelProjectEye({ x: 0, y: Math.sin(a), z: Math.cos(a) }, stageVfovDeg, 1)
    return p ? -p.ndcY * h / 2 : NaN
  }

  const scale = Math.abs(offset(pitch + (pitch > 0 ? -0.01 : 0.01)))
  // Allow for subpixel differences from the nonlinear projection at the 10 px boundary.
  const step = steps.find(s => s * scale >= 9.9) ?? 3000
  const center = Math.round(pitch * 100 / step)
  const stride = step * scale >= 23 ? 1 : step % 3 === 0 ? 2 : 5
  for (let i = center - 14; i <= center + 14; i++) {
    const value = i * step / 100
    if (Math.abs(value) > 90) continue
    const top = offset(value)
    if (!(Math.abs(top) <= windowH / 2)) continue
    const kind = value === 0 ? 'horizon' : i % stride ? 'minor' : i % (2 * stride) ? 'medium' : 'major'
    ticks.push({ value, top, kind })
  }
  return { ticks, label }
}

export const ViewPitchHud = memo(function ViewPitchHud(props: ViewPitchHudProps) {
  const t = useT()
  const { ticks, label } = pitchTape(props)
  return (
    <div className="moon-preview-pitch-tape" aria-label={t('immersive.pitch.site', { label })}>
      <div className="moon-preview-pitch-tape__window" style={{ height: windowH }}>
        <div className="moon-preview-pitch-tape__track" style={{ top: '50%' }}>
          {ticks.map(({ value, top, kind }) => (
            <span
              key={value}
              className={`moon-preview-pitch-tape__mark is-${kind}${kind !== 'minor' && !Number.isInteger(value) ? ' is-fractional' : ''}`}
              style={{ top }}
            >
              <i />
              {kind !== 'minor' && <em>{value > 0 ? '+' : ''}{value}</em>}
            </span>
          ))}
        </div>
        <div className="moon-preview-pitch-tape__caret" aria-hidden="true" />
      </div>
      <span className="moon-preview-pitch-tape__readout">{label}</span>
    </div>
  )
})
