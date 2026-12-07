import { describe, expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import {
  PANO_STRIP_TIERS,
  buildPanoStripJob,
  createPanoStripBuild,
  cylindricalAltitudeT,
  cylindricalViewHeight,
  cylindricalViewSample,
  equirectViewSample,
  masterPixel,
  panoStripMasterSize,
  panoStripPixelsPerDegree,
  panoStripSlicesPerFrame,
  sliceSampleUv,
  takePanoStripSlices,
  type PanoStripSlice,
} from '../panoStrip'
import {
  aimSliceCamera,
  sliceTargetSize,
  withRectilinearProjection,
} from '../panoStripPass'
import { getStageProjection, setStageProjection } from '../stelProjector'

describe('pano strip master', () => {
  it('covers +90° to −40° in three tiers that meet', () => {
    const los = PANO_STRIP_TIERS.map((tier) => tier.loDeg)
    const his = PANO_STRIP_TIERS.map((tier) => tier.hiDeg)
    expect(Math.min(...los)).toBe(-40)
    expect(Math.max(...his)).toBe(90)
    const byLo = [...PANO_STRIP_TIERS].sort((a, b) => a.loDeg - b.loDeg)
    for (let i = 1; i < byLo.length; i += 1) {
      expect(byLo[i]!.loDeg).toBe(byLo[i - 1]!.hiDeg)
    }
  })

  it('stores one column per azimuth step and one row per altitude step', () => {
    const { width, height } = panoStripMasterSize(5)
    expect(width).toBe(1800)
    expect(height).toBe(650)
    expect(masterPixel(0, 90, width, height)).toEqual({ x: 0, y: 0 })
    expect(masterPixel(180, 90, width, height).x).toBe(900)
    expect(masterPixel(0, -40, width, height).y).toBe(height - 1)
  })

  it('maps every row centre back to its row, including both end caps', () => {
    for (const ppd of [2, 3, 5]) {
      const { width, height } = panoStripMasterSize(ppd)
      for (let row = 0; row < height; row++) {
        const { altitudeDeg } = equirectViewSample(0, row + 0.5, width, height, 0)
        expect(masterPixel(0, altitudeDeg, width, height).y).toBe(row)
      }
    }
  })

  it.each(['draft', 'sharp'] as const)('covers every degree within its assigned %s slice', pass => {
    const job = buildPanoStripJob({ quality: 'high', phone: true, pass, startAzimuthDeg: 0 })
    const step = pass === 'draft' ? 60 : 30
    for (let az = 0; az < 360; az++) {
      const center = step * (Math.floor(az / step) + 0.5)
      const candidates = job.slices.filter(slice => slice.azimuthDeg === center)
      for (let alt = -40; alt <= 90; alt++) {
        if (!candidates.some(slice => sliceSampleUv(az, alt, slice))) {
          throw new Error(`Uncovered direction (${az}, ${alt})`)
        }
      }
    }
  })

  it('keeps a phone strip lighter than a desktop strip', () => {
    const phone = panoStripPixelsPerDegree({
      quality: 'high',
      phone: true,
      pass: 'sharp',
    })
    const desktop = panoStripPixelsPerDegree({
      quality: 'high',
      phone: false,
      pass: 'sharp',
    })
    expect(phone).toBe(3)
    expect(phone).toBeLessThan(desktop)
    const size = panoStripMasterSize(phone)
    expect(size.width * size.height * 4).toBeLessThanOrEqual(6 * 1024 * 1024)
    expect(panoStripSlicesPerFrame(true)).toBe(1)
    expect(panoStripSlicesPerFrame(false)).toBe(2)
  })
})

describe('pano strip slices', () => {
  it('samples the slice centre at UV 0.5 and the horizontal edge at u = 1', () => {
    const frame = {
      azimuthDeg: 90,
      elevDeg: 0,
      halfHDeg: 15,
      halfVDeg: 20,
      loDeg: -40,
      hiDeg: 40,
    }
    const center = sliceSampleUv(90, 0, frame)
    expect(center?.u).toBeCloseTo(0.5, 5)
    expect(center?.v).toBeCloseTo(0.5, 5)
    const edge = sliceSampleUv(105, 0, frame)
    expect(edge?.u).toBeCloseTo(1, 4)
    expect(sliceSampleUv(270, 0, frame)).toBeNull()
    expect(sliceSampleUv(90, 50, frame)).toBeNull()
  })

  it('builds 12 sharp slices and 6 draft slices per tier, horizon first', () => {
    const sharp = buildPanoStripJob({
      quality: 'high',
      phone: false,
      pass: 'sharp',
      startAzimuthDeg: 0,
    })
    const draft = buildPanoStripJob({
      quality: 'high',
      phone: false,
      pass: 'draft',
      startAzimuthDeg: 0,
    })
    expect(sharp.slices).toHaveLength(36)
    expect(draft.slices).toHaveLength(18)
    expect(sharp.slices[0]?.tier).toBe('horizon')
    expect(sharp.slices[0]?.azimuthDeg).toBe(15)
    expect(draft.ppd).toBeLessThanOrEqual(sharp.ppd)
  })

  it('starts on the slice under the current azimuth and walks outward', () => {
    const job = buildPanoStripJob({
      quality: 'standard',
      phone: false,
      pass: 'sharp',
      startAzimuthDeg: 90,
    })
    expect(job.slices[0]?.azimuthDeg).toBe(105)
    const next = job.slices[1]?.azimuthDeg ?? 0
    const third = job.slices[2]?.azimuthDeg ?? 0
    expect(Math.min(
      Math.abs(next - 105),
      360 - Math.abs(next - 105),
    )).toBe(30)
    expect(Math.min(
      Math.abs(third - 105),
      360 - Math.abs(third - 105),
    )).toBe(30)
  })

  it('paints at most two slices per take, draft before sharp', () => {
    const initial = createPanoStripBuild({
      quality: 'medium',
      phone: false,
      startAzimuthDeg: 0,
    })
    let build = initial
    const got: PanoStripSlice[] = []
    let guard = 0
    while (build.phase !== 'done' && guard < 80) {
      const step = takePanoStripSlices(build, 10)
      expect(step.slices.length).toBeLessThanOrEqual(2)
      got.push(...step.slices)
      build = step.build
      guard += 1
    }
    expect(build.phase).toBe('done')
    expect(got.slice(0, initial.draft.slices.length)).toEqual(initial.draft.slices)
    expect(got.slice(initial.draft.slices.length)).toEqual(initial.sharp.slices)
  })
})

describe('cylindrical view', () => {
  it('keeps verticals straight and matches horizon degrees to azimuth degrees', () => {
    const viewW = 3600
    const viewH = cylindricalViewHeight(viewW)
    const top = cylindricalViewSample(400, 20, viewW, viewH, 10)
    const bottom = cylindricalViewSample(400, viewH - 20, viewW, viewH, 10)
    expect(top.azimuthDeg).toBeCloseTo(bottom.azimuthDeg, 5)
    const y0 = cylindricalAltitudeT(0) * viewH
    const y1 = cylindricalAltitudeT(1) * viewH
    expect(Math.abs(y0 - y1)).toBeCloseTo(viewW / 360, 1)
    const horizon = cylindricalAltitudeT(0) - cylindricalAltitudeT(1)
    const high = cylindricalAltitudeT(50) - cylindricalAltitudeT(51)
    expect(high).toBeGreaterThan(horizon * 2)
  })

  it('reads equirectangular height in proportion to degrees, zenith at the top', () => {
    const sample = equirectViewSample(500, 0, 1000, 400, 40)
    expect(sample.altitudeDeg).toBeCloseTo(90, 5)
    expect(sample.azimuthDeg).toBeCloseTo(40, 5)
    const foot = equirectViewSample(500, 400, 1000, 400, 40)
    expect(foot.altitudeDeg).toBeCloseTo(-40, 5)
    const mid = equirectViewSample(500, 200, 1000, 400, 40)
    expect(mid.altitudeDeg).toBeCloseTo(25, 5)
  })
})

describe('rectilinear slice camera', () => {
  it('aims with the immersive look and restores the stage projection', () => {
    const previous = getStageProjection()
    setStageProjection('stereographic')
    try {
      let inside: string | null = null
      expect(() =>
        withRectilinearProjection(() => {
          inside = getStageProjection()
          throw new Error('stop')
        }),
      ).toThrow('stop')
      expect(inside).toBe('rectilinear')
      expect(getStageProjection()).toBe('stereographic')
    } finally {
      setStageProjection(previous)
    }

    const camera = new PerspectiveCamera()
    aimSliceCamera(camera, new Vector3(0, 10, 0), {
      azimuthDeg: 90,
      elevDeg: 0,
      halfHDeg: 15,
      halfVDeg: 20,
    })
    const dir = new Vector3()
    camera.getWorldDirection(dir)
    expect(dir.x).toBeCloseTo(1, 5)
    expect(dir.y).toBeCloseTo(0, 5)
    expect(dir.z).toBeCloseTo(0, 5)
    expect(camera.fov).toBe(40)
    const size = sliceTargetSize(
      { halfHDeg: 15, halfVDeg: 42 },
      4,
      512,
    )
    expect(size.width).toBeLessThanOrEqual(512)
    expect(size.height).toBeLessThanOrEqual(512)
  })
})
