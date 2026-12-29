import { usePanelCoach } from './onboarding/coach/useCoachTrigger'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { npfLimits } from './npf'
import { useNpfText } from './NpfInputs'
import type { CelestialObject } from './celestialObjects'
import { useLocale, useT } from './i18n'
import { PlaySequenceIcon } from './psIcons'
import { downloadTimelapseSheet, timelapseSheet, type TimelapseCamera, type TimelapseSite } from './timelapseSheet'
import {
  clampTimelapseDurationMin,
  clampTimelapseIntervalS,
  clampTimelapsePlaybackFps,
  clampTimelapsePoseS,
  formatTimelapseVideoSeconds,
  hasTimelapseFraming,
  normalizeTimelapsePlan,
  TIMELAPSE_DURATION_MAX_MIN,
  TIMELAPSE_DURATION_MIN_MIN,
  TIMELAPSE_FPS_MAX,
  TIMELAPSE_FPS_MIN,
  TIMELAPSE_INTERVAL_MAX_S,
  TIMELAPSE_POSE_MAX_S,
  TIMELAPSE_POSE_MIN_S,
  timelapseSupportLabel,
  TIMELAPSE_SUPPORTS,
  timelapseRuleOf500PoseS,
  timelapseShotCount,
  timelapseVideoSeconds,
  type TimelapsePlan,
  type TimelapseSupport,
} from './timelapse'

type ViewfinderTimelapsePanelProps = {
  plan: TimelapsePlan
  onChange: (next: TimelapsePlan) => void
  /** Start sequence preview (owned by ImmersiveView / HUD). */
  onStartPreview: () => void
  previewPlaying?: boolean
  selectedCelestial: CelestialObject | null
  range?: { label: string, pick: () => void }
  site: TimelapseSite
  camera: TimelapseCamera
  cropFactor?: number
  open?: boolean
  onOpenChange?: (open: boolean) => void
  hideToggle?: boolean
}

function MountSelect({ id, value, disabled, onChange }: {
  id: string
  value: TimelapseSupport
  disabled: boolean
  onChange: (mode: TimelapseSupport) => void
}) {
  const t = useT()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [expanded, setExpanded] = useState(false)
  const label = t('viewfinder.tlapse.supportAria')

  useEffect(() => {
    if (!expanded) return
    root.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setExpanded(false)
    }
    window.addEventListener('pointerdown', dismiss)
    return () => window.removeEventListener('pointerdown', dismiss)
  }, [expanded])

  const close = () => {
    setExpanded(false)
    trigger.current?.focus()
  }

  return (
    <div className="moon-preview-select-wrap" ref={root}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && expanded) {
          event.stopPropagation()
          close()
          return
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        if (!expanded) return setExpanded(true)
        const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'))
        const index = options.indexOf(event.target as HTMLButtonElement)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
        options[next]?.focus()
      }}>
      <button id={id} ref={trigger} type="button" className="moon-preview-select-trigger"
        aria-label={label + ' · ' + timelapseSupportLabel(value)}
        aria-expanded={expanded} aria-haspopup="listbox" disabled={disabled}
        aria-controls={expanded ? id + '-options' : undefined}
        onClick={() => setExpanded(!expanded)}>
        <span>{timelapseSupportLabel(value)}</span>
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5"
            strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {expanded && (
        <ul id={id + '-options'} role="listbox" aria-label={label}
          className="moon-preview-select-menu moon-preview-select-menu--down">
          {TIMELAPSE_SUPPORTS.map(mode => (
            <li key={mode} role="none">
              <button type="button" role="option" tabIndex={-1} aria-selected={value === mode}
                className={value === mode
                  ? 'moon-preview-select-option moon-preview-select-option--active'
                  : 'moon-preview-select-option'}
                onClick={() => { onChange(mode); close() }}>
                {timelapseSupportLabel(mode)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** − / editable value / + — commit on blur or Enter. */
function TimelapseNumberStepper({
  label,
  value,
  min,
  max,
  step = 1,
  disabled = false,
  onChange,
  ariaLabel,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  disabled?: boolean
  onChange: (next: number) => void
  ariaLabel: string
}) {
  const t = useT()
  const [draft, setDraft] = useState(() => String(value))
  const inputId = useId()

  useEffect(() => {
    setDraft(String(value))
  }, [value])

  const commit = () => {
    const parsed = Number(draft)
    if (!Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    onChange(parsed)
  }

  return (
    <div className="vf-camera-pop__field">
      <label className="vf-camera-pop__label" htmlFor={inputId}>
        {label}
      </label>
      <div className="moon-preview-stepper">
        <button
          type="button"
          aria-label={t('viewfinder.tlapse.stepDec', { label: ariaLabel })}
          disabled={disabled || value <= min}
          onClick={() => onChange(value - step)}
        >
          −
        </button>
        <input
          id={inputId}
          type="number"
          inputMode="numeric"
          className="moon-preview-stepper__input"
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={draft}
          aria-label={ariaLabel}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.currentTarget.blur()
          }}
        />
        <button
          type="button"
          aria-label={t('viewfinder.tlapse.stepInc', { label: ariaLabel })}
          disabled={disabled || value >= max}
          onClick={() => onChange(value + step)}
        >
          +
        </button>
      </div>
    </div>
  )
}

/**
 * Timelapse planner — settings only. Playback runs in TimelapsePreviewHud.
 */
export function ViewfinderTimelapsePanel({
  plan,
  onChange,
  onStartPreview,
  previewPlaying = false,
  selectedCelestial,
  site,
  range,
  camera,
  cropFactor = 1,
  open: openProp,
  onOpenChange,
  hideToggle = false,
}: ViewfinderTimelapsePanelProps) {
  const { t, locale } = useLocale()
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = openProp ?? uncontrolledOpen
  usePanelCoach('timelapse', open && !!range)
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(open) : next
    onOpenChange?.(value)
    if (openProp === undefined) setUncontrolledOpen(value)
  }
  const rootRef = useRef<HTMLDivElement | null>(null)
  const panelId = useId()

  const poseS = clampTimelapsePoseS(plan.poseS)
  const intervalS = clampTimelapseIntervalS(plan.intervalS, poseS)
  const durationMin = clampTimelapseDurationMin(plan.durationMin)
  const playbackFps = clampTimelapsePlaybackFps(plan.playbackFps)
  const shots = timelapseShotCount(durationMin, intervalS)
  const videoS = timelapseVideoSeconds(shots, playbackFps)
  const busy = previewPlaying
  const { lat, yaw, pitch } = site
  const { orientation, focalMm, frameRollDeg } = camera
  const npf = useNpfText(useMemo(() => open ? npfLimits(plan, {
    lat, crop: cropFactor, orientation, focalMm, frameRollDeg,
  }, { yaw, pitch }) : null, [open, plan, lat, cropFactor, orientation, focalMm, frameRollDeg, yaw, pitch]))

  useEffect(() => {
    if (!open) return
    const onPointerDown = hideToggle
      ? null
      : (event: PointerEvent) => {
          const target = event.target as Node | null
          if (!target) return
          if (rootRef.current?.contains(target)) return
          setOpen(false)
        }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    if (onPointerDown) {
      window.addEventListener('pointerdown', onPointerDown, true)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      if (onPointerDown) {
        window.removeEventListener('pointerdown', onPointerDown, true)
      }
      window.removeEventListener('keydown', onKey)
    }
  }, [open, hideToggle])

  if (hideToggle && !open) return null

  const aim = { yaw: Number(site.yaw.toFixed(2)) % 360, pitch: Number(site.pitch.toFixed(2)) }
  const patch = (partial: Partial<TimelapsePlan>) => {
    const next = { ...plan, ...partial }
    if (next.support === 'motorized' && !next.motion) {
      next.motion = { start: aim, end: aim, railCm: 0, railAz: aim.yaw }
    }
    onChange(normalizeTimelapsePlan(next))
  }
  const motor = plan.support === 'motorized'
  const railMotion = motor ? plan.motion : undefined
  const configured = hasTimelapseFraming(plan)
  const resetFraming = () => {
    if (motor && plan.motion) {
      patch({ motion: { ...plan.motion, start: aim, end: aim, longPan: false, confirmed: false } })
    } else patch({ equatorialStart: undefined })
  }
  const scope = motor ? t('viewfinder.tlapse.wholePath') : t('viewfinder.tlapse.wholeFrame')
  const invalid = motor && (shots < 2 || intervalS <= poseS)
  const rule500 = timelapseRuleOf500PoseS(camera.focalMm, cropFactor)
  const warn = plan.support !== 'equatorial' && poseS > rule500
  const rule = rule500.toLocaleString(locale, { maximumFractionDigits: 2 })
  const trailHint = warn ? t('viewfinder.tlapse.trailHot', { pose: poseS, rule })
    : plan.support === 'equatorial' ? t('viewfinder.tlapse.trailEq')
    : t('viewfinder.tlapse.trailWarn', { rule })

  const eqHint =
    plan.support === 'equatorial'
      ? selectedCelestial
        ? t('viewfinder.tlapse.eqLockedTarget', {
            name: selectedCelestial.name,
          })
        : t('viewfinder.tlapse.eqLockedCenter')
      : t('viewfinder.tlapse.fixedHint')

  const popupBody = (
    <div
      id={panelId}
      className="vf-camera-pop vf-tlapse-pop" data-tour-anchor="timelapse"
      role="dialog"
      aria-label={t('viewfinder.tlapse.title')}
    >
      <header className="vf-camera-pop__head">
        <h2 className="vf-camera-pop__title">
          {t('viewfinder.tlapse.title')}
        </h2>
        <button
          type="button"
          className="vf-camera-pop__close"
          aria-label={t('common.closeSettings')}
          onClick={() => setOpen(false)}
        >
          ✕
        </button>
      </header>

      {range && (plan.support === 'fixed' ? <button type="button" className="tl-range-open" disabled={busy} onClick={range.pick}>
        <span>{t('viewfinder.tlapse.chooseRange')}</span>
        <strong>{range.label}</strong>
      </button> : <div className="tl-framing" data-configured={configured}>
        <button type="button" className="tl-range-open" disabled={busy} onClick={range.pick}
          title={configured ? t('viewfinder.tlapse.editFraming') : undefined}>
          <span className="tl-framing__status" aria-hidden="true" />
          {configured ? <strong>{range.label}</strong>
            : t(railMotion?.railCm ? 'viewfinder.tlapse.chooseRailMotion'
              : motor ? 'viewfinder.tlapse.chooseMotion' : 'viewfinder.tlapse.chooseRange')}
        </button>
        {configured && <button type="button" className="tl-framing__reset" disabled={busy}
          title={t('viewfinder.tlapse.resetFraming')} aria-label={t('viewfinder.tlapse.resetFraming')}
          onClick={resetFraming}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 3.5V8h4.5M3 8l2.4-2.6a6.5 6.5 0 1 1-1.25 7.45"/>
          </svg>
        </button>}
      </div>)}

      <div className="vf-camera-pop__twocol">
        <TimelapseNumberStepper
          label={t('viewfinder.tlapse.pose')}
          ariaLabel={t('viewfinder.tlapse.poseAria')}
          value={poseS}
          min={TIMELAPSE_POSE_MIN_S}
          max={TIMELAPSE_POSE_MAX_S}
          step={1}
          disabled={busy}
          onChange={(next) => patch({ poseS: next })}
        />
        <TimelapseNumberStepper
          label={t('viewfinder.tlapse.interval')}
          ariaLabel={t('viewfinder.tlapse.intervalAria')}
          value={intervalS}
          min={poseS}
          max={TIMELAPSE_INTERVAL_MAX_S}
          step={1}
          disabled={busy}
          onChange={(next) => patch({ intervalS: next })}
        />
        <TimelapseNumberStepper
          label={t('viewfinder.tlapse.duration')}
          ariaLabel={t('viewfinder.tlapse.durationAria')}
          value={durationMin}
          min={TIMELAPSE_DURATION_MIN_MIN}
          max={TIMELAPSE_DURATION_MAX_MIN}
          step={5}
          disabled={busy}
          onChange={(next) => patch({ durationMin: next })}
        />
        <TimelapseNumberStepper
          label={t('viewfinder.tlapse.fps')}
          ariaLabel={t('viewfinder.tlapse.fpsAria')}
          value={playbackFps}
          min={TIMELAPSE_FPS_MIN}
          max={TIMELAPSE_FPS_MAX}
          step={1}
          disabled={busy}
          onChange={(next) => patch({ playbackFps: next })}
        />
      </div>

      <p className="vf-camera-pop__hint vf-tlapse-pop__interval-hint">
        {t('viewfinder.tlapse.intervalHint')}
      </p>

      <div className="vf-camera-pop__field">
        <label className="vf-camera-pop__label" htmlFor={`${panelId}-support`}>
          {t('viewfinder.tlapse.support')}
        </label>
        <MountSelect id={`${panelId}-support`} disabled={busy} value={plan.support}
          onChange={support => patch({ support })} />
        {railMotion && <label className="tl-motion__toggle">
          <input type="checkbox" checked={railMotion.railCm > 0} disabled={busy}
            onChange={event => patch({ motion: {
              ...railMotion,
              railCm: event.target.checked ? 100 : 0,
              railRiseCm: 0,
              railAz: event.target.checked ? (railMotion.start.yaw + 90) % 360 : railMotion.railAz,
            } })} />
          {t('viewfinder.tlapse.rail')}
        </label>}
        {motor && plan.motion && !plan.motion.railCm && !plan.motion.longPan &&
          plan.motion.start.yaw === plan.motion.end.yaw && plan.motion.start.pitch === plan.motion.end.pitch &&
          <p className="vf-camera-pop__hint">{t('viewfinder.tlapse.sameAim')}</p>}
        <p className="vf-camera-pop__hint">
          {motor ? t('viewfinder.tlapse.motorHint', { gap: intervalS - poseS }) : eqHint}
        </p>
        {invalid && <p role="alert" className="vf-camera-pop__hint vf-tlapse-pop__trail is-hot">
          {t('viewfinder.tlapse.motorInvalid')}
        </p>}
        <p role={warn ? 'alert' : undefined}
          className={warn ? 'vf-camera-pop__hint vf-tlapse-pop__trail is-hot' : 'vf-camera-pop__hint'}>
          {warn && <span aria-hidden="true">⚠︎ </span>}{trailHint}
        </p>
      </div>

      <div className="vf-pano-pop__summary">
        <span className="vf-camera-pop__big vf-tlapse-pop__count">
          {shots}
          <span className="vf-camera-pop__unit">
            {' '}
            {t('viewfinder.tlapse.imagesUnit')}
          </span>
        </span>
        <span className="vf-pano-pop__pill">
          {t('viewfinder.tlapse.videoOf', {
            s: formatTimelapseVideoSeconds(videoS),
          })}
        </span>
      </div>

      <button
        type="button"
        className="vf-tlapse-pop__preview"
        disabled={busy || invalid}
        onClick={() => {
          onStartPreview()
          setOpen(false)
        }}
      >
        <PlaySequenceIcon size={16} />
        {busy
          ? t('viewfinder.tlapse.previewBusy')
          : t('viewfinder.tlapse.preview')}
      </button>

      <button type="button" className="tl-sheet" disabled={busy || invalid}
        onClick={() => downloadTimelapseSheet(
          timelapseSheet(plan, site, camera, npf
            ? [npf.status, npf.limits, scope, trailHint].join('\r\n') : trailHint,
          selectedCelestial?.name), site.utcMs,
        )}>
        {t('viewfinder.tlapse.sheet')}
      </button>
      <p className="vf-camera-pop__hint vf-tlapse-pop__foot">
        {t('viewfinder.tlapse.foot')}
      </p>
    </div>
  )

  return (
    <div
      ref={rootRef}
      className={
        open
          ? hideToggle
            ? 'vf-camera-panel vf-camera-panel--pop is-open'
            : 'vf-camera-panel immersive-dock__item is-open'
          : hideToggle
            ? 'vf-camera-panel vf-camera-panel--pop'
            : 'vf-camera-panel immersive-dock__item'
      }
    >
      {open ? (
        hideToggle ? (
          popupBody
        ) : (
          <div id={panelId} className="vf-camera-panel__body">
            {popupBody}
          </div>
        )
      ) : null}
    </div>
  )
}
