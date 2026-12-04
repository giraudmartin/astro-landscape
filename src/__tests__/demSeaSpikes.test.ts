import { describe, expect, it } from 'vitest'
import {
  findSeaSpikes,
  flattenSeaSpikes,
  terrariumHeights,
  tileHasCoast,
} from '../demSeaSpikes'

const TILE = 64
const SIZE = TILE * 3
const PIXEL_M = 15

function mosaic(fill: (x: number, y: number) => number) {
  const heights = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) heights[y * SIZE + x] = fill(x, y)
  }
  return { heights, size: SIZE, pad: TILE }
}

/** Cone of height `h` and radius `r` px centred at mosaic (cx, cy). */
const cone = (cx: number, cy: number, r: number, h: number) =>
  (x: number, y: number) => Math.max(0, h * (1 - Math.hypot(x - cx, y - cy) / r))

const flagged = (mask: Uint8Array | null) =>
  mask ? mask.reduce((n, v) => n + v, 0) : 0

describe('findSeaSpikes', () => {
  it('flags a 1 100 m pillar with a ~300 m footprint in open sea', () => {
    // Capo Rosso artifact: ~1 100 m over ~0.27 km² (ratio ≈ 2).
    const mask = findSeaSpikes(mosaic(cone(96, 96, 12, 1100)), PIXEL_M, TILE)
    expect(flagged(mask)).toBeGreaterThan(300)
  })

  it('keeps a real island (wide footprint for its height)', () => {
    // 380 m over ~2 km² ≈ Boreray / Hirta on the planet DEM (ratio ≈ 0.27).
    const mask = findSeaSpikes(mosaic(cone(96, 96, 50, 380)), PIXEL_M, TILE)
    expect(mask).toBeNull()
  })

  it('keeps low steep stacks under the height floor', () => {
    const mask = findSeaSpikes(mosaic(cone(96, 96, 3, 120)), PIXEL_M, TILE)
    expect(mask).toBeNull()
  })

  it('keeps land that reaches the mosaic border (mainland)', () => {
    // Tall narrow ridge running off the mosaic: never judged isolated.
    const ridge = (x: number) => (Math.abs(x - 96) < 4 ? 1500 : 0)
    expect(findSeaSpikes(mosaic(ridge), PIXEL_M, TILE)).toBeNull()
  })

  it('judges a blob straddling the tile edge as a whole', () => {
    // Centre at the tile's right border: half lives in the neighbour.
    const mask = findSeaSpikes(mosaic(cone(TILE * 2, 96, 12, 1100)), PIXEL_M, TILE)
    expect(flagged(mask)).toBeGreaterThan(100)
  })

  it('does not flag fragments left by an early-exit mainland flood', () => {
    // Mainland touching the border with a tall, thin peninsula.
    const land = (x: number, y: number) =>
      x < 20 || (y > 90 && y < 100 && x < 110) ? 900 : 0
    expect(findSeaSpikes(mosaic(land), PIXEL_M, TILE)).toBeNull()
  })
})

describe('flattenSeaSpikes', () => {
  const encode = (h: number) => {
    const v = Math.round((h + 32768) * 256)
    return [v >> 16, (v >> 8) & 255, v & 255, 255]
  }

  it('writes 0 m into flagged pixels at the same zoom', () => {
    const tile = new Uint8ClampedArray([
      ...encode(900), ...encode(40), ...encode(40), ...encode(40),
    ])
    expect(flattenSeaSpikes(tile, new Uint8Array([1, 0, 0, 0]), 2)).toBe(true)
    expect(Array.from(terrariumHeights(tile))).toEqual([0, 40, 40, 40])
  })

  it('maps a child tile onto its ancestor mask with one-pixel dilation', () => {
    const tile = new Uint8ClampedArray(4 * 4 * 4)
    for (let i = 0; i < 16; i++) tile.set(encode(500), i * 4)
    // Ancestor 4×4 mask, child = top-left quadrant (shift 1), flag at (2,0):
    // dilation reaches child columns mapping to ancestor x = 1.
    const mask = new Uint8Array(16)
    mask[2] = 1
    expect(flattenSeaSpikes(tile, mask, 4, 1, 0, 0)).toBe(true)
    const h = terrariumHeights(tile)
    // Child x = 2,3 → ancestor x = 1 (dilated neighbour of 2); x = 0,1 → 0 (kept).
    expect(h[0]).toBe(500)
    expect(h[2]).toBe(0)
    expect(h[3]).toBe(0)
  })
})

describe('tileHasCoast', () => {
  it('needs both sea and land', () => {
    expect(tileHasCoast(new Float32Array([0, 0]))).toBe(false)
    expect(tileHasCoast(new Float32Array([200, 300]))).toBe(false)
    expect(tileHasCoast(new Float32Array([0, 300]))).toBe(true)
  })
})
