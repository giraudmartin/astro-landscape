import { setPlMapOverlayOpacity } from '../lightPollution/plMapOverlay'
import { describe, expect, it, vi } from 'vitest'
import { opacityFromTrackClientY } from '../PlHeatmapControl'

const TRACK_H = 88
const PAD = 9

describe('opacityFromTrackClientY', () => {
  it('maps groove top to 100% and groove bottom to 0%', () => {
    expect(opacityFromTrackClientY(PAD, 0, TRACK_H)).toBeCloseTo(1, 5)
    expect(opacityFromTrackClientY(TRACK_H - PAD, 0, TRACK_H)).toBeCloseTo(
      0,
      5,
    )
  })

  it('maps groove midpoint to mid opacity (50%)', () => {
    const mid = PAD + (TRACK_H - 2 * PAD) / 2
    expect(opacityFromTrackClientY(mid, 0, TRACK_H)).toBeCloseTo(
      0.5,
      5,
    )
  })

  it('clamps past the groove ends', () => {
    expect(opacityFromTrackClientY(-20, 0, TRACK_H)).toBe(1)
    expect(opacityFromTrackClientY(TRACK_H + 40, 0, TRACK_H)).toBe(0)
  })
})

it('updates the PL layer while other sources are still loading', () => {
  const map = {
    isStyleLoaded: () => false,
    getLayer: () => ({}),
    setPaintProperty: vi.fn(),
  }
  for (const opacity of [1, 0.5, 0]) {
    expect(setPlMapOverlayOpacity(map as unknown as Parameters<typeof setPlMapOverlayOpacity>[0], opacity)).toBe(true)
    expect(map.setPaintProperty).toHaveBeenLastCalledWith('plMapOverlay', 'raster-opacity', opacity)
  }
})
