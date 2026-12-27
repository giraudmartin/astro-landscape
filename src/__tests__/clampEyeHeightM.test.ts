import { describe, expect, it } from 'vitest'
import {
  EYE_HEIGHT_MIN_M,
  TRIPOD_HEIGHT_M,
  clampEyeHeightM,
} from '../presets'

describe('clampEyeHeightM', () => {
  it('maps null / undefined / non-finite to tripod default (1.7 m)', () => {
    expect(TRIPOD_HEIGHT_M).toBe(1.7)
    expect(clampEyeHeightM(null)).toBe(1.7)
    expect(clampEyeHeightM(undefined)).toBe(1.7)
    expect(clampEyeHeightM(Number.NaN)).toBe(1.7)
    expect(clampEyeHeightM(Number.POSITIVE_INFINITY)).toBe(1.7)
  })

  it('floors anything below 10 cm (incl. 0 and negative) at 10 cm', () => {
    expect(EYE_HEIGHT_MIN_M).toBe(0.1)
    expect(clampEyeHeightM(0)).toBe(0.1)
    expect(clampEyeHeightM(-2)).toBe(0.1)
    expect(clampEyeHeightM(0.05)).toBe(0.1)
    expect(clampEyeHeightM(0.099)).toBe(0.1)
  })

  it('keeps valid heights at or above 10 cm', () => {
    expect(clampEyeHeightM(0.1)).toBe(0.1)
    expect(clampEyeHeightM(0.5)).toBe(0.5)
    expect(clampEyeHeightM(1)).toBe(1)
    expect(clampEyeHeightM(1.7)).toBe(1.7)
    expect(clampEyeHeightM(12)).toBe(12)
  })
})
