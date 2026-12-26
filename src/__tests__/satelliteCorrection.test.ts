import { describe, expect, it } from 'vitest'
import { satelliteCorrection } from '../satelliteCorrection'
import { DEFAULT_GROUND_NIGHT, readGroundNight } from '../skyLighting'

const sample = (...colors: number[][]) =>
  satelliteCorrection(new Uint8ClampedArray(colors.flatMap(rgb => [...rgb, 255])))

describe('automatic landscape settings', () => {
  it('keeps missing samples and legacy manual saturation neutral', () => {
    expect(sample([0, 0, 0], [255, 255, 255])).toEqual(DEFAULT_GROUND_NIGHT)
    expect(satelliteCorrection(new Uint8ClampedArray([80, 155, 90, 0]))).toEqual(DEFAULT_GROUND_NIGHT)
    expect(readGroundNight({ brightness: 0.8 })).toEqual({ ...DEFAULT_GROUND_NIGHT, brightness: 0.8 })
  })

  it('lifts dark terrain, protects bright snow and bounds contrast', () => {
    expect(sample([35, 35, 35])).toMatchObject({ brightness: 1.22, contrast: 1.14 })
    expect(sample([230, 230, 230]).brightness).toBe(0.78)
    expect(sample([20, 20, 20], [215, 215, 215]).contrast).toBe(0.86)
  })

  it('counteracts casts in muted midtones without whitening saturated terrain', () => {
    const muted = sample([120, 130, 100])
    expect(muted.temperature).toBeLessThan(0)
    expect(muted.tint).toBeGreaterThan(0)
    expect(muted.saturation).toBe(1)
    expect(sample([200, 105, 50])).toMatchObject({ temperature: 0, tint: 0, saturation: 0.88 })
  })
})
