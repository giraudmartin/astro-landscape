import type { RailScene } from './railScene'
import { Coordinate } from './TimelapseCoordinate'
import { RailEditor } from './RailEditor'
import { TimelapsePicker, type PickerCameraPanel } from './TimelapsePicker'
import { usePublishRange } from './TimelineRangeContext'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useT } from './i18n'
import type { TimelapseSite } from './timelapseSheet'
import { motionAtShot, timelapsePanDeg, TIMELAPSE_DURATION_MAX_MIN, type TimelapsePlan, type TimelapseAim, type TimelapseMotion } from './timelapse'

type Endpoint = 'start' | 'end'
export type MotionGuides = { motion: TimelapseMotion, active: Endpoint | null }
export type MotionView = (aim: TimelapseAim, east: number, north: number, up: number, guides?: MotionGuides) => void
const minute = 60_000

export function MotionPicker({ motion, plan, site, show, seek, finish, cameraPanel, railScene }: {
  railScene: RailScene
  cameraPanel: PickerCameraPanel
  motion: TimelapseMotion
  plan: TimelapsePlan
  site: TimelapseSite
  show: MotionView
  seek?: (utc: number) => void
  finish: (next?: TimelapsePlan) => void
}) {
  const t = useT()
  const [active, setActive] = useState<Endpoint>('start')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [draft, setDraft] = useState(motion)
  const [railDraft, setRailDraft] = useState(motion.railCm > 0 ? { motion, first: true } : null)
  const publish = usePublishRange()
  const [session] = useState(() => ({ site, show, seek }))
  const [tripodM, setTripodM] = useState(site.eyeHeightM)
  const heightOffset = tripodM - session.site.eyeHeightM
  const returnTime = useRef(site.utcMs)
  const [times, setTimes] = useState(() => {
    const start = Math.floor(site.utcMs / minute) * minute
    return { start, end: start + plan.durationMin * minute }
  })
  const { start, end } = times
  const [preview, setPreview] = useState<number | null>(null)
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
    session.show(pose, pose.east, pose.north, heightOffset + pose.up, {
      motion: draft, active: preview === null ? active : null,
    })
    session.seek?.(utc)
  }, [session, active, draft, preview, times, start, end, heightOffset])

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
        setDraft(capture())
        setPreview(Math.max(start, Math.min(utc, end)))
      },
    })
  }, [publish, start, end, minMinutes, plan.durationMin, select, active, capture])

  function adjustAim(patch: Partial<TimelapseAim>) {
    setDraft({ ...draft, [active]: { yaw, pitch, ...patch } })
  }

  if (railDraft) return <RailEditor motion={railDraft.motion} railScene={railScene}
    tripodM={tripodM} originM={session.site.eyeHeightM} finish={(next, height) => {
    if (!next && railDraft.first) return finish()
    if (next) {
      setDraft(next)
      setTripodM(height ?? tripodM)
    }
    setRailDraft(null)
  }} />

  const position = motionAtShot(draft, ((preview ?? times[active]) - start) / (end - start), 2)
  const clearance = Math.round((heightOffset + position.up - railScene.ground(position.east, position.north)) * 100)
  return <TimelapsePicker mode="aim" action={t('common.save')}
    detailsOpen={detailsOpen} setDetailsOpen={setDetailsOpen}
    site={site} start={start} end={end} active={preview === null ? active : null}
    rail={draft.railCm > 0 ? { cm: draft.railCm, open: () => setRailDraft({ motion: capture(), first: false }) } : undefined}
    select={select} cameraPanel={cameraPanel}
    confirm={() => {
      if (heightOffset) railScene.setTripodHeight(tripodM)
      returnTime.current = start
      finish({ ...plan, motion: { ...capture(), confirmed: true }, durationMin: (end - start) / minute })
    }} cancel={() => finish()}>
    <div className="tl-picker__angles">
      {preview === null ? <>
        <Coordinate label={t('viewfinder.tlapse.az')} value={yaw} change={yaw => adjustAim({ yaw })} />
        <Coordinate label={t('viewfinder.tlapse.alt')} altitude value={pitch} change={pitch => adjustAim({ pitch })} />
      </> : <>
        <div><small>{t('viewfinder.tlapse.az')}</small><strong>{site.yaw.toFixed(2)}°</strong></div>
        <div><small>{t('viewfinder.tlapse.alt')}</small><strong>{site.pitch.toFixed(2)}°</strong></div>
      </>}
      {draft.railCm > 0 && <div className="tl-picker__height" data-negative={clearance < 0}>
        <small>{t('viewfinder.tlapse.railAbove')}</small>
        <strong>{clearance} cm</strong>
      </div>}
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
  </TimelapsePicker>
}
