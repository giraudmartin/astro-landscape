/**
 * Mapterhorn DEM tile URL.
 *
 * DevTools always logs cross-origin `fetch` 404s. In **dev only**, Vite proxies
 * `/__mapterhorn/*` → tiles.mapterhorn.com and rewrites upstream 404 → 204 so
 * the console stays clean while `mapterhornSafeDem` climbs to a parent tile.
 *
 * **Production stays direct to Mapterhorn** — a shared Caddy proxy would put
 * every user behind the VPS IP and collapse their separate 429 quotas into one.
 */
import { loadTile, type TileLoadOptions, type TileResult } from './tileStore'

export const MAPTERHORN_UPSTREAM_ORIGIN = 'https://tiles.mapterhorn.com'

export function mapterhornTileUrl(z: number, x: number, y: number): string {
  const path = `${z}/${x}/${y}.webp`
  if (import.meta.env.DEV) return `/__mapterhorn/${path}`
  return `${MAPTERHORN_UPSTREAM_ORIGIN}/${path}`
}

/** Upstream URL whatever the build: the tile store key for dev and prod alike. */
export function mapterhornCanonicalUrl(z: number, x: number, y: number): string {
  return `${MAPTERHORN_UPSTREAM_ORIGIN}/${z}/${x}/${y}.webp`
}

/** One DEM tile through the persistent tile store. */
export function loadMapterhornTile(
  z: number,
  x: number,
  y: number,
  opts: Omit<TileLoadOptions, 'fetchUrl'> = {},
): Promise<TileResult> {
  return loadTile('dem', mapterhornCanonicalUrl(z, x, y), {
    ...opts,
    fetchUrl: mapterhornTileUrl(z, x, y),
  })
}
