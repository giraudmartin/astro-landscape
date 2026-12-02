import { describe, expect, it } from 'vitest'
import {
  MOVE_BASE_SPEED_MPS,
  MOVE_STEP_MULTIPLIERS,
  nextMoveStepMultiplier,
} from '../presets'

describe('move step multiplier', () => {
  it('starts at 4 m/s base speed and exposes ×1, ×2, ×4, ×10', () => {
    expect(MOVE_BASE_SPEED_MPS).toBe(4)
    expect(MOVE_STEP_MULTIPLIERS).toEqual([1, 2, 4, 10])
  })

  it('cycles 1 -> 2 -> 4 -> 10 -> 1', () => {
    expect(nextMoveStepMultiplier(1)).toBe(2)
    expect(nextMoveStepMultiplier(2)).toBe(4)
    expect(nextMoveStepMultiplier(4)).toBe(10)
    expect(nextMoveStepMultiplier(10)).toBe(1)
  })
})
