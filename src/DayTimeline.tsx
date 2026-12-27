import { TimelineRangeTrack } from './TimelineRangeTrack'
import type { TimelineRange } from './TimelineRangeContext'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { InfoIcon } from './psIcons'
import {
  civilClockFromUtc,
  civilDateFromUtc,
  civilDayEndUtcMs,
  civilDayStartUtcMs,
  type CivilPlace,
  galacticCenterAltitudeDegAt,
  moonAltitudeDegAt,
  sunAltitudeDegAt,
  type DayInfo,
  type HorizonKind,
} from './celestial'
import {
  canPlotTimelineAltitude,
  celestialObjectDisplayName,
  objectAltitudeDegAt,
  type CelestialObject,
} from './celestialObjects'
import { eclipseTimelineColor, moonFractionAt, timelineColor } from './dayLight'
import { eclipseStopTimes, type EclipseDay } from './eclipseTimeline'
import { sampleMoonSkyAt } from './skySamples'
import { solarEclipse } from './solarEclipse'
import { earthShadow } from './lunarEclipse'
import { useT } from './i18n'
import { substormAt } from './auroraSubstorm'

export const TIMELINE_VISIBLE_RADIUS_STEPS_MS = [
  15 * 60_000,
  30 * 60_000,
  55 * 60_000,
  2 * 60 * 60_000,
  4 * 60 * 60_000,
  8 * 60 * 60_000,
] as const

export const TIMELINE_DEFAULT_ZOOM_INDEX = 2

const TIMELINE_TICK_STEPS_MS = [
  1 * 60_000,
  2 * 60_000,
  5 * 60_000,
  10 * 60_000,
  15 * 60_000,
  30 * 60_000,
  60 * 60_000,
  2 * 60 * 60_000,
  3 * 60 * 60_000,
  4 * 60 * 60_000,
] as const

const TIMELINE_MIN_TICK_PX = 36

/**
 * Symmetric altitude frame so the horizon (0°) sits in the vertical middle.
 * Values outside the frame are not clamped — paths exit and clip cleanly
 * (no flat “ceiling / floor” segments).
 */
const CHART_ALT_MIN_DEG = -50
const CHART_ALT_MAX_DEG = 50
const CHART_BAND_HEIGHT_PX = 128
const CHART_INNER_PAD_PX = 10

function pickTickStepMs(pxPerMs: number): number {
  for (const step of TIMELINE_TICK_STEPS_MS) {
    if (step * pxPerMs >= TIMELINE_MIN_TICK_PX) return step
  }
  return TIMELINE_TICK_STEPS_MS[TIMELINE_TICK_STEPS_MS.length - 1]!
}

function formatTick(utcMs: number, place: CivilPlace | null, stepMs: number): string {
  const clock = civilClockFromUtc(utcMs, place)
  const hour = clock.slice(0, 2)
  const minute = clock.slice(3, 5)
  // Midnight: show the civil date so multi-day scrub reads like Photo Sightline.
  if (hour === '00' && minute === '00') {
    const date = civilDateFromUtc(utcMs, place)
    return `${date.slice(8, 10)}/${date.slice(5, 7)}`
  }
  if (stepMs >= 60 * 60_000) return hour
  return `${hour}:${minute}`
}

function polylinePath(
  xs: number[],
  alts: number[],
  yFor: (alt: number) => number,
): string {
  if (xs.length === 0) return ''
  let d = `M ${xs[0]!.toFixed(2)} ${yFor(alts[0]!).toFixed(2)}`
  for (let i = 1; i < xs.length; i += 1) {
    d += ` L ${xs[i]!.toFixed(2)} ${yFor(alts[i]!).toFixed(2)}`
  }
  return d
}

function markLabel(kind: HorizonKind, t: ReturnType<typeof useT>): string {
  return t(`celestial.schedule.${kind}`)
}

type Mark = {
  kind: HorizonKind
  utcMs: number
}

type DayTimelineProps = {
  range?: TimelineRange | null
  radiusScale?: number
  eclipse?: EclipseDay
  stormKp?: number | null
  dayInfo: DayInfo
  elevationM: number
  playheadUtcMs: number
  onScrubbingChange?: (active: boolean) => void
  onPlayheadChange: (utcMs: number) => void
  zoomIndex: number
  /** Pinch-to-zoom changes the film-strip zoom step. */
  onZoomIndexChange?: (zoomIndex: number) => void
  jumpRequest?: number
  onHorizonEventClick?: (kind: HorizonKind) => void
  /** Expand the day-light band into an altitude chart. */
  advanced?: boolean
  /** Search / immersive target drawn as an extra altitude curve. */
  overlayObject?: CelestialObject | null
}

const TIMELINE_ZOOM_MAX_INDEX = TIMELINE_VISIBLE_RADIUS_STEPS_MS.length - 1
/** Pinch distance ratio per zoom step (spread → zoom in → lower index). */
const TIMELINE_PINCH_STEP_RATIO = 1.18

function clampTimelineZoomIndex(index: number): number {
  return Math.max(0, Math.min(TIMELINE_ZOOM_MAX_INDEX, index))
}

function pointerPairDistance(
  pointers: Map<number, { x: number; y: number }>,
): number | null {
  if (pointers.size < 2) return null
  const [a, b] = pointers.values()
  if (!a || !b) return null
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/**
 * Film-strip scrubber (same as Photo Sightline):
 * drag right → earlier time (grab the world under a fixed caret).
 * Absolute click-to-position on a centered window causes yoyo jitter.
 */
export function DayTimeline({
  range, radiusScale = 1,
  eclipse,
  stormKp,
  dayInfo,
  elevationM,
  playheadUtcMs,
  onPlayheadChange,
  onScrubbingChange,
  zoomIndex,
  onZoomIndexChange,
  jumpRequest = 0,
  onHorizonEventClick,
  advanced = false,
  overlayObject = null,
}: DayTimelineProps) {
  const t = useT()
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const chartDomId = useId().replace(/:/g, '')
  const clipId = `tl-curve-clip-${chartDomId}`
  const glowId = `tl-curve-glow-${chartDomId}`
  const [width, setWidth] = useState(320)
  const [scrubbing, setScrubbing] = useState(false)
  const dragRef = useRef<{
    active: boolean
    pointerId: number | null
    lastX: number
    utcMs: number
  }>({ active: false, pointerId: null, lastX: 0, utcMs: 0 })
  const scrubRef = useRef<{
    pxPerMs: number
    setUtcMs: (ms: number) => void
  }>({
    pxPerMs: 0,
    setUtcMs: () => {},
  })
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchRef = useRef<{
    startDist: number
    startZoom: number
    applied: number
  } | null>(null)
  const zoomRef = useRef({
    zoomIndex,
    onZoomIndexChange,
  })
  zoomRef.current = { zoomIndex, onZoomIndexChange }
  const playheadRef = useRef(playheadUtcMs)
  playheadRef.current = playheadUtcMs
  const wheelAccRef = useRef(0)
  const wheelScrubEndRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const radius = radiusScale *
    TIMELINE_VISIBLE_RADIUS_STEPS_MS[
      Math.max(0, Math.min(zoomIndex, TIMELINE_VISIBLE_RADIUS_STEPS_MS.length - 1))
    ]!

  useEffect(() => {
    const el = viewportRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth || 320))
    ro.observe(el)
    setWidth(el.clientWidth || 320)
    return () => ro.disconnect()
  }, [])

  const place = dayInfo.civil
  const dayStart = civilDayStartUtcMs(dayInfo.date, place)
  const dayEnd = civilDayEndUtcMs(dayInfo.date, place)
  const lon = dayInfo.lon
  const lat = dayInfo.lat

  const marks = useMemo(() => {
    const list: Mark[] = []
    const push = (kind: HorizonKind, utc: string | undefined) => {
      if (!utc) return
      const ms = Date.parse(utc)
      if (!Number.isFinite(ms)) return
      if (ms < dayStart - 60_000 || ms > dayEnd + 60_000) return
      list.push({ kind, utcMs: ms })
    }
    push('sunrise', dayInfo.sunrise?.datetimeUtc)
    push('sunset', dayInfo.sunset?.datetimeUtc)
    push('moonrise', dayInfo.moonrise?.datetimeUtc)
    push('moonset', dayInfo.moonset?.datetimeUtc)
    return list
  }, [dayInfo, dayStart, dayEnd])

  // Keep the ruler still under the pointer while the sky follows the selected edge.
  const [dragCenter, setDragCenter] = useState<number | null>(null)
  const center = range ? dragCenter ?? playheadUtcMs : playheadUtcMs
  const windowStart = center - radius
  const windowEnd = center + radius
  const span = Math.max(windowEnd - windowStart, 1)
  const pxPerMs = width / span

  const tickStep = pickTickStepMs(pxPerMs)
  const ticks: Array<{ utcMs: number; label: string; major: boolean }> = []
  const firstTick = Math.ceil(windowStart / tickStep) * tickStep
  for (let t = firstTick; t <= windowEnd; t += tickStep) {
    const label = formatTick(t, place, tickStep)
    const isMidnight = label.includes('/')
    ticks.push({
      utcMs: t,
      label,
      major: isMidnight || t % (60 * 60_000) === 0,
    })
  }

  const xFor = (utcMs: number) => ((utcMs - windowStart) / span) * width

  // Quantize the sample window so fine scrub does not recompute every frame.
  const sampleBucketMs = 2 * 60_000
  const sampleStart = Math.floor(windowStart / sampleBucketMs) * sampleBucketMs
  const sampleEnd = Math.ceil(windowEnd / sampleBucketMs) * sampleBucketMs
  const sampleCount = Math.min(
    96,
    Math.max(advanced ? 48 : 24, Math.round(width / (advanced ? 7 : 12))),
  )

  const plotOverlay =
    overlayObject != null && canPlotTimelineAltitude(overlayObject)
      ? overlayObject
      : null

  const altitudeSamples = useMemo(() => {
    const times: number[] = []
    const sun: number[] = []
    const moon: number[] = []
    const milky: number[] = []
    const target: number[] = []
    // Phase varies slowly across the visible window (at most 16 hours).
    const startFraction = moonFractionAt(sampleStart)
    const endFraction = moonFractionAt(sampleEnd)
    const colors: string[] = []
    let targetOk = advanced && plotOverlay != null
    const denom = Math.max(1, sampleCount - 1)
    for (let i = 0; i < sampleCount; i += 1) {
      const t = sampleStart + ((sampleEnd - sampleStart) * i) / denom
      times.push(t)
      sun.push(sunAltitudeDegAt(lat, lon, elevationM, t))
      moon.push(moonAltitudeDegAt(lat, lon, elevationM, t))
      const fraction = startFraction + (endFraction - startFraction) * i / denom
      colors.push(timelineColor(sun[i]!, moon[i]!, fraction))
      if (advanced) milky.push(galacticCenterAltitudeDegAt(lat, lon, elevationM, t))
      if (plotOverlay && targetOk) {
        const alt = objectAltitudeDegAt(plotOverlay, lat, lon, elevationM, t)
        if (alt == null) {
          targetOk = false
        } else {
          target.push(alt)
        }
      }
    }
    return {
      times,
      colors,
      sun,
      moon,
      milky,
      target: targetOk && target.length === times.length ? target : null,
    }
  }, [
    advanced,
    sampleStart,
    sampleEnd,
    sampleCount,
    lat,
    lon,
    elevationM,
    plotOverlay,
  ])

  const gradientSamples = useMemo(() => {
    const { times, colors } = altitudeSamples
    const ordinary = times.map((time, i) => ({ time, color: colors[i] }))
    if (!eclipse) return ordinary
    const { contacts } = eclipse
    const first = contacts[0].utcMs
    const last = contacts[contacts.length - 1].utcMs
    if (sampleEnd < first || sampleStart > last) return ordinary
    const stops = new Map(ordinary.map(({ time, color }) => [time, color]))
    for (const time of eclipseStopTimes(eclipse, sampleStart, sampleEnd)) {
      if (time >= first && time <= last) {
        stops.set(time, timelineColor(sunAltitudeDegAt(lat, lon, elevationM, time),
          moonAltitudeDegAt(lat, lon, elevationM, time), moonFractionAt(time)))
      }
    }
    return [...stops].sort(([a], [b]) => a - b).map(([time, color]) => {
      if (time < first || time > last) return { time, color }
      if (eclipse.body === 'moon') {
        const light = earthShadow(time).light
        return { time, color: timelineColor(sunAltitudeDegAt(lat, lon, elevationM, time),
          moonAltitudeDegAt(lat, lon, elevationM, time), moonFractionAt(time) * light) }
      }
      const sample = sampleMoonSkyAt({ latitude: lat, longitude: lon, elevationMeters: elevationM, utcMs: time })
      return { time, color: eclipseTimelineColor(color, solarEclipse(sample).light) }
    })
  }, [altitudeSamples, eclipse, sampleStart, sampleEnd, lat, lon, elevationM])

  // Keep the gradient aligned with the curves between cached sample boundaries.
  const stops = gradientSamples.map(({ time, color }) =>
    `${color} ${(((time - windowStart) / span) * 100).toFixed(2)}%`,
  )
  const gradient = `linear-gradient(90deg, ${stops.join(', ')})`

  const altitudeCurves = useMemo(() => {
    if (!advanced || !(width > 0)) return null
    const xs = altitudeSamples.times.map(
      (t) => ((t - windowStart) / span) * width,
    )
    return {
      xs,
      sun: altitudeSamples.sun,
      moon: altitudeSamples.moon,
      milky: altitudeSamples.milky,
      target: altitudeSamples.target,
    }
  }, [advanced, altitudeSamples, windowStart, span, width])

  const playheadAlts = useMemo(() => {
    if (!advanced) return null
    const target =
      plotOverlay != null
        ? objectAltitudeDegAt(plotOverlay, lat, lon, elevationM, playheadUtcMs)
        : null
    return {
      sun: sunAltitudeDegAt(lat, lon, elevationM, playheadUtcMs),
      moon: moonAltitudeDegAt(lat, lon, elevationM, playheadUtcMs),
      milky: galacticCenterAltitudeDegAt(lat, lon, elevationM, playheadUtcMs),
      target,
    }
  }, [advanced, lat, lon, elevationM, playheadUtcMs, plotOverlay])

  const overlayLabel = plotOverlay
    ? celestialObjectDisplayName(plotOverlay)
    : null

  useEffect(() => {
    if (!jumpRequest) return
  }, [jumpRequest])

  // Unbounded scrub — same as Photo Sightline: cross midnight into any day.
  const setUtcMs = (utcMs: number) => {
    if (!Number.isFinite(utcMs)) return
    const seek = range?.scrub ?? onPlayheadChange
    seek(utcMs)
  }

  scrubRef.current = { pxPerMs, setUtcMs }

  // Mouse wheel / trackpad over the strip scrubs time (not map / stage FOV).
  // Listener is on the viewport only so the rest of the app keeps its wheel.
  useEffect(() => {
    const el = viewportRef.current
    if (!el) return

    const WHEEL_PX_PER_STEP = 40
    const endWheelScrub = () => {
      if (wheelScrubEndRef.current != null) {
        clearTimeout(wheelScrubEndRef.current)
        wheelScrubEndRef.current = null
      }
      // Pointer drag owns scrubbing if both overlap.
      if (dragRef.current.active) return
      onScrubbingChange?.(false)
      setScrubbing(false)
    }

    const onWheel = (event: WheelEvent) => {
      // Trackpad pinch arrives as ctrl+wheel — leave browser / stage alone;
      // only plain scroll over the strip moves the clock.
      if (event.ctrlKey) return

      event.preventDefault()
      event.stopPropagation()

      let dy = event.deltaY
      if (event.deltaMode === 1) dy *= 16
      else if (event.deltaMode === 2) dy *= el.clientHeight || 100

      wheelAccRef.current += dy
      const stepMs = event.shiftKey ? 15 * 60_000 : 60_000
      let moved = false
      while (Math.abs(wheelAccRef.current) >= WHEEL_PX_PER_STEP) {
        const dir = Math.sign(wheelAccRef.current) as 1 | -1
        wheelAccRef.current -= dir * WHEEL_PX_PER_STEP
        // Scroll down → later (same sense as ArrowRight).
        playheadRef.current += dir * stepMs
        moved = true
      }
      if (!moved) return

      if (!dragRef.current.active) {
        onScrubbingChange?.(true)
        setScrubbing(true)
      }
      scrubRef.current.setUtcMs(playheadRef.current)
      if (wheelScrubEndRef.current != null) {
        clearTimeout(wheelScrubEndRef.current)
      }
      wheelScrubEndRef.current = setTimeout(endWheelScrub, 140)
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      if (wheelScrubEndRef.current != null) {
        clearTimeout(wheelScrubEndRef.current)
        wheelScrubEndRef.current = null
      }
    }
  }, [onScrubbingChange])

  useEffect(() => {
    const endScrub = () => {
      if (!dragRef.current.active) return
      dragRef.current.active = false
      dragRef.current.pointerId = null
      onScrubbingChange?.(false)
      setScrubbing(false)
    }

    const onMove = (event: PointerEvent) => {
      const pointers = pointersRef.current
      if (pointers.has(event.pointerId)) {
        pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
      }

      const pinch = pinchRef.current
      if (pinch && pointers.size >= 2) {
        const dist = pointerPairDistance(pointers)
        if (!(dist && dist > 0 && pinch.startDist > 0)) return
        const ratio = dist / pinch.startDist
        const steps = Math.round(
          Math.log(ratio) / Math.log(TIMELINE_PINCH_STEP_RATIO),
        )
        const next = clampTimelineZoomIndex(pinch.startZoom - steps)
        if (next !== pinch.applied) {
          pinch.applied = next
          zoomRef.current.onZoomIndexChange?.(next)
        }
        return
      }

      const drag = dragRef.current
      const scrub = scrubRef.current
      if (!drag.active || !(scrub.pxPerMs > 0)) return
      if (drag.pointerId != null && event.pointerId !== drag.pointerId) return
      const dx = event.clientX - drag.lastX
      drag.lastX = event.clientX
      // PS: drag right → earlier (strip follows the finger under a fixed caret).
      drag.utcMs = drag.utcMs - dx / scrub.pxPerMs
      scrub.setUtcMs(drag.utcMs)
    }

    const onUp = (event: PointerEvent) => {
      const pointers = pointersRef.current
      pointers.delete(event.pointerId)
      if (pointers.size < 2) pinchRef.current = null
      if (
        dragRef.current.active &&
        (dragRef.current.pointerId == null ||
          dragRef.current.pointerId === event.pointerId)
      ) {
        endScrub()
      }
    }

    const onBlur = () => {
      pointersRef.current.clear()
      pinchRef.current = null
      endScrub()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('blur', onBlur)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      onBlur()
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [onScrubbingChange])

  const chartHeight = advanced ? CHART_BAND_HEIGHT_PX : 0
  const plotHeight = Math.max(
    1,
    chartHeight - CHART_INNER_PAD_PX * 2,
  )
  const yForAlt = (alt: number) => {
    const t =
      (CHART_ALT_MAX_DEG - alt) / (CHART_ALT_MAX_DEG - CHART_ALT_MIN_DEG)
    return CHART_INNER_PAD_PX + t * plotHeight
  }
  const horizonY = yForAlt(0)
  const playheadX = Math.max(0, Math.min(width, xFor(playheadUtcMs)))
  const altInFrame = (alt: number) =>
    alt >= CHART_ALT_MIN_DEG && alt <= CHART_ALT_MAX_DEG

  return (
    <div
      className={[
        'moon-preview-timeline',
        'moon-preview-timeline--compact',
        advanced ? 'moon-preview-timeline--advanced' : '',
        scrubbing ? 'is-scrubbing' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div
        ref={viewportRef}
        className={'moon-preview-timeline__viewport' + (stormKp != null ? ' has-storm' : '')}
        role="slider"
        tabIndex={0}
        aria-valuenow={playheadUtcMs}
        aria-label={t('timeline.region')}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          const pointers = pointersRef.current
          pointers.set(event.pointerId, {
            x: event.clientX,
            y: event.clientY,
          })
          event.currentTarget.setPointerCapture?.(event.pointerId)

          if (pointers.size >= 2) {
            // Second finger → pinch zoom; cancel one-finger scrub.
            if (dragRef.current.active) {
              dragRef.current.active = false
              dragRef.current.pointerId = null
              onScrubbingChange?.(false)
              setScrubbing(false)
            }
            const dist = pointerPairDistance(pointers)
            if (dist && dist > 0) {
              const z = zoomRef.current.zoomIndex
              pinchRef.current = {
                startDist: dist,
                startZoom: z,
                applied: z,
              }
            }
            return
          }

          dragRef.current = {
            active: true,
            pointerId: event.pointerId,
            lastX: event.clientX,
            utcMs: playheadUtcMs,
          }
          onScrubbingChange?.(true)
          setScrubbing(true)
        }}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 15 * 60_000 : 60_000
          if (event.key === 'ArrowLeft') {
            event.preventDefault()
            setUtcMs(playheadUtcMs - step)
          }
          if (event.key === 'ArrowRight') {
            event.preventDefault()
            setUtcMs(playheadUtcMs + step)
          }
        }}
      >
        <div
          className="moon-preview-timeline__strip"
          style={{ width, transform: 'translateX(0)' }}
        >
          <div className="moon-preview-timeline__hours">
            {ticks.map((tick) => (
              <span
                key={tick.utcMs}
                className={
                  tick.major
                    ? 'moon-preview-timeline__hour moon-preview-timeline__hour--major'
                    : 'moon-preview-timeline__hour'
                }
                style={{ left: xFor(tick.utcMs) }}
              >
                {tick.label}
              </span>
            ))}
          </div>
          <div
            className="moon-preview-timeline__gradient"
            style={{ background: gradient }}
          >
            {eclipse?.contacts.map(({ id, utcMs }) => (
              utcMs >= windowStart && utcMs <= windowEnd &&
                <i key={id} className="eclipse-tick" data-contact={id}
                  style={{ left: xFor(utcMs) }} aria-hidden="true" />
            ))}
          </div>
          {advanced && altitudeCurves ? (
            <svg
              className="moon-preview-timeline__chart"
              width={width}
              height={chartHeight}
              viewBox={`0 0 ${width} ${chartHeight}`}
              aria-hidden="true"
            >
              <defs>
                <clipPath id={clipId}>
                  <rect
                    x={0}
                    y={0}
                    width={width}
                    height={chartHeight}
                    rx={12}
                    ry={12}
                  />
                </clipPath>
                <filter
                  id={glowId}
                  x="-20%"
                  y="-40%"
                  width="140%"
                  height="180%"
                >
                  <feDropShadow
                    dx="0"
                    dy="0"
                    stdDeviation="0.8"
                    floodColor="rgba(0,0,0,0.45)"
                    floodOpacity="0.55"
                  />
                </filter>
              </defs>
              <g clipPath={`url(#${clipId})`}>
                <line
                  className="moon-preview-timeline__chart-grid"
                  x1={0}
                  x2={width}
                  y1={yForAlt(30)}
                  y2={yForAlt(30)}
                />
                <line
                  className="moon-preview-timeline__chart-grid"
                  x1={0}
                  x2={width}
                  y1={yForAlt(-30)}
                  y2={yForAlt(-30)}
                />
                <line
                  className="moon-preview-timeline__chart-horizon"
                  x1={0}
                  x2={width}
                  y1={horizonY}
                  y2={horizonY}
                />
                {/* Dark understroke for contrast on bright day bands */}
                <path
                  className="moon-preview-timeline__curve moon-preview-timeline__curve--under"
                  d={polylinePath(
                    altitudeCurves.xs,
                    altitudeCurves.milky,
                    yForAlt,
                  )}
                />
                <path
                  className="moon-preview-timeline__curve moon-preview-timeline__curve--under"
                  d={polylinePath(
                    altitudeCurves.xs,
                    altitudeCurves.moon,
                    yForAlt,
                  )}
                />
                <path
                  className="moon-preview-timeline__curve moon-preview-timeline__curve--under"
                  d={polylinePath(
                    altitudeCurves.xs,
                    altitudeCurves.sun,
                    yForAlt,
                  )}
                />
                {altitudeCurves.target ? (
                  <path
                    className="moon-preview-timeline__curve moon-preview-timeline__curve--under"
                    d={polylinePath(
                      altitudeCurves.xs,
                      altitudeCurves.target,
                      yForAlt,
                    )}
                  />
                ) : null}
                <path
                  className="moon-preview-timeline__curve moon-preview-timeline__curve--milkyway"
                  d={polylinePath(
                    altitudeCurves.xs,
                    altitudeCurves.milky,
                    yForAlt,
                  )}
                  filter={`url(#${glowId})`}
                />
                <path
                  className="moon-preview-timeline__curve moon-preview-timeline__curve--moon"
                  d={polylinePath(
                    altitudeCurves.xs,
                    altitudeCurves.moon,
                    yForAlt,
                  )}
                  filter={`url(#${glowId})`}
                />
                <path
                  className="moon-preview-timeline__curve moon-preview-timeline__curve--sun"
                  d={polylinePath(
                    altitudeCurves.xs,
                    altitudeCurves.sun,
                    yForAlt,
                  )}
                  filter={`url(#${glowId})`}
                />
                {altitudeCurves.target ? (
                  <path
                    className="moon-preview-timeline__curve moon-preview-timeline__curve--target"
                    d={polylinePath(
                      altitudeCurves.xs,
                      altitudeCurves.target,
                      yForAlt,
                    )}
                    filter={`url(#${glowId})`}
                  />
                ) : null}
                <line
                  className="moon-preview-timeline__chart-playhead"
                  x1={playheadX}
                  x2={playheadX}
                  y1={0}
                  y2={chartHeight}
                />
                {playheadAlts && altInFrame(playheadAlts.milky) ? (
                  <circle
                    className="moon-preview-timeline__curve-dot moon-preview-timeline__curve-dot--milkyway"
                    cx={playheadX}
                    cy={yForAlt(playheadAlts.milky)}
                    r={4}
                  />
                ) : null}
                {playheadAlts && altInFrame(playheadAlts.moon) ? (
                  <circle
                    className="moon-preview-timeline__curve-dot moon-preview-timeline__curve-dot--moon"
                    cx={playheadX}
                    cy={yForAlt(playheadAlts.moon)}
                    r={4}
                  />
                ) : null}
                {playheadAlts && altInFrame(playheadAlts.sun) ? (
                  <circle
                    className="moon-preview-timeline__curve-dot moon-preview-timeline__curve-dot--sun"
                    cx={playheadX}
                    cy={yForAlt(playheadAlts.sun)}
                    r={4}
                  />
                ) : null}
                {playheadAlts?.target != null &&
                altInFrame(playheadAlts.target) ? (
                  <circle
                    className="moon-preview-timeline__curve-dot moon-preview-timeline__curve-dot--target"
                    cx={playheadX}
                    cy={yForAlt(playheadAlts.target)}
                    r={4}
                  />
                ) : null}
              </g>
            </svg>
          ) : null}
          {marks.map((mark) => {
            const left = xFor(mark.utcMs)
            if (left < -20 || left > width + 20) return null
            const label = markLabel(mark.kind, t)
            return (
              <button
                key={`${mark.kind}-${mark.utcMs}`}
                type="button"
                className={`moon-preview-timeline__mark moon-preview-timeline__mark--button moon-preview-timeline__mark--${mark.kind}`}
                style={{ left }}
                title={label}
                aria-label={label}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  setUtcMs(mark.utcMs)
                  onHorizonEventClick?.(mark.kind)
                }}
              >
                <span className="moon-preview-timeline__mark-dot" />
              </button>
            )
          })}
        </div>
        {stormKp != null && <StormCurve kp={stormKp} start={windowStart} span={span} width={width} utc={playheadUtcMs} />}
        {!advanced ? (
          <>
            <span style={{ left: playheadX }} className="moon-preview-timeline__caret moon-preview-timeline__caret--top" />
            <span style={{ left: playheadX }} className="moon-preview-timeline__caret moon-preview-timeline__caret--bottom" />
          </>
        ) : null}
      </div>
      {range && <TimelineRangeTrack range={range} windowStart={windowStart} span={span} place={place}
        onPreview={onPlayheadChange} onDragCenter={setDragCenter} />}
      {advanced ? (
        <ul className="moon-preview-timeline__legend" aria-label={t('timeline.curvesAria')}>
          <li>
            <span className="moon-preview-timeline__legend-mark moon-preview-timeline__legend-mark--sun" />
            {t('timeline.legend.sun')}
          </li>
          <li>
            <span className="moon-preview-timeline__legend-mark moon-preview-timeline__legend-mark--moon" />
            {t('timeline.legend.moon')}
          </li>
          <li>
            <span className="moon-preview-timeline__legend-mark moon-preview-timeline__legend-mark--milkyway" />
            {t('timeline.legend.milkyWay')}
          </li>
          {overlayLabel && altitudeCurves?.target ? (
            <li>
              <span className="moon-preview-timeline__legend-mark moon-preview-timeline__legend-mark--target" />
              {overlayLabel}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  )
}

function StormCurve({kp,start,span,width,utc}:{kp:number;start:number;span:number;width:number;utc:number}) {
  const t = useT()
  const [showInfo, setShowInfo] = useState(false)
  const infoId = useId()
  // Sample on exact UTC minutes, including the actual peaks. Move the
  // cached path by the fractional offset while the pointer is dragged.
  const origin = Math.floor(start/60000)*60000
  const points = useMemo(()=>{
    const count = Math.ceil(span/60000)+2
    return Array.from({length:count},(_,i)=>{
      const {energy} = substormAt(origin+i*60000,kp)
      return `${(i*60000*width/span).toFixed(2)},${(26-22*energy).toFixed(2)}`
    }).join(' ')
  },[kp,origin,span,width])
  const current = substormAt(utc,kp).energy
  const x = (utc-start)*width/span
  return <div className="timeline-storm">
    <button type="button" className="timeline-storm__info"
      aria-expanded={showInfo} aria-controls={infoId}
      onPointerDown={e=>e.stopPropagation()}
      onClick={()=>setShowInfo(open=>!open)}
      onBlur={()=>setShowInfo(false)}
      onKeyDown={e=>{
        e.stopPropagation()
        if (e.key==='Escape') setShowInfo(false)
      }}>
      {t('timeline.simulatedAurora')} <InfoIcon size={12} />
    </button>
    <span id={infoId} className="timeline-storm__note" hidden={!showInfo}>
      {t('timeline.simulatedAuroraHelp')}
    </span>
    <svg width={width} height="30" aria-hidden="true">
      <g transform={`translate(${(origin-start)*width/span},0)`}>
        <polygon points={`0,30 ${points} ${width+120000*width/span},30`} fill="currentColor" opacity=".12"/>
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
      </g>
      <path d={`M${x} 0v30`} stroke="currentColor" opacity=".55"/>
      <circle cx={x} cy={26-22*current} r="3" fill="white"/>
    </svg>
  </div>
}
