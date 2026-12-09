/** Persisted layout of the 2D map docked in the immersive view. */

export type MapDockDesktopMode = 'hidden' | 'mini' | 'large'
/** @deprecated Mini is fixed bottom-left; kept for stored settings compat. */
export type MapDockCorner = 'tl' | 'tr' | 'bl' | 'br'

export type ImmersiveMapSettings = {
  /** Desktop cycle, and phone/narrow cycle (large → top half). */
  desktopMode: MapDockDesktopMode
  /**
   * Legacy phone flag. Kept in sync with `desktopMode !== 'hidden'` so older
   * saved settings and share links still round-trip.
   */
  phoneOpen: boolean
  /** Large dock width as a fraction of the stage width. */
  largeWidthFrac: number
  /** @deprecated Ignored; mini is always bottom-left. */
  miniCorner: MapDockCorner
  /** @deprecated Ignored; mini uses `MAP_DOCK_MINI_SIZE_PX`. */
  miniWidthPx: number
}

export const MAP_DOCK_LARGE_FRAC_DEFAULT = 0.4
export const MAP_DOCK_LARGE_FRAC_MIN = 0.22
export const MAP_DOCK_LARGE_FRAC_MAX = 0.62
/** Square mini (prototype 01 · Épurée). */
export const MAP_DOCK_MINI_SIZE_PX = 210
export const MAP_DOCK_MINI_WIDTH_MIN = 200
export const MAP_DOCK_MINI_WIDTH_MAX = 400
export const MAP_DOCK_MINI_WIDTH_DEFAULT = MAP_DOCK_MINI_SIZE_PX
/** Equal left/bottom inset from the 3D stage edge (matches help text). */
export const MAP_DOCK_MINI_INSET_PX = 24

export const DEFAULT_IMMERSIVE_MAP_SETTINGS: ImmersiveMapSettings = {
  desktopMode: 'hidden',
  phoneOpen: false,
  largeWidthFrac: MAP_DOCK_LARGE_FRAC_DEFAULT,
  miniCorner: 'bl',
  miniWidthPx: MAP_DOCK_MINI_SIZE_PX,
}

export function clampLargeWidthFrac(value: number): number {
  if (!Number.isFinite(value)) return MAP_DOCK_LARGE_FRAC_DEFAULT
  return Math.min(MAP_DOCK_LARGE_FRAC_MAX, Math.max(MAP_DOCK_LARGE_FRAC_MIN, value))
}

/** 3D stage floor beside the large dock (see `MAP_DOCK_DESKTOP_MQ`). */
export const MAP_DOCK_MIN_STAGE_PX = 640
export const MAP_DOCK_MIN_WIDTH_PX = 300

/** `--map-dock-left` for the large dock: fraction of the stage, px-clamped. */
export function largeDockLeftCss(frac: number): string {
  return `clamp(${MAP_DOCK_MIN_WIDTH_PX}px, calc((100vw - var(--map-rail-width, 0px)) * ${clampLargeWidthFrac(frac)}), calc(100vw - var(--map-rail-width, 0px) - ${MAP_DOCK_MIN_STAGE_PX}px))`
}

/** 3D stage floor beside the phone-landscape side dock (fits the phone top bar). */
export const MAP_DOCK_PHONE_LANDSCAPE_MIN_STAGE_PX = 380

/** `--map-dock-left` for the half dock on phone landscape: map left, 3D right. */
export function phoneLandscapeHalfDockLeftCss(): string {
  return `clamp(220px, calc((100vw - var(--map-rail-width, 0px)) * 0.42), calc(100vw - var(--map-rail-width, 0px) - ${MAP_DOCK_PHONE_LANDSCAPE_MIN_STAGE_PX}px))`
}

export function clampMiniWidthPx(value: number): number {
  if (!Number.isFinite(value)) return MAP_DOCK_MINI_SIZE_PX
  return Math.round(
    Math.min(MAP_DOCK_MINI_WIDTH_MAX, Math.max(MAP_DOCK_MINI_WIDTH_MIN, value)),
  )
}

export function normalizeImmersiveMap(value: unknown): ImmersiveMapSettings {
  const row =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  if (!row) return { ...DEFAULT_IMMERSIVE_MAP_SETTINGS }
  const mode = row.desktopMode
  const desktopMode: MapDockDesktopMode =
    mode === 'hidden' || mode === 'mini' || mode === 'large'
      ? mode
      : row.phoneOpen === true
        ? 'large'
        : DEFAULT_IMMERSIVE_MAP_SETTINGS.desktopMode
  return {
    desktopMode,
    phoneOpen: desktopMode !== 'hidden',
    largeWidthFrac: clampLargeWidthFrac(Number(row.largeWidthFrac)),
    miniCorner: 'bl',
    miniWidthPx: MAP_DOCK_MINI_SIZE_PX,
  }
}

/** Toolbar cycle: hidden → mini → large → hidden. */
export function nextDesktopMapMode(mode: MapDockDesktopMode): MapDockDesktopMode {
  return mode === 'hidden' ? 'mini' : mode === 'mini' ? 'large' : 'hidden'
}

/**
 * Phone has no mini (it covers half the stage): a saved `mini` reads as hidden
 * there, without overwriting the preference used on wider screens.
 */
export function phoneMapMode(mode: MapDockDesktopMode): MapDockDesktopMode {
  return mode === 'mini' ? 'hidden' : mode
}

/** Phone toolbar toggle: hidden ↔ large (rendered as the top half). */
export function nextPhoneMapMode(mode: MapDockDesktopMode): MapDockDesktopMode {
  return phoneMapMode(mode) === 'hidden' ? 'large' : 'hidden'
}

export function withDesktopMapMode(
  prev: ImmersiveMapSettings,
  desktopMode: MapDockDesktopMode,
): ImmersiveMapSettings {
  return { ...prev, desktopMode, phoneOpen: desktopMode !== 'hidden' }
}
