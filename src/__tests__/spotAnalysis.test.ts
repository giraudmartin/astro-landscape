import { describe, expect, it, vi } from 'vitest'
import { analyzeSection, clipScore, levels, sectionGrid, skyBlocked, spotScorer, targetBlocked, unknown } from '../spotAnalysis'

const site = { lat: 0, lon: 0 }
const preview = { rangeM: 30000, bearing: Math.PI, turn: 0, lonScale: 111320, partial: false, bands: [] }
const box = { offset: 1, vertical: 1, tolerance: 2 }
const score = (ground = (_north: number) => 0, azimuthDeg = 0, altitudeDeg = 1) =>
  spotScorer(site, site, preview, 1.7, box, (_, north) => ground(north),
    () => ({ azimuthDeg, altitudeDeg }))(1000, 0)

describe('section visibility', () => {
  it('covers a transverse kilometre with at most 50 m spacing', () => {
    const grid = sectionGrid(13, 2)
    expect(grid.rows * grid.cols).toBe(400)
    expect(grid.point(0, 0).distance).toBe(13000)
    expect(grid.point(grid.rows, grid.cols).distance).toBe(14000)
    expect(sectionGrid(0, 0.05).point(0, 0).distance).toBe(50)
  })

  it('samples a narrow visible interval and ignores the rest of the strip', () => {
    const sample = vi.fn(() => 4)
    const clipped = clipScore({ ...preview, bands: [
      { inner: 13001, outer: 13005, left: -0.02, right: 0.02 },
    ] }, sectionGrid(13, 2), sample)
    expect(clipped(13025, 0)).toBe(4)
    expect(sample).toHaveBeenCalledWith(13003, 0)
    expect(clipped(13075, 0)).toBe(0)
    expect(clipped(13025, 0.03)).toBe(0)
    expect(sample).toHaveBeenCalledTimes(1)
  })

  it('grades both tolerances, wrapping north', () => {
    expect(score()).toBe(levels)
    expect(score(undefined, 359)).toBe(levels / 2)
    expect(score(undefined, 357)).toBe(0)
    expect(score(undefined, 0, 2.5)).toBe(0)
  })

  it('rejects foreground and distant obstructions, distinguishing missing data', () => {
    expect(score(n => Math.abs(n + 23) < 4 ? 15 : 0)).toBe(targetBlocked)
    expect(score(n => n > 35000 ? 1200 : 0)).toBe(skyBlocked)
    expect(score(n => n > 3000 ? NaN : 0)).toBe(unknown)
    expect(score(() => NaN)).toBe(unknown)
  })

  it('distinguishes a hidden summit from a visible Moon above it at 20 km', () => {
    const check = (ridge: number) => spotScorer(site, site, preview, 1.7,
      { offset: 0.5, vertical: 0.5, tolerance: 0.5 },
      (_, north) => Math.abs(north) < 1 ? 3339 : Math.abs(north + 70) < 4 ? ridge : 693,
      () => ({ azimuthDeg: 0, altitudeDeg: 7.9 }))(20300, 0)
    expect(check(3350)).toBe(targetBlocked)
    expect(check(3300)).toBeGreaterThan(0)
  })

  it('scores the apparent crest only near the pin and still checks the sky', () => {
    const check = (gap: number, height: number, altitudeDeg = 9, vertical = 1) =>
      spotScorer(site, site, preview, 1.7, { ...box, vertical },
        (_, n) => Math.abs(n) < 1 ? 2400 : Math.abs(n + gap) < 4 ? height : 230,
        () => ({ azimuthDeg: 0, altitudeDeg }), true)(15500, 0)
    // The crest appears at 8.2°, about 0.2° above the desired position.
    expect(check(180, 2460)).toEqual({ ridgeScore: 7 })
    expect(check(350, 2460)).toBe(targetBlocked)
    expect(check(180, 2700)).toBe(skyBlocked)
    expect(check(180, 2460, 9, 0.15)).toBe(0)
  })

  it('keeps obstruction counts separate from heatmap intensities', () => {
    const queue: IdleRequestCallback[] = []
    vi.stubGlobal('window', {
      requestIdleCallback(callback: IdleRequestCallback) { return queue.push(callback) },
    })
    try {
      const publish = vi.fn()
      const grid = sectionGrid(20, 0.5)
      analyzeSection(grid, d => d < 20500 ? targetBlocked : skyBlocked, publish)
      while (queue.length) queue.shift()!({ didTimeout: false, timeRemaining: () => 2 })
      const heat = publish.mock.lastCall![0]
      expect(heat.valid).toBe(0)
      expect(heat.blockedTarget).toBe(grid.rows * grid.cols / 2)
      expect(heat.blockedSky).toBe(heat.blockedTarget)
      expect(heat.scores.every((n: number) => n === 0)).toBe(true)
    } finally { vi.unstubAllGlobals() }
  })

  it('cancels the next slice without publishing stale scores', () => {
    let run: IdleRequestCallback | undefined
    const cancelIdleCallback = vi.fn()
    vi.stubGlobal('window', {
      requestIdleCallback(callback: IdleRequestCallback) { run = callback; return 42 },
      cancelIdleCallback,
    })
    try {
      const publish = vi.fn()
      const cancel = analyzeSection(sectionGrid(13, 2), () => levels, publish)
      run!({ didTimeout: false, timeRemaining: () => 0 })
      expect(publish.mock.calls[0]![0].done).toBe(1)
      cancel()
      expect(cancelIdleCallback).toHaveBeenCalledWith(42)
      expect(publish).toHaveBeenCalledTimes(1)
    } finally { vi.unstubAllGlobals() }
  })
})
