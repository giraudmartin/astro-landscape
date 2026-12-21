import { useEffect, useState } from 'react'
import { useT } from './i18n'
import type { TimelapseAim, TimelapseMotion } from './timelapse'

function Coordinate({ label, value, altitude, change }: {
  label: string
  value: number
  altitude?: boolean
  change: (value: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  return (
    <label>
      {label} (°)
      <input type="number" step="0.01" min={altitude ? -85 : 0} max={altitude ? 85 : 360}
        value={draft} onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
        onBlur={event => {
          const n = event.target.valueAsNumber
          const next = !Number.isFinite(n) ? value : altitude
            ? Math.max(-85, Math.min(85, n)) : ((n % 360) + 360) % 360
          const rounded = Number(next.toFixed(2)) % 360
          setDraft(String(rounded))
          change(rounded)
        }} />
    </label>
  )
}

export function TimelapseMotionEditor({ motion, aim, change }: {
  motion: TimelapseMotion
  aim: TimelapseAim
  change: (motion: TimelapseMotion) => void
}) {
  const t = useT()
  return (
    <div className="tl-motion">
      {(['start', 'end'] as const).map(key => (
        <fieldset key={key}>
          <legend>{key === 'start' ? t('viewfinder.tlapse.start') : t('viewfinder.tlapse.end')}</legend>
          <div className="tl-motion__row">
            <Coordinate label={t('viewfinder.tlapse.az')} value={motion[key].yaw}
              change={yaw => change({ ...motion, [key]: { ...motion[key], yaw } })} />
            <Coordinate label={t('viewfinder.tlapse.alt')} altitude value={motion[key].pitch}
              change={pitch => change({ ...motion, [key]: { ...motion[key], pitch } })} />
            <button type="button" onClick={() => change({ ...motion, [key]: aim })}>
              {t('viewfinder.tlapse.capture')}
            </button>
          </div>
        </fieldset>
      ))}
      {!motion.railCm && motion.start.yaw === motion.end.yaw && motion.start.pitch === motion.end.pitch && (
        <p className="vf-camera-pop__hint">{t('viewfinder.tlapse.sameAim')}</p>
      )}
      <label className="tl-motion__toggle">
        <input type="checkbox" checked={motion.railCm > 0}
          onChange={e => change({ ...motion, railCm: e.target.checked ? 100 : 0 })} />
        {t('viewfinder.tlapse.rail')}
      </label>
      {motion.railCm > 0 && (
        <div className="tl-motion__row">
          <label>
            {t('viewfinder.tlapse.travel')} · {motion.railCm} cm
            <input type="range" min="1" max="200" value={motion.railCm}
              onChange={e => change({ ...motion, railCm: Number(e.target.value) })} />
          </label>
          <Coordinate label={t('viewfinder.tlapse.railAz')} value={motion.railAz}
            change={railAz => change({ ...motion, railAz })} />
        </div>
      )}
    </div>
  )
}
