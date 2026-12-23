import { TimelapsePicker } from './TimelapsePicker'
import { usePublishRange } from './TimelineRangeContext'
import { useEffect, useLayoutEffect, useState } from 'react'
import { useT } from './i18n'
import { civilClockFromUtc, civilDateFromUtc } from './timeZone'
import { TIMELAPSE_DURATION_MAX_MIN, type TimelapsePlan } from './timelapse'
import type { TimelapseSite } from './timelapseSheet'

const minute = 60_000

export function rangeLabel(site: TimelapseSite, durationMin: number, start = site.utcMs) {
  const end = start + durationMin * minute
  const nextDay = civilDateFromUtc(start, site) !== civilDateFromUtc(end, site)
  const clock = (utc: number) => civilClockFromUtc(utc, site).slice(0, 5)
  return clock(start) + ' → ' + clock(end) + (nextDay ? ' (+1)' : '')
}

export function TimelapseRangePicker({ site, plan, seek, finish }: {
  site: TimelapseSite
  plan: TimelapsePlan
  seek: (utc: number) => void
  finish: (start?: number, durationMin?: number) => void
}) {
  const t = useT()
  const [start, setStart] = useState<number | null>(null)
  // Match the minute displayed by the timeline and the precision of durationMin.
  const cursor = Math.floor(site.utcMs / minute) * minute
  const publish = usePublishRange()
  const [adjusted, setAdjusted] = useState<{ start: number, end: number } | null>(null)
  const from = adjusted?.start ?? start ?? cursor
  const to = adjusted?.end ?? (start === null ? cursor + plan.durationMin * minute : cursor)
  const duration = (to - from) / minute
  const min = Math.max(1, Math.ceil(plan.poseS / 60))
  const valid = duration >= min && duration <= TIMELAPSE_DURATION_MAX_MIN

  useLayoutEffect(() => {
    publish({
      start: from,
      end: Math.max(from + min * minute, Math.min(to, from + TIMELAPSE_DURATION_MAX_MIN * minute)),
      initialMinutes: plan.durationMin, minMinutes: min,
      move: (start, end) => setAdjusted({ start, end }),
    })
  }, [publish, from, to, min, plan.durationMin])
  useLayoutEffect(() => () => publish(null), [publish])

  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) finish()
    }
    window.addEventListener('keydown', cancel)
    return () => window.removeEventListener('keydown', cancel)
  }, [finish])

  const first = !adjusted && start === null
  const nextDay = civilDateFromUtc(from, site) !== civilDateFromUtc(to, site)
  return <TimelapsePicker mode="range" next={first} disabled={!first && !valid}
    action={adjusted ? t('viewfinder.tlapse.applyRange') : first ? t('viewfinder.tlapse.setStart') : t('viewfinder.tlapse.setEnd')}
    cancel={() => finish()}
    confirm={() => {
      if (adjusted) finish(from, duration)
      else if (start === null) {
        setStart(cursor)
        seek(cursor + plan.durationMin * minute)
      } else if (valid) finish(start, duration)
    }}>
    {valid ? <div className="tl-picker__times">
      <div data-active={first || !!adjusted}>
        <small>{t('viewfinder.tlapse.start')}</small>
        <strong>{civilClockFromUtc(from, site).slice(0, 5)}</strong>
      </div>
      <svg width="30" height="12" viewBox="0 0 30 12" fill="none" stroke="currentColor" aria-hidden="true">
        <circle cx="3" cy="6" r="2" /><path d="M5 6h23m-4-4 4 4-4 4" />
      </svg>
      <div data-active={!first}>
        <small>{t('viewfinder.tlapse.end')}</small>
        <strong>{civilClockFromUtc(to, site).slice(0, 5)}{nextDay && <sup>+1</sup>}</strong>
      </div>
    </div> : <span role="alert">{t('viewfinder.tlapse.rangeLimit', { min })}</span>}
  </TimelapsePicker>
}
