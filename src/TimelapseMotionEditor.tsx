import type { RailScene } from './railScene'
import { RailEditor, signedCm } from './RailEditor'
import { TimelapsePicker } from './TimelapsePicker'
import { usePublishRange } from './TimelineRangeContext'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useT } from './i18n'
import { civilClockFromUtc, civilDateFromUtc, utcMsFromCivil } from './timeZone'
import type { TimelapseSite } from './timelapseSheet'
import { motionAtShot, timelapsePanDeg, TIMELAPSE_DURATION_MAX_MIN, type TimelapsePlan, type TimelapseAim, type TimelapseMotion } from './timelapse'

function Coordinate({ label, value, altitude, change }: {
  label: string
  value: number
  altitude?: boolean
  change: (value: number) => void
}) {
  const [draft, setDraft] = useState(value.toFixed(2))
  useEffect(() => setDraft(value.toFixed(2)), [value])
  return (
    <label>
      <small>{label}</small>
      <input type="number" step="0.01" min={altitude ? -85 : 0} max={altitude ? 85 : 360}
        value={draft} onChange={event => setDraft(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
        onBlur={event => {
          const n = event.target.valueAsNumber
          const next = !Number.isFinite(n) ? value : altitude
            ? Math.max(-85, Math.min(85, n)) : ((n % 360) + 360) % 360
          const rounded = Number(next.toFixed(2)) % 360
          setDraft(rounded.toFixed(2))
          if (rounded !== Number(value.toFixed(2))) change(rounded)
        }} />
    </label>
  )
}


type Endpoint = 'start' | 'end'
export type MotionView = (aim: TimelapseAim, east: number, north: number, up: number) => void
const endpoints = ['start', 'end'] as const
const minute = 60_000

function EndpointTime({ label, clock, change }: {
  label: string
  clock: string
  change: (hour: number, minute: number) => void
}) {
  const [value, setValue] = useState(clock)
  useEffect(() => setValue(clock), [clock])
  return <input type="time" aria-label={label} value={value}
    onChange={event => setValue(event.target.value)}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }}
    onBlur={() => {
      if (!value || value === clock) { setValue(clock); return }
      const [hour, minute] = value.split(':').map(Number)
      change(hour!, minute!)
    }} />
}

export function MotionPicker({ motion, plan, site, show, seek, finish }: {
  motion: TimelapseMotion
  plan: TimelapsePlan
  site: TimelapseSite
  show: MotionView
  seek?: (utc: number) => void
  finish: (next?: TimelapsePlan) => void
}) {
  const t = useT()
  const [active, setActive] = useState<Endpoint>('start')
  const [draft, setDraft] = useState(motion)
  const publish = usePublishRange()
  const [session] = useState(() => ({ site, show, seek }))
  const returnTime = useRef(site.utcMs)
  const [times, setTimes] = useState(() => {
    const start = Math.floor(site.utcMs / minute) * minute
    return { start, end: start + plan.durationMin * minute }
  })
  const { start, end } = times
  const [preview, setPreview] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const minMinutes = Math.max(1, Math.ceil(plan.poseS / 60))
  const { yaw, pitch } = site
  // Only an endpoint can record a camera change. Scrubbing never writes a frame.
  const capture = useCallback(() => {
    if (preview !== null) return draft
    return { ...draft, [active]: {
      yaw: Number(yaw.toFixed(2)) % 360,
      pitch: Math.max(-85, Math.min(85, Number(pitch.toFixed(2)))),
    } }
  }, [active, draft, preview, yaw, pitch])

  const select = useCallback((key: Endpoint) => {
    setPlaying(false)
    setDraft(capture())
    setPreview(null)
    setActive(key)
  }, [capture])

  useLayoutEffect(() => () => {
    session.show(session.site, 0, 0, 0)
    session.seek?.(returnTime.current)
    publish(null)
  }, [session, publish])

  useLayoutEffect(() => {
    const utc = preview ?? times[active]
    const pose = motionAtShot(draft, (utc - start) / (end - start), 2)
    session.show(pose, pose.east, pose.north, pose.up)
    session.seek?.(utc)
  }, [session, active, draft, preview, times, start, end])

  useLayoutEffect(() => {
    const move = (start: number, end: number, key: Endpoint) => {
      select(key)
      setTimes({ start, end })
    }
    publish({
      start, end, minMinutes, initialMinutes: plan.durationMin, move,
      setTime(utc) {
        const time = Math.floor(utc / minute) * minute
        const min = minMinutes * minute
        const max = TIMELAPSE_DURATION_MAX_MIN * minute
        if (active === 'start') move(Math.max(end - max, Math.min(time, end - min)), end, active)
        else move(start, Math.max(start + min, Math.min(time, start + max)), active)
      },
      scrub(utc) {
        setPlaying(false)
        setDraft(capture())
        setPreview(Math.max(start, Math.min(utc, end)))
      },
    })
  }, [publish, start, end, minMinutes, plan.durationMin, select, active, capture])

  useEffect(() => {
    if (!playing) return
    const origin = performance.now()
    const timer = window.setInterval(() => {
      const fraction = Math.min(1, (performance.now() - origin) / 5000)
      setPreview(start + Math.round((end - start) * fraction))
      if (fraction === 1) setPlaying(false)
    }, 50)
    return () => window.clearInterval(timer)
  }, [playing, start, end])

  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); finish() }
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [finish])
  function editClock(key: Endpoint, hour: number, minutes: number) {
    // Anchor the edited clock to the other endpoint, including overnight ranges.
    const other = key === 'start' ? end : start
    const date = civilDateFromUtc(other, site)
    const at = (offset: number) => utcMsFromCivil(date, hour + offset, minutes, 0, site)
    const sameDay = at(0)
    const min = minMinutes * minute
    const max = TIMELAPSE_DURATION_MAX_MIN * minute
    select(key)
    if (key === 'start') {
      const time = sameDay >= end ? at(-24) : sameDay
      setTimes({ start: Math.max(end - max, Math.min(time, end - min)), end })
    } else {
      const time = sameDay <= start ? at(24) : sameDay
      setTimes({ start, end: Math.max(start + min, Math.min(time, start + max)) })
    }
  }

  function adjustAim(patch: Partial<TimelapseAim>) {
    setDraft({ ...draft, [active]: { yaw, pitch, ...patch } })
  }

  const playLabel = t(playing ? 'immersive.tlapse.pause' : 'viewfinder.tlapse.preview')
  return <TimelapsePicker mode="aim" action={t('common.save')}
    confirm={() => {
      returnTime.current = start
      finish({ ...plan, motion: capture(), durationMin: (end - start) / minute })
    }} cancel={() => finish()}>
    <div className="tl-picker__tabs" role="group" aria-label={t('viewfinder.tlapse.adjustAim')}>
      {endpoints.map(key => {
        const label = t(key === 'start' ? 'viewfinder.tlapse.start' : 'viewfinder.tlapse.end')
        const selected = preview === null && key === active
        return <div key={key} data-active={selected}>
          <button type="button" aria-pressed={selected} onClick={() => select(key)}>{label}</button>
          <EndpointTime label={label} clock={civilClockFromUtc(times[key], site).slice(0, 5)}
            change={(hour, minutes) => editClock(key, hour, minutes)} />
          {key === 'end' && civilDateFromUtc(start, site) !== civilDateFromUtc(end, site) && <sup>+1</sup>}
        </div>
      })}
    </div>
    <div className="tl-picker__angles">
      {preview === null ? <>
        <Coordinate label={t('viewfinder.tlapse.az')} value={yaw} change={yaw => adjustAim({ yaw })} />
        <Coordinate label={t('viewfinder.tlapse.alt')} altitude value={pitch} change={pitch => adjustAim({ pitch })} />
      </> : <>
        <div><small>{t('viewfinder.tlapse.az')}</small><strong>{site.yaw.toFixed(2)}°</strong></div>
        <div><small>{t('viewfinder.tlapse.alt')}</small><strong>{site.pitch.toFixed(2)}°</strong></div>
      </>}
    </div>
    <div className="tl-picker__pan" role="group" aria-label={t('viewfinder.tlapse.pan')}>
      <small>{t('viewfinder.tlapse.pan')}</small>
      {[false, true].map(longPan => {
        const path = { ...capture(), longPan }
        const pan = Number(timelapsePanDeg(path).toFixed(2))
        return <button type="button" key={String(longPan)} aria-pressed={!!draft.longPan === longPan}
          onClick={() => setDraft(path)}>
          {t(longPan ? 'viewfinder.tlapse.longPan' : 'viewfinder.tlapse.shortPan')}
          <span>{pan > 0 ? '+' : ''}{pan}°</span>
        </button>
      })}
    </div>
    <button type="button" className="tl-picker__play" title={playLabel} aria-label={playLabel}
      onClick={() => {
        if (!playing) { setDraft(capture()); setPreview(start) }
        setPlaying(!playing)
      }}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d={playing ? 'M3 2h4v12H3zM9 2h4v12H9z' : 'M3 1l11 7-11 7z'} />
      </svg>
    </button>
  </TimelapsePicker>
}

export function TimelapseMotionEditor({ motion, disabled, change, railScene }: {
  railScene: RailScene
  motion: TimelapseMotion
  disabled?: boolean
  change: (motion: TimelapseMotion) => void
}) {
  const t = useT()
  const [editingRail, setEditingRail] = useState(false)
  return (
    <div className="tl-motion">
      {!motion.railCm && !motion.longPan && motion.start.yaw === motion.end.yaw && motion.start.pitch === motion.end.pitch && (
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
