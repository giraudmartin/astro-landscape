import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useT } from './i18n'
import { subscribeImmersiveView } from './immersiveViewBridge'
import type { MapDockLayout } from './immersiveMapDock'
import {
  clampLargeWidthFrac,
  largeDockLeftCss,
  MAP_DOCK_LARGE_FRAC_MAX,
  MAP_DOCK_LARGE_FRAC_MIN,
  MAP_DOCK_MIN_STAGE_PX,
  MAP_DOCK_MIN_WIDTH_PX,
} from './immersiveMapSettings'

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

export function ImmersiveMapDockChrome({
  layout,
  largeWidthFrac,
  onLargeWidthCommit,
  touch,
}: {
  layout: MapDockLayout
  largeWidthFrac: number
  onLargeWidthCommit: (frac: number) => void
  touch: boolean
}) {
  const t = useT()
  const teleportPending = useTeleportPending()
  return (
    <>
      {layout === 'large' ? (
        <LargeDockSeparator frac={largeWidthFrac} onCommit={onLargeWidthCommit} />
      ) : null}
      {layout !== 'mini' ? (
        <div className={`map-dock-status map-dock-status--${layout}`} aria-live="polite">
          {teleportPending ? (
            <span className="map-dock-status__pill map-dock-status__pill--busy">
              {t('immersive.mapDock.teleportLoading')}
            </span>
          ) : (
            <span className="map-dock-status__pill">
              {touch ? t('immersive.mapDock.hintTouch') : t('immersive.mapDock.hint')}
            </span>
          )}
        </div>
      ) : null}
    </>
  )
}
