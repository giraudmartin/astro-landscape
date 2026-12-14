import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { Refraction } from 'astronomy-engine'
import { liftOffset, liftScale, refractSkyRay, skyLiftUniform } from '../skyRefraction'
import { j2000ToNasaMapDirection } from '../celestialVectors'
import { getNasaCelestialToThreeLocalMatrix } from '../nightSky'
import { j2000ToHorizontal } from '../celestialObjects/position'

const rad = Math.PI / 180

describe('apparent sky', () => {
  it('keeps the WebGL lookup within half an arcsecond of normal refraction', () => {
    const data = skyLiftUniform.value.image.data as Float32Array
    expect(skyLiftUniform.value.image.width).toBeLessThanOrEqual(2048)
    let worst = 0
    for (let i = -90000; i <= 90000; i++) {
      const alt = i / 1000
      const x = liftOffset + liftScale * Math.sin(alt * rad) / (1 + Math.cos(alt * rad))
      const j = Math.floor(x)
      const lift = data[2 * j]! + (x - j) * data[2 * j + 1]!
      worst = Math.max(worst, Math.abs(lift / rad - Refraction('normal', alt)))
    }
    expect(worst * 3600).toBeLessThan(0.5)
  })

  it('inverts the normal model across the horizon and the former freeze angle', () => {
    const ray = new Vector3()
    for (let i = -9000; i <= 9000; i++) {
      const alt = i / 100
      const angle = (alt + Refraction('normal', alt)) * rad
      ray.set(0, Math.sin(angle), -Math.cos(angle))
      refractSkyRay(ray, true)
      expect(Math.atan2(ray.y, -ray.z) / rad).toBeCloseTo(alt, 6)
    }
    const angle = -89.97858 * rad
    ray.set(0, Math.sin(angle), -Math.cos(angle))
    refractSkyRay(ray, true)
    expect(Math.atan2(ray.y, -ray.z) / rad).toBeCloseTo(-89.97873449, 7)
  })

  it('aligns the M31 catalogue and NASA directions throughout a day', () => {
    for (let hour = 0; hour < 24; hour++) {
      const t = Date.UTC(2026, 11, 14, hour)
      const target = j2000ToHorizontal(0.712319, 41.269056, 57.38, 0, 0, t)
      const ray = j2000ToNasaMapDirection(0.712319, 41.269056)
        .applyMatrix4(getNasaCelestialToThreeLocalMatrix(new Date(t), 57.38, 0))
      const apparent = refractSkyRay(ray.clone())
      expect(Math.asin(apparent.y) / rad).toBeCloseTo(target.altitudeDeg, 6)
      expect((360 + Math.atan2(apparent.x, -apparent.z) / rad) % 360).toBeCloseTo(target.azimuthDeg, 6)
      expect(refractSkyRay(apparent, true).distanceTo(ray)).toBeLessThan(1e-9)
    }
  })

  it('lifts the horizon once and leaves vertical rays stable', () => {
    const ray = refractSkyRay(new Vector3(0, 0, -1))
    expect(Math.asin(ray.y) / rad).toBeCloseTo(0.483, 3)
    expect(refractSkyRay(new Vector3(0, 1, 0)).y).toBe(1)
    expect(refractSkyRay(new Vector3(0, -1, 0)).y).toBe(-1)
  })
})
