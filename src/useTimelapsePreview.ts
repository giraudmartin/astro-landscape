import { useCallback, useEffect, useRef, useState } from 'react'
import {
  horizontalToJ2000,
  j2000ToHorizontal,
  objectHorizontalAt,
  type CelestialObject,
} from './celestialObjects'
import { parallacticAngleRad } from './moonGlobe'
import {
  timelapseFieldRollDeg,
  motionAtShot,
  timelapsePreviewFrameDelayMs,
  timelapseStarTrailArcRad,
  timelapseShotCount,
  timelapseShotUtcMs,
  type TimelapsePlan,
  type TimelapseSupport,
} from './timelapse'

export type TimelapseLook = { yaw: number; pitch: number }

export type TimelapsePreviewPhase = 'idle' | 'playing' | 'paused' | 'ended'

export type TimelapsePreviewStatus = {
  phase: TimelapsePreviewPhase
  /** True while the timeline should stay hidden (playing / paused / ended). */
  active: boolean
  starTrailArcRad: number
  shotIndex: number
  shotCount: number
  support: TimelapseSupport
}

type PreviewSession = {
  plan: TimelapsePlan
  startUtcMs: number
  startLook: TimelapseLook
  shotCount: number
  intervalS: number
  support: TimelapseSupport
  playbackFps: number
  lockRaHours: number | null
  lockDecDeg: number | null
  trackObject: CelestialObject | null
  /** Parallactic angle at lock time — EQ field rotation baseline. */
  q0Rad: number
}

function previewStatus(
  session: PreviewSession,
  phase: Exclude<TimelapsePreviewPhase, 'idle'>,
  shotIndex: number,
): TimelapsePreviewStatus {
  return {
    phase,
    active: true,
    shotIndex,
    shotCount: session.shotCount,
    support: session.support,
    starTrailArcRad: timelapseStarTrailArcRad(session.plan.poseS, session.support),
  }
}

type UseTimelapsePreviewArgs = {
  lat: number
  lon: number
  elevationM: number
  selectedCelestial: CelestialObject | null
  getLook: () => TimelapseLook
  getSkyUtcMs: () => number
  onSkyUtcChange: (utcMs: number) => void
  onLookChange: (yaw: number, pitch: number, rollDeg?: number) => void
  onFrameRollChange: (rollDeg: number) => void
  onRailChange: (east: number, north: number, up: number) => void
}

const IDLE: TimelapsePreviewStatus = {
  phase: 'idle',
  starTrailArcRad: 0,
  active: false,
  shotIndex: 0,
  shotCount: 0,
  support: 'fixed',
}

/**
 * Owns timelapse preview playback so the settings panel can close
 * while the sequence keeps running (HUD elsewhere).
 */
export function useTimelapsePreview({
  lat,
  lon,
  elevationM,
  selectedCelestial,
  getLook,
  getSkyUtcMs,
  onSkyUtcChange,
  onLookChange,
  onFrameRollChange,
  onRailChange,
}: UseTimelapsePreviewArgs) {
  const [status, setStatus] = useState<TimelapsePreviewStatus>(IDLE)
  const sessionRef = useRef<PreviewSession | null>(null)
  const timerRef = useRef<number | null>(null)
  const shotIndexRef = useRef(0)
  const phaseRef = useRef<TimelapsePreviewPhase>('idle')
  phaseRef.current = status.phase

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.cancelAnimationFrame(timerRef.current)
      timerRef.current = null
    }
  }

  const resolveTarget = useCallback(
    (
      session: PreviewSession,
      utcMs: number,
    ): { yaw: number; pitch: number } => {
      // Prefer a selected body when it has a position; always fall back to the
      // RA/Dec lock of the viewfinder centre so EQ never leaves the look fixed
      // while the sky clock advances (that reads as a fixed tripod).
      if (session.trackObject) {
        const pos = objectHorizontalAt(
          session.trackObject,
          lat,
          lon,
          elevationM,
          utcMs,
        )
        if (pos) return { yaw: pos.azimuthDeg, pitch: pos.altitudeDeg }
      }
      if (session.lockRaHours != null && session.lockDecDeg != null) {
        const pos = j2000ToHorizontal(
          session.lockRaHours,
          session.lockDecDeg,
          lat,
          lon,
          elevationM,
          utcMs,
        )
        return { yaw: pos.azimuthDeg, pitch: pos.altitudeDeg }
      }
      return session.startLook
    },
    [elevationM, lat, lon],
  )

  const equatorialPose = useCallback((session: PreviewSession, utc: number) => {
    const target = resolveTarget(session, utc)
    const q = parallacticAngleRad(target.yaw, target.pitch, lat)
    return { ...target, cameraRoll: timelapseFieldRollDeg(session.q0Rad, q) }
  }, [lat, resolveTarget])

  const applyShot = useCallback(
    (session: PreviewSession, index: number) => {
      const utc = timelapseShotUtcMs(
        session.startUtcMs,
        session.intervalS,
        index,
      )
      onSkyUtcChange(utc)
      onFrameRollChange(0)

      if (session.support === 'motorized' && session.plan.motion) {
        const shot = motionAtShot(session.plan.motion, index, session.shotCount)
        onRailChange(shot.east, shot.north, shot.up)
        onLookChange(shot.yaw, shot.pitch, 0)
        return
      }
      if (session.support !== 'equatorial') {
        // Fixed tripod: camera stays put, sky drifts through the frame.
        onLookChange(session.startLook.yaw, session.startLook.pitch, 0)
        return
      }

      // Equatorial: track the lock point + field rotation (camera roll).
      // Stars stay fixed in the frame; the landscape tips over time.
      const target = equatorialPose(session, utc)
      onLookChange(target.yaw, target.pitch, target.cameraRoll)
    },
    [equatorialPose, onFrameRollChange, onRailChange, onLookChange, onSkyUtcChange],
  )

  const finishToEnded = useCallback(() => {
    clearTimer()
    const session = sessionRef.current
    if (!session) return
    const last = Math.max(0, session.shotCount - 1)
    shotIndexRef.current = last
    setStatus(previewStatus(session, 'ended', last))
  }, [])

  const scheduleFrom = useCallback(
    (index: number) => {
      const session = sessionRef.current
      if (!session) return
      clearTimer()
      const delayMs = timelapsePreviewFrameDelayMs(
        session.shotCount,
        session.playbackFps,
      )

      // Sample the preview clock once per display frame. Never queue overdue
      // shots, even when the compressed preview has thousands per second.
      const started = performance.now()
      const tick = () => {
        if (sessionRef.current !== session) return
        const due = index + Math.floor((performance.now() - started) / delayMs)
        const next = Math.min(due, session.shotCount - 1)
        if (next !== shotIndexRef.current) {
          shotIndexRef.current = next
          applyShot(session, next)
          setStatus(previewStatus(session, 'playing', next))
        }
        if (due >= session.shotCount) return finishToEnded()
        timerRef.current = window.requestAnimationFrame(tick)
      }
      timerRef.current = window.requestAnimationFrame(tick)
    },
    [applyShot, finishToEnded],
  )

  const buildSession = useCallback(
    (plan: TimelapsePlan, startLook: TimelapseLook, startUtcMs: number,
      aim = plan.equatorialStart ?? startLook): PreviewSession => {
      const shotCount = timelapseShotCount(plan.durationMin, plan.intervalS)

      let lockRaHours: number | null = null
      let lockDecDeg: number | null = null
      let trackObject: CelestialObject | null = null
      let q0Rad = 0

      if (plan.support === 'equatorial') {
        // Always pin RA/Dec of the framed sky (viewfinder centre) so tracking
        // cannot fail open into a fixed look.
        const eq = horizontalToJ2000(
          aim.pitch,
          aim.yaw,
          lat,
          lon,
          elevationM,
          startUtcMs,
        )
        lockRaHours = eq.raHours
        lockDecDeg = eq.decDeg
        q0Rad = parallacticAngleRad(aim.yaw, aim.pitch, lat)

        if (
          selectedCelestial &&
          (selectedCelestial.raHours != null ||
            selectedCelestial.catalogIds.body)
        ) {
          trackObject = selectedCelestial
          const pos = objectHorizontalAt(
            selectedCelestial,
            lat,
            lon,
            elevationM,
            startUtcMs,
          )
          // If the selection is up, lock on it instead of the look centre.
          if (pos) {
            const pinned = horizontalToJ2000(
              pos.altitudeDeg,
              pos.azimuthDeg,
              lat,
              lon,
              elevationM,
              startUtcMs,
            )
            lockRaHours = pinned.raHours
            lockDecDeg = pinned.decDeg
            q0Rad = parallacticAngleRad(pos.azimuthDeg, pos.altitudeDeg, lat)
          }
        }
      }

      return {
        plan: { ...plan },
        startUtcMs,
        startLook,
        shotCount,
        intervalS: plan.intervalS,
        support: plan.support,
        playbackFps: plan.playbackFps,
        lockRaHours,
        lockDecDeg,
        trackObject,
        q0Rad,
      }
    },
    [elevationM, lat, lon, selectedCelestial],
  )

  const equatorialTrack = useCallback((plan: TimelapsePlan, look: TimelapseLook, start: number, end: number) => {
    const session = buildSession(plan, look, start, look)
    const steps = Math.max(1, Math.ceil((end - start) / (10 * 60_000)))
    return Array.from({ length: steps + 1 }, (_, i) =>
      equatorialPose(session, start + (end - start) * i / steps))
  }, [buildSession, equatorialPose])

  /** Leave playback mode — restore sky / look and show the timeline again. */
  const exit = useCallback(() => {
    clearTimer()
    const session = sessionRef.current
    sessionRef.current = null
    shotIndexRef.current = 0
    setStatus(IDLE)
    onFrameRollChange(0)
    if (session) {
      onRailChange(0, 0, 0)
      onSkyUtcChange(session.startUtcMs)
      onLookChange(session.startLook.yaw, session.startLook.pitch, 0)
    }
  }, [onFrameRollChange, onRailChange, onLookChange, onSkyUtcChange])

  const pause = useCallback(() => {
    if (phaseRef.current !== 'playing') return
    clearTimer()
    const session = sessionRef.current
    if (!session) return
    // A seek in this same event must see the pause before React commits it.
    phaseRef.current = 'paused'
    setStatus(previewStatus(session, 'paused', shotIndexRef.current))
  }, [])

  const resume = useCallback(() => {
    const session = sessionRef.current
    if (!session || phaseRef.current !== 'paused') return
    setStatus(previewStatus(session, 'playing', shotIndexRef.current))
    scheduleFrom(shotIndexRef.current)
  }, [scheduleFrom])

  /** Classic stop: freeze on the first frame (stay in playback mode). */
  const stop = useCallback(() => {
    const session = sessionRef.current
    if (!session || phaseRef.current === 'idle') return
    clearTimer()
    shotIndexRef.current = 0
    applyShot(session, 0)
    setStatus(previewStatus(session, 'paused', 0))
  }, [applyShot])

  const startPlayback = useCallback(
    (session: PreviewSession, fromIndex = 0) => {
      sessionRef.current = session
      shotIndexRef.current = fromIndex
      setStatus(previewStatus(session, 'playing', fromIndex))
      applyShot(session, fromIndex)
      scheduleFrom(fromIndex)
    },
    [applyShot, scheduleFrom],
  )

  const start = useCallback(
    (plan: TimelapsePlan) => {
      clearTimer()
      startPlayback(buildSession(plan, getLook(), getSkyUtcMs()), 0)
    },
    [buildSession, getLook, getSkyUtcMs, startPlayback],
  )

  const replay = useCallback(() => {
    const session = sessionRef.current
    if (!session) return
    clearTimer()
    startPlayback(session, 0)
  }, [startPlayback])

  /** Jump to a 0-based shot while staying in playback mode. */
  const seek = useCallback(
    (index: number) => {
      const session = sessionRef.current
      if (!session || phaseRef.current === 'idle') return
      const last = Math.max(0, session.shotCount - 1)
      const next = Math.max(0, Math.min(last, Math.floor(index)))
      shotIndexRef.current = next
      applyShot(session, next)

      if (next >= last) {
        clearTimer()
        setStatus(previewStatus(session, 'ended', next))
        return
      }

      const phase =
        phaseRef.current === 'ended' ? 'paused' : phaseRef.current
      setStatus(previewStatus(session, phase, next))

      if (phase === 'playing') {
        scheduleFrom(next)
      } else {
        clearTimer()
      }
    },
    [applyShot, scheduleFrom],
  )

  useEffect(() => () => clearTimer(), [])

  return {
    status,
    equatorialTrack,
    start,
    pause,
    resume,
    stop,
    replay,
    seek,
    exit,
  }
}
