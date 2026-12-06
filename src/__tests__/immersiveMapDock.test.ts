import { describe, expect, it } from 'vitest'
import { horizontalFovDeg } from '../immersiveViewBridge'
import {
  bearingDeg,
  conePolygon,
  distanceM,
  occlusionPadding,
  offsetLngLat,
} from '../immersiveMapDock'
import {
  clampLargeWidthFrac,
  clampMiniWidthPx,
  nextDesktopMapMode,
  normalizeImmersiveMap,
} from '../immersiveMapSettings'

describe('horizontalFovDeg', () => {
  it('rectilinear widens with aspect like a perspective camera', () => {
    expect(horizontalFovDeg(60, 1, 'rectilinear')).toBeCloseTo(60, 6)
    expect(horizontalFovDeg(60, 16 / 9, 'rectilinear')).toBeCloseTo(91.5, 1)
  })

  it('stereographic follows r = 2 tan(theta/2) and caps at 360', () => {
    expect(horizontalFovDeg(120, 1, 'stereographic')).toBeCloseTo(120, 6)
    const narrow = horizontalFovDeg(270, 0.71, 'stereographic')
    const wide = horizontalFovDeg(270, 1.78, 'stereographic')
    expect(narrow).toBeLessThan(wide)
    expect(wide).toBeLessThanOrEqual(360)
    expect(horizontalFovDeg(270, 4, 'stereographic')).toBeLessThanOrEqual(360)
  })

  it('narrow docked stage (portrait-ish aspect) stays finite and positive', () => {
    for (const vfov of [72, 120, 185, 270]) {
      for (const aspect of [0.45, 0.71, 1.07]) {
        const h = horizontalFovDeg(vfov, aspect, 'stereographic')
        expect(Number.isFinite(h)).toBe(true)
        expect(h).toBeGreaterThan(0)
        expect(h).toBeLessThanOrEqual(360)
      }
    }
  })
})

describe('dock geometry', () => {
  it('bearing and offset round-trip', () => {
    const [lon, lat] = offsetLngLat(45.83, 6.86, 120, 2500)
    expect(bearingDeg(45.83, 6.86, lat, lon)).toBeCloseTo(120, 0)
    expect(distanceM(45.83, 6.86, lat, lon)).toBeCloseTo(2500, -1)
  })

  it('cone is a sector below 360 and a closed disc at 360', () => {
    const sector = conePolygon(45, 6, 90, 60, 1000).coordinates[0]!
    expect(sector[0]).toEqual([6, 45])
    expect(sector[sector.length - 1]).toEqual(sector[0])
    const disc = conePolygon(45, 6, 90, 360, 1000).coordinates[0]!
    expect(disc[0]).not.toEqual([6, 45])
    expect(disc[disc.length - 1]).toEqual(disc[0])
  })
})

describe('occlusionPadding', () => {
  const map = { left: 0, top: 0, right: 640, bottom: 900 }
  const rect = (left: number, top: number, right: number, bottom: number) => ({
    left,
    top,
    right,
    bottom,
  })

  it('pushes the cheapest edge for each chrome rect over the map', () => {
    const pad = occlusionPadding(map, [
      rect(12, 12, 1588, 57), // full-width top bar
      rect(12, 333, 75, 567), // pitch ruler
      rect(12, 810, 240, 890), // help text, bottom-left
      rect(440, 615, 1160, 884), // timeline straddling the dock edge
      rect(1444, 730, 1588, 884), // move pad, off the map
    ])
    expect(pad).toEqual({ top: 57, right: 200, bottom: 90, left: 75 })
  })

  it('caps each axis so a usable zone always remains', () => {
    const pad = occlusionPadding(map, [rect(0, 0, 500, 300), rect(300, 600, 640, 900)], 0.6)
    expect(pad.left + pad.right).toBeLessThanOrEqual(640 * 0.6 + 1)
    expect(pad.top + pad.bottom).toBeLessThanOrEqual(900 * 0.6 + 1)
  })

  it('ignores full-screen layers and rects outside the map', () => {
    expect(occlusionPadding(map, [rect(0, 0, 1600, 900), rect(700, 0, 900, 50)])).toEqual({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    })
  })
})

describe('immersive map settings', () => {
  it('normalizes junk to defaults and clamps sizes', () => {
    const s = normalizeImmersiveMap({ desktopMode: 'x', largeWidthFrac: 9, miniWidthPx: 10 })
    expect(s.desktopMode).toBe('hidden')
    expect(s.largeWidthFrac).toBe(clampLargeWidthFrac(9))
    expect(s.miniWidthPx).toBe(clampMiniWidthPx(10))
    expect(clampMiniWidthPx(10)).toBe(200)
    expect(clampMiniWidthPx(999)).toBe(400)
  })

  it('cycles hidden, mini, large', () => {
    expect(nextDesktopMapMode('hidden')).toBe('mini')
    expect(nextDesktopMapMode('mini')).toBe('large')
    expect(nextDesktopMapMode('large')).toBe('hidden')
  })
})
