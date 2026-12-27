import { useTimelineRange } from './TimelineRangeContext'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MoonPhase } from 'astronomy-engine'
import { EclipseLegend } from './EclipseLegend'
import { MeteorLegend, type MeteorControl } from './useMeteorShowers'
import { eclipseForDay, eclipsePhase } from './eclipseTimeline'
import { moonFractionAt, moonlightStrength } from './dayLight'
import { loadAppSettings, patchAppSettings } from './appSettings'
import {
  buildDayInfo,
  phaseLabelFromFraction,
  buildMonthCalendar,
  civilClockFromUtc,
  civilDayEndUtcMs,
  civilDayStartUtcMs,
  isMorningAt,
  shiftIsoDate,
  utcMsFromCivil,
  type CivilPlace,
  galacticCenterAltitudeDegAt,
  moonAltitudeDegAt,
  sunAltitudeDegAt,
  toCalendarDay,
  type DayInfo,
  type HorizonKind,
} from './celestial'
import {
  canPlotTimelineAltitude,
  celestialObjectDisplayName,
  objectAltitudeDegAt,
  type CelestialObject,
} from './celestialObjects'
import {
  DayTimeline,
  TIMELINE_VISIBLE_RADIUS_STEPS_MS,
} from './DayTimeline'
import { CalendarPopover } from './CalendarPopover'
import { useLocale } from './i18n'
import {
  CalendarIcon,
  ChevronDownIcon,
  AltitudeCurvesIcon,
} from './psIcons'
import { skyEventFromSunAltitude } from './skyLighting'
import { EXPAND_TIMELINE_EVENT } from './ViewfinderCaptureCapsule'
import { OPERATE_PHONE_MQ, useMatchMedia } from './useMatchMedia'
import { useOperatePhoneLandscape } from './useOperatePhoneLandscape'
import { useSwipeToDismiss } from './useSwipeToDismiss'

type TimelineDockProps = {
  lat: number
  lon: number
  elevationM: number
  date: string
  playheadUtcMs: number
  /** When true, clock/day are UTC (no spot yet). */
  clockIsUtc?: boolean
  /**
   * Spot is set, but its legal zone is not loaded. The clock stays on UTC
   * and says so, instead of guessing a local hour.
   */
  zoneUnavailable?: boolean
  /** PL Bortle legend is docking in this slot — slide the timeline away. */
  coveredByLegend?: boolean
  stormKp?: number | null
  meteors?: MeteorControl
  /** Immersive / search selection → optional 4th altitude curve. */
  selectedCelestial?: CelestialObject | null
  /**
   * Show the collapsed pill without touching the saved preference (phone
   * map half). The pill still opens the dock until the flag flips again.
   */
  forceCompact?: boolean
  onDateChange: (date: string) => void
  onScrubbingChange: (active: boolean) => void
  onPlayheadChange: (utcMs: number) => void
}

function formatDockDate(isoDate: string, compact = false): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return isoDate
  // Phone: no spaced slashes — "24 / 11 / 2026" was wrapping mid-token and
  // colliding with the day/zoom buttons in the crushed 3-column row.
  if (compact) return `${match[3]}/${match[2]}/${match[1]}`
  return `${match[3]} / ${match[2]} / ${match[1]}`
}

/** Collapsed pill: day/month only (`25/11`). */
function formatDockDateShort(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!match) return isoDate
  return `${match[3]}/${match[2]}`
}

export function TimelineDock({
  lat,
  lon,
  elevationM,
  date,
  playheadUtcMs,
  clockIsUtc = false,
  zoneUnavailable = false,
  coveredByLegend = false,
  stormKp,
  meteors,
  selectedCelestial = null,
  forceCompact = false,
  onDateChange,
  onPlayheadChange,
  onScrubbingChange,
}: TimelineDockProps) {
  const { locale: appLocale, t } = useLocale()
  const isPhone = useMatchMedia(OPERATE_PHONE_MQ)
  const isPhoneLandscape = useOperatePhoneLandscape()
  const phoneDock = isPhone || isPhoneLandscape
  const [savedZoom, setSavedZoom] = useState(
    () => loadAppSettings().timeline.zoomIndex,
  )
  const range = useTimelineRange()
  const [rangeZoom, setRangeZoom] = useState<number | null>(null)
  // Fit both endpoints around the fixed playhead without changing the saved zoom.
  const scale = range ? Math.max(1, Math.ceil(range.initialMinutes / 360)) : 1
  const fit = TIMELINE_VISIBLE_RADIUS_STEPS_MS.findIndex(ms => ms * scale >= (range?.initialMinutes ?? 0) * 75000)
  const zoomIndex = range ? rangeZoom ?? fit : savedZoom
  const setZoomIndex = (index: number) => range ? setRangeZoom(index) : setSavedZoom(index)
  useEffect(() => { if (!range) setRangeZoom(null) }, [range])
  const [collapsed, setCollapsed] = useState(
    () => loadAppSettings().timeline.collapsed,
  )
  const [advanced, setAdvanced] = useState(
    () => loadAppSettings().timeline.advanced,
  )
  const [compactPeek, setCompactPeek] = useState(false)
  const [compactFor, setCompactFor] = useState(forceCompact)
  if (compactFor !== forceCompact) {
    setCompactFor(forceCompact)
    setCompactPeek(false)
  }
  const showCollapsed = !range && (forceCompact ? !compactPeek : collapsed)
  const dockRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dock = dockRef.current
    if (!dock) return
    const root = document.body
    const resize = () => {
      const height = dock.offsetHeight
      root.style.setProperty('--timeline-height', height+'px')
      if (!phoneDock) return
      root.classList.toggle('storm-dock-fits', window.innerHeight-height >= 300)
      root.style.setProperty('--storm-dock-space', (height+24)+'px')
    }
    const observer = new ResizeObserver(resize)
    observer.observe(dock)
    window.addEventListener('resize',resize)
    resize()
    return () => {
      observer.disconnect()
      root.style.removeProperty('--timeline-height')
      window.removeEventListener('resize',resize)
      root.classList.remove('storm-dock-fits')
      root.style.removeProperty('--storm-dock-space')
    }
  }, [phoneDock,showCollapsed])
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [calendarNeedsSpace, setCalendarNeedsSpace] = useState(false)
  const minimizeForCalendar = calendarOpen && calendarNeedsSpace
  const [calendarPill, setCalendarPill] = useState<HTMLDivElement | null>(null)
  const [jumpRequest, setJumpRequest] = useState(0)
  const [editingClock, setEditingClock] = useState(false)
  const [clockDraft, setClockDraft] = useState('12:00:00')
  const calendarBtnRef = useRef<HTMLButtonElement | null>(null)

  const showUtc = clockIsUtc || zoneUnavailable
  const civil: CivilPlace | null = showUtc ? null : { lat, lon }
  const eclipse = useMemo(() => {
    const place = showUtc ? null : { lat, lon }
    return eclipseForDay(civilDayStartUtcMs(date, place), civilDayEndUtcMs(date, place), lat, lon, elevationM)
  }, [date, showUtc, lat, lon, elevationM])
  const activePhase = eclipsePhase(eclipse, playheadUtcMs)
  const dayInfo: DayInfo = useMemo(
    () => buildDayInfo(
      date,
      lat,
      lon,
      elevationM,
      showUtc ? null : { lat, lon },
    ),
    // appLocale: phase labels are baked in via module-level t()
    [date, lat, lon, elevationM, appLocale, showUtc],
  )

  const calKey = date.slice(0, 7)
  const [calYear, setCalYear] = useState(() => Number(date.slice(0, 4)))
  const [calMonth, setCalMonth] = useState(() => Number(date.slice(5, 7)))

  useEffect(() => {
    setCalYear(Number(date.slice(0, 4)))
    setCalMonth(Number(date.slice(5, 7)))
  }, [calKey])

  useEffect(() => {
    patchAppSettings({ timeline: { zoomIndex: savedZoom, collapsed, advanced } })
  }, [savedZoom, collapsed, advanced])

  useEffect(() => {
    const onExpand = () => {
      setCalendarOpen(false)
      setEditingClock(false)
      setCollapsed(false)
    }
    window.addEventListener(EXPAND_TIMELINE_EVENT, onExpand)
    return () => window.removeEventListener(EXPAND_TIMELINE_EVENT, onExpand)
  }, [])

  const overlayObject =
    selectedCelestial != null && canPlotTimelineAltitude(selectedCelestial)
      ? selectedCelestial
      : null

  // Selecting a plottable search target reveals its altitude curve.
  useEffect(() => {
    if (!overlayObject) return
    setAdvanced(true)
    setCollapsed(false)
  }, [overlayObject?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const collapseTimeline = () => {
    setCalendarOpen(false)
    setEditingClock(false)
    if (forceCompact) setCompactPeek(false)
    else setCollapsed(true)
  }
  const expandTimeline = () => {
    if (forceCompact) setCompactPeek(true)
    else setCollapsed(false)
  }

  const swipeCollapse = useSwipeToDismiss(collapseTimeline, phoneDock)

  const calendarDays = useMemo(
    () => buildMonthCalendar(calYear, calMonth, lat, lon, elevationM),
    [calYear, calMonth, lat, lon, elevationM, appLocale],
  )

  const canZoomIn = zoomIndex > 0
  const canZoomOut = zoomIndex < TIMELINE_VISIBLE_RADIUS_STEPS_MS.length - 1
  const zoomMinutes = Math.round(
    TIMELINE_VISIBLE_RADIUS_STEPS_MS[zoomIndex]! * scale / 60_000,
  )

  const playheadClock = civilClockFromUtc(playheadUtcMs, civil)
  const sunAlt = sunAltitudeDegAt(lat, lon, elevationM, playheadUtcMs)
  const moonAlt = moonAltitudeDegAt(lat, lon, elevationM, playheadUtcMs)
  const fraction = moonFractionAt(playheadUtcMs)
  const waxing = MoonPhase(new Date(playheadUtcMs)) < 180
  const milkyAlt = advanced
    ? galacticCenterAltitudeDegAt(lat, lon, elevationM, playheadUtcMs)
    : null
  const targetAlt =
    advanced && overlayObject
      ? objectAltitudeDegAt(
          overlayObject,
          lat,
          lon,
          elevationM,
          playheadUtcMs,
        )
      : null
  const targetLabel = overlayObject
    ? celestialObjectDisplayName(overlayObject)
    : null
  const phase = skyEventFromSunAltitude(sunAlt, {
    morning: isMorningAt(playheadUtcMs, civil),
  })

  const periodLabel = phase.id === 'night'
    ? moonlightStrength(moonAlt, fraction) >= 0.05
      ? t('timeline.moonlight')
      : t('timeline.darkNight')
    : phase.label

  const focusUtc =
    dayInfo.sunset?.datetimeUtc ??
    dayInfo.sunrise?.datetimeUtc ??
    dayInfo.moonrise?.datetimeUtc ??
    dayInfo.moonset?.datetimeUtc ??
    null

  // Land playhead on a sensible event when the civil *date* changes and the
  // clock sits outside that day (calendar / day buttons). Scrub across
  // midnight already updates playhead+date together — leave that alone.
  // Do NOT depend on lon: selecting a spot must keep the UTC instant
  // (App syncs the civil date label instead).
  useEffect(() => {
    const start = civilDayStartUtcMs(date, civil)
    const end = civilDayEndUtcMs(date, civil)
    if (playheadUtcMs >= start && playheadUtcMs < end) return
    if (focusUtc) {
      onPlayheadChange(Date.parse(focusUtc))
      setJumpRequest((n) => n + 1)
      return
    }
    onPlayheadChange(start + 12 * 3600_000)
  }, [date]) // eslint-disable-line react-hooks/exhaustive-deps

  const applyClockDraft = (nextClock: string) => {
    const parts = nextClock.split(':').map(Number)
    if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return
    const [h, m, s = 0] = parts
    const apply = range?.setTime ?? onPlayheadChange
    apply(utcMsFromCivil(date, h!, m!, s!, civil))
  }

  const onHorizon = (kind: HorizonKind) => {
    const event = dayInfo[kind]
    if (!event) return
    onPlayheadChange(Date.parse(event.datetimeUtc))
    setJumpRequest((n) => n + 1)
  }

  function collapsedDock() {
    const timeHm = playheadClock.slice(0, 5)
    const zoneLabel = showUtc ? t('timeline.utc') : t('timeline.local')
    return (
      <div
        ref={showCollapsed ? dockRef : setCalendarPill}
        className={[
          'moon-timeline-dock__collapsed',
          coveredByLegend ? 'is-legend-covered' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-hidden={coveredByLegend}
      >
        <button
          type="button"
          className="moon-timeline-dock__collapsed-pill"
          aria-label={t('timeline.show')}
          title={t('timeline.show')}
          tabIndex={coveredByLegend ? -1 : undefined}
          onClick={showCollapsed ? expandTimeline : () => setCalendarOpen(false)}
        >
          <span className="moon-timeline-dock__collapsed-date">
            {formatDockDateShort(date)}
          </span>
          <span className="moon-timeline-dock__collapsed-meta">
            <span className="moon-timeline-dock__collapsed-time">{timeHm}</span>
            <span className="moon-timeline-dock__collapsed-zone">
              {zoneLabel}
            </span>
          </span>
        </button>
      </div>
    )
  }

  if (showCollapsed) return collapsedDock()

  return (
    <>
      {minimizeForCalendar && collapsedDock()}
      <div
        ref={dockRef}
        inert={minimizeForCalendar}
        className={[
          advanced
            ? 'moon-timeline-dock moon-timeline-dock--advanced'
            : 'moon-timeline-dock',
          swipeCollapse.isDragging ? 'is-dragging' : '',
          coveredByLegend ? 'is-legend-covered' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        role="region"
        aria-label={t('timeline.region')}
        aria-hidden={coveredByLegend}
        style={
          minimizeForCalendar ? { visibility: 'hidden' } :
          phoneDock && !coveredByLegend ? swipeCollapse.sheetStyle : undefined
        }
      >
        {phoneDock ? (
          <button
            type="button"
            className="moon-timeline-dock__handle"
            aria-label={t('timeline.collapseHandle')}
            title={t('timeline.collapse')}
            onPointerDown={swipeCollapse.onHandlePointerDown}
            onPointerMove={swipeCollapse.onHandlePointerMove}
            onPointerUp={swipeCollapse.onHandlePointerUp}
            onPointerCancel={swipeCollapse.onHandlePointerCancel}
            onClick={collapseTimeline}
          >
            <span className="moon-timeline-dock__handle-bar" aria-hidden="true" />
          </button>
        ) : null}
        <div className="moon-timeline-dock__controls">
          <div className="moon-timeline-dock__controls-left">
            <button
              type="button"
              className={
                advanced
                  ? 'moon-timeline-dock__icon-btn is-active'
                  : 'moon-timeline-dock__icon-btn'
              }
              aria-label={
                advanced
                  ? t('timeline.hideCurves')
                  : t('timeline.showCurves')
              }
              aria-pressed={advanced}
              title={
                advanced
                  ? t('timeline.modeSimple')
                  : t('timeline.modeAdvanced')
              }
              onClick={() => setAdvanced((v) => !v)}
            >
              <AltitudeCurvesIcon />
            </button>
            <button
              type="button"
              className="moon-timeline-dock__icon-btn"
              aria-label={t('timeline.prevDay')}
              onClick={() => {
                const prev = shiftIsoDate(date, -1)
                if (prev) onDateChange(prev)
              }}
            >
              ‹‹
            </button>
            {!phoneDock ? (
              <button
                type="button"
                className="moon-timeline-dock__icon-btn"
                aria-label={t('timeline.zoomOut')}
                title={t('timeline.zoomWindow', { min: zoomMinutes })}
                disabled={!canZoomOut}
                onClick={() =>
                  setZoomIndex(
                    Math.min(zoomIndex + 1, TIMELINE_VISIBLE_RADIUS_STEPS_MS.length - 1),
                  )
                }
              >
                −
              </button>
            ) : null}
          </div>

          <div className="moon-timeline-dock__datetime">
            <button
              type="button"
              className="moon-timeline-dock__date"
              aria-label={t('timeline.calendar')}
              title={t('timeline.calendar')}
              aria-pressed={calendarOpen}
              onClick={() => {
                setEditingClock(false)
                setCalendarOpen((open) => !open)
              }}
            >
              {formatDockDate(date, phoneDock)}
            </button>
            <span className="moon-timeline-dock__time">
              {editingClock && !phoneDock ? (
                <input
                  autoFocus
                  className="moon-timeline-dock__time-input"
                  type="time"
                  step="1"
                  value={clockDraft}
                  aria-label={
                    showUtc ? t('timeline.setUtc') : t('timeline.setLocal')
                  }
                  onChange={(event) => setClockDraft(event.currentTarget.value)}
                  onBlur={(event) => {
                    if (event.currentTarget.value !== playheadClock) applyClockDraft(event.currentTarget.value)
                    setEditingClock(false)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' || event.key === 'Enter') {
                      event.preventDefault()
                      event.stopPropagation()
                      if (event.key === 'Escape') event.currentTarget.value = playheadClock
                      event.currentTarget.blur()
                    }
                  }}
                />
              ) : phoneDock ? (
                <span
                  className="moon-timeline-dock__time-main"
                  title={
                    showUtc
                      ? t('timeline.utcExact')
                      : t('timeline.localExact')
                  }
                >
                  {activePhase ? playheadClock : playheadClock.slice(0, 5)}
                </span>
              ) : (
                <button
                  type="button"
                  className="moon-timeline-dock__time-main"
                  title={
                    showUtc
                      ? t('timeline.utcExact')
                      : t('timeline.localExact')
                  }
                  onClick={() => {
                    setClockDraft(playheadClock)
                    setEditingClock(true)
                  }}
                >
                  {activePhase ? playheadClock : playheadClock.slice(0, 5)}
                </button>
              )}
              <span
                className="moon-timeline-dock__time-shot"
                title={
                  clockIsUtc
                    ? t('timeline.noSpotUtc')
                    : zoneUnavailable
                      ? t('timeline.zoneUnavailable')
                      : t('timeline.civilApprox')
                }
              >
                {showUtc ? t('timeline.utc') : t('timeline.local')}
              </span>
            </span>
          </div>

          <div className="moon-timeline-dock__controls-right">
            {!phoneDock ? (
              <button
                type="button"
                className="moon-timeline-dock__icon-btn"
                aria-label={t('timeline.zoomIn')}
                title={t('timeline.zoomWindow', { min: zoomMinutes })}
                disabled={!canZoomIn}
                onClick={() => setZoomIndex(Math.max(zoomIndex - 1, 0))}
              >
                +
              </button>
            ) : null}
            <button
              type="button"
              className="moon-timeline-dock__icon-btn"
              aria-label={t('timeline.nextDay')}
              onClick={() => {
                const next = shiftIsoDate(date, 1)
                if (next) onDateChange(next)
              }}
            >
              ››
            </button>
            <button
              ref={calendarBtnRef}
              type="button"
              className={
                calendarOpen
                  ? 'moon-timeline-dock__icon-btn moon-timeline-dock__icon-btn--accent is-active'
                  : 'moon-timeline-dock__icon-btn moon-timeline-dock__icon-btn--accent'
              }
              aria-label={t('timeline.calendar')}
              aria-pressed={calendarOpen}
              title={t('timeline.calendar')}
              onClick={() => setCalendarOpen((o) => !o)}
            >
              <CalendarIcon />
            </button>
            {!phoneDock ? (
              <button
                type="button"
                className="moon-timeline-dock__icon-btn"
                aria-label={t('timeline.collapse')}
                title={t('timeline.collapse')}
                onClick={collapseTimeline}
              >
                <ChevronDownIcon />
              </button>
            ) : null}
          </div>
        </div>

        <div className="moon-timeline-dock__timeline">
          <DayTimeline
            eclipse={eclipse}
            stormKp={stormKp}
            dayInfo={dayInfo}
            elevationM={elevationM}
            playheadUtcMs={playheadUtcMs}
            onScrubbingChange={onScrubbingChange}
            onPlayheadChange={onPlayheadChange}
            range={range}
            radiusScale={scale}
            zoomIndex={zoomIndex}
            onZoomIndexChange={setZoomIndex}
            jumpRequest={jumpRequest}
            onHorizonEventClick={onHorizon}
            advanced={advanced}
            overlayObject={overlayObject}
          />
        </div>

        {meteors && <MeteorLegend control={meteors} />}
        {eclipse && (
          <EclipseLegend key={date} day={eclipse} civil={civil} lat={lat} lon={lon}
            elevationM={elevationM} utcMs={playheadUtcMs} onSelect={onPlayheadChange} />
        )}
        {(!eclipse || advanced) && <div className="moon-timeline-dock__ephemeris">
          <span>
            {periodLabel} · {t('timeline.legend.sun')} {sunAlt.toFixed(1)}°
            {advanced
              ? ` · ${t('timeline.legend.moon')} ${moonAlt.toFixed(1)}°`
              : ''}
            {milkyAlt != null
              ? ` · ${t('timeline.legend.milkyWayShort')} ${milkyAlt.toFixed(1)}°`
              : ''}
            {targetLabel != null && targetAlt != null
              ? ` · ${targetLabel} ${targetAlt.toFixed(1)}°`
              : ''}
          </span>
          <span>
            {t('timeline.legend.moon')} {Math.round(fraction * 100)}% ·{' '}
            {phaseLabelFromFraction(fraction, waxing)}
          </span>
        </div>}
      </div>

      <CalendarPopover
        open={calendarOpen}
        collapsedDock={calendarPill}
        onNeedsSpace={setCalendarNeedsSpace}
        selectedDate={date}
        selectedDay={toCalendarDay(dayInfo)}
        year={calYear}
        month={calMonth}
        days={calendarDays}
        anchorRef={calendarBtnRef}
        onClose={() => setCalendarOpen(false)}
        onMonthChange={(y, m) => {
          setCalYear(y)
          setCalMonth(m)
        }}
        onSelectDate={onDateChange}
        onNow={() => {
          onPlayheadChange(Date.now())
          setCalendarOpen(false)
          setJumpRequest((n) => n + 1)
        }}
      />
    </>
  )
}
