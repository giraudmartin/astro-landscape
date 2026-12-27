import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import {
  basemapModeLabel,
  nextBasemapMode,
  type BasemapMode,
} from './basemapMode'
import { useT } from './i18n'
import {
  getImmersiveView,
  subscribeImmersiveView,
  type SiteLightPollution,
} from './immersiveViewBridge'
import type { DockSkyOverlay, MapDockLayout } from './immersiveMapDock'
import { requestMapDockRecenter, subscribeTripodTap } from './immersiveMapDock'
import {
  clampLargeWidthFrac,
  largeDockLeftCss,
  MAP_DOCK_LARGE_FRAC_MAX,
  MAP_DOCK_LARGE_FRAC_MIN,
  MAP_DOCK_MIN_STAGE_PX,
  MAP_DOCK_MIN_WIDTH_PX,
} from './immersiveMapSettings'
import { bortleColorCss, bortleLabel, clampBortle } from './lightPollution/bortleFromRadiance'
import { MapDockSkyLegend } from './MapDockSkyLegend'
import { SkyBrightnessPanel } from './SkyBrightnessPanel'
import {
  AlignmentIcon, CompactCloseIcon,
  InfoIcon,
  MapRecenterIcon,
  ShrinkIcon,
} from './psIcons'

function stageWidthPx(): number {
  const rail = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--map-rail-width'),
  )
  return Math.max(1, window.innerWidth - (Number.isFinite(rail) ? rail : 0))
}

/** Vertical splitter between the docked map and the 3D stage. */
function LargeDockSeparator({
  frac,
  onCommit,
}: {
  frac: number
  onCommit: (frac: number) => void
}) {
  const t = useT()
  const dragRef = useRef<{ startX: number; startFrac: number; stageW: number; next: number } | null>(
    null,
  )

  const preview = (next: number) => {
    document.documentElement.style.setProperty('--map-dock-left', largeDockLeftCss(next))
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      startX: event.clientX,
      startFrac: frac,
      stageW: stageWidthPx(),
      next: frac,
    }
    document.documentElement.classList.add('is-rail-resizing')
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const raw = drag.startFrac + (event.clientX - drag.startX) / drag.stageW
    const fitted = Math.min(
      Math.max(raw, MAP_DOCK_MIN_WIDTH_PX / drag.stageW),
      1 - MAP_DOCK_MIN_STAGE_PX / drag.stageW,
    )
    drag.next = clampLargeWidthFrac(fitted)
    preview(drag.next)
  }
  const endDrag = () => {
    const drag = dragRef.current
    if (!drag) return
    dragRef.current = null
    document.documentElement.classList.remove('is-rail-resizing')
    onCommit(drag.next)
  }

  return (
    <div
      className="map-dock-separator"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('immersive.mapDock.resizeLarge')}
      aria-valuemin={Math.round(MAP_DOCK_LARGE_FRAC_MIN * 100)}
      aria-valuemax={Math.round(MAP_DOCK_LARGE_FRAC_MAX * 100)}
      aria-valuenow={Math.round(frac * 100)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 0.05 : 0.02
        if (event.key === 'ArrowLeft') {
          event.preventDefault()
          onCommit(clampLargeWidthFrac(frac - step))
        } else if (event.key === 'ArrowRight') {
          event.preventDefault()
          onCommit(clampLargeWidthFrac(frac + step))
        }
      }}
    >
      <span className="map-dock-separator__grip" aria-hidden="true" />
    </div>
  )
}

function isTeleportPending() {
  return !!getImmersiveView()?.teleportPending
}

function useSiteLight(): SiteLightPollution | null {
  const [light, setLight] = useState<SiteLightPollution | null>(null)
  useEffect(
    () =>
      subscribeImmersiveView((view) => {
        const next = view?.siteLight ?? null
        setLight((prev) => (prev === next ? prev : next))
      }),
    [],
  )
  return light
}

/** Square Bortle badge; opens the same sky brightness window as the globe card. */
function SiteBortleBadge({ light, onOpen }: { light: SiteLightPollution; onOpen: () => void }) {
  const t = useT()
  const n = clampBortle(light.sample.bortle)
  const label = bortleLabel(n)
  return (
    <button
      type="button"
      className="map-dock-info__bortle"
      style={{ '--bortle-tone': bortleColorCss(n) } as CSSProperties}
      aria-label={t('immersive.mapDock.bortleAria', { n, label })}
      title={t('immersive.mapDock.bortleTitle', { n, label })}
      onClick={(event) => {
        event.stopPropagation()
        onOpen()
      }}
    >
      <span className="map-dock-info__bortle-value" aria-hidden="true">
        {n}
      </span>
    </button>
  )
}

/** Globe pin-menu icons: pin + plus (save) and pin + pencil (saved). */
export function SpotSaveIcon({ saved, size = 16 }: { saved: boolean; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {saved ? (
        <>
          <path d="M17.97 9.304A8 8 0 0 0 2 10c0 4.69 4.887 9.562 7.022 11.468" />
          <path d="M21.378 16.626a1 1 0 0 0-3.004-3.004l-4.01 4.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z" />
          <circle cx="10" cy="10" r="3" />
        </>
      ) : (
        <>
          <path d="M19.914 11.105A7.298 7.298 0 0 0 20 10a8 8 0 0 0-16 0c0 4.993 5.539 10.193 7.399 11.799a1 1 0 0 0 1.202 0 32 32 0 0 0 .824-.738" />
          <circle cx="12" cy="10" r="3" />
          <path d="M16 18h6M19 15v6" />
        </>
      )}
    </svg>
  )
}

export function spotSaveLabel(t: ReturnType<typeof useT>, savedSpotName: string | null): string {
  return savedSpotName != null
    ? t('immersive.mapDock.savedSpotEdit', { name: savedSpotName })
    : t('map.spotAction.save')
}

const TRIPOD_MENU_GAP_PX = 8
const TRIPOD_MENU_EST_H_PX = 56

/** Popover under the tripod pin on the large / half map (tap without drag). */
function TripodMenu({
  anchor,
  savedSpotName,
  onSaveSpot,
  onClose,
}: {
  anchor: DOMRect
  savedSpotName: string | null
  onSaveSpot: () => void
  onClose: () => void
}) {
  const t = useT()
  const rootRef = useRef<HTMLDivElement>(null)
  const itemRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    itemRef.current?.focus({ preventScroll: true })
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      // Before the dock's own Escape (shrink / close).
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('wheel', onClose, { capture: true, passive: true })
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('wheel', onClose, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const below = anchor.bottom + TRIPOD_MENU_GAP_PX + TRIPOD_MENU_EST_H_PX <= window.innerHeight
  const style: CSSProperties = {
    left: anchor.left + anchor.width / 2,
    top: below ? anchor.bottom + TRIPOD_MENU_GAP_PX : anchor.top - TRIPOD_MENU_GAP_PX,
    transform: below ? 'translateX(-50%)' : 'translate(-50%, -100%)',
  }
  const label = spotSaveLabel(t, savedSpotName)

  return (
    <div
      ref={rootRef}
      className="map-dock-tripod-menu"
      role="menu"
      aria-label={t('immersive.mapDock.tripodMenu')}
      style={style}
    >
      <button
        ref={itemRef}
        type="button"
        role="menuitem"
        className="map-dock-tripod-menu__item"
        onClick={() => {
          onClose()
          onSaveSpot()
        }}
      >
        <SpotSaveIcon saved={savedSpotName != null} />
        <span>{label}</span>
      </button>
    </div>
  )
}

/**
 * Chrome for the docked map. The mini only carries the Bortle badge and the
 * save-spot square (click on the map expands; keyboard on the map host expands
 * it). Large / half get recenter, basemap cycle, save spot, reduce, close, and
 * the tripod pin menu.
 */
export function ImmersiveMapDockChrome({
  alignmentMode, onAlignmentChange,
  layout,
  largeWidthFrac,
  onLargeWidthCommit,
  onShrink,
  onClose,
  sky,
  basemapMode,
  basemapApplying,
  onBasemapModeChange,
  savedSpotName,
  onSaveSpot,
}: {
  alignmentMode: import('./AlignmentFinder').AlignmentMode
  onAlignmentChange: (mode: import('./AlignmentFinder').AlignmentMode) => void
  layout: MapDockLayout
  largeWidthFrac: number
  onLargeWidthCommit: (frac: number) => void
  /** Omitted on phone: there is no mini to shrink to. */
  onShrink?: () => void
  onClose: () => void
  sky: DockSkyOverlay | null
  basemapMode: BasemapMode
  /** True while MapLibre is still applying the last basemap switch. */
  basemapApplying: boolean
  onBasemapModeChange: (next: BasemapMode) => void
  /** Name of the saved spot under the tripod; null when the tripod is not saved. */
  savedSpotName: string | null
  /** Save the tripod as a spot, or edit the saved one. */
  onSaveSpot: () => void
}) {
  const t = useT()
  const teleportPending = useSyncExternalStore(subscribeImmersiveView, isTeleportPending)
  const siteLight = useSiteLight()
  const [legendOpen, setLegendOpen] = useState(false)
  /** Ground elevation under the tripod when the sky window opened; null = closed. */
  const [skyElevM, setSkyElevM] = useState<number | null>(null)

  const [tripodMenu, setTripodMenu] = useState<DOMRect | null>(null)
  const closeTripodMenu = useCallback(() => setTripodMenu(null), [])

  useEffect(() => {
    setLegendOpen(false)
    setTripodMenu(null)
  }, [layout])

  useEffect(() => subscribeTripodTap((anchor) => setTripodMenu(anchor)), [])

  const skyPanel = siteLight ? (
    <SkyBrightnessPanel
      open={skyElevM != null}
      onClose={() => setSkyElevM(null)}
      lat={siteLight.lat}
      lon={siteLight.lon}
      elevM={skyElevM ?? siteLight.elevM}
      sample={siteLight.sample}
    />
  ) : null
  const bortleBadge = siteLight ? (
    <SiteBortleBadge
      light={siteLight}
      onOpen={() => {
        const ground = getImmersiveView()?.groundElevM
        setSkyElevM(ground != null && Number.isFinite(ground) ? ground : siteLight.elevM)
      }}
    />
  ) : null

  const saveLabel = spotSaveLabel(t, savedSpotName)

  if (layout === 'mini') {
    return (
      <>
        <div className="map-dock-info map-dock-info--mini">
          {bortleBadge}
          <button
            type="button"
            className={
              savedSpotName != null
                ? 'map-dock-info__btn map-dock-info__save is-saved'
                : 'map-dock-info__btn map-dock-info__save'
            }
            disabled={teleportPending}
            aria-label={saveLabel}
            title={saveLabel}
            onClick={(event) => {
              event.stopPropagation()
              onSaveSpot()
            }}
          >
            <SpotSaveIcon saved={savedSpotName != null} size={15} />
          </button>
        </div>
        {skyPanel}
      </>
    )
  }

  const planActive = basemapMode !== 'satellite'
  const basemapLabel = basemapModeLabel(basemapMode)

  return (
    <>
      {layout === 'large' ? (
        <LargeDockSeparator frac={largeWidthFrac} onCommit={onLargeWidthCommit} />
      ) : null}
      {teleportPending ? (
        <div className={`map-dock-status map-dock-status--${layout}`} role="status">
          <span className="map-dock-status__pill map-dock-status__pill--busy">
            {t('immersive.mapDock.teleportLoading')}
          </span>
        </div>
      ) : null}
      <div className={`map-dock-toolbar map-dock-toolbar--${layout}`}>
        <button
          type="button"
          className="map-dock-toolbar__btn"
          aria-label={t('immersive.mapDock.recenter')}
          title={t('immersive.mapDock.recenter')}
          onClick={() => requestMapDockRecenter()}
        >
          <MapRecenterIcon size={16} />
        </button>
        <button
          type="button"
          className={
            planActive
              ? 'map-dock-toolbar__btn map-dock-toolbar__btn--active'
              : 'map-dock-toolbar__btn'
          }
          data-basemap-mode={basemapMode}
          data-applying={basemapApplying ? 'true' : undefined}
          aria-pressed={planActive}
          aria-busy={basemapApplying}
          disabled={basemapApplying}
          aria-label={
            basemapApplying
              ? t('map.basemap.switching', { label: basemapLabel })
              : t('map.basemap.clickToChange', { label: basemapLabel })
          }
          title={
            basemapApplying
              ? t('map.basemap.loading', { label: basemapLabel })
              : t('map.basemap.cycleTitle', { label: basemapLabel })
          }
          onClick={() => onBasemapModeChange(nextBasemapMode(basemapMode))}
        >
          <svg
            viewBox="0 0 24 24"
            width={16}
            height={16}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m12 3 8 4.5-8 4.5L4 7.5 12 3Z" />
            <path d="m4 12 8 4.5 8-4.5" />
            <path d="m4 16.5 8 4.5 8-4.5" />
          </svg>
        </button>
        <button
          type="button"
          className={`map-dock-toolbar__btn spot-toggle${alignmentMode ? ' map-dock-toolbar__btn--active' : ''}`}
          aria-label={t('alignment.title')}
          title={t('alignment.title')}
          aria-pressed={!!alignmentMode}
          onClick={() => onAlignmentChange(alignmentMode === 'spot' ? 'collapsed' : 'spot')}
        >
          <AlignmentIcon />
        </button>
        <button
          type="button"
          className={
            savedSpotName != null
              ? 'map-dock-toolbar__btn map-dock-toolbar__btn--active'
              : 'map-dock-toolbar__btn'
          }
          disabled={teleportPending}
          aria-label={saveLabel}
          title={saveLabel}
          onClick={onSaveSpot}
        >
          <SpotSaveIcon saved={savedSpotName != null} />
        </button>
        {onShrink ? (
          <button
            type="button"
            className="map-dock-toolbar__btn"
            aria-label={t('immersive.mapDock.shrink')}
            title={t('immersive.mapDock.shrink')}
            onClick={onShrink}
          >
            <ShrinkIcon size={16} />
          </button>
        ) : null}
        <button
          type="button"
          className="map-dock-toolbar__btn"
          aria-label={t('immersive.mapDock.toHidden')}
          title={t('immersive.mapDock.toHidden')}
          onClick={onClose}
        >
          <CompactCloseIcon size={16} />
        </button>
      </div>
      {!legendOpen ? (
        <div className={`map-dock-info map-dock-info--${layout}`}>
          {bortleBadge}
          <button
            type="button"
            className="map-dock-info__btn"
            aria-label={t('immersive.mapDock.legendOpen')}
            title={t('immersive.mapDock.legendOpen')}
            onClick={() => setLegendOpen(true)}
          >
            <InfoIcon size={16} />
          </button>
        </div>
      ) : null}
      <MapDockSkyLegend
        sky={sky}
        open={legendOpen}
        onClose={() => setLegendOpen(false)}
      />
      {tripodMenu ? (
        <TripodMenu
          anchor={tripodMenu}
          savedSpotName={savedSpotName}
          onSaveSpot={onSaveSpot}
          onClose={closeTripodMenu}
        />
      ) : null}
      {skyPanel}
    </>
  )
}
