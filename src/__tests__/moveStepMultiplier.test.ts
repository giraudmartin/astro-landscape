import { describe, expect, it } from 'vitest'
import {
  MOVE_STEP_BASE_M,
  MOVE_STEP_MULTIPLIERS,
  nextMoveStepMultiplier,
} from '../presets'

describe('move step multiplier', () => {
  it('starts at 1m base step and exposes ×1, ×2, ×5, ×10', () => {
    expect(MOVE_STEP_BASE_M).toBe(1)
    expect(MOVE_STEP_MULTIPLIERS).toEqual([1, 2, 5, 10])
  })

  it('cycles 1 -> 2 -> 5 -> 10 -> 1', () => {
    expect(nextMoveStepMultiplier(1)).toBe(2)
    expect(nextMoveStepMultiplier(2)).toBe(5)
    expect(nextMoveStepMultiplier(5)).toBe(10)
    expect(nextMoveStepMultiplier(10)).toBe(1)
  })
})
