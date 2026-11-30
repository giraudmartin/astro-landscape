import { describe, expect, it } from 'vitest'
import {
  MARKER_COACH_MIN_ZOOM,
  shouldTriggerMarkerCoach,
} from '../onboarding/coach/coachTriggers'

const viewport = { width: 1280, height: 800 }
const center = { x: 640, y: 400 }

describe('shouldTriggerMarkerCoach', () => {
  it('waits until the user zooms in on the marker', () => {
    expect(shouldTriggerMarkerCoach(MARKER_COACH_MIN_ZOOM - 0.5, center, viewport)).toBe(false)
    expect(shouldTriggerMarkerCoach(MARKER_COACH_MIN_ZOOM, center, viewport)).toBe(true)
  })

  it('requires the marker to be on screen, away from the edges', () => {
    expect(shouldTriggerMarkerCoach(14, null, viewport)).toBe(false)
    expect(shouldTriggerMarkerCoach(14, { x: 10, y: 400 }, viewport)).toBe(false)
    expect(shouldTriggerMarkerCoach(14, { x: 640, y: 790 }, viewport)).toBe(false)
    expect(shouldTriggerMarkerCoach(14, { x: -200, y: 400 }, viewport)).toBe(false)
  })

  it('rejects non-finite input', () => {
    expect(shouldTriggerMarkerCoach(Number.NaN, center, viewport)).toBe(false)
    expect(shouldTriggerMarkerCoach(14, { x: Number.NaN, y: 1 }, viewport)).toBe(false)
  })
})
