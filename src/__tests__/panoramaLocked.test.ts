import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PhotoFrameOverlay } from '../PhotoFrameOverlay'
import { DEFAULT_PANORAMA_PLAN, panoramaHeadRangeDeg } from '../panorama'
import { getStageProjection, setStageProjection } from '../stelProjector'

describe('locked panorama', () => {
  it.each([89, 90, 91])('keeps the visible sensor edge at yaw %s', (yaw) => {
    const previous = getStageProjection()
    try {
      setStageProjection('rectilinear')
      const html = renderToStaticMarkup(PhotoFrameOverlay({
        stageW: 1440, stageH: 900, stageVfovDeg: 110,
        opticalHfovDeg: 84, opticalVfovDeg: 62,
        orientation: 'landscape', frameMode: 'pano',
        panorama: { ...DEFAULT_PANORAMA_PLAN, columns: 1, rows: 1 },
        worldLock: { locked: true, lockYawDeg: 0, lockPitchDeg: 0,
          lookYawDeg: yaw, lookPitchDeg: 0 },
      }))
      expect(html).toMatch(/<mask[^>]*>.*?<polygon/)
      expect(html).toContain('<polyline')
    } finally {
      setStageProjection(previous)
    }
  })

  it.each([-80, 80])('retains the row spacing at pitch %s', (centerPitchDeg) => {
    const range = panoramaHeadRangeDeg({ centerYawDeg: 0, centerPitchDeg,
      opticalHFovDeg: 24, opticalVFovDeg: 16, columns: 21, rows: 7, overlapPercent: 30 })
    expect(range.pitchStartDeg).toBeLessThanOrEqual(89)
    expect(range.pitchEndDeg).toBeGreaterThanOrEqual(-89)
    expect(range.pitchStartDeg - range.pitchEndDeg).toBeCloseTo(6 * 11.2)
  })

  it('draws a legacy spherical plan with the optical frustum', () => {
    const previous = getStageProjection()
    try {
      setStageProjection('rectilinear')
      const html = renderToStaticMarkup(PhotoFrameOverlay({
        stageW: 1440, stageH: 900, stageVfovDeg: 110,
        opticalHfovDeg: 84, opticalVfovDeg: 62,
        orientation: 'landscape', frameMode: 'pano',
        panorama: {
          ...DEFAULT_PANORAMA_PLAN,
          columns: 2,
          rows: 1,
          projectionMode: 'spherical' as unknown as 'optical',
        },
        worldLock: { locked: true, lockYawDeg: 0, lockPitchDeg: 0,
          lookYawDeg: 0, lookPitchDeg: 0 },
      }))
      expect(html).toContain('<polyline')
      expect(html).toContain('<polygon')
    } finally {
      setStageProjection(previous)
    }
  })
})
