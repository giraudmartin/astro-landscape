import { colorizePlMapFromRadianceNw } from './bortleMapColors'
import { spreadMarginForZoom, spreadRadianceForMapOverlay } from './plMapOverlayGlow'
import { viirsDnToRadianceNw, type NativeRasterWindow } from './sampleFromCog'

const TILE = 256

export function mercatorTilePixelToLonLat(
  z: number,
  x: number,
  y: number,
  px: number,
  py: number,
  tileSize = TILE,
): { lon: number; lat: number } {
  const n = 2 ** z
  const lon = ((x + (px + 0.5) / tileSize) / n) * 360 - 180
  const mercY = Math.PI * (1 - (2 * (y + (py + 0.5) / tileSize)) / n)
  const lat =
    ((2 * Math.atan(Math.exp(mercY)) - Math.PI / 2) * 180) / Math.PI
  return {
    lon,
    lat: Math.max(-85.05112878, Math.min(85.05112878, lat)),
  }
}

export function mercatorTileBbox(
  z: number,
  x: number,
  y: number,
): { west: number; south: number; east: number; north: number } {
  const nw = mercatorTilePixelToLonLat(z, x, y, -0.5, -0.5)
  const se = mercatorTilePixelToLonLat(z, x, y, TILE - 0.5, TILE - 0.5)
  return { west: nw.lon, north: nw.lat, east: se.lon, south: se.lat }
}

function padBbox(
  bbox: { west: number; south: number; east: number; north: number },
  frac: number,
): { west: number; south: number; east: number; north: number } {
  const dlon = (bbox.east - bbox.west) * frac
  const dlat = (bbox.north - bbox.south) * frac
  return {
    west: bbox.west - dlon,
    east: bbox.east + dlon,
    south: bbox.south - dlat,
    north: bbox.north + dlat,
  }
}

function sampleBilinear(
  grid: Float32Array,
  width: number,
  height: number,
  fx: number,
  fy: number,
): number {
  if (width < 1 || height < 1) return 0
  const x = Math.min(width - 1, Math.max(0, fx))
  const y = Math.min(height - 1, Math.max(0, fy))
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const x1 = Math.min(width - 1, x0 + 1)
  const y1 = Math.min(height - 1, y0 + 1)
  const tx = x - x0
  const ty = y - y0
  return (
    grid[y0 * width + x0]! * (1 - tx) * (1 - ty) +
    grid[y0 * width + x1]! * tx * (1 - ty) +
    grid[y1 * width + x0]! * (1 - tx) * ty +
    grid[y1 * width + x1]! * tx * ty
  )
}

function paintRgba(
  data: Uint8ClampedArray,
  radiance: Float32Array,
  count: number,
): void {
  for (let i = 0; i < count; i += 1) {
    const painted = colorizePlMapFromRadianceNw(radiance[i]!)
    const o = i * 4
    if (!painted) {
      data[o] = 0
      data[o + 1] = 0
      data[o + 2] = 0
      data[o + 3] = 0
      continue
    }
    data[o] = painted.r
    data[o + 1] = painted.g
    data[o + 2] = painted.b
    data[o + 3] = painted.a
  }
}

/** Keep work grids small — full-res spread; nearest upscale avoids soft edge seams. */
function workSizeForZoom(z: number): number {
  if (z <= 8) return 96
  if (z <= 10) return 128
  return 160
}

export function plTileBounds(z: number, x: number, y: number) {
  return padBbox(mercatorTileBbox(z, x, y), (spreadMarginForZoom(z) + 1) / workSizeForZoom(z))
}

export function renderPlPixels(z: number, x: number, y: number, win: NativeRasterWindow) {
  const work = workSizeForZoom(z)
  const margin = spreadMarginForZoom(z)
  const radianceNative = new Float32Array(win.width * win.height)
  for (let i = 0; i < radianceNative.length; i += 1) {
    const dn = win.values[i]!
    if (dn === win.nodata || !Number.isFinite(dn)) {
      radianceNative[i] = 0
      continue
    }
    radianceNative[i] = viirsDnToRadianceNw(dn) ?? 0
  }

  const big = work + margin * 2
  const bigRad = new Float32Array(big * big)
  const [west0, dx, , north0, , dy] = win.geotransform
  const absDy = Math.abs(dy)

  const sourceColumns = new Float64Array(big)
  for (let px = 0; px < big; px++) {
    const tilePx = ((px - margin + 0.5) / work) * TILE - 0.5
    const { lon } = mercatorTilePixelToLonLat(z, x, y, tilePx, 0)
    sourceColumns[px] = (lon - west0) / dx - 0.5
  }
  for (let py = 0; py < big; py += 1) {
    const tilePy = ((py - margin + 0.5) / work) * TILE - 0.5
    const { lat } = mercatorTilePixelToLonLat(z, x, y, 0, tilePy)
    const fy = (north0 - lat) / absDy - 0.5
    for (let px = 0; px < big; px += 1) {
      const fx = sourceColumns[px]!
      bigRad[py * big + px] = sampleBilinear(
        radianceNative,
        win.width,
        win.height,
        fx,
        fy,
      )
    }
  }

  const spread = spreadRadianceForMapOverlay(bigRad, big, big, z)
  // Interpolate radiance through the neighbouring halo before applying the palette.
  const tileRad = new Float32Array(TILE * TILE)
  const step = work / TILE
  for (let py = 0; py < TILE; py++) {
    const fy = margin + (py + 0.5) * step - 0.5
    for (let px = 0; px < TILE; px++) {
      const fx = margin + (px + 0.5) * step - 0.5
      tileRad[py * TILE + px] = sampleBilinear(spread, big, big, fx, fy)
    }
  }
  const pixels = new Uint8ClampedArray(TILE * TILE * 4)
  paintRgba(pixels, tileRad, tileRad.length)
  return pixels
}
