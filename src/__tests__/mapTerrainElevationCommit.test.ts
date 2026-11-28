import { describe, expect, it, vi } from 'vitest'
import {
  createMapElevationCommitScheduler,
  MAP_ELEVATION_COMMIT_DEBOUNCE_MS,
} from '../mapTerrainElevationCommit'

describe('createMapElevationCommitScheduler', () => {
  it('coalesces a sourcedata/idle burst into a single commit', () => {
    vi.useFakeTimers()
    const commit = vi.fn()
    const gate = createMapElevationCommitScheduler()

    for (let i = 0; i < 120; i++) gate.request(commit)

    expect(commit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(MAP_ELEVATION_COMMIT_DEBOUNCE_MS - 1)
    expect(commit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(commit).toHaveBeenCalledTimes(1)

    gate.dispose()
    vi.useRealTimers()
  })

  it('never commits while a camera gesture is active', () => {
    vi.useFakeTimers()
    const commit = vi.fn()
    const gate = createMapElevationCommitScheduler()

    gate.setGestureActive(true)
    for (let i = 0; i < 50; i++) gate.request(commit)
    vi.advanceTimersByTime(MAP_ELEVATION_COMMIT_DEBOUNCE_MS * 3)
    expect(commit).not.toHaveBeenCalled()

    gate.flushAfterGesture(commit)
    vi.advanceTimersByTime(MAP_ELEVATION_COMMIT_DEBOUNCE_MS)
    expect(commit).toHaveBeenCalledTimes(1)

    gate.dispose()
    vi.useRealTimers()
  })

  it('ignores sub-threshold height noise', () => {
    const gate = createMapElevationCommitScheduler()
    expect(gate.shouldApplyHeight(100, 100.4)).toBe(false)
    expect(gate.shouldApplyHeight(100, 101)).toBe(true)
    expect(gate.shouldApplyHeight(100, null)).toBe(false)
    gate.dispose()
  })
})
