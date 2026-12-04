/**
 * Mapterhorn ships isolated offshore DEM blobs at every zoom: e.g. a 1 100 m
 * pillar ~1.5 km west of Capo Rosso (Corsica) where SRTM reads 0 m. MapLibre
 * and the immersive mesh both draw them as needles standing in the sea.
 *
 * A land component (> SEA_LEVEL_M) fully ringed by sea is spurious when it is
 * taller than any real stack for its footprint:
 *   max ≥ SPIKE_MIN_HEIGHT_M  and  max / √area ≥ SPIKE_MIN_RATIO.
 * Real islands measure ≤ ~0.3 on the z12 planet DEM (Boreray / Hirta 0.27);
 * the Corsican artifacts sit at 1.9–3.8. Polders / low islets stay under the
 * height floor.
 */

export const TERRARIUM_TILE_PX = 512
export const SEA_LEVEL_M = 0.5
export const SPIKE_MIN_HEIGHT_M = 150
export const SPIKE_MIN_RATIO = 1.2
/** Stop flooding past this footprint: no plausible artifact is that large. */
const SPIKE_MAX_AREA_M2 = 40e6
/** Highest zoom where the planet archive exists everywhere (detection level). */
export const SEA_SPIKE_DETECT_ZOOM = 12

const EARTH_CIRCUMFERENCE_M = 40_075_016.686

export function terrariumPixelSizeM(z: number, y: number): number {
  const n = 2 ** z
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n)))
  return (EARTH_CIRCUMFERENCE_M * Math.cos(lat)) / n / TERRARIUM_TILE_PX
}

export function terrariumHeights(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(rgba.length / 4)
  for (let i = 0; i < out.length; i++) {
    const k = i * 4
    out[i] = rgba[k]! * 256 + rgba[k + 1]! + rgba[k + 2]! / 256 - 32768
  }
  return out
}

/** Coastal tile worth scanning: both sea and land present. */
export function tileHasCoast(heights: Float32Array): boolean {
  let sea = false
  let land = false
  for (let i = 0; i < heights.length; i++) {
    if (heights[i]! > SEA_LEVEL_M) land = true
    else sea = true
    if (sea && land) return true
  }
  return false
}

export type HeightMosaic = {
  /** Row-major heights, `size × size`, centre tile at offset (pad, pad). */
  heights: Float32Array
  size: number
  pad: number
}

/**
 * Spurious offshore blobs touching the centre tile, as a `tile × tile`
 * bitmap (1 = flatten to sea), or null when nothing is flagged.
 * Components that reach the mosaic border are treated as real land.
 */
export function findSeaSpikes(
  mosaic: HeightMosaic,
  pixelM: number,
  tile = TERRARIUM_TILE_PX,
): Uint8Array | null {
  const { heights, size, pad } = mosaic
  const pixelArea = pixelM * pixelM
  const maxPixels = Math.ceil(SPIKE_MAX_AREA_M2 / pixelArea)
  // 0 = unvisited, 1 = kept land, 2 = spurious, 3 = in current flood
  const state = new Uint8Array(size * size)
  const stack: number[] = []
  const members: number[] = []
  let out: Uint8Array | null = null

  for (let ty = 0; ty < tile; ty++) {
    for (let tx = 0; tx < tile; tx++) {
      const seed = (ty + pad) * size + tx + pad
      if (state[seed] || heights[seed]! <= SEA_LEVEL_M) continue
      stack.length = 0
      members.length = 0
      stack.push(seed)
      state[seed] = 3
      let max = -Infinity
      let real = false
      while (stack.length) {
        const p = stack.pop()!
        members.push(p)
        const h = heights[p]!
        if (h > max) max = h
        const px = p % size
        const py = (p - px) / size
        if (
          px === 0 || py === 0 || px === size - 1 || py === size - 1 ||
          members.length > maxPixels
        ) {
          real = true
          break
        }
        for (const q of [p - 1, p + 1, p - size, p + size]) {
          const s = state[q]!
          if (s === 3 || heights[q]! <= SEA_LEVEL_M) continue
          // Touching land already judged real (an earlier early-exit flood).
          if (s === 1) {
            real = true
            continue
          }
          state[q] = 3
          stack.push(q)
        }
        if (real) break
      }
      const spurious =
        !real &&
        max >= SPIKE_MIN_HEIGHT_M &&
        max / Math.sqrt(members.length * pixelArea) >= SPIKE_MIN_RATIO
      const mark = spurious ? 2 : 1
      for (const p of members) state[p] = mark
      for (const p of stack) state[p] = mark
      if (!spurious) continue
      out ??= new Uint8Array(tile * tile)
      for (const p of members) {
        const px = (p % size) - pad
        const py = Math.floor(p / size) - pad
        if (px >= 0 && py >= 0 && px < tile && py < tile) out[py * tile + px] = 1
      }
    }
  }
  return out
}

/**
 * Flatten flagged pixels of a Terrarium RGBA tile to 0 m.
 * `mask` is `maskSize²` covering this tile scaled by `2^shift` (shift ≥ 0:
 * mask comes from a coarser ancestor; `offX/offY` = child origin in mask px).
 * Ancestor masks are dilated by one pixel to swallow the child-res fringe.
 */
export function flattenSeaSpikes(
  rgba: Uint8ClampedArray,
  mask: Uint8Array,
  maskSize = TERRARIUM_TILE_PX,
  shift = 0,
  offX = 0,
  offY = 0,
): boolean {
  const tile = Math.round(Math.sqrt(rgba.length / 4))
  const scale = 1 / 2 ** shift
  let changed = false
  for (let y = 0; y < tile; y++) {
    const my = Math.floor(offY + (y + 0.5) * scale)
    for (let x = 0; x < tile; x++) {
      const mx = Math.floor(offX + (x + 0.5) * scale)
      let hit = false
      if (shift === 0) {
        hit = mask[my * maskSize + mx] === 1
      } else {
        for (let dy = -1; dy <= 1 && !hit; dy++) {
          const yy = my + dy
          if (yy < 0 || yy >= maskSize) continue
          for (let dx = -1; dx <= 1; dx++) {
            const xx = mx + dx
            if (xx < 0 || xx >= maskSize) continue
            if (mask[yy * maskSize + xx] === 1) {
              hit = true
              break
            }
          }
        }
      }
      if (!hit) continue
      const k = (y * tile + x) * 4
      const h = rgba[k]! * 256 + rgba[k + 1]! + rgba[k + 2]! / 256 - 32768
      if (h <= 0) continue
      rgba[k] = 128
      rgba[k + 1] = 0
      rgba[k + 2] = 0
      changed = true
    }
  }
  return changed
}
