import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useT } from './i18n'
import { subscribeImmersiveView } from './immersiveViewBridge'
import type { DockSkyOverlay, MapDockLayout } from './immersiveMapDock'
import { requestMapDockRecenter } from './immersiveMapDock'
import {
  clampLargeWidthFrac,
  largeDockLeftCss,
  MAP_DOCK_LARGE_FRAC_MAX,
  MAP_DOCK_LARGE_FRAC_MIN,
  MAP_DOCK_MIN_STAGE_PX,
  MAP_DOCK_MIN_WIDTH_PX,
} from './immersiveMapSettings'
import { MapDockSkyLegend } from './MapDockSkyLegend'
import {
  CompactCloseIcon,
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

/** Bridge flag → React only when it flips (not at 10 Hz). */
function useTeleportPending(): boolean {
  const [pending, setPending] = useState(false)
  useEffect(
    () =>
      subscribeImmersiveView((view) => {
        const next = view?.teleportPending === true
        setPending((prev) => (prev === next ? prev : next))
      }),
    [],
  )
  return pending
}

/**
 * Chrome for the docked map. The mini is bare (click expands; keyboard on the map
 * host expands it). Large / half get the hint pill plus reduce and close.
 */
export function ImmersiveMapDockChrome({
  layout,
  largeWidthFrac,
  onLargeWidthCommit,
  onShrink,
  onClose,
  sky,
}: {
  layout: MapDockLayout
  largeWidthFrac: number
  onLargeWidthCommit: (frac: number) => void
  /** Omitted on phone: there is no mini to shrink to. */
  onShrink?: () => void
  onClose: () => void
  sky: DockSkyOverlay | null
}) {
  const t = useT()
  const teleportPending = useTeleportPending()
  const [legendOpen, setLegendOpen] = useState(false)

  useEffect(() => {
    setLegendOpen(false)
  }, [layout])

  if (layout === 'mini') return null
  return (
    <>
      {layout === 'large' ? (
        <LargeDockSeparator frac={largeWidthFrac} onCommit={onLargeWidthCommit} />
      ) : null}
      {teleportPending ? (
        <div className={`map-dock-status map-dock-status--${layout}`} aria-live="polite">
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
        <button
          type="button"
          className={`map-dock-info map-dock-info--${layout}`}
          aria-label={t('immersive.mapDock.legendOpen')}
          title={t('immersive.mapDock.legendOpen')}
          onClick={() => setLegendOpen(true)}
        >
          <InfoIcon size={16} />
        </button>
      ) : null}
      <MapDockSkyLegend
        sky={sky}
        open={legendOpen}
        onClose={() => setLegendOpen(false)}
      />
    </>
  )
}
