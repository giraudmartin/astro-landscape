import type { RailScene } from './railScene'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import {
  SENSOR_FORMAT_SHORT,
  SENSOR_CROP_FACTOR,
  viewfinderFrameModeLabel,
  viewfinderFrameModeTitle,
  VIEWFINDER_FRAME_MODES,
  type SensorFormat,
  type ViewfinderFrameMode,
  type ViewfinderOrientation,
} from './lensFov'
import { compositionGrids } from './panoComposition'
import { type PanoramaPlan } from './panorama'
import {
  CameraBodyIcon,
  FrameModeLibreIcon,
  FrameModePanoIcon,
  FrameModePhotoIcon,
  TimelapseIcon,
} from './psIcons'
import type { CelestialObject } from './celestialObjects'
import { useT } from './i18n'
import { MotionPicker, type MotionView } from './TimelapseMotionEditor'
import type { TimelapsePlan } from './timelapse'
import type { TimelapseSite } from './timelapseSheet'
import { TimelapseRangePicker, rangeLabel } from './TimelapseRangePicker'
import { NpfInputs } from './NpfInputs'
import { ViewfinderCameraPanel } from './ViewfinderCameraPanel'
import { ViewfinderPanoramaPanel } from './ViewfinderPanoramaPanel'
import { ViewfinderTimelapsePanel } from './ViewfinderTimelapsePanel'
import { requestCoachTip } from './onboarding/coach/coachEvents'
import { useCoachTrigger } from './onboarding/coach/useCoachTrigger'

/** Opens / expands the existing TimelineDock (kept for other chrome). */
export const EXPAND_TIMELINE_EVENT = 'astro-planner:expand-timeline'

/** Re-open the timelapse settings panel (e.g. from the playback HUD). */
export const OPEN_TIMELAPSE_SETTINGS_EVENT = 'astro-planner:open-timelapse-settings'

type SettingsPanel = 'camera' | 'pano' | 'timelapse' | null

const FRAME_MODE_ICONS = {
  off: FrameModeLibreIcon,
  dslr: FrameModePhotoIcon,
  pano: FrameModePanoIcon,
} as const satisfies Record<
  ViewfinderFrameMode,
  (props: { size?: number; className?: string }) => ReactElement
>

type ViewfinderCaptureCapsuleProps = {
  focalMm: number
  orientation: ViewfinderOrientation
  frameRollDeg: number
  sensorFormat: SensorFormat
  frameMode: ViewfinderFrameMode
  panorama: PanoramaPlan
  timelapse: TimelapsePlan
  railScene: RailScene
  onMotionView: MotionView
  onSeekTime?: (utc: number) => void
  timelapseSite: TimelapseSite
  opticalHFovDeg: number
  opticalVFovDeg: number
  /** Framing centre for panorama start/end head angles. */
  framingYawDeg?: number
  framingPitchDeg?: number
  onFocalMmChange: (mm: number) => void
  onOrientationChange: (orientation: ViewfinderOrientation) => void
  onFrameRollChange: (deg: number) => void
  onSensorFormatChange: (format: SensorFormat) => void
  onFrameModeChange: (mode: ViewfinderFrameMode) => void
  onReframe: () => void
  onDraw: (plan: PanoramaPlan, onApplied: () => void) => void
  onReview: () => void
  onManualPreview: (plan: PanoramaPlan | null) => void
  onPanoramaChange: (next: PanoramaPlan) => void
  onTimelapseChange: (next: TimelapsePlan) => void
  onStartTimelapsePreview: () => void
  timelapsePreviewPlaying?: boolean
  /** True while the Timelapse settings sheet is open (cadrage save intent). */
  onTimelapseSettingsOpenChange?: (open: boolean) => void
  selectedCelestial: CelestialObject | null
  /** Phone top bar: LED + focal pill; click expands the full desktop-like bar. */
  compact?: boolean
}

/**
 * Horizontal capture capsule (validated « Icônes + texte » layout):
 * LED · camera summary · Libre/Photo/Pano · Timelapse.
 */
export function ViewfinderCaptureCapsule({
  onReframe,
  onDraw,
  onReview,
  focalMm,
  orientation,
  frameRollDeg,
  sensorFormat,
  frameMode,
  panorama,
  timelapse,
  timelapseSite,
  railScene,
  onMotionView,
  onSeekTime,
  opticalHFovDeg,
  opticalVFovDeg,
  framingYawDeg,
  framingPitchDeg,
  onFocalMmChange,
  onOrientationChange,
  onFrameRollChange,
  onSensorFormatChange,
  onFrameModeChange,
  onManualPreview,
  onPanoramaChange,
  onTimelapseChange,
  onStartTimelapsePreview,
  timelapsePreviewPlaying = false,
  onTimelapseSettingsOpenChange,
  selectedCelestial,
  compact = false,
}: ViewfinderCaptureCapsuleProps) {
  const t = useT()
  const [rangeOrigin, setRangeOrigin] = useState<{
    utc: number, plan: TimelapsePlan, focalMm: number, orientation: ViewfinderOrientation,
    roll: number, sensor: SensorFormat,
  } | null>(null)
  const [settingsPanel, setSettingsPanel] = useState<SettingsPanel>(null)
  /** Phone: collapsed LED+focal pill → expanded desktop-like capture bar. */
  const [barExpanded, setBarExpanded] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const panel = rootRef.current?.querySelector<HTMLElement>('.vf-camera-pop')
    if (!compact || !settingsPanel || !panel) return
    const update = () => panel.classList.toggle('has-more', panel.scrollHeight > panel.scrollTop + panel.clientHeight + 2)
    const observer = new ResizeObserver(update)
    observer.observe(panel)
    for (const child of panel.children) observer.observe(child)
    panel.addEventListener('scroll', update)
    return () => {
      observer.disconnect()
      panel.removeEventListener('scroll', update)
    }
  }, [compact, settingsPanel])
  const frameModeRef = useRef(frameMode)
  frameModeRef.current = frameMode
  const showFullBar = !compact || barExpanded
  const coach = useCoachTrigger('modes')

  const collapseChrome = () => {
    setSettingsPanel(null)
    setBarExpanded(false)
  }

  useEffect(() => {
    if (timelapsePreviewPlaying) {
      setBarExpanded(false)
      setSettingsPanel(null)
    }
  }, [timelapsePreviewPlaying])

  const openPanel = (panel: Exclude<SettingsPanel, null>) => {
    if (compact) setBarExpanded(true)
    setSettingsPanel(panel)
  }

  useEffect(() => {
    if (!compact) setBarExpanded(false)
  }, [compact])

  useEffect(() => {
    if (compact && barExpanded) requestCoachTip('modes')
  }, [compact, barExpanded])

  useEffect(() => {
    // Only notify on open — sticky Timelapse save kind lives in ImmersiveView.
    if (settingsPanel === 'timelapse') {
      onTimelapseSettingsOpenChange?.(true)
    }
  }, [settingsPanel, onTimelapseSettingsOpenChange])

  useEffect(() => {
    if (!settingsPanel && !(compact && barExpanded)) return
    // Pano + Timelapse stay open while framing the view (live az/alt, preview).
    // Dismiss via X, Escape, or mode switch — not by dragging the stage.
    if (settingsPanel === 'timelapse' || settingsPanel === 'pano') return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (rootRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('.coach-card')) return
      collapseChrome()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      collapseChrome()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [settingsPanel, compact, barExpanded])

  useEffect(() => {
    if (frameMode !== 'pano' && settingsPanel === 'pano') {
      setSettingsPanel(null)
    }
  }, [frameMode, settingsPanel])

  useEffect(() => {
    const openFromHud = () => {
      // Timelapse always frames a single photo shot — leave Libre / Pano.
      if (frameModeRef.current !== 'dslr') onFrameModeChange('dslr')
      openPanel('timelapse')
    }
    window.addEventListener(OPEN_TIMELAPSE_SETTINGS_EVENT, openFromHud)
    return () =>
      window.removeEventListener(OPEN_TIMELAPSE_SETTINGS_EVENT, openFromHud)
  }, [onFrameModeChange, compact])

  const composition = frameMode==='pano' ? panorama.editor?.composition : undefined
  const lens = composition
    ? [...new Set(compositionGrids(composition).map(g=>g.focal))].join(' / ')
    : Math.round(focalMm)
  const summary = `${lens} mm · ${SENSOR_FORMAT_SHORT[sensorFormat]} · ${
    orientation === 'landscape' ? t('common.landscape') : t('common.portrait')
  }`

  const toggleSettings = (panel: Exclude<SettingsPanel, null>) => {
    if (settingsPanel === panel) {
      setSettingsPanel(null)
      return
    }
    openPanel(panel)
  }

  /** Collapsed pill → full bar only. Expanded gear → toggle camera card. */
  const openCameraFromPill = () => {
    if (compact && !barExpanded) {
      setBarExpanded(true)
      setSettingsPanel(null)
      return
    }
    if (composition) {
      collapseChrome()
      onReview()
      return
    }
    if (compact && barExpanded) {
      if (settingsPanel === 'camera') {
        setSettingsPanel(null)
        return
      }
      openPanel('camera')
      return
    }
    toggleSettings('camera')
  }

  const applyFrameMode = (mode: ViewfinderFrameMode) => {
    coach.onActivate()
    onFrameModeChange(mode)
    if (mode === 'pano') {
      // Pano → carte réglages panorama.
      openPanel('pano')
      return
    }
    setSettingsPanel(null)
    if (compact) setBarExpanded(true)
  }

  const openTimelapse = () => {
    coach.onActivate()
    // Timelapse always frames a single photo shot — leave Libre / Pano.
    if (frameMode !== 'dslr') onFrameModeChange('dslr')
    openPanel('timelapse')
  }

  const onPanelOpenChange =
    (panel: Exclude<SettingsPanel, null>) => (open: boolean) => {
      if (open) {
        openPanel(panel)
        return
      }
      // X ferme la carte mais garde la barre Free/Photo/Pano.
      setSettingsPanel(null)
      if (compact) setBarExpanded(true)
    }

  const cameraInputs = {
    plan: timelapse, crop: SENSOR_CROP_FACTOR[sensorFormat],
    onChange: onTimelapseChange, onFormat: onSensorFormatChange,
  }
  const cameraPanel = (open: boolean, onOpenChange: (open: boolean) => void) => (
    <ViewfinderCameraPanel
      npfInputs={<NpfInputs {...cameraInputs} />}
      hideToggle open={open} onOpenChange={onOpenChange}
      focalMm={focalMm} orientation={orientation} frameRollDeg={frameRollDeg} sensorFormat={sensorFormat}
      onFocalMmChange={onFocalMmChange} onOrientationChange={onOrientationChange}
      onFrameRollChange={onFrameRollChange}
      onSensorFormatChange={format => {
        if (timelapse.cameraModel && format !== sensorFormat) {
          onTimelapseChange({ ...timelapse, cameraModel: undefined })
        }
        onSensorFormatChange(format)
      }}
    />
  )

  const restoreCamera = () => {
    if (!rangeOrigin) return
    onFocalMmChange(rangeOrigin.focalMm)
    onOrientationChange(rangeOrigin.orientation)
    onFrameRollChange(rangeOrigin.roll)
    onSensorFormatChange(rangeOrigin.sensor)
    onTimelapseChange(rangeOrigin.plan)
  }

  if (rangeOrigin !== null && timelapse.support === 'motorized' && timelapse.motion) {
    return <MotionPicker cameraPanel={cameraPanel} motion={timelapse.motion} plan={timelapse} railScene={railScene}
      site={timelapseSite} show={onMotionView} seek={onSeekTime}
      finish={next => {
        if (next) onTimelapseChange(next)
        else restoreCamera()
        setRangeOrigin(null)
      }} />
  }

  if (rangeOrigin !== null && onSeekTime) {
    return <TimelapseRangePicker site={timelapseSite} plan={timelapse} seek={onSeekTime}
      cameraPanel={cameraPanel}
      frame={{ yaw: framingYawDeg ?? timelapseSite.yaw, pitch: framingPitchDeg ?? timelapseSite.pitch, roll: frameRollDeg }}
      finish={(start, durationMin, equatorialStart) => {
        if (durationMin !== undefined) onTimelapseChange({
          ...timelapse, durationMin, ...(equatorialStart && { equatorialStart }),
        })
        else if (timelapse.support === 'equatorial') {
          restoreCamera()
        }
        onSeekTime(start ?? rangeOrigin.utc)
        setRangeOrigin(null)
      }} />
  }

  const lensSummary = (
    <span className="vf-capture-capsule__lens">
      <b>{lens} mm</b>
      <span className="vf-capture-capsule__dot" aria-hidden="true">
        ·
      </span>
      <span className="vf-capture-capsule__detail">
        {SENSOR_FORMAT_SHORT[sensorFormat]}
      </span>
      <span
        className="vf-capture-capsule__dot vf-capture-capsule__orient"
        aria-hidden="true"
      >
        ·
      </span>
      <span className="vf-capture-capsule__detail vf-capture-capsule__orient">
        {orientation === 'landscape'
          ? t('common.landscape')
          : t('common.portrait')}
      </span>
    </span>
  )

  const cameraSettingsTitle = composition ? t('viewfinder.pano.analysis.open') : t('viewfinder.capture.cameraSettings', {
    summary,
  })

  return (
    <div
      ref={rootRef}
      data-tour-anchor="vf-capsule"
      className={
        compact
          ? [
              'vf-capture-capsule',
              'is-compact',
              barExpanded ? 'is-expanded' : '',
              settingsPanel ? 'is-panel-open' : '',
            ]
              .filter(Boolean)
              .join(' ')
          : 'vf-capture-capsule'
      }
    >
      {compact && !barExpanded ? (
        <button
          type="button"
          className="vf-capture-capsule__bar vf-capture-capsule__bar--pill"
          aria-expanded={false}
          aria-haspopup="dialog"
          aria-label={cameraSettingsTitle}
          title={cameraSettingsTitle}
          data-tour-anchor="vf-lens"
          onClick={openCameraFromPill}
        >
          <span className="moon-preview-dock__rec" aria-hidden="true" />
          {lensSummary}
        </button>
      ) : (
      <div
        className="vf-capture-capsule__bar"
        role="toolbar"
        aria-label={t('viewfinder.capture.aria')}
      >
        <div className="vf-capture-capsule__lead">
          <span
            className="moon-preview-dock__rec"
            title={t('viewfinder.capture.finder')}
            aria-label={t('viewfinder.capture.finder')}
          />

          <button
            type="button"
            className={
              settingsPanel === 'camera'
                ? 'vf-capture-capsule__gear is-active'
                : 'vf-capture-capsule__gear'
            }
            aria-expanded={
              compact
                ? barExpanded || settingsPanel === 'camera'
                : settingsPanel === 'camera'
            }
            aria-haspopup="dialog"
            title={cameraSettingsTitle}
            data-tour-anchor="vf-lens"
            onClick={openCameraFromPill}
          >
            <CameraBodyIcon size={16} />
            {lensSummary}
          </button>
        </div>

        {showFullBar ? (
          <>
            <div
              className="vf-capture-capsule__tour-modes"
              data-tour-anchor="vf-modes"
              onPointerEnter={coach.onPointerEnter}
              onPointerLeave={coach.onPointerLeave}
            >
              <div className="vf-capture-capsule__divider" aria-hidden="true" />

              <div className="vf-capture-capsule__finder">
                <div
                  className="vf-capture-capsule__modes"
                  role="radiogroup"
                  aria-label={t('viewfinder.capture.frameAria')}
                >
                  {VIEWFINDER_FRAME_MODES.map((mode) => {
                    const selected = frameMode === mode
                    const title = viewfinderFrameModeTitle(mode)
                    const Icon = FRAME_MODE_ICONS[mode]
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={title}
                        title={title}
                        className={
                          selected
                            ? 'vf-capture-capsule__mode is-active'
                            : 'vf-capture-capsule__mode'
                        }
                        onClick={() => applyFrameMode(mode)}
                      >
                        <Icon size={16} />
                        <span>{viewfinderFrameModeLabel(mode)}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="vf-capture-capsule__divider" aria-hidden="true" />
            </div>

            <button
              type="button"
              className={
                settingsPanel === 'timelapse'
                  ? 'vf-capture-capsule__timelapse is-active'
                  : 'vf-capture-capsule__timelapse'
              }
              aria-expanded={settingsPanel === 'timelapse'}
              aria-haspopup="dialog"
              title={t('viewfinder.capture.tlapseSettings')}
              aria-label={t('viewfinder.capture.tlapseSettings')}
              onClick={openTimelapse}
            >
              <TimelapseIcon size={16} />
              <span>{t('viewfinder.capture.timelapse')}</span>
            </button>
          </>
        ) : null}
      </div>
      )}

      {cameraPanel(settingsPanel === 'camera', onPanelOpenChange('camera'))}

      <ViewfinderPanoramaPanel
        onReframe={onReframe}
        onDraw={onDraw}
        onReview={()=>{collapseChrome();onReview()}}
        hideToggle
        open={frameMode === 'pano' && settingsPanel === 'pano'}
        onOpenChange={onPanelOpenChange('pano')}
        plan={panorama}
        opticalHFovDeg={opticalHFovDeg}
        opticalVFovDeg={opticalVFovDeg}
        framingYawDeg={framingYawDeg}
        framingPitchDeg={framingPitchDeg}
        poseS={timelapse.poseS}
        intervalS={timelapse.intervalS}
        onCaptureTimingChange={({ poseS, intervalS }) =>
          onTimelapseChange({ ...timelapse, poseS, intervalS })
        }
        onManualPreview={onManualPreview}
        onChange={onPanoramaChange}
        onEditCamera={() => openPanel('camera')}
      />

      <ViewfinderTimelapsePanel
        hideToggle
        open={settingsPanel === 'timelapse'}
        onOpenChange={onPanelOpenChange('timelapse')}
        plan={timelapse}
        onChange={onTimelapseChange}
        onStartPreview={onStartTimelapsePreview}
        previewPlaying={timelapsePreviewPlaying}
        selectedCelestial={selectedCelestial}
        cropFactor={SENSOR_CROP_FACTOR[sensorFormat]}
        range={settingsPanel === 'timelapse' && onSeekTime ? {
          label: rangeLabel(timelapseSite, timelapse.durationMin),
          pick: () => {
            setRangeOrigin({ utc: timelapseSite.utcMs, plan: timelapse, focalMm,
              orientation, roll: frameRollDeg, sensor: sensorFormat })
            window.dispatchEvent(new Event(EXPAND_TIMELINE_EVENT))
          },
        } : undefined}
        site={timelapseSite}
        camera={{ focalMm, sensor: SENSOR_FORMAT_SHORT[sensorFormat], orientation, frameRollDeg }}
      />
    </div>
  )
}
