import { useEffect, useRef } from 'react'
import { getLandscapeTarget, subscribeLandscapeTarget } from './landscapeTarget'
import {
  getImmersiveView,
  subscribeImmersiveView,
  type ImmersiveViewSnapshot,
} from './immersiveViewBridge'
import {
  buildShareSearch,
  parseShareLink,
  stripShareSearch,
  type ShareLinkState,
  type ShareMapMode,
} from './shareLink'
import type { StageProjection } from './stelProjector'

const URL_SYNC_DEBOUNCE_MS = 500

let initialLink: ShareLinkState | null | undefined

/** Share link present at page load (parsed once). */
export function readInitialShareLink(): ShareLinkState | null {
  if (initialLink === undefined) {
    initialLink =
      typeof window === 'undefined' ? null : parseShareLink(window.location.search)
  }
  return initialLink
}

function shareProjection(projection: StageProjection): ShareLinkState['projection'] {
  if (projection === 'rectilinear') return 'rect'
  if (projection === 'stereographic') return 'stereo'
  return undefined
}

export function shareStateFromView(
  view: ImmersiveViewSnapshot,
  utcMs: number,
  map: ShareMapMode,
  targetId?: string,
): ShareLinkState {
  return {
    lat: view.lat,
    lon: view.lon,
    eyeHeightM: view.eyeHeightM,
    aurora: view.aurora,
    water: view.water,
    nakedEye: view.nakedEye,
    azimuthDeg: view.yawDeg,
    pitchDeg: view.pitchDeg,
    stageVfovDeg: view.stageVfovDeg,
    stripProjection: view.stripProjection,
    panoMode: view.panoMode,
    strip: view.panoMode && (view.stripRequested ?? view.cylindrical),
    projection: shareProjection(view.projection),
    utcMs,
    focalMm: view.focalMm,
    map,
    targetId,
    landmark: getLandscapeTarget() ?? undefined,
  }
}

function replaceSearch(search: string): void {
  if (search === window.location.search) return
  const url = `${window.location.pathname}${search}${window.location.hash}`
  window.history.replaceState(window.history.state, '', url)
}

/**
 * Mirror the live immersive view into the address bar (replaceState,
 * debounced) while `enabled`; strip the share fields when it turns off.
 */
export function useShareLinkUrlSync(opts: {
  enabled: boolean
  utcMs: number
  map: ShareMapMode
  targetId?: string
}): void {
  const latest = useRef(opts)
  useEffect(() => {
    latest.current = opts
  })
  const timerRef = useRef(0)
  const scheduleRef = useRef<() => void>(() => {})
  const wasEnabledRef = useRef(false)

  useEffect(() => {
    if (!opts.enabled) {
      // Leaving immersive drops the link; a link still waiting to open stays.
      if (wasEnabledRef.current) replaceSearch(stripShareSearch(window.location.search))
      return
    }
    wasEnabledRef.current = true
    const write = () => {
      timerRef.current = 0
      const view = getImmersiveView()
      if (!view || !latest.current.enabled) return
      const { utcMs, map, targetId } = latest.current
      const state = shareStateFromView(view, utcMs, map, targetId)
      replaceSearch(buildShareSearch(state, window.location.search))
    }
    const schedule = () => {
      window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(write, URL_SYNC_DEBOUNCE_MS)
    }
    scheduleRef.current = schedule
    schedule()
    const unsubscribe = subscribeImmersiveView(schedule)
    const unsubscribeLandscape = subscribeLandscapeTarget(schedule)
    return () => {
      unsubscribeLandscape()
      unsubscribe()
      scheduleRef.current = () => {}
      window.clearTimeout(timerRef.current)
      timerRef.current = 0
    }
  }, [opts.enabled])

  useEffect(() => {
    scheduleRef.current()
  }, [opts.utcMs, opts.map, opts.targetId])
}

export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed'

/** Absolute URL of the current immersive view, or null outside immersive. */
export function currentShareUrl(utcMs: number, map: ShareMapMode, targetId?: string): string | null {
  const view = getImmersiveView()
  if (!view) return null
  const search = buildShareSearch(
    shareStateFromView(view, utcMs, map, targetId),
    window.location.search,
  )
  return `${window.location.origin}${window.location.pathname}${search}`
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Clipboard API refused (insecure origin / permissions): legacy path.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

/** Phone: native share sheet when available; otherwise copy to clipboard. */
export async function shareOrCopyUrl(
  url: string,
  opts: { preferNativeShare: boolean; title: string },
): Promise<ShareResult> {
  if (opts.preferNativeShare && typeof navigator.share === 'function') {
    try {
      await navigator.share({ url, title: opts.title })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed'
}
