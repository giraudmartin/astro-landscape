import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { WaterControlProps } from './WaterControl'
import { useT } from './i18n'
import {
  ChevronRightIcon,
  SettingsSlidersIcon,
} from './psIcons'
import {
  ViewfinderLandscapeControl,
} from './ViewfinderLandscapeControl'
import {
  ViewfinderSkyControl,
  type LocalHaloControls,
} from './ViewfinderSkyControl'
import { ViewfinderQualityControl } from './ViewfinderQualityControl'
import { ViewfinderMilkyWayNebControl } from './ViewfinderMilkyWayNebControl'
import {
  clearFloatPos,
  SCENE_SETTINGS_FLOAT_DEFAULT_POS,
  SCENE_SETTINGS_FLOAT_STORAGE_KEY,
  ViewfinderFloatPanel,
} from './ViewfinderFloatPanel'
import type { MilkyWayNebLook } from './milkyWayNebLook'
import type { TerrainQuality } from './terrainQuality'
import {
  CLOSE_CELESTIAL_SEARCH_EVENT,
  OPEN_SCENE_PANEL_EVENT,
  type ImmersiveScenePanelFocus,
  type ImmersiveScenePanelId,
} from './onboarding/immersiveTourUi'
import { requestCoachTip } from './onboarding/coach/coachEvents'

type ScenePanelId =
  | 'landscape'
  | 'sky'
  | 'aurora'
  | 'quality'
  /** Temporary A/B grade for enhanced milky-way tiles. */
  | 'milkyWayNeb'

type ViewfinderSceneSettingsControlProps = {
  showShutter: boolean
  onShowShutterChange: (value: boolean) => void
  /** Sky-flat / sans DEM — Qualité, Paysage, and local-halo controls are hidden. */
  flatTerrain?: boolean
  quality: {
    value: TerrainQuality
    notice?: string
    onChange: (quality: TerrainQuality) => void
  }
  water: WaterControlProps
  aurora: import('react').ReactNode
  landscape: {
    brightness: number
    contrast: number
    temperature: number
    tint: number
    onBrightnessChange: (value: number) => void
    onContrastChange: (value: number) => void
    onTemperatureChange: (value: number) => void
    onTintChange: (value: number) => void
  }
  sky: {
    atmosphereAmount: number
    moonlightEnabled: boolean
    onMoonlightChange: (enabled: boolean) => void
    showTrajectories: boolean
    onShowTrajectoriesChange: (enabled: boolean) => void
    airglowAuto: boolean
    onAirglowAutoChange: (auto: boolean) => void
    airglowAmount: number
    airglowHue: number
    airglowWaves: number
    zodiacalAmount: number
    lightPollutionAmount: number
    localHalo: LocalHaloControls
    starMagLimit: number
    onStarMagLimitChange: (value: number) => void
    starZoomSpan: number
    starBrightness: number
    starGlow: number
    onAtmosphereAmountChange: (value: number) => void
    onAirglowAmountChange: (value: number) => void
    onAirglowHueChange: (value: number) => void
    onAirglowWavesChange: (value: number) => void
    onZodiacalAmountChange: (value: number) => void
    onLightPollutionAmountChange: (value: number) => void
    onLocalHaloChange: (patch: Partial<LocalHaloControls>) => void
    onStarZoomSpanChange: (value: number) => void
    onStarBrightnessChange: (value: number) => void
    onStarGlowChange: (value: number) => void
  }
  /** Temporary enhanced-VL grade card (omit to hide the menu entry). */
  milkyWayNeb?: {
    look: MilkyWayNebLook
    onChange: (patch: Partial<MilkyWayNebLook>) => void
    onReset: () => void
  }
  /** Icon-only trigger (no chevron) for the compact phone top bar. */
  iconOnly?: boolean
}

const PANEL_IDS: ReadonlyArray<ScenePanelId> = [
  'quality',
  'landscape',
  'sky',
  'aurora',
  'milkyWayNeb',
]

const TOUR_ANCHOR: Partial<Record<ScenePanelId, string>> = {
  quality: 'vf-float-quality',
  sky: 'vf-float-sky',
}

/**
 * Single Réglages trigger → one floating panel (menu or category), like proto 01.
 */
export function ViewfinderSceneSettingsControl({
  showShutter,
  onShowShutterChange,
  flatTerrain = false,
  quality,
  landscape,
  water,
  aurora,
  sky,
  milkyWayNeb,
  iconOnly: _iconOnly = false,
}: ViewfinderSceneSettingsControlProps) {
  const t = useT()
  const [menuOpen, setMenuOpen] = useState(false)
  const [panel, setPanel] = useState<ScenePanelId | null>(null)
  const [skyFocus, setSkyFocus] = useState<ImmersiveScenePanelFocus | null>(null)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuListRef = useRef<HTMLDivElement | null>(null)
  const menuId = useId()
  const visiblePanelIds = (
    flatTerrain
      ? PANEL_IDS.filter((id) => id !== 'landscape' && id !== 'quality')
      : PANEL_IDS
  ).filter((id) => id !== 'milkyWayNeb' || milkyWayNeb != null)
  const chromeOpen = menuOpen || panel != null
  const showingMenu = chromeOpen && panel == null

  const closeAll = useCallback(() => {
    clearFloatPos(SCENE_SETTINGS_FLOAT_STORAGE_KEY)
    setPanel(null)
    setSkyFocus(null)
    setMenuOpen(false)
  }, [])

  const backToMenu = useCallback(() => {
    setPanel(null)
    setMenuOpen(true)
  }, [])

  useEffect(() => {
    if (
      flatTerrain &&
      (panel === 'landscape' || panel === 'quality')
    ) {
      setPanel(null)
    }
  }, [flatTerrain, panel])

  useEffect(() => {
    if (!milkyWayNeb && panel === 'milkyWayNeb') setPanel(null)
  }, [milkyWayNeb, panel])

  useEffect(() => {
    const onOpen = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          panel: ImmersiveScenePanelId | null
          focus?: ImmersiveScenePanelFocus
        }>
      ).detail
      const next = detail?.panel
      if (next === undefined) return
      if (next == null || next === 'weather') {
        // null = dismiss all; weather is a dedicated toolbar card now.
        clearFloatPos(SCENE_SETTINGS_FLOAT_STORAGE_KEY)
        setPanel(null)
        setSkyFocus(null)
        setMenuOpen(false)
        return
      }
      if (flatTerrain && next === 'quality') {
        setPanel(null)
        setMenuOpen(false)
        return
      }
      setMenuOpen(false)
      setSkyFocus(next === 'sky' ? (detail?.focus ?? null) : null)
      setPanel(next)
    }
    window.addEventListener(OPEN_SCENE_PANEL_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_SCENE_PANEL_EVENT, onOpen)
  }, [flatTerrain])

  useEffect(() => {
    if (!chromeOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (rootRef.current?.contains(target)) return
      if (target.closest('[data-scene-settings-panel]')) return
      // Keep the simulated activity curve visible while changing the playhead.
      if (panel === 'aurora' && target.closest(
        '.moon-timeline-dock, .moon-timeline-dock__collapsed, .moon-calendar-popover',
      )) return
      if (target.closest('.app-toast')) return
      // "Compris" on the coach card explaining this panel must not close it.
      if (target.closest('.coach-card')) return
      closeAll()
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
    }
  }, [chromeOpen, closeAll, panel])

  useEffect(() => {
    if (panel === 'quality' || panel === 'sky') requestCoachTip(panel)
  }, [panel])

  useEffect(() => {
    if (!showingMenu) return
    const first = menuListRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]',
    )
    first?.focus()
  }, [showingMenu])

  const openPanel = (id: ScenePanelId) => {
    setSkyFocus(null)
    setPanel(id)
    setMenuOpen(true)
  }

  const toggleChrome = () => {
    if (chromeOpen) {
      closeAll()
      triggerRef.current?.focus()
      return
    }
    // Close celestial search + weather card so popovers never stack.
    window.dispatchEvent(new Event(CLOSE_CELESTIAL_SEARCH_EVENT))
    window.dispatchEvent(
      new CustomEvent(OPEN_SCENE_PANEL_EVENT, { detail: { panel: null } }),
    )
    setMenuOpen(true)
    setPanel(null)
  }

  const panelTitle =
    panel == null
      ? t('viewfinder.scene.title')
      : t(`viewfinder.scene.${panel}`)

  return (
    <div
      ref={rootRef}
      className={chromeOpen ? 'vf-proj-control is-open' : 'vf-proj-control'}
    >
      <button
        ref={triggerRef}
        type="button"
        data-tour-anchor="vf-scene"
        className={
          chromeOpen
            ? 'vf-proj-control__trigger is-active'
            : 'vf-proj-control__trigger'
        }
        aria-expanded={chromeOpen}
        aria-controls={menuId}
        aria-haspopup="dialog"
        aria-label={t('viewfinder.scene.title')}
        title={t('viewfinder.scene.title')}
        onClick={toggleChrome}
      >
        <SettingsSlidersIcon size={16} />
      </button>

      <ViewfinderFloatPanel
        open={chromeOpen}
        onClose={() => {
          closeAll()
          triggerRef.current?.focus()
        }}
        onBack={panel != null ? backToMenu : undefined}
        title={panelTitle}
        storageKey={SCENE_SETTINGS_FLOAT_STORAGE_KEY}
        defaultPos={SCENE_SETTINGS_FLOAT_DEFAULT_POS}
        triggerRef={rootRef}
        tourAnchor={panel ? TOUR_ANCHOR[panel] : undefined}
        panelDataAttrs={{ 'data-scene-settings-panel': '' }}
      >
        {showingMenu ? (
          <div
            id={menuId}
            ref={menuListRef}
            className="vf-proj-control__menu-list vf-proj-control__menu-list--embedded"
            role="menu"
            aria-label={t('viewfinder.scene.title')}
          >
            {visiblePanelIds.map((id) => {
              const label = t(`viewfinder.scene.${id}`)
              const hint = t(`viewfinder.scene.${id}Hint`)
              return (
                <button
                  key={id}
                  type="button"
                  role="menuitem"
                  className="vf-proj-control__option"
                  title={hint}
                  onClick={() => openPanel(id)}
                >
                  <span className="vf-proj-control__option-copy">
                    <b>{label}</b>
                    <small>{hint}</small>
                  </span>
                  <ChevronRightIcon
                    className="vf-proj-control__option-chevron"
                    size={16}
                  />
                </button>
              )
            })}
            <button type="button" className="vf-proj-control__option" role="menuitemcheckbox"
              aria-checked={showShutter} onClick={() => onShowShutterChange(!showShutter)}>
              <span className="vf-proj-control__option-copy">
                <b>{t('viewfinder.tlapse.showShutter')}</b>
              </span>
              <span className="shutter-switch" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {!flatTerrain ? (
          <ViewfinderQualityControl
            quality={quality.value}
            notice={quality.notice}
            onQualityChange={quality.onChange}
            open={panel === 'quality'}
            embed
          />
        ) : null}
        {!flatTerrain ? (
          <ViewfinderLandscapeControl
            {...landscape}
            water={water}
            open={panel === 'landscape'}
            embed
          />
        ) : null}
        <ViewfinderSkyControl
          {...sky}
          flatTerrain={flatTerrain}
          open={panel === 'sky'}
          highlightPollution={panel === 'sky' && skyFocus === 'pollution'}
          embed
        />
        {panel === 'aurora' && (
          <section className="vf-sky-panel__section-body">{aurora}</section>
        )}
        {milkyWayNeb ? (
          <ViewfinderMilkyWayNebControl
            look={milkyWayNeb.look}
            onChange={milkyWayNeb.onChange}
            onReset={milkyWayNeb.onReset}
            open={panel === 'milkyWayNeb'}
            embed
          />
        ) : null}
      </ViewfinderFloatPanel>
    </div>
  )
}
