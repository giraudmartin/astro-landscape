import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useT } from './i18n'
import {
  dismissToast,
  getServerToasts,
  getToasts,
  removeToast,
  subscribeToasts,
  toastHooks,
  type ToastItem,
  type ToastTone,
} from './toastStore'

const LEAVE_MS = 190

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function InfoIcon() {
  return (
    <svg className="app-toast__symbol" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 16v-4" />
      <path d="M12 8h.01" />
    </svg>
  )
}

function WarningIcon() {
  return (
    <svg className="app-toast__symbol" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  )
}

function ErrorIcon() {
  return (
    <svg className="app-toast__symbol" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <path d="m15 9-6 6" />
      <path d="m9 9 6 6" />
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  )
}

function ToastIcon({ tone }: { tone: ToastTone }) {
  if (tone === 'warning') return <WarningIcon />
  if (tone === 'error') return <ErrorIcon />
  return <InfoIcon />
}

function ToastCard({ item }: { item: ToastItem }) {
  const t = useT()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setOpen(true))
    return () => window.cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    if (item.durationMs == null || item.phase === 'out') return
    const timer = window.setTimeout(() => dismissToast(item.id), item.durationMs)
    return () => window.clearTimeout(timer)
  }, [item.durationMs, item.id, item.phase, item.rev])

  useEffect(() => {
    if (item.phase !== 'out') return
    const wait = reducedMotion() ? 1 : LEAVE_MS
    const timer = window.setTimeout(() => removeToast(item.key), wait)
    return () => window.clearTimeout(timer)
  }, [item.key, item.phase])

  const leaving = item.phase === 'out'
  return (
    <div
      data-toast-id={item.id}
      className={
        leaving
          ? 'app-toast-slot is-out'
          : open
            ? 'app-toast-slot is-open'
            : 'app-toast-slot'
      }
    >
      <div className="app-toast-slot__clip">
        <div
          className={
            leaving
              ? `app-toast app-toast--${item.tone} is-out`
              : `app-toast app-toast--${item.tone}`
          }
          role={item.tone === 'error' ? 'alert' : 'status'}
          aria-live={item.tone === 'error' ? 'assertive' : 'polite'}
        >
          <ToastIcon tone={item.tone} />
          <span className="app-toast__message">{item.message}</span>
          {item.actionLabel ? (
            <button
              type="button"
              className="app-toast__action"
              onClick={() => toastHooks(item.id)?.action?.()}
            >
              {item.actionLabel}
            </button>
          ) : null}
          {item.actionLabel ? <span className="app-toast__separator" aria-hidden="true" /> : null}
          <button
            type="button"
            className="app-toast__close"
            aria-label={t(`toast.dismiss.${item.tone}`)}
            onClick={() => dismissToast(item.id, 'user')}
          >
            <CloseIcon />
          </button>
        </div>
      </div>
    </div>
  )
}

/** Sit the stack on the viewport, centered in the 3D pane and under its compass.
 *  A toast inside `.immersive` is painted under the WebGL canvas. */
function placeToastAnchor() {
  const root = document.documentElement
  const pane = document.querySelector<HTMLElement>('.immersive')
  const host = pane?.closest<HTMLElement>('.immersive-host')
  const parked =
    !pane ||
    host?.hasAttribute('hidden') ||
    getComputedStyle(host ?? pane).visibility === 'hidden'
  if (parked) {
    root.style.removeProperty('--toast-anchor-x')
    root.style.removeProperty('--toast-top')
    root.style.removeProperty('--toast-max')
    return
  }
  const paneBox = pane.getBoundingClientRect()
  if (paneBox.width < 8 || paneBox.height < 8) return
  root.style.setProperty('--toast-anchor-x', `${paneBox.left + paneBox.width / 2}px`)
  root.style.setProperty('--toast-max', `${Math.max(160, paneBox.width - 28)}px`)
  const compass = pane.querySelector<HTMLElement>('.moon-preview-bearing-tape')
  const compassBottom = compass?.getBoundingClientRect().bottom ?? 0
  const top = compassBottom > 8 ? compassBottom + 20 : paneBox.top + 96
  root.style.setProperty('--toast-top', `${Math.round(top)}px`)
}

function useToastAnchor(count: number) {
  useLayoutEffect(() => {
    if (count === 0) return
    placeToastAnchor()
    const pane = document.querySelector('.immersive')
    const ro = new ResizeObserver(() => placeToastAnchor())
    if (pane) {
      ro.observe(pane)
      const compass = pane.querySelector('.moon-preview-bearing-tape')
      if (compass) ro.observe(compass)
    }
    const mo = pane ? new MutationObserver(() => placeToastAnchor()) : null
    if (pane && mo) {
      mo.observe(pane, { attributes: true, attributeFilter: ['class'] })
      const host = pane.closest('.immersive-host')
      if (host) mo.observe(host, { attributes: true, attributeFilter: ['hidden', 'class', 'style'] })
    }
    window.addEventListener('resize', placeToastAnchor)
    let frames = 0
    let raf = 0
    const tick = () => {
      placeToastAnchor()
      frames += 1
      if (frames < 40) raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => {
      ro.disconnect()
      mo?.disconnect()
      window.removeEventListener('resize', placeToastAnchor)
      window.cancelAnimationFrame(raf)
    }
  }, [count, placeToastAnchor])
}

/** True while a scene/weather panel is open. Those panels live inside the 3D view. */
function useToastBelowPanel(active: boolean) {
  const [below, setBelow] = useState(false)
  useLayoutEffect(() => {
    if (!active) return
    const sync = () => {
      setBelow(document.querySelector('.vf-sky-panel') != null)
    }
    sync()
    const pane = document.querySelector('.immersive')
    const mo = pane ? new MutationObserver(sync) : null
    if (pane && mo) mo.observe(pane, { childList: true })
    const onOpen = () => {
      sync()
      window.requestAnimationFrame(sync)
    }
    window.addEventListener('astro-planner:open-scene-panel', onOpen)
    return () => {
      mo?.disconnect()
      window.removeEventListener('astro-planner:open-scene-panel', onOpen)
    }
  }, [active])
  return below
}

/** On the page, above the 3D canvas. Under a scene panel while that panel is open. */
export function ToastHost() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, getServerToasts)
  useToastAnchor(items.length)
  const belowPanel = useToastBelowPanel(items.length > 0)
  if (typeof document === 'undefined' || items.length === 0) return null
  const portal = belowPanel
    ? (document.querySelector('.immersive') ?? document.body)
    : document.body
  return createPortal(
    <div className={belowPanel ? 'app-toast-region is-below-panel' : 'app-toast-region'}>
      {items.map((item) => (
        <ToastCard key={item.key} item={item} />
      ))}
    </div>,
    portal,
  )
}
