import { describe, expect, it } from 'vitest'
import { BufferAttribute } from 'three'
import { coversTarget, gridHeight, targetGeometry, targetHeight, targetWeight } from '../targetTerrain'
import { needsTargetTerrain, TargetTileCache } from '../localTerrainMesh'
import { sampleAlignmentHorizon } from '../alignmentSearch'

describe('terrain around the landscape target', () => {
  it('bounds retained elevation and imagery together and counts reused keys only once', () => {
    const cache = new TargetTileCache(45.3732, -121.6992)
    const tile = new ArrayBuffer(16)
    const height = { base: 50, step: 0, samples: null }
    for (let i = 0; i < 10; i++) cache.remember(cache.imagery, 'a', tile, 1024 ** 2)
    cache.remember(cache.heights, 'b', height, 15 * 1024 ** 2)
    cache.remember(cache.imagery, 'c', tile, 16)
    expect(cache.heights.get('b')).toBe(height)
    expect(cache.imagery.get('a')).toBe(tile)
    expect(cache.imagery.has('c')).toBe(false)
  })

  it('keeps a single fine core for small edits, measured from its original centre', () => {
    const center = { east: 79000, north: 500 }
    expect(coversTarget(center, center)).toBe(true)
    expect(coversTarget(center, { east: 79150, north: 300 })).toBe(true)
    expect(coversTarget(center, { east: 79151, north: 300 })).toBe(false)
    expect(coversTarget(center, { east: 78749, north: 500 })).toBe(false)
  })

  it('detects a narrow ridge just in front of a distant summit', () => {
    const ridge = (_e: number, n: number) => Math.abs(n - 78995) < 1 ? 2500 : 0
    const eye = { x: 0, y: 0, z: 0 }
    expect(sampleAlignmentHorizon(ridge, eye, 0, 79000, 79000, true)).toBeGreaterThan(1.8)
  })
  it('skips the near disc and incomplete horizon coverage', () => {
    expect(needsTargetTerrain(4000, 3000)).toBe(false)
    expect(needsTargetTerrain(79000, 0)).toBe(true)
    expect(needsTargetTerrain(200, 299900)).toBe(false)
  })

  it('retains three kilometres and returns smoothly to the parent ring', () => {
    expect(targetWeight(0)).toBe(1)
    expect(targetWeight(3000)).toBe(1)
    expect(targetWeight(4000)).toBeCloseTo(0.5)
    expect(targetWeight(5000)).toBe(0)
    expect(targetWeight(5500)).toBe(0)
  })

  it('matches both triangles of the original mesh at the join', () => {
    const grid = new BufferAttribute(new Float32Array([
      -1, 0, 1, 1, 10, 1, -1, 20, -1, 1, 50, -1,
    ]), 3)
    expect(gridHeight(grid, 1, -0.5, -0.5)).toBe(7.5)
    expect(gridHeight(grid, 1, 0, 0)).toBe(15)
    expect(gridHeight(grid, 1, 0.5, 0.5)).toBe(32.5)
    expect(gridHeight(grid, 1, 1, 1)).toBe(50)
    const missing = new Uint8Array([1, 0, 0, 0])
    expect(gridHeight(grid, 1, -0.5, -0.5, missing)).toBeNaN()
    expect(gridHeight(grid, 1, 0.5, 0.5, missing)).toBe(32.5)
  })

  it('puts a vertex exactly on the target and maps north to the top', async () => {
    const g = await targetGeometry(79000, 3000, (e,n) => e - n,
      new AbortController().signal, async () => {})
    const p = g.getAttribute('position'), uv = g.getAttribute('uv')
    const c = (p.count - 1) / 2
    expect([p.getX(c), p.getY(c), p.getZ(c)]).toEqual([79000, 76000, -3000])
    expect(p.getX(c + 1) - p.getX(c)).toBe(5)
    for (const x of [-4999, -3020, -2999, -1500, -1200, -505, -500, 0, 3, 514, 1050, 1501, 4567, 5000]) {
      expect(targetHeight(p, x, 12)).toBeCloseTo(76000 + x - 12)
    }
    for (const [offset, step] of [[100, 20], [150, 50], [180, 100]] as const) {
      expect(p.getX(c + offset + 1) - p.getX(c + offset)).toBe(step)
    }
    expect(uv.getY(c + Math.sqrt(p.count))).toBeLessThan(0.5)
    expect(g.index!.count / 3).toBeLessThan(330000)
    g.dispose()
  })

  it('does not sample a cancelled target', async () => {
    const cancel = new AbortController()
    cancel.abort()
    await expect(targetGeometry(0, 0, () => { throw Error('unexpected sample') },
      cancel.signal, async () => {})).rejects.toMatchObject({ name: 'AbortError' })
  })
})
