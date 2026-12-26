import { usePanelCoach } from './onboarding/coach/useCoachTrigger'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import {
  clampPanoramaCount,
  clampPanoramaOverlap,
  maxPanoramaCountForCoverage,
  panoramaCaptureDurationS,
  panoramaCoverageDeg,
  panoramaHeadRangeDeg,
  panoramaShotCount,
  classicRows, skippedShots,
  PANORAMA_COUNT_MIN,
  PANORAMA_OVERLAP_MAX,
  PANORAMA_OVERLAP_MIN,
  PANORAMA_VERTICAL_COVERAGE_MAX_DEG,
  type PanoramaPlan,
} from './panorama'
import {
  clampTimelapseIntervalS,
  clampTimelapsePoseS,
  formatTimelapseVideoSeconds,
  TIMELAPSE_INTERVAL_MAX_S,
  TIMELAPSE_POSE_MAX_S,
  TIMELAPSE_POSE_MIN_S,
} from './timelapse'
import { gridTypes } from './panoRows'
import { compositionGrids, duration, gridCount, shotCount, maxShots } from './panoComposition'
import { useT } from './i18n'
import type { ViewfinderOrientation } from './lensFov'
import {
  CameraBodyIcon,
  ChevronDownIcon,
  PanoramaGridIcon,
} from './psIcons'

type ViewfinderPanoramaPanelProps = {
  onDraw: () => void
  onReview: () => void
  plan: PanoramaPlan
  opticalHFovDeg: number
  opticalVFovDeg: number
  onChange: (next: PanoramaPlan) => void
  /** Controlled open state (capsule / parent owns the trigger). */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  /** Hide the built-in summary toggle — parent provides the trigger. */
  hideToggle?: boolean
  /** Shown in the prototype pill next to the shot count. */
  focalMm?: number
  orientation?: ViewfinderOrientation
  /** Opens camera settings (prototype « Modifier l’appareil photo »). */
  onEditCamera?: () => void
  /**
   * Framing centre (lock when frames are locked, else live look).
   * Used for absolute start/end head angles on the summary.
   */
  framingYawDeg?: number
  framingPitchDeg?: number
  /** Exposure length (s) — shared with the Timelapse plan. */
  poseS?: number
  /** Seconds between successive exposure starts. */
  intervalS?: number
  /** Persist pose / interval (updates the shared Timelapse plan). */
  onCaptureTimingChange?: (next: { poseS: number; intervalS: number }) => void
}

/**
 * Panorama planner — capsule popup matches the validated prototype
 * (« Panorama »), dock toggle kept for non-capsule hosts.
 */
export function ViewfinderPanoramaPanel({
  onDraw,
  onReview,
  plan,
  opticalHFovDeg,
  opticalVFovDeg,
  onChange,
  open: openProp,
  onOpenChange,
  hideToggle = false,
  focalMm,
  orientation = 'landscape',
  onEditCamera,
  framingYawDeg,
  framingPitchDeg,
  poseS,
  intervalS,
  onCaptureTimingChange,
}: ViewfinderPanoramaPanelProps) {
  const t = useT()
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false)
  const open = openProp ?? uncontrolledOpen
  usePanelCoach('panorama', open)
  const setOpen = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    const value = typeof next === 'function' ? next(open) : next
    onOpenChange?.(value)
    if (openProp === undefined) setUncontrolledOpen(value)
  }, [open, openProp, onOpenChange])
  const rootRef = useRef<HTMLDivElement | null>(null)
  const panelId = useId()

  const maxColumns = maxPanoramaCountForCoverage(
    opticalHFovDeg,
    plan.overlapPercent,
  )
  const maxRows = maxPanoramaCountForCoverage(
    opticalVFovDeg,
    plan.overlapPercent,
    PANORAMA_VERTICAL_COVERAGE_MAX_DEG,
  )
  const columns = clampPanoramaCount(plan.columns, maxColumns)
  const rows = clampPanoramaCount(plan.rows, maxRows)

  // Keep plan inside the 360° envelope when FOV / overlap changes.
  useEffect(() => {
    if (columns === plan.columns && rows === plan.rows) return
    onChange({ ...plan, columns, rows })
    // Intentionally omit `plan` / `onChange` to avoid feedback loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clamp sync only
  }, [columns, rows, plan.columns, plan.rows])

  const omitted = skippedShots(plan, opticalHFovDeg, opticalVFovDeg, framingPitchDeg ?? 0)
  const composed = plan.editor?.composition
  const grids = composed ? compositionGrids(composed) : null
  const strategy=plan.gridType??'regular'
  const sizes=classicRows(plan,opticalHFovDeg,opticalVFovDeg,framingPitchDeg??0)
  const shots = grids ? shotCount(grids) : (sizes?.reduce((a,b)=>a+b,0)??panoramaShotCount(columns, rows)) - omitted.length
  const coverH = composed?.target.span ?? panoramaCoverageDeg(
    opticalHFovDeg,
    columns,
    plan.overlapPercent,
  )
  const coverV = composed ? composed.target.high-composed.target.low : panoramaCoverageDeg(opticalVFovDeg, rows, plan.overlapPercent)
  const headRange =
    framingYawDeg != null &&
    framingPitchDeg != null &&
    Number.isFinite(framingYawDeg) &&
    Number.isFinite(framingPitchDeg)
      ? panoramaHeadRangeDeg({
          centerYawDeg: framingYawDeg,
          centerPitchDeg: framingPitchDeg,
          opticalHFovDeg,
          opticalVFovDeg,
          columns,
          rows,
          overlapPercent: plan.overlapPercent,
        })
      : null

  const formatAz = (deg: number) => `${Math.round(deg)}°`
  const formatAlt = (deg: number) => {
    const n = Math.round(deg)
    if (n > 0) return `+${n}°`
    return `${n}°`
  }
  const poseValue =
    poseS != null && Number.isFinite(poseS) ? clampTimelapsePoseS(poseS) : null
  const intervalValue =
    poseValue != null && intervalS != null && Number.isFinite(intervalS)
      ? clampTimelapseIntervalS(intervalS, poseValue)
      : null
  const captureTimingEditable =
    poseValue != null &&
    intervalValue != null &&
    onCaptureTimingChange != null
  const captureDurationS = grids ? duration(grids) :
    poseValue != null && intervalValue != null
      ? panoramaCaptureDurationS(shots, poseValue, intervalValue)
      : null
  const captureDurationLabel =
    captureDurationS != null
      ? formatTimelapseVideoSeconds(captureDurationS)
      : null

  const patchCaptureTiming = (partial: {
    poseS?: number
    intervalS?: number
  }) => {
    if (!captureTimingEditable || poseValue == null || intervalValue == null) {
      return
    }
    const nextPose = clampTimelapsePoseS(partial.poseS ?? poseValue)
    onCaptureTimingChange({
      poseS: nextPose,
      intervalS: clampTimelapseIntervalS(
        partial.intervalS ?? intervalValue,
        nextPose,
      ),
    })
  }

  useEffect(() => {
    if (!open) return
    // Capsule owns outside-click when hideToggle — avoid fighting the trigger.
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
  }, [open, hideToggle, setOpen])

  const patch = (partial: Partial<PanoramaPlan>) => {
    const next = { ...plan, ...partial }
    const nextOverlap = clampPanoramaOverlap(next.overlapPercent)
    const nextMaxCols = maxPanoramaCountForCoverage(
      opticalHFovDeg,
      nextOverlap,
    )
    const nextMaxRows = maxPanoramaCountForCoverage(
      opticalVFovDeg,
      nextOverlap,
      PANORAMA_VERTICAL_COVERAGE_MAX_DEG,
    )
    onChange({
      ...next,
      overlapPercent: nextOverlap,
      columns: clampPanoramaCount(next.columns, nextMaxCols),
      rows: clampPanoramaCount(next.rows, nextMaxRows),
    })
  }

  const comparison = open ? gridTypes.map(gridType=>{
    const layers=composed && compositionGrids({...composed,gridType})
    const counts=layers?undefined:classicRows({columns,rows,gridType,overlapPercent:plan.overlapPercent},
      opticalHFovDeg,opticalVFovDeg,framingPitchDeg??0)
    const n=layers?shotCount(layers):counts?.reduce((a,b)=>a+b,0)??columns*rows
    const time=layers?duration(layers):poseValue!=null && intervalValue!=null?
      panoramaCaptureDurationS(n,poseValue,intervalValue):null
    return {gridType,n,time,disabled:!!layers && n>maxShots}
  }) : []
  const baseline=comparison[0]?.time
  const clock=(seconds:number)=>Math.floor(Math.round(seconds)/60)+':'+String(Math.round(seconds)%60).padStart(2,'0')
  const drawButton = <button type="button" className="pano-draw"
    aria-label={t('viewfinder.pano.analysis.drawRectangle')} title={t('viewfinder.pano.analysis.drawRectangle')}
    onClick={()=>{setOpen(false);onDraw()}}>
    <svg aria-hidden="true" width="14" height="10" viewBox="0 0 14 10" fill="none">
      <rect x=".75" y=".75" width="12.5" height="8.5" rx="1.25" stroke="currentColor" strokeWidth="1.3"/>
    </svg>
  </button>
  const summary = grids || sizes ? shots+' '+t('viewfinder.pano.viewsUnit') : plan.enabled
    ? `${columns}×${rows} · ${plan.overlapPercent}%`
    : t('viewfinder.pano.summaryOff')

  if (hideToggle && !open) return null

  const cameraPill =
    focalMm != null
      ? `${Math.round(focalMm)} mm · ${
          orientation === 'landscape'
            ? t('common.landscape')
            : t('common.portrait')
        }`
      : null

  const popupBody = (
    <div
      id={panelId}
      className="vf-camera-pop vf-pano-pop" data-tour-anchor="panorama"
      role="dialog"
      aria-label={t('viewfinder.pano.title')}
    >
      <header className="vf-camera-pop__head">
        <h2 className="vf-camera-pop__title">
          {t('viewfinder.pano.title')}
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

      <button type="button" className="pano-analyze" onClick={() => {
        setOpen(false)
        onReview()
      }}>{t('viewfinder.pano.analysis.open')} <span>↗</span></button>
      <div className="pano-strategies">
        <div><span>{t('viewfinder.pano.analysis.gridLabel')}</span><span>{t('viewfinder.pano.viewsUnit')}</span>
          <span>{t('viewfinder.pano.analysis.gridTime')}</span><span>{t('viewfinder.pano.analysis.savedTime')}</span></div>
        {comparison.map(({gridType,n,time,disabled})=>
          <button type="button" key={gridType} data-grid-type={gridType} disabled={disabled}
            aria-pressed={strategy===gridType && !omitted.length}
            title={t(`viewfinder.pano.analysis.${gridType}Hint`)}
            onClick={()=> (strategy!==gridType || !!omitted.length) && patch({gridType,optimization:undefined,editor:plan.editor && {...plan.editor,
              crop:undefined,composition:composed && {...composed,gridType}}})}>
            <span>{t(`viewfinder.pano.analysis.${gridType}`)}</span><span>{n}</span>
            <span>{time==null?'—':clock(time)}</span>
            <span>{time!=null && baseline!=null && time<baseline?'−'+clock(baseline-time):'—'}</span>
          </button>)}
      </div>
      {omitted.length>0 && <div className="pano-optimized">
        <button type="button" onClick={() => patch({ optimization: undefined })}>
          {t('viewfinder.pano.analysis.restore')}
        </button>
      </div>}
      <div className="vf-pano-pop__summary">
        <div className="vf-pano-pop__summary-main">
          <span className="vf-camera-pop__big">
            {shots}
            <span className="vf-camera-pop__unit">
              {' '}
              {t('viewfinder.pano.viewsUnit')}
            </span>
          </span>
          <span
            className="vf-camera-pop__hint vf-pano-pop__cover"
            title={t('viewfinder.pano.coverTitle')}
          >
            ≈ {coverH.toFixed(0)}° × {coverV.toFixed(0)}°
          </span>
        </div>
        {grids && drawButton}
        {!grids && cameraPill ? (
          <span className="vf-pano-pop__pill">{cameraPill}</span>
        ) : null}
      </div>

      {grids ? <div className="pano-optimized">
        <b>{t('viewfinder.pano.analysis.autoPlan')}</b>
        {grids.map(g=><div key={g.layer}>{g.layer==='classic'?t('viewfinder.pano.analysis.single'):t(`viewfinder.pano.analysis.${g.layer}`)} · {gridCount(g)} {t('viewfinder.pano.viewsUnit')} · {g.focal} mm · {g.pose} s</div>)}
        <div>{captureDurationLabel}</div>

      </div> : <>
      {headRange ? (
        <div
          className="vf-pano-pop__extent"
          title={t('viewfinder.pano.rangeTitleTip')}
        >
          <div className="vf-pano-pop__extent-head">
            <span className="vf-camera-pop__label">
              {t('viewfinder.pano.rangeTitle')}
            </span>
          </div>
          <div
            className="vf-pano-pop__extent-grid"
            aria-label={t('viewfinder.pano.rangeTitleTip')}
          >
            <span className="vf-pano-pop__extent-axis">
              {t('viewfinder.pano.rangeAz')}
            </span>
            <span className="vf-pano-pop__extent-values">
              <b>{formatAz(headRange.yawStartDeg)}</b>
              <span className="vf-pano-pop__extent-arrow" aria-hidden="true">
                →
              </span>
              <b>{formatAz(headRange.yawEndDeg)}</b>
            </span>
            <span className="vf-pano-pop__extent-axis">
              {t('viewfinder.pano.rangeAlt')}
            </span>
            <span className="vf-pano-pop__extent-values">
              <b>{formatAlt(headRange.pitchStartDeg)}</b>
              <span className="vf-pano-pop__extent-arrow" aria-hidden="true">
                →
              </span>
              <b>{formatAlt(headRange.pitchEndDeg)}</b>
            </span>
          </div>
        </div>
      ) : null}

      <div className="vf-camera-pop__twocol vf-pano-pop__counts">
        <div className="vf-camera-pop__field">
          <span className="vf-camera-pop__label">
            {t(sizes?'viewfinder.pano.analysis.baseColumns':'viewfinder.pano.columns')}
          </span>
          <div className="moon-preview-stepper">
            <button
              type="button"
              aria-label={t('viewfinder.pano.lessCols')}
              disabled={columns <= PANORAMA_COUNT_MIN}
              onClick={() =>
                patch({
                  columns: columns - 1,
                  enabled: true,
                })
              }
            >
              −
            </button>
            <output>{columns}</output>
            <button
              type="button"
              aria-label={t('viewfinder.pano.moreCols')}
              disabled={columns >= maxColumns}
              title={
                columns >= maxColumns
                  ? t('viewfinder.pano.maxH')
                  : undefined
              }
              onClick={() =>
                patch({
                  columns: columns + 1,
                  enabled: true,
                })
              }
            >
              +
            </button>
          </div>
        </div>

        <div className="vf-camera-pop__field">
          <span className="vf-camera-pop__label">
            {t('viewfinder.pano.rows')}
          </span>
          <div className="moon-preview-stepper">
            <button
              type="button"
              aria-label={t('viewfinder.pano.lessRows')}
              disabled={rows <= PANORAMA_COUNT_MIN}
              onClick={() =>
                patch({
                  rows: rows - 1,
                  enabled: true,
                })
              }
            >
              −
            </button>
            <output>{rows}</output>
            <button
              type="button"
              aria-label={t('viewfinder.pano.moreRows')}
              disabled={rows >= maxRows}
              title={
                rows >= maxRows
                  ? t('viewfinder.pano.maxV')
                  : undefined
              }
              onClick={() =>
                patch({
                  rows: rows + 1,
                  enabled: true,
                })
              }
            >
              +
            </button>
          </div>
        </div>
        {drawButton}
      </div>

      <div className="vf-camera-pop__field">
        <div className="vf-pano-pop__overlap-head">
          <span className="vf-camera-pop__label">
            {t('viewfinder.pano.overlap')}
          </span>
          <b className="vf-pano-pop__overlap-value">{plan.overlapPercent}%</b>
        </div>
        <input
          className="vf-pano-pop__range"
          type="range"
          min={PANORAMA_OVERLAP_MIN}
          max={PANORAMA_OVERLAP_MAX}
          step={1}
          value={plan.overlapPercent}
          aria-label={t('viewfinder.pano.overlapAria')}
          onChange={(event) =>
            patch({
              overlapPercent: Number(event.target.value),
              enabled: true,
            })
          }
        />
      </div>

      </>}
      <div className="vf-camera-pop__field">
        <span className="vf-camera-pop__label">
          {t('viewfinder.pano.display')}
        </span>
        <div className="vf-pano-viz">
          <button
            type="button"
            className={
              plan.showFrames ? 'vf-pano-switch is-active' : 'vf-pano-switch'
            }
            aria-pressed={plan.showFrames}
            title={t('viewfinder.pano.framesTitle')}
            onClick={() => patch({ showFrames: !plan.showFrames })}
          >
            {t('viewfinder.pano.frames')}
          </button>
          <button
            type="button"
            className={
              plan.showOverlap ? 'vf-pano-switch is-active' : 'vf-pano-switch'
            }
            aria-pressed={plan.showOverlap}
            title={t('viewfinder.pano.overlapTitle')}
            onClick={() => patch({ showOverlap: !plan.showOverlap })}
          >
            {t('viewfinder.pano.overlapToggle')}
          </button>
          <button
            type="button"
            className={
              plan.showNumbers ? 'vf-pano-switch is-active' : 'vf-pano-switch'
            }
            aria-pressed={plan.showNumbers}
            title={t('viewfinder.pano.numbersTitle')}
            onClick={() => patch({ showNumbers: !plan.showNumbers })}
          >
            {t('viewfinder.pano.numbers')}
          </button>
        </div>
      </div>

      {!grids && captureTimingEditable && poseValue != null && intervalValue != null ? (
        <div className="vf-pano-pop__capture">
          <div className="vf-camera-pop__twocol">
            <div className="vf-camera-pop__field">
              <span className="vf-camera-pop__label">
                {t('viewfinder.tlapse.pose')}
              </span>
              <div className="moon-preview-stepper">
                <button
                  type="button"
                  aria-label={t('viewfinder.tlapse.stepDec', {
                    label: t('viewfinder.tlapse.poseAria'),
                  })}
                  disabled={poseValue <= TIMELAPSE_POSE_MIN_S}
                  onClick={() => patchCaptureTiming({ poseS: poseValue - 1 })}
                >
                  −
                </button>
                <output aria-label={t('viewfinder.tlapse.poseAria')}>
                  {poseValue}
                </output>
                <button
                  type="button"
                  aria-label={t('viewfinder.tlapse.stepInc', {
                    label: t('viewfinder.tlapse.poseAria'),
                  })}
                  disabled={poseValue >= TIMELAPSE_POSE_MAX_S}
                  onClick={() => patchCaptureTiming({ poseS: poseValue + 1 })}
                >
                  +
                </button>
              </div>
            </div>

            <div className="vf-camera-pop__field">
              <span className="vf-camera-pop__label">
                {t('viewfinder.tlapse.interval')}
              </span>
              <div className="moon-preview-stepper">
                <button
                  type="button"
                  aria-label={t('viewfinder.tlapse.stepDec', {
                    label: t('viewfinder.tlapse.intervalAria'),
                  })}
                  disabled={intervalValue <= poseValue}
                  onClick={() =>
                    patchCaptureTiming({ intervalS: intervalValue - 1 })
                  }
                >
                  −
                </button>
                <output aria-label={t('viewfinder.tlapse.intervalAria')}>
                  {intervalValue}
                </output>
                <button
                  type="button"
                  aria-label={t('viewfinder.tlapse.stepInc', {
                    label: t('viewfinder.tlapse.intervalAria'),
                  })}
                  disabled={intervalValue >= TIMELAPSE_INTERVAL_MAX_S}
                  onClick={() =>
                    patchCaptureTiming({ intervalS: intervalValue + 1 })
                  }
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {captureDurationLabel ? (
            <div
              className="vf-pano-pop__capture-total"
              title={t('viewfinder.pano.captureTimeTip')}
            >
              <span className="vf-camera-pop__label">
                {t('viewfinder.pano.captureTime')}
              </span>
              <b>≈ {captureDurationLabel}</b>
            </div>
          ) : null}
        </div>
      ) : null}

      {!grids && onEditCamera ? (
        <button
          type="button"
          className="vf-pano-pop__camera"
          onClick={onEditCamera}
        >
          <CameraBodyIcon size={16} />
          {t('viewfinder.pano.editCamera')}
        </button>
      ) : null}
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
      {hideToggle ? null : (
        <button
          type="button"
          className="vf-camera-panel__toggle immersive-dock__row"
          aria-expanded={open}
          aria-controls={panelId}
          title={t('viewfinder.pano.title')}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="immersive-dock__row-icon" aria-hidden="true">
            <PanoramaGridIcon size={14} />
          </span>
          <span className="vf-camera-panel__toggle-main">{summary}</span>
          <span className="vf-camera-panel__toggle-meta">
            {t('viewfinder.mode.pano')}
          </span>
          <ChevronDownIcon className="vf-camera-panel__chevron" size={12} />
        </button>
      )}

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
