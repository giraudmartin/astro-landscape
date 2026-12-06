/** Persisted layout of the 2D map docked in the immersive view. */

export type MapDockDesktopMode = 'hidden' | 'mini' | 'large'
export type MapDockCorner = 'tl' | 'tr' | 'bl' | 'br'

export type ImmersiveMapSettings = {
  /** Desktop / laptop / wide tablet cycle state. */
  desktopMode: MapDockDesktopMode
  /** Phone: map on the top half. */
  phoneOpen: boolean
  /** Large dock width as a fraction of the stage width. */
  largeWidthFrac: number
  miniCorner: MapDockCorner
  miniWidthPx: number
}

export const MAP_DOCK_LARGE_FRAC_DEFAULT = 0.4
export const MAP_DOCK_LARGE_FRAC_MIN = 0.22
export const MAP_DOCK_LARGE_FRAC_MAX = 0.62
export const MAP_DOCK_MINI_WIDTH_MIN = 200
export const MAP_DOCK_MINI_WIDTH_MAX = 400
export const MAP_DOCK_MINI_WIDTH_DEFAULT = 260

export const DEFAULT_IMMERSIVE_MAP_SETTINGS: ImmersiveMapSettings = {
  desktopMode: 'hidden',
  phoneOpen: false,
  largeWidthFrac: MAP_DOCK_LARGE_FRAC_DEFAULT,
  miniCorner: 'br',
  miniWidthPx: MAP_DOCK_MINI_WIDTH_DEFAULT,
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

export function clampMiniWidthPx(value: number): number {
  if (!Number.isFinite(value)) return MAP_DOCK_MINI_WIDTH_DEFAULT
  return Math.round(
    Math.min(MAP_DOCK_MINI_WIDTH_MAX, Math.max(MAP_DOCK_MINI_WIDTH_MIN, value)),
  )
}

export function normalizeImmersiveMap(value: unknown): ImmersiveMapSettings {
  const row =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : null
  if (!row) return { ...DEFAULT_IMMERSIVE_MAP_SETTINGS }
  const mode = row.desktopMode
  const corner = row.miniCorner
  return {
    desktopMode:
      mode === 'hidden' || mode === 'mini' || mode === 'large'
        ? mode
        : DEFAULT_IMMERSIVE_MAP_SETTINGS.desktopMode,
    phoneOpen: row.phoneOpen === true,
    largeWidthFrac: clampLargeWidthFrac(Number(row.largeWidthFrac)),
    miniCorner:
      corner === 'tl' || corner === 'tr' || corner === 'bl' || corner === 'br'
        ? corner
        : DEFAULT_IMMERSIVE_MAP_SETTINGS.miniCorner,
    miniWidthPx: clampMiniWidthPx(Number(row.miniWidthPx)),
  }
}

/** Toolbar cycle: hidden → mini → large → hidden. */
export function nextDesktopMapMode(mode: MapDockDesktopMode): MapDockDesktopMode {
  return mode === 'hidden' ? 'mini' : mode === 'mini' ? 'large' : 'hidden'
}
