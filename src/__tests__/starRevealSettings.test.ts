import { describe, expect, it } from 'vitest'
import type { ShaderMaterial, WebGLRenderer } from 'three'
import {
  createCelestialVectorLayers,
  starGlowMulForFov,
  starZoomBoostForFov,
} from '../celestialVectors'
import {
  STAR_MAG_TELE_DEFAULT,
  STAR_MAG_WIDE_DEFAULT,
  starMagLimitForFov,
} from '../starRevealSettings'

it('uses the drawing ratio for stars and trails and a fixed ratio for photo review', () => {
  const layers = createCelestialVectorLayers()
  try {
    const stars = (layers.points.material as ShaderMaterial).uniforms
    const trails = (layers.trails.material as ShaderMaterial).uniforms
    const draw = layers.points.onBeforeRender as unknown as (
      renderer: WebGLRenderer, scene: null, camera: { userData: { waterStarScale?: number } }
    ) => void
    const sky = { userData: {} }
    const mirror = { userData: { waterStarScale: 0.8 } }
    expect(trails.uPixelRatio).toBe(stars.uPixelRatio)
    for (const ratio of [2, 1.5, 1, 1.25]) {
      const renderer = { getPixelRatio: () => ratio } as WebGLRenderer
      layers.setView(72)
      draw(renderer, null, mirror)
      expect(stars.uPixelRatio.value).toBeCloseTo(ratio * 0.8)
      draw(renderer, null, sky)
      expect(stars.uPixelRatio.value).toBe(ratio)
      layers.setView(72, { photoCapture: true })
      draw(renderer, null, mirror)
      expect(stars.uPixelRatio.value).toBeCloseTo(1.6)
      draw(renderer, null, sky)
      expect(stars.uPixelRatio.value).toBe(2)
    }
  } finally {
    layers.dispose()
  }
})

describe('starZoomBoostForFov', () => {
  it('keeps tele / default sizing unchanged at and below 72°', () => {
    expect(starZoomBoostForFov(40)).toBeCloseTo(1, 5)
    expect(starZoomBoostForFov(8)).toBeCloseTo(3.4, 5)
    expect(starZoomBoostForFov(70)).toBeCloseTo(0.85, 5)
    expect(starZoomBoostForFov(72)).toBeCloseTo(0.85, 5)
    expect(starZoomBoostForFov(60)).toBeCloseTo(0.85, 5)
  })

  it('keeps shrinking past default FOV so heavy dezoom does not keep fat sprites', () => {
    const atDefault = starZoomBoostForFov(72)
    const at140 = starZoomBoostForFov(140)
    const at270 = starZoomBoostForFov(270)
    expect(at140).toBeLessThan(atDefault)
    expect(at270).toBeLessThan(at140)
    expect(at270).toBeGreaterThanOrEqual(0.2)
  })
})

describe('starGlowMulForFov', () => {
  it('keeps the default photo glow just below unit gain without changing zoom', () => {
    const layers = createCelestialVectorLayers()
    try {
      const { uGlow, uZoomBoost } = (layers.points.material as ShaderMaterial).uniforms
      layers.setView(72)
      const zoom = uZoomBoost.value
      for (const glow of [0, 0.65, 1]) {
        layers.setStarGlow(glow)
        expect(uGlow.value).toBeCloseTo(0.94 * glow / 0.65)
        expect(uZoomBoost.value).toBe(zoom)
      }
      layers.setView(180)
      expect(uGlow.value).toBeLessThan(1)
      layers.setView(72, { nakedEye: true })
      expect(uGlow.value).toBe(1)
    } finally {
      layers.dispose()
    }
  })

  it('leaves glow alone at default / tele FOV', () => {
    expect(starGlowMulForFov(40)).toBe(1)
    expect(starGlowMulForFov(72)).toBe(1)
  })

  it('holds glow through 120° and rejoins the panorama curve at 205°', () => {
    expect(starGlowMulForFov(120)).toBe(1)
    expect(starGlowMulForFov(130)).toBeGreaterThan(0.98)
    expect(starGlowMulForFov(162.5)).toBeCloseTo((1 + 72 / 162.5) / 2)
    expect(starGlowMulForFov(205)).toBeCloseTo(72 / 205)
    expect(starGlowMulForFov(270)).toBeCloseTo(0.3, 5)
  })
})

describe('starMagLimitForFov', () => {
  it('thins only the normal preview as the field widens', () => {
    const layers = createCelestialVectorLayers()
    try {
      const count = (fov: number, options = {}) => {
        layers.setView(fov, { limit: 7, ...options })
        return layers.points.geometry.drawRange.count
      }
      const full = count(40)
      expect(full).toBe(15598)
      expect(count(72)).toBeLessThan(full)
      expect(count(112)).toBeLessThan(count(72))
      expect(count(270)).toBeLessThan(count(112))
      expect(count(270, { nakedEye: true })).toBe(full)
      expect(count(270, { photoCapture: true })).toBe(full)
      expect(count(270, { zoomSpan: 0 })).toBe(full)
    } finally {
      layers.dispose()
    }
  })

  it.each([true, false])('combines moonlight and urban glow (nakedEye=%s)', nakedEye => {
    const layers = createCelestialVectorLayers()
    try {
      const count = (strength: number, up: number, magPenalty = 0) => {
        layers.moonContrast.value.set(Math.sqrt(1 - up * up), up, 0, strength)
        layers.setView(80, { nakedEye, limit: 7, magPenalty })
        const n = layers.points.geometry.drawRange.count
        expect(layers.trails.geometry.drawRange.count).toBe(2 * n)
        return n
      }
      const dark = count(0, 1)
      expect(count(1, -0.5)).toBe(dark)
      expect(count(1, 0)).toBe(dark)
      const full = count(1, 1)
      const quarter = count(0.5 ** 2.5, 1)
      expect(full).toBeLessThan(quarter)
      expect(quarter).toBeLessThan(dark)
      expect(count(1, 0.3)).toBeGreaterThan(full)
      const city = count(0, 1, 2)
      const both = count(1, 1, 2)
      expect(both).toBeLessThan(Math.min(city, full))
      expect(both / city).toBeGreaterThan(full / dark)
      expect(count(0, 1)).toBe(dark)
    } finally {
      layers.dispose()
    }
  })

  it('keeps the eye limit independent of zoom and applies light pollution', () => {
    expect(starMagLimitForFov(110, { nakedEye: true })).toBe(7)
    expect(starMagLimitForFov(8, { nakedEye: true, limit: 4, magPenalty: 1 })).toBe(6)
    expect(starMagLimitForFov(80, { nakedEye: true, limit: 4 })).toBe(7)
  })

  it('applies the normal cutoff to points and trails without changing Naked Eyes', () => {
    const layers = createCelestialVectorLayers()
    try {
      const geometry = layers.points.geometry
      const mags = Array.from(geometry.getAttribute('aMag').array)
      expect(mags.every((m, i) => !i || m >= mags[i - 1])).toBe(true)
      for (const limit of [7, 6, 6.5, 4]) {
        layers.setView(80, { limit, zoomSpan: 0 })
        expect(layers.trails.geometry.drawRange.count).toBe(geometry.drawRange.count * 2)
        expect(geometry.drawRange.count).toBe(mags.filter(m => m <= limit).length)
      }
      expect(mags.length).toBe(15598)
      layers.setView(80, { nakedEye: true, limit: 4 })
      expect(geometry.drawRange.count).toBe(15598)
    } finally {
      layers.dispose()
    }
  })

  it('uses density as the primary mag limit at wide FOV', () => {
    expect(starMagLimitForFov(120, { depth: 0 })).toBeCloseTo(
      STAR_MAG_WIDE_DEFAULT,
      10,
    )
    expect(starMagLimitForFov(120, { depth: 2 })).toBeCloseTo(
      STAR_MAG_TELE_DEFAULT,
      10,
    )
    expect(starMagLimitForFov(120, { depth: 1 })).toBeCloseTo(
      (STAR_MAG_WIDE_DEFAULT + STAR_MAG_TELE_DEFAULT) * 0.5,
      10,
    )
  })

  it('always raises the limit when density increases at wide FOV', () => {
    const sparse = starMagLimitForFov(180, { depth: 0 })
    const mid = starMagLimitForFov(180, { depth: 1 })
    const dense = starMagLimitForFov(180, { depth: 2 })
    expect(mid).toBeGreaterThan(sparse)
    expect(dense).toBeGreaterThan(mid)
  })

  it('lets zoom reveal more when density is low and zoomSpan is on', () => {
    const wide = starMagLimitForFov(100, { depth: 0, zoomSpan: 1 })
    const tele = starMagLimitForFov(8, { depth: 0, zoomSpan: 1 })
    expect(tele).toBeGreaterThan(wide)
  })

  it('keeps a flat limit when zoomSpan is 0', () => {
    const wide = starMagLimitForFov(100, { depth: 0.8, zoomSpan: 0 })
    const tele = starMagLimitForFov(8, { depth: 0.8, zoomSpan: 0 })
    expect(wide).toBeCloseTo(tele, 10)
  })

  it('applies light-pollution mag penalty without dropping below the floor', () => {
    const dark = starMagLimitForFov(100, { depth: 0, magPenalty: 0 })
    const city = starMagLimitForFov(100, { depth: 0, magPenalty: 2.2 })
    expect(dark).toBeCloseTo(STAR_MAG_WIDE_DEFAULT, 10)
    expect(city).toBeLessThan(dark)
    expect(city).toBeGreaterThanOrEqual(1.8)
  })
})
