import { useEffect, useState } from 'react'

/** Subscribe to a CSS media query; SSR-safe (starts false, syncs on mount). */
export function useMatchMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false
    }
    return window.matchMedia(query).matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const media = window.matchMedia(query)
    const onChange = (): void => {
      setMatches(media.matches)
    }
    onChange()
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [query])

  return matches
}

/**
 * Short landscape phone / RDM / large-phone CSS (not portrait ≤720).
 * Height 900 catches iPad mini landscape + Safari chrome; width 1400 stays
 * under typical laptop full-height windows.
 * Keep in sync with App.css / timelineCalendar.css and
 * `html.operate-phone-landscape` / `useOperatePhoneLandscape`.
 */
export const OPERATE_PHONE_LANDSCAPE_MQ =
  '(orientation: landscape) and (max-height: 900px) and (max-width: 1400px)'

/**
 * Phone band — portrait ≤720, or {@link OPERATE_PHONE_LANDSCAPE_MQ}.
 * Landscape must not require pointer:coarse (desktop responsive / some
 * WebViews report fine pointer and then miss every phone rule).
 */
export const OPERATE_PHONE_MQ = `(max-width: 720px), ${OPERATE_PHONE_LANDSCAPE_MQ}`

/** Gap required between top-bar clusters before the bearing tape drops below. */
export const IMMERSIVE_CHROME_OVERLAP_GAP_PX = 16

/** Laptop Operate band — keep in sync with App.css `@media (max-width: 1440px) and (min-width: 1025px)`. */
export const OPERATE_LAPTOP_MQ =
  '(max-width: 1440px) and (min-width: 1025px)'

/**
 * Tour compact chrome (tablet + laptop Operate): 721–1440.
 * Phone (≤720) has its own docked card; wide desktop (≥1441) keeps full size.
 * Keep in sync with onboarding tour.css compact `@media`.
 */
export const OPERATE_TOUR_COMPACT_MQ =
  '(max-width: 1440px) and (min-width: 721px)'

/**
 * Immersive 2D map: the left dock / floating mini-map need a 3D stage of at
 * least `MAP_DOCK_MIN_STAGE_PX` beside a 300px map. Narrower tablets use the
 * phone top-half layout. Keep in sync with `--map-dock-left` clamp in App.css.
 */
export const MAP_DOCK_DESKTOP_MQ = '(min-width: 940px)'
