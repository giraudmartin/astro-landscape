import { PerspectiveCamera, ShaderMaterial } from 'three'
import { expect, it, vi } from 'vitest'
import { createNightSky } from '../nightSky'

vi.mock('../nasaSkyTiles', () => ({ loadNasaSkyTilesManifest: async () => null }))

it.each([true, false])('reveals brighter stars first at dusk and reverses at dawn (nakedEye=%s)', nakedEye => {
  const sky = createNightSky()
  const camera = new PerspectiveCamera(60, 1, 0.5, 500000)
  const { points, trails } = sky.vectors
  const uniforms = (points.material as ShaderMaterial).uniforms
  const frame = (sunAltitudeDeg: number) => {
    sky.update({
      utcMs: Date.UTC(2026, 6, 1), lat: 45, lon: 3, elevationM: 0,
      camera, nakedEye, sunAltitudeDeg, showMilkyWay: false,
    })
    const count = points.geometry.drawRange.count
    expect(trails.geometry.drawRange.count).toBe(2 * count)
    return { count, cutoff: uniforms.uTwilightCutoff.value, gain: uniforms.uOpacity.value, glow: uniforms.uGlow.value }
  }
  try {
    expect(frame(0).count).toBe(0)
    const early = frame(-3)
    expect(early.count).toBeGreaterThan(0)
    expect(early.cutoff).toBeLessThan(1)
    const before = frame(-4.23)
    const after = frame(-4.25)
    expect(after.gain - before.gain).toBeLessThan(0.01)
    expect(after.cutoff - before.cutoff).toBeLessThan(0.03)
    expect(after.count).toBeGreaterThan(early.count)
    const civil = frame(-6)
    expect(civil.cutoff).toBeGreaterThan(2)
    expect(civil.cutoff).toBeLessThan(4)
    expect(civil.glow).toBe(0)
    expect(frame(-7).glow).toBe(0)
    const dusk = frame(-9)
    expect(dusk.count).toBeGreaterThan(civil.count)
    const night = frame(-15)
    expect(dusk.glow).toBeGreaterThan(0)
    expect(dusk.glow).toBeLessThan(night.glow / 2)
    expect(frame(-11).glow).toBeCloseTo(night.glow / 2)
    expect(frame(-22).glow).toBe(night.glow)
    expect(frame(-9)).toEqual(dusk)
    expect(frame(-16)).toEqual(frame(-22))
    expect(frame(-6)).toEqual(civil)
    expect(frame(-3)).toEqual(early)
  } finally {
    sky.dispose()
  }
})
