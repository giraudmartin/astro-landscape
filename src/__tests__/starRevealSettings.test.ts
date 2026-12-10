import { describe, expect, it } from 'vitest'
import {
  starGlowMulForFov,
  starZoomBoostForFov,
} from '../celestialVectors'
import {
  STAR_MAG_TELE_DEFAULT,
  STAR_MAG_WIDE_DEFAULT,
  starMagLimitForFov,
} from '../starRevealSettings'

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
  it('leaves glow alone at default / tele FOV', () => {
    expect(starGlowMulForFov(40)).toBe(1)
    expect(starGlowMulForFov(72)).toBe(1)
  })

  it('pulls bloom down only when heavily dezoomed', () => {
    expect(starGlowMulForFov(160)).toBeLessThan(0.55)
    expect(starGlowMulForFov(270)).toBeCloseTo(0.3, 5)
  })
})

describe('starMagLimitForFov', () => {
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
