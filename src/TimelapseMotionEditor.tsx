import type { RailScene } from './railScene'
import { RailEditor, signedCm } from './RailEditor'
import { TimelapsePicker } from './TimelapsePicker'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useT } from './i18n'
import { civilClockFromUtc } from './timeZone'
import type { TimelapseSite } from './timelapseSheet'
import { motionAtShot, timelapseShotCount, type TimelapsePlan, type TimelapseAim, type TimelapseMotion } from './timelapse'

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


type Endpoint = 'start' | 'end'
export type MotionView = (aim: TimelapseAim, east: number, north: number, up: number) => void
const endpoints = ['start', 'end'] as const
const angles = (aim: TimelapseAim) => aim.yaw.toFixed(2) + '° / ' + aim.pitch.toFixed(2) + '°'

export function MotionPicker({ initial, motion, plan, site, show, seek, finish }: {
  initial: Endpoint
  motion: TimelapseMotion
  plan: TimelapsePlan
  site: TimelapseSite
  show: MotionView
  seek?: (utc: number) => void
  finish: (motion?: TimelapseMotion) => void
}) {
  const t = useT()
  const [active, setActive] = useState(initial)
  const [draft, setDraft] = useState(motion)
  // Freeze the session origin while the live playhead and camera move.
  const [session] = useState(() => {
    const count = timelapseShotCount(plan.durationMin, plan.intervalS)
    const end = site.utcMs + (count - 1) * plan.intervalS * 1000
    return {
      start: site.utcMs, end,
      move(key: Endpoint, path: TimelapseMotion) {
        const { east, north, up } = motionAtShot(path, key === 'start' ? 0 : 1, 2)
        show(path[key], east, north, up)
        seek?.(key === 'start' ? site.utcMs : end)
      },
      restore() {
        show(site, 0, 0, 0)
        seek?.(site.utcMs)
      },
    }
  })
  useLayoutEffect(() => session.restore, [session])
  useLayoutEffect(() => session.move(active, draft), [session, active, draft])
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); finish() }
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [finish])
  function capture() {
    const yaw = Number(site.yaw.toFixed(2)) % 360
    const pitch = Math.max(-85, Math.min(85, Number(site.pitch.toFixed(2))))
    return { ...draft, [active]: { yaw, pitch } }
  }
  return <TimelapsePicker mode="aim" action={t('common.save')}
    confirm={() => finish(capture())} cancel={() => finish()}>
    <div className="tl-picker__tabs" role="group" aria-label={t('viewfinder.tlapse.adjustAim')}>
      {endpoints.map(key => <button type="button" key={key}
        aria-pressed={key === active} onClick={() => {
          if (key !== active) { setDraft(capture()); setActive(key) }
        }}>
        <span>{t(key === 'start' ? 'viewfinder.tlapse.start' : 'viewfinder.tlapse.end')}</span>
        <strong>{civilClockFromUtc(session[key], site).slice(0, 5)}</strong>
      </button>)}
    </div>
    <div className="tl-picker__angles">
      <div><small>{t('viewfinder.tlapse.az')}</small><strong>{site.yaw.toFixed(2)}°</strong></div>
      <div><small>{t('viewfinder.tlapse.alt')}</small><strong>{site.pitch.toFixed(2)}°</strong></div>
    </div>
  </TimelapsePicker>
}

export function TimelapseMotionEditor({ motion, pick, disabled, change, railScene }: {
  railScene: RailScene
  motion: TimelapseMotion
  pick: (key: Endpoint) => void
  disabled?: boolean
  change: (motion: TimelapseMotion) => void
}) {
  const t = useT()
  const [editingRail, setEditingRail] = useState(false)
  return (
    <div className="tl-motion">
      {endpoints.map(key => (
        <button type="button" key={key} className="tl-range-open tl-aim" disabled={disabled}
          onClick={() => pick(key)}>
          <strong>{t(key === 'start' ? 'viewfinder.tlapse.start' : 'viewfinder.tlapse.end')}</strong>
          <span>{angles(motion[key])}</span>
          {t('viewfinder.tlapse.frameAim')} ↗
        </button>
      ))}
      <details>
        <summary>{t('viewfinder.tlapse.angles')}</summary>
        {endpoints.map(key => <fieldset key={key}>
          <legend>{t(key === 'start' ? 'viewfinder.tlapse.start' : 'viewfinder.tlapse.end')}</legend>
          <div className="tl-motion__row">
            <Coordinate label={t('viewfinder.tlapse.az')} value={motion[key].yaw}
              change={yaw => change({ ...motion, [key]: { ...motion[key], yaw } })} />
            <Coordinate label={t('viewfinder.tlapse.alt')} altitude value={motion[key].pitch}
              change={pitch => change({ ...motion, [key]: { ...motion[key], pitch } })} />
          </div>
        </fieldset>)}
      </details>
      {!motion.railCm && motion.start.yaw === motion.end.yaw && motion.start.pitch === motion.end.pitch && (
        <p className="vf-camera-pop__hint">{t('viewfinder.tlapse.sameAim')}</p>
      )}
      <div className="tl-rail-controls">
        <label className="tl-motion__toggle">
          <input type="checkbox" checked={motion.railCm > 0} disabled={disabled}
            onChange={e => change({
              ...motion,
              railCm: e.target.checked ? 100 : 0,
              railRiseCm: 0,
              railAz: e.target.checked ? Number(((motion.start.yaw + 90) % 360).toFixed(2)) % 360 : motion.railAz,
            })} />
          {t('viewfinder.tlapse.rail')}
        </label>
        {motion.railCm > 0 && (
          <button type="button" disabled={disabled} onClick={() => change({
            ...motion,
            railRiseCm: -(motion.railRiseCm ?? 0),
            railAz: Number(((motion.railAz + 180) % 360).toFixed(2)) % 360,
          })}>
            ⇄ {t('viewfinder.tlapse.reverse')}
          </button>
        )}
      </div>
      {motion.railCm > 0 && (
        <button type="button" className="tl-range-open tl-rail-open" disabled={disabled} onClick={() => setEditingRail(true)}>
          <strong>{t('viewfinder.tlapse.railEdit')} ↗</strong>
          <span>{motion.railCm} cm · Δh {signedCm(motion.railRiseCm ?? 0)}</span>
        </button>
      )}
      {editingRail && <RailEditor motion={motion} railScene={railScene} finish={next => {
        if (next) change(next)
        setEditingRail(false)
      }} />}
    </div>
  )
}
