import { TimelapsePicker, type PickerCameraPanel } from './TimelapsePicker'
import { usePublishRange, type TimelineRange } from './TimelineRangeContext'
import { useLayoutEffect, useState } from 'react'
import { useT } from './i18n'
import { civilClockFromUtc, civilDateFromUtc } from './timeZone'
import { TIMELAPSE_DURATION_MAX_MIN, type TimelapseAim, type TimelapsePlan } from './timelapse'
import type { TimelapseSite } from './timelapseSheet'

const minute = 60_000

export function rangeLabel(site: TimelapseSite, durationMin: number, start = site.utcMs) {
  const end = start + durationMin * minute
  const nextDay = civilDateFromUtc(start, site) !== civilDateFromUtc(end, site)
  const clock = (utc: number) => civilClockFromUtc(utc, site).slice(0, 5)
  return clock(start) + ' → ' + clock(end) + (nextDay ? ' (+1)' : '')
}

export function TimelapseRangePicker({ site, plan, seek, finish, frame, cameraPanel }: {
  cameraPanel: PickerCameraPanel
  frame: NonNullable<TimelineRange['equatorialStart']>
  site: TimelapseSite
  plan: TimelapsePlan
  seek: (utc: number) => void
  finish: (start?: number, durationMin?: number, aim?: TimelapseAim) => void
}) {
  const t = useT()
  const [start, setStart] = useState<number | null>(null)
  const [savedEnd, setSavedEnd] = useState<number | null>(null)
  const [pinned, setPinned] = useState<TimelineRange['equatorialStart']>()
  const equatorial = plan.support === 'equatorial'
  const { yaw, pitch, roll } = frame
  // Match the minute displayed by the timeline and the precision of durationMin.
  const cursor = Math.floor(site.utcMs / minute) * minute
  const publish = usePublishRange()
  const [adjusted, setAdjusted] = useState<{ start: number, end: number } | null>(null)
  const from = adjusted?.start ?? start ?? cursor
  const to = adjusted?.end ?? (start === null ? savedEnd ?? cursor + plan.durationMin * minute : cursor)
  const duration = (to - from) / minute
  const min = Math.max(1, Math.ceil(plan.poseS / 60))
  const valid = duration >= min && duration <= TIMELAPSE_DURATION_MAX_MIN

  useLayoutEffect(() => {
    publish({
      start: from,
      end: Math.max(from + min * minute, Math.min(to, from + TIMELAPSE_DURATION_MAX_MIN * minute)),
      initialMinutes: plan.durationMin, minMinutes: min,
      equatorialStart: pinned,
      move: (start, end, edge) => {
        if (!equatorial) setAdjusted({ start, end })
        else if (edge === 'end' && !pinned) {
          setStart(start)
          setPinned({ yaw, pitch, roll })
        }
      },
    })
  }, [publish, from, to, min, plan.durationMin, equatorial, pinned, yaw, pitch, roll])
  useLayoutEffect(() => () => publish(null), [publish])

  const first = !adjusted && start === null
  const next = first && savedEnd === null
  const editStart = () => {
    if (start === null) return
    setSavedEnd(to)
    setPinned(undefined)
    setStart(null)
    seek(start)
  }
  const editEnd = () => {
    if (!first) return
    setStart(from)
    if (equatorial) setPinned(frame)
    seek(to)
  }
  return <TimelapsePicker mode="range" next={next} disabled={!next && !valid}
    site={site} start={from} end={to} active={adjusted ? 'both' : first ? 'start' : 'end'}
    select={equatorial ? key => key === 'start' ? editStart() : editEnd() : undefined}
    cameraPanel={equatorial ? cameraPanel : undefined}
    action={next ? t('viewfinder.tlapse.setStart') : equatorial || adjusted ? t('viewfinder.tlapse.applyRange') : t('viewfinder.tlapse.setEnd')}
    cancel={() => finish()}
    confirm={() => {
      if (next) return editEnd()
      const aim = pinned ?? frame
      if (valid) finish(from, duration, equatorial ? { yaw: aim.yaw, pitch: aim.pitch } : undefined)
    }}>
    {!valid && <span role="alert">{t('viewfinder.tlapse.rangeLimit', { min })}</span>}
  </TimelapsePicker>
}
