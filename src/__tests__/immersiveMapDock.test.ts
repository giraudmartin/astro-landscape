import { describe, expect, it } from 'vitest'
import { groundViewSpanDeg, horizontalFovDeg } from '../immersiveViewBridge'
import {
  bearingDeg,
  coneAnnulusPolygon,
  conePolygon,
  coneSoftGradientCollection,
  coneSoftOpacityAt,
  distanceM,
  occlusionPadding,
  placeLabels,
  offsetLngLat,
  nearestSnapTarget,
} from '../immersiveMapDock'
import {
  clampLargeWidthFrac,
  clampMiniWidthPx,
  nextDesktopMapMode,
  nextPhoneMapMode,
  normalizeImmersiveMap,
  phoneMapMode,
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

describe('groundViewSpanDeg', () => {
  it('keeps screen HFOV near the horizon', () => {
    expect(groundViewSpanDeg(90, 72, -2)).toBeCloseTo(90, 5)
    expect(groundViewSpanDeg(120, 60, 5)).toBeCloseTo(120, 5)
  })

  it('opens toward a full circle when looking at the feet (sphere)', () => {
    const span = groundViewSpanDeg(100, 200, -80)
    expect(span).toBeGreaterThan(200)
    expect(groundViewSpanDeg(90, 220, -85)).toBe(360)
  })

  it('also wraps when zenith sits deep in the frame', () => {
    expect(groundViewSpanDeg(90, 200, 80)).toBeGreaterThan(200)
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

  it('soft FOV opacity matches prototype 02 stops', () => {
    expect(coneSoftOpacityAt(0)).toBeCloseTo(0.16, 5)
    expect(coneSoftOpacityAt(0.5)).toBeCloseTo(0.07, 5)
    expect(coneSoftOpacityAt(1)).toBeCloseTo(0, 5)
    expect(coneSoftOpacityAt(0.25)).toBeCloseTo(0.115, 3)
  })

  it('soft FOV gradient is nested solid sectors, outside then inside', () => {
    const fc = coneSoftGradientCollection(45, 6, 90, 60, 1000, 8)
    expect(fc.features.length).toBeGreaterThan(3)
    const opacities = fc.features.map((f) => f.properties?.opacity as number)
    // First feature is the outermost (fainter); last is innermost (stronger).
    expect(opacities[0]!).toBeLessThan(opacities[opacities.length - 1]!)
    const outer = fc.features[0]!.geometry as {
      type: string
      coordinates: Array<Array<[number, number]>>
    }
    const inner = fc.features[fc.features.length - 1]!.geometry as {
      type: string
      coordinates: Array<Array<[number, number]>>
    }
    expect(outer.type).toBe('Polygon')
    expect(inner.coordinates[0]!.length).toBeLessThanOrEqual(outer.coordinates[0]!.length + 2)
    const annulus = coneAnnulusPolygon(45, 6, 90, 60, 400, 1000).coordinates[0]!
    expect(annulus[0]).toEqual(annulus[annulus.length - 1])
    expect(annulus[0]).not.toEqual([6, 45])
  })
})

describe('placeLabels', () => {
  const zone = { left: 100, top: 50, right: 600, bottom: 800 }
  const box = (x: number, y: number, azimuthDeg: number | null) => ({ x, y, w: 120, h: 40, azimuthDeg })

  it('puts the label past the ray tip, away from the tripod', () => {
    const [east, north, southWest] = placeLabels(
      [box(400, 400, 90), box(350, 200, 0), box(250, 600, 225)],
      zone,
    )
    expect(east).toEqual({ x: 406, y: 380 })
    expect(north).toEqual({ x: 290, y: 154 })
    expect(southWest).toEqual({ x: 124, y: 606 })
  })

  it('keeps labels inside the free zone', () => {
    const [west, south] = placeLabels([box(110, 300, 270), box(300, 790, 180)], zone)
    expect(west!.x).toBe(100)
    expect(south!.y).toBe(760)
  })

  it('steps around chrome over the map, other side first', () => {
    const timeline = { left: 400, top: 300, right: 600, bottom: 800 }
    const [east] = placeLabels([box(400, 400, 90)], zone, [timeline])
    expect(east).toEqual({ x: 274, y: 380 })
  })

  it('never overlaps two labels', () => {
    const spots = placeLabels(
      [box(400, 400, 90), box(402, 404, 92), box(401, 398, 88), box(399, 402, 91)],
      zone,
    )
    for (let i = 0; i < spots.length; i += 1) {
      for (let j = i + 1; j < spots.length; j += 1) {
        const a = spots[i]!
        const b = spots[j]!
        const overlap = Math.abs(a.x - b.x) < 120 && Math.abs(a.y - b.y) < 40
        expect(overlap).toBe(false)
      }
    }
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
  it('normalizes junk to defaults and locks the square mini', () => {
    const s = normalizeImmersiveMap({ desktopMode: 'x', largeWidthFrac: 9, miniWidthPx: 10 })
    expect(s.desktopMode).toBe('hidden')
    expect(s.largeWidthFrac).toBe(clampLargeWidthFrac(9))
    expect(s.miniWidthPx).toBe(210)
    expect(s.miniCorner).toBe('bl')
    expect(s.phoneOpen).toBe(false)
    expect(clampMiniWidthPx(10)).toBe(200)
    expect(clampMiniWidthPx(999)).toBe(400)
  })

  it('restores a legacy phoneOpen flag as large', () => {
    const s = normalizeImmersiveMap({ phoneOpen: true })
    expect(s.desktopMode).toBe('large')
    expect(s.phoneOpen).toBe(true)
  })

  it('cycles hidden, mini, large', () => {
    expect(nextDesktopMapMode('hidden')).toBe('mini')
    expect(nextDesktopMapMode('mini')).toBe('large')
    expect(nextDesktopMapMode('large')).toBe('hidden')
  })

  it('phone skips the mini: saved mini reads hidden, toggle is hidden ↔ large', () => {
    expect(phoneMapMode('mini')).toBe('hidden')
    expect(phoneMapMode('large')).toBe('large')
    expect(nextPhoneMapMode('hidden')).toBe('large')
    expect(nextPhoneMapMode('mini')).toBe('large')
    expect(nextPhoneMapMode('large')).toBe('hidden')
  })
})

describe('nearestSnapTarget', () => {
  // 1 px per 1e-5 deg, origin at (0, 0).
  const map = {
    project: ([lon, lat]: [number, number]) => ({ x: lon * 1e5, y: -lat * 1e5 }),
  } as Parameters<typeof nearestSnapTarget>[0]
  const a = { lat: 0, lon: 0, name: 'A' }
  const b = { lat: 0, lon: 0.0003, name: 'B' }

  it('snaps a drop within the radius onto the saved spot', () => {
    expect(nearestSnapTarget(map, [a, b], 10, 10, 22)).toBe(a)
  })

  it('keeps the free drop outside the radius', () => {
    expect(nearestSnapTarget(map, [a, b], 15, 0, 10)).toBeNull()
  })

  it('picks the closest spot when two are in range', () => {
    expect(nearestSnapTarget(map, [a, b], 20, 0, 22)).toBe(b)
  })
})
