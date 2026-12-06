import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useT } from './i18n'
import { subscribeImmersiveView } from './immersiveViewBridge'
import type { MapDockLayout } from './immersiveMapDock'
import {
  clampLargeWidthFrac,
  clampMiniWidthPx,
  largeDockLeftCss,
  MAP_DOCK_LARGE_FRAC_MAX,
  MAP_DOCK_LARGE_FRAC_MIN,
  MAP_DOCK_MIN_STAGE_PX,
  MAP_DOCK_MIN_WIDTH_PX,
  type ImmersiveMapSettings,
  type MapDockCorner,
} from './immersiveMapSettings'
import { ExpandIcon, MoveGripIcon } from './psIcons'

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

const MINI_DRAG_THRESHOLD_PX = 6
const MINI_ASPECT = 0.8

function cornerAt(x: number, y: number): MapDockCorner {
  const row = y < window.innerHeight / 2 ? 't' : 'b'
  const col = x < stageWidthPx() / 2 ? 'l' : 'r'
  return `${row}${col}` as MapDockCorner
}

type MiniPatch = Partial<Pick<ImmersiveMapSettings, 'miniCorner' | 'miniWidthPx'>>

/**
 * Floating mini-map chrome. The map container itself is the drag surface
 * (drag snaps to the nearest corner, a plain click expands it); this frame
 * only adds the grip, expand button and resize handle on top of it.
 */
function MiniDockFrame({
  corner,
  widthPx,
  onChange,
  onExpand,
}: {
  corner: MapDockCorner
  widthPx: number
  onChange: (patch: MiniPatch) => void
  onExpand: () => void
}) {
  const t = useT()
  const frameRef = useRef<HTMLDivElement>(null)
  const gripRef = useRef<HTMLButtonElement>(null)
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })

  useEffect(() => {
    const host = document.querySelector<HTMLElement>('.map-host')
    if (!host) return
    let drag: { id: number; x0: number; y0: number; rect: DOMRect; moved: boolean } | null =
      null
    let swallowClickUntil = 0
    const shift = (dx: number, dy: number) => {
      const value = dx || dy ? `translate(${dx}px, ${dy}px)` : ''
      host.style.transform = value
      if (frameRef.current) frameRef.current.style.transform = value
    }
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return
      const dx = event.clientX - drag.x0
      const dy = event.clientY - drag.y0
      if (!drag.moved && Math.hypot(dx, dy) < MINI_DRAG_THRESHOLD_PX) return
      drag.moved = true
      host.classList.add('is-mini-dragging')
      shift(dx, dy)
    }
    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      const done = drag
      drag = null
      host.classList.remove('is-mini-dragging')
      shift(0, 0)
      if (!done.moved) return
      swallowClickUntil = performance.now() + 400
      const cx = done.rect.left + done.rect.width / 2 + (event.clientX - done.x0)
      const cy = done.rect.top + done.rect.height / 2 + (event.clientY - done.y0)
      onChangeRef.current({ miniCorner: cornerAt(cx, cy) })
    }
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || drag) return
      drag = {
        id: event.pointerId,
        x0: event.clientX,
        y0: event.clientY,
        rect: host.getBoundingClientRect(),
        moved: false,
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
    // The map sees no movement under the pointer while the box follows it,
    // so MapLibre would still emit a click (= expand) after a drag.
    const onClickCapture = (event: MouseEvent) => {
      if (performance.now() >= swallowClickUntil) return
      event.stopPropagation()
      event.preventDefault()
    }
    const grip = gripRef.current
    host.addEventListener('pointerdown', onDown, true)
    grip?.addEventListener('pointerdown', onDown)
    host.addEventListener('click', onClickCapture, true)
    return () => {
      host.removeEventListener('pointerdown', onDown, true)
      grip?.removeEventListener('pointerdown', onDown)
      host.removeEventListener('click', onClickCapture, true)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      host.classList.remove('is-mini-dragging')
      shift(0, 0)
    }
  }, [])

  const resizeRef = useRef<{ id: number; x0: number; y0: number; next: number } | null>(null)
  const right = corner.endsWith('r')
  const bottom = corner.startsWith('b')
  const preview = (px: number) =>
    document.documentElement.style.setProperty('--map-mini-w', `${px}px`)
  const onResizeDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    resizeRef.current = { id: event.pointerId, x0: event.clientX, y0: event.clientY, next: widthPx }
  }
  const onResizeMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const r = resizeRef.current
    if (!r || event.pointerId !== r.id) return
    const byX = (right ? -1 : 1) * (event.clientX - r.x0)
    const byY = ((bottom ? -1 : 1) * (event.clientY - r.y0)) / MINI_ASPECT
    r.next = clampMiniWidthPx(widthPx + (Math.abs(byX) >= Math.abs(byY) ? byX : byY))
    preview(r.next)
  }
  const onResizeEnd = () => {
    const r = resizeRef.current
    if (!r) return
    resizeRef.current = null
    onChange({ miniWidthPx: r.next })
  }

  return (
    <div ref={frameRef} className={`map-dock-mini-frame is-corner-${corner}`}>
      <div className="map-dock-mini-frame__tools">
        <button
          ref={gripRef}
          type="button"
          className="map-dock-mini-frame__btn map-dock-mini-frame__grip"
          aria-label={t('immersive.mapDock.moveMini')}
          title={t('immersive.mapDock.moveMini')}
          onKeyDown={(event) => {
            const row = corner[0]
            const col = corner[1]
            const next =
              event.key === 'ArrowUp'
                ? `t${col}`
                : event.key === 'ArrowDown'
                  ? `b${col}`
                  : event.key === 'ArrowLeft'
                    ? `${row}l`
                    : event.key === 'ArrowRight'
                      ? `${row}r`
                      : null
            if (!next) return
            event.preventDefault()
            if (next !== corner) onChange({ miniCorner: next as MapDockCorner })
          }}
        >
          <MoveGripIcon size={14} />
        </button>
        <button
          type="button"
          className="map-dock-mini-frame__btn"
          aria-label={t('immersive.mapDock.expand')}
          title={t('immersive.mapDock.expand')}
          onClick={onExpand}
        >
          <ExpandIcon size={14} />
        </button>
      </div>
      <button
        type="button"
        className="map-dock-mini-frame__resize"
        aria-label={t('immersive.mapDock.resizeMini')}
        title={t('immersive.mapDock.resizeMini')}
        onPointerDown={onResizeDown}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        onLostPointerCapture={onResizeEnd}
        onKeyDown={(event) => {
          const step = event.shiftKey ? 50 : 20
          const delta =
            event.key === 'ArrowUp' || event.key === 'ArrowRight'
              ? step
              : event.key === 'ArrowDown' || event.key === 'ArrowLeft'
                ? -step
                : 0
          if (!delta) return
          event.preventDefault()
          onChange({ miniWidthPx: clampMiniWidthPx(widthPx + delta) })
        }}
      />
    </div>
  )
}

export function ImmersiveMapDockChrome({
  layout,
  largeWidthFrac,
  onLargeWidthCommit,
  miniCorner,
  miniWidthPx,
  onMiniChange,
  onExpand,
  touch,
}: {
  layout: MapDockLayout
  largeWidthFrac: number
  onLargeWidthCommit: (frac: number) => void
  miniCorner: MapDockCorner
  miniWidthPx: number
  onMiniChange: (patch: MiniPatch) => void
  onExpand: () => void
  touch: boolean
}) {
  const t = useT()
  const teleportPending = useTeleportPending()
  return (
    <>
      {layout === 'large' ? (
        <LargeDockSeparator frac={largeWidthFrac} onCommit={onLargeWidthCommit} />
      ) : null}
      {layout === 'mini' ? (
        <MiniDockFrame
          corner={miniCorner}
          widthPx={miniWidthPx}
          onChange={onMiniChange}
          onExpand={onExpand}
        />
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
