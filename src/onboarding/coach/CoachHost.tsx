import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { track } from '../../analytics/umami'
import { useT } from '../../i18n'
import {
  OPERATE_LAPTOP_MQ,
  OPERATE_PHONE_MQ,
  useMatchMedia,
} from '../../useMatchMedia'
import {
  COACH_TIP_REQUEST_EVENT,
  COACH_TIPS_RESET_EVENT,
  type CoachTipRequestDetail,
} from './coachEvents'
import {
  phoneBandLayout,
  popoverLayout,
  type CoachLayout,
  type CoachRect,
} from './coachLayout'
import { hasSeenCoachTip, markCoachTipSeen } from './coachStorage'
import {
  COACH_MARKER_ACTIONS,
  COACH_TIPS,
  isCoachTipId,
  isPanelTip,
  type CoachMarkerAction,
  type CoachScope,
  type CoachTipDef,
  type CoachTipId,
} from './coachTips'
import './coach.css'

/** Anchor gone (panned away, panel closed) this long → drop the tip. */
const ANCHOR_LOST_DISMISS_MS = 2000
/** Phone: keep the band below the top drawer handle / status bar. */
const PHONE_SAFE_TOP_PX = 44

function visibleRect(el: Element | null): CoachRect | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  if (!(r.width > 0 && r.height > 0)) return null
  if (
    r.bottom <= 0 ||
    r.right <= 0 ||
    r.top >= window.innerHeight ||
    r.left >= window.innerWidth
  ) {
    return null
  }
  return { top: r.top, left: r.left, width: r.width, height: r.height }
}

function queryTourAttr(attr: string, value: string): Element | null {
  return document.querySelector(`[${attr}="${value}"]`)
}

/** Open panel wins over its toggle; phone uses the bottom sheet inside it. */
function resolveAnchorRect(def: CoachTipDef, isPhone: boolean): CoachRect | null {
  if (def.panel) {
    const panel = queryTourAttr('data-tour-panel', def.panel)
    if (panel) {
      const target = isPhone
        ? (panel.querySelector('.mobile-rail-handle')?.parentElement ?? panel)
        : panel
      const rect = visibleRect(target)
      if (rect) return rect
    }
  }
  const anchors = typeof def.anchor === 'string' ? [def.anchor] : def.anchor
  for (const name of anchors) {
    const rect = visibleRect(queryTourAttr('data-tour-anchor', name))
    if (rect) return rect
  }
  return null
}

/** Anchor this tall is a sheet / float panel the band must sit above. */
const PHONE_SHEET_ANCHOR_PX = 120

/** Phone band sits above the open sheet, else above the timeline dock. */
function phoneObstacleTop(def: CoachTipDef, anchor: CoachRect): number {
  if (def.id === 'movement') {
    return visibleRect(document.querySelector('.move-stack'))?.top ?? anchor.top
  }
  if (def.panel) {
    const panel = queryTourAttr('data-tour-panel', def.panel)
    const sheet = panel?.querySelector('.mobile-rail-handle')?.parentElement
    const rect = visibleRect(sheet ?? null)
    if (rect) return rect.top
  }
  if (anchor.height > PHONE_SHEET_ANCHOR_PX) return anchor.top
  for (const selector of [
    '.moon-timeline-dock',
    '.moon-timeline-dock__collapsed-pill',
  ]) {
    const rect = visibleRect(document.querySelector(selector))
    if (rect) return rect.top
  }
  return window.innerHeight
}

function sameLayout(a: CoachLayout | null, b: CoachLayout | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.left - b.left) < 0.5 &&
    a.arrow === b.arrow &&
    Math.abs(a.arrowOffset - b.arrowOffset) < 0.5
  )
}

function svgIcon(paths: ReactNode) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths}
    </svg>
  )
}

function MarkerActionIcon({ name }: { name: CoachMarkerAction }) {
  if (name === 'street') {
    return svgIcon(
      <>
        <circle cx="12" cy="5" r="1" />
        <path d="m9 20 3-6 3 6M6 8l6 2 6-2M12 10v4" />
      </>,
    )
  }
  if (name === 'immersive') {
    return svgIcon(<path d="m8 3 4 8 5-5 5 15H2L8 3z" />)
  }
  if (name === 'edit') {
    return svgIcon(
      <>
        <path d="M17.97 9.304A8 8 0 0 0 2 10c0 4.69 4.887 9.562 7.022 11.468" />
        <path d="M21.378 16.626a1 1 0 0 0-3.004-3.004l-4.01 4.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z" />
        <circle cx="10" cy="10" r="3" />
      </>,
    )
  }
  return svgIcon(
    <path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />,
  )
}

export type CoachHostProps = {
  plEnabled: boolean
  /**
   * Surface the user is on. Tips of the other scope are ignored (still unseen);
   * `null` (modals, terrain loading) holds every tip.
   */
  scope: CoachScope | null
}

/**
 * Non-blocking coach cards (map and immersive). One card at a time, never a
 * scrim, never an automatic action: triggers call `requestCoachTip(id)`.
 * Show-once: the first successful layout writes the tip as seen.
 */
export function CoachHost({ scope, plEnabled }: CoachHostProps) {
  const t = useT()
  const isPhone = useMatchMedia(OPERATE_PHONE_MQ)
  const isLaptop = useMatchMedia(OPERATE_LAPTOP_MQ)
  const [active, setActive] = useState<CoachTipId | null>(null)
  const [layout, setLayout] = useState<CoachLayout | null>(null)
  const activeRef = useRef<CoachTipId | null>(null)
  const cardRef = useRef<HTMLDivElement | null>(null)
  /** True once this show got a real layout (tip was on screen). */
  const paintedRef = useRef(false)

  const park = useCallback(() => {
    activeRef.current = null
    setActive(null)
    setLayout(null)
  }, [])

  const dismiss = useCallback(
    (reason: 'gotIt' | 'close' | 'lost') => {
      const id = activeRef.current
      if (!id) return
      if (reason !== 'lost') markCoachTipSeen(id)
      track('onboarding_coach_dismissed', { id, reason })
      park()
    },
    [park],
  )

  useEffect(() => {
    if (plEnabled) return
    if (active === 'pl') dismiss('lost')
  }, [active, plEnabled, dismiss])

  useEffect(() => {
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<CoachTipRequestDetail>).detail
      const id = detail?.id
      if (!isCoachTipId(id)) return
      if (COACH_TIPS[id].scope !== scope) return
      if (document.querySelector('.onboarding-intro-backdrop, .release-notes')) return
      // Never queue a second tip behind the one being read.
      if (activeRef.current || hasSeenCoachTip(id)) return
      activeRef.current = id
      paintedRef.current = false
      setActive(id)
    }
    window.addEventListener(COACH_TIP_REQUEST_EVENT, onRequest)
    window.addEventListener(COACH_TIPS_RESET_EVENT, park)
    return () => {
      window.removeEventListener(COACH_TIP_REQUEST_EVENT, onRequest)
      window.removeEventListener(COACH_TIPS_RESET_EVENT, park)
    }
  }, [park, scope])

  // Leave the previous surface and its anchor behind on layout changes.
  useEffect(() => () => park(), [scope, isPhone, isLaptop, park])

  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss('close')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, dismiss])

  // Follow the anchor every frame (map pans, rails animate, sheets drag).
  useEffect(() => {
    if (!active) return
    const def = COACH_TIPS[active]
    let raf = 0
    let lostSince: number | null = null
    const tick = () => {
      const now = performance.now()
      const anchor = resolveAnchorRect(def, isPhone)
      const card = cardRef.current
      if (!anchor || !card) {
        if (!anchor) {
          lostSince ??= now
          if (isPanelTip(active) || now - lostSince > ANCHOR_LOST_DISMISS_MS) {
            dismiss('lost')
            return
          }
        }
        setLayout((prev) => (prev == null ? prev : null))
        raf = window.requestAnimationFrame(tick)
        return
      }
      lostSince = null
      const viewport = { width: window.innerWidth, height: window.innerHeight }
      const size = { width: card.offsetWidth, height: card.offsetHeight }
      const next = isPhone
        ? phoneBandLayout({
            card: size,
            viewport,
            obstacleTop: phoneObstacleTop(def, anchor),
            safeTop: PHONE_SAFE_TOP_PX,
            avoid: def.id === 'marker' ? anchor : undefined,
          })
        : popoverLayout({
            anchor,
            card: size,
            viewport,
            side: def.side,
            gap: def.gap,
          })
      // First successful paint: tip was shown → never again (show-once).
      if (!paintedRef.current) {
        paintedRef.current = true
        markCoachTipSeen(active)
        track('onboarding_coach_shown', { id: active })
      }
      setLayout((prev) => (sameLayout(prev, next) ? prev : next))
      raf = window.requestAnimationFrame(tick)
    }
    tick()
    return () => window.cancelAnimationFrame(raf)
  }, [active, isPhone, dismiss])

  if (!active || typeof document === 'undefined') return null

  // The phone date finder uses showModal(), which makes body siblings inert.
  const portal = active === 'alignment' && isPhone
    ? document.querySelector('dialog[data-tour-anchor="alignment"]')
    : null
  const titleId = `coach-card-title-${active}`
  const body = t(
    isPhone
      ? `onboarding.coach.${active}.bodyMobile`
      : `onboarding.coach.${active}.body`,
  )
  const className = [
    'coach-card',
    isPhone ? 'coach-card--phone' : '',
    isLaptop ? 'coach-card--laptop' : '',
    layout ? '' : 'is-measuring',
    layout && layout.arrow !== 'none' ? `coach-card--arrow-${layout.arrow}` : '',
  ]
    .filter(Boolean)
    .join(' ')
  const style: CSSProperties = layout
    ? ({
        top: layout.top,
        left: layout.left,
        [layout.arrow === 'up' ? '--coach-arrow-x' : '--coach-arrow-y']:
          `${layout.arrowOffset}px`,
      } as CSSProperties)
    : { top: 0, left: 0 }

  return createPortal(
    <div
      ref={cardRef}
      className={className}
      style={style}
      role="dialog"
      aria-labelledby={titleId}
    >
      <button
        type="button"
        className="coach-card__close"
        aria-label={t('onboarding.coach.close')}
        title={t('onboarding.coach.close')}
        onClick={() => dismiss('close')}
      >
        {svgIcon(<path d="m18 6-12 12M6 6l12 12" />)}
      </button>
      <h2 id={titleId} className="coach-card__title">
        {t(`onboarding.coach.${active}.title`)}
      </h2>
      <p className="coach-card__body">{body}</p>
      {active === 'marker' ? (
        <ul className="coach-card__actions-list">
          {COACH_MARKER_ACTIONS.map((action) => (
            <li key={action} className="coach-card__action">
              <span className="coach-card__action-icon" aria-hidden="true">
                <MarkerActionIcon name={action} />
              </span>
              <span className="coach-card__action-copy">
                <span className="coach-card__action-label">
                  {t(`onboarding.coach.marker.actions.${action}.label`)}
                </span>
                <span className="coach-card__action-hint">
                  {t(`onboarding.coach.marker.actions.${action}.hint`)}
                </span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="coach-card__footer">
        <button
          type="button"
          className="coach-card__got-it"
          onClick={() => dismiss('gotIt')}
        >
          {t('onboarding.coach.gotIt')}
        </button>
      </div>
    </div>,
    portal ?? document.body,
  )
}
