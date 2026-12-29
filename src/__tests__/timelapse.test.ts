import { describe, expect, it } from 'vitest'
import {
  clampTimelapseIntervalS,
  adjustRail,
  formatTimelapseVideoSeconds,
  hasTimelapseFraming,
  motionAtShot,
  timelapsePanDeg,
  normalizeTimelapsePlan,
  SIDEREAL_DEG_PER_S,
  timelapseCameraRollFromFrameDeg,
  timelapseFieldRollDeg,
  timelapsePreviewFrameDelayMs,
  timelapseRuleOf500PoseS,
  timelapseShotCount,
  timelapseShotUtcMs,
  timelapseStarTrailArcRad,
  timelapseVideoSeconds,
} from '../timelapse'
import * as THREE from 'three'
import { parallacticAngleRad } from '../moonGlobe'
import {
  horizontalToJ2000,
  j2000ToHorizontal,
} from '../celestialObjects/position'

describe('timelapseShotCount / video', () => {
  it('matches the prototype defaults: 120 min / 25 s → 288 images, 11.5 s @ 25 fps', () => {
    const shots = timelapseShotCount(120, 25)
    expect(shots).toBe(288)
    expect(timelapseVideoSeconds(shots, 25)).toBeCloseTo(11.52, 5)
    expect(formatTimelapseVideoSeconds(11.52)).toBe('11.5 s')
  })

  it('keeps at least one image for a short window', () => {
    expect(timelapseShotCount(1, 3600)).toBe(1)
  })
})

describe('clampTimelapseIntervalS', () => {
  it('never drops below pose length', () => {
    expect(clampTimelapseIntervalS(10, 20)).toBe(20)
    expect(clampTimelapseIntervalS(30, 20)).toBe(30)
  })
})

describe('normalizeTimelapsePlan', () => {
  it('allows six hours and keeps the interval and duration long enough', () => {
    const plan = normalizeTimelapsePlan({ poseS: 21600, intervalS: 25, durationMin: 120 })
    expect(plan.poseS).toBe(21600)
    expect(plan.intervalS).toBe(21600)
    expect(plan.durationMin).toBe(360)
    expect(timelapseStarTrailArcRad(plan.poseS, 'fixed') * 180 / Math.PI).toBeCloseTo(90.246, 2)
    expect(timelapseStarTrailArcRad(plan.poseS, 'equatorial')).toBe(0)
  })
  it('fills defaults for missing / garbage input', () => {
    const plan = normalizeTimelapsePlan({ poseS: 'nope', support: 'wormhole' })
    expect(plan.poseS).toBe(20)
    expect(plan.support).toBe('fixed')
    expect(plan.intervalS).toBeGreaterThanOrEqual(plan.poseS)
  })
})

describe('timelapsePreviewFrameDelayMs', () => {
  it('uses playback fps for short sequences', () => {
    expect(timelapsePreviewFrameDelayMs(25, 25)).toBeCloseTo(40, 5)
  })

  it('speeds up very long sequences to finish within ~20 s', () => {
    const delay = timelapsePreviewFrameDelayMs(2000, 25)
    expect(delay).toBeLessThan(1000 / 25)
    expect(delay * 2000).toBeCloseTo(20_000, 0)
  })
})

describe('timelapseShotUtcMs', () => {
  it('steps by interval seconds', () => {
    const t0 = Date.UTC(2024, 11, 15, 22, 0, 0)
    expect(timelapseShotUtcMs(t0, 25, 0)).toBe(t0)
    expect(timelapseShotUtcMs(t0, 25, 2)).toBe(t0 + 50_000)
  })
})

describe('horizontalToJ2000 (equatorial lock)', () => {
  it('round-trips Sirius look centre within ~0.3°', () => {
    const utcMs = Date.UTC(2024, 11, 15, 22, 0, 0)
    const lat = 48.8566
    const lon = 2.3522
    const elev = 35
    const raHours = 6.752481
    const decDeg = -16.716116
    const hor = j2000ToHorizontal(raHours, decDeg, lat, lon, elev, utcMs)
    const eq = horizontalToJ2000(
      hor.altitudeDeg,
      hor.azimuthDeg,
      lat,
      lon,
      elev,
      utcMs,
    )
    expect(Math.abs(eq.raHours - raHours)).toBeLessThan(0.02)
    expect(Math.abs(eq.decDeg - decDeg)).toBeLessThan(0.3)

    // Over 2 h, locked RA/Dec should drift in az/alt (mount tracking target).
    const later = utcMs + 2 * 3600 * 1000
    const moved = j2000ToHorizontal(
      eq.raHours,
      eq.decDeg,
      lat,
      lon,
      elev,
      later,
    )
    const dAz = Math.abs(
      ((((moved.azimuthDeg - hor.azimuthDeg) % 360) + 540) % 360) - 180,
    )
    expect(dAz).toBeGreaterThan(5)
  })
})

describe('timelapseCameraRollFromFrameDeg (preview keeps tilted cadrage)', () => {
  it.each([30, -30, 12, -75])(
    'frame roll %d° → frame up axis lands straight up on screen',
    (frameRollDeg) => {
      const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100)
      camera.position.set(0, 0, 0)
      camera.lookAt(0, 0, -1)
      // SVG rotate(+θ) turns the frame clockwise: its up axis points up-right
      // (y-up NDC: (sin θ, cos θ)). Pick the world point under that axis.
      const th = (frameRollDeg * Math.PI) / 180
      camera.updateMatrixWorld()
      const ndc = new THREE.Vector3(Math.sin(th) * 0.5, Math.cos(th) * 0.5, 0.5)
      const world = ndc.clone().unproject(camera)

      camera.rotateZ((timelapseCameraRollFromFrameDeg(frameRollDeg) * Math.PI) / 180)
      camera.updateMatrixWorld()
      const p = world.clone().project(camera)
      expect(p.x).toBeCloseTo(0, 5)
      expect(p.y).toBeGreaterThan(0)
    },
  )

  it('is 0 for a level frame', () => {
    expect(timelapseCameraRollFromFrameDeg(0)).toBe(0)
    expect(timelapseCameraRollFromFrameDeg(Number.NaN)).toBe(0)
  })
})

describe('timelapseFieldRollDeg (EQ field lock)', () => {
  it('is ~0 at t0 and grows as parallactic angle changes', () => {
    const utcMs = Date.UTC(2024, 11, 15, 20, 0, 0)
    const later = utcMs + 3 * 3600 * 1000
    const lat = 48.8566
    const lon = 2.3522
    const elev = 35
    const raHours = 6.752481
    const decDeg = -16.716116
    const a = j2000ToHorizontal(raHours, decDeg, lat, lon, elev, utcMs)
    const b = j2000ToHorizontal(raHours, decDeg, lat, lon, elev, later)
    const q0 = parallacticAngleRad(a.azimuthDeg, a.altitudeDeg, lat)
    const q1 = parallacticAngleRad(b.azimuthDeg, b.altitudeDeg, lat)
    expect(timelapseFieldRollDeg(q0, q0)).toBeCloseTo(0, 8)
    expect(Math.abs(timelapseFieldRollDeg(q0, q1))).toBeGreaterThan(5)
  })

  it('EQ preview look tracks lock RA/Dec exactly over a 2 h window', () => {
    const lat = 28.7542
    const lon = -17.8845
    const elev = 740
    const startUtc = Date.UTC(2025, 11, 15, 22, 0, 0)
    const startYaw = 180
    const startPitch = 35
    const eq = horizontalToJ2000(
      startPitch,
      startYaw,
      lat,
      lon,
      elev,
      startUtc,
    )
    const q0 = parallacticAngleRad(startYaw, startPitch, lat)
    const intervalS = 25
    for (const idx of [0, 72, 143, 287]) {
      const utc = startUtc + idx * intervalS * 1000
      const hor = j2000ToHorizontal(
        eq.raHours,
        eq.decDeg,
        lat,
        lon,
        elev,
        utc,
      )
      const q = parallacticAngleRad(hor.azimuthDeg, hor.altitudeDeg, lat)
      const fieldRoll = timelapseFieldRollDeg(q0, q)
      // Same contract as useTimelapsePreview.applyShot (equatorial).
      expect(hor.azimuthDeg).toBeGreaterThanOrEqual(0)
      expect(Math.abs(fieldRoll)).toBeGreaterThanOrEqual(idx === 0 ? 0 : 5)
      if (idx === 0) {
        expect(hor.azimuthDeg).toBeCloseTo(startYaw, 5)
        expect(hor.altitudeDeg).toBeCloseTo(startPitch, 5)
        expect(fieldRoll).toBeCloseTo(0, 5)
      }
    }
  })

  it('retains the confirmed equatorial aim when reloading or editing a plan', () => {
    const equatorialStart = { yaw: 218.5, pitch: 15.1 }
    const plan = normalizeTimelapsePlan({ support: 'equatorial', equatorialStart })
    expect(normalizeTimelapsePlan({ ...plan, durationMin: 130 }).equatorialStart).toEqual(equatorialStart)
    expect(normalizeTimelapsePlan({ ...plan, equatorialStart: { yaw: 12 } }).equatorialStart).toBeUndefined()
  })

  it('drops legacy eqRotation from saved plans', () => {
    const plan = normalizeTimelapsePlan({
      support: 'equatorial',
      eqRotation: 'frame',
    })
    expect(plan.support).toBe('equatorial')
    expect(plan).not.toHaveProperty('eqRotation')
  })
})

describe('motorized head and rail', () => {
  const motion = {
    start: { yaw: 350, pitch: -10 }, end: { yaw: 10, pitch: 30 },
    railCm: 200, railAz: 90,
  }

  it('distinguishes a draft from confirmed equal endpoints and legacy movements', () => {
    const same = { ...motion, end: motion.start }
    const saved = (value: typeof motion & { confirmed?: boolean }) =>
      normalizeTimelapsePlan({ support: 'motorized', motion: value })
    expect(hasTimelapseFraming(saved(same))).toBe(false)
    expect(hasTimelapseFraming(saved({ ...same, confirmed: true }))).toBe(true)
    expect(hasTimelapseFraming(saved(motion))).toBe(true)
    expect(hasTimelapseFraming({ ...saved(motion), support: 'equatorial' })).toBe(false)
  })

  it('keeps travel fixed while changing slope and bearing, even at vertical', () => {
    const rail = adjustRail(motion, { railCm: 125, railRiseCm: 75 })
    for (const railAz of [90, 211.42, -20]) {
      const { east, north, up } = motionAtShot(adjustRail(rail, { railAz }), 1, 2)
      expect(Math.hypot(east, north)).toBeCloseTo(1)
      expect(up).toBe(.75)
    }
    expect(adjustRail(rail, { railRiseCm: -150 })).toMatchObject({ railCm: 125, railRiseCm: -125 })
    expect(adjustRail(rail, { railCm: 50 })).toMatchObject({ railCm: 50, railRiseCm: 50 })
  })

  it('crosses north on the short arc and reaches both endpoints', () => {
    expect(motionAtShot(motion, 0, 5)).toMatchObject({ ...motion.start, east: 0 })
    expect(motionAtShot(motion, 2, 5)).toMatchObject({ yaw: 0, pitch: 10, east: 1 })
    expect(motionAtShot(motion, 4, 5)).toMatchObject({ ...motion.end, east: 2 })
    expect(motionAtShot(motion, 4, 5).north).toBeCloseTo(0)
    expect(motionAtShot(motion, 0, 1)).toMatchObject(motion.start)
  })

  it('chooses either arc without reversing the rail or elevation', () => {
    const path = { ...motion, start: { yaw: 90, pitch: 0 }, end: { yaw: 100, pitch: 30 } }
    const long = normalizeTimelapsePlan({ motion: { ...path, longPan: true } }).motion!
    expect(timelapsePanDeg(path)).toBe(10)
    expect(timelapsePanDeg(long)).toBe(-350)
    expect(motionAtShot(path, 1, 3).yaw).toBe(95)
    expect(motionAtShot(long, 1, 36).yaw).toBe(80)
    expect(motionAtShot(long, 1, 3)).toMatchObject({ yaw: 275, pitch: 15, east: 1 })
    expect(motionAtShot(long, 2, 3)).toMatchObject(path.end)
    expect(timelapsePanDeg({ ...long, start: path.end, end: path.start })).toBe(350)
  })

  it('handles north, equal bearings and half turns on the complementary arc', () => {
    const long = { ...motion, longPan: true }
    expect(motionAtShot(long, 1, 3).yaw).toBe(180)
    expect(timelapsePanDeg({ ...long, end: motion.start })).toBe(360)
    expect(timelapsePanDeg({ ...long, end: { yaw: 170, pitch: 0 } })).toBe(180)
    expect(timelapsePanDeg(normalizeTimelapsePlan({ motion: { ...motion, longPan: 'false' } }).motion!)).toBe(20)
  })

  it('interpolates signed rise without extending the physical rail', () => {
    const slope = { ...motion, railRiseCm: 120 }
    expect(motionAtShot(slope, 2, 5)).toMatchObject({ east: .8, up: .6 })
    expect(motionAtShot({ ...slope, railRiseCm: -120 }, 4, 5)).toMatchObject({ east: 1.6, up: -1.2 })
    expect(motionAtShot(motion, 4, 5).up).toBe(0)
    const vertical = normalizeTimelapsePlan({ motion: { ...slope, railRiseCm: 250 } }).motion!
    expect(motionAtShot(vertical, 1, 2)).toMatchObject({ east: 0, up: 2 })
  })

  it('restores saved motion and limits rail travel to two metres', () => {
    const saved = normalizeTimelapsePlan({ support: 'motorized', motion })
    expect(normalizeTimelapsePlan(JSON.parse(JSON.stringify(saved)))).toMatchObject({ support: 'motorized', motion })
    expect(normalizeTimelapsePlan({ motion: { ...motion, railCm: 300 } }).motion?.railCm).toBe(200)
    expect(normalizeTimelapsePlan({ support: 'motorized', motion: {} }).support).toBe('fixed')
  })

  it('holds still during each exposure', () => {
    expect(timelapseStarTrailArcRad(60, 'motorized')).toBe(timelapseStarTrailArcRad(60, 'fixed'))
  })
})

describe('timelapseStarTrailArcRad', () => {
  it('is 0 on equatorial mount', () => {
    expect(timelapseStarTrailArcRad(120, 'equatorial')).toBe(0)
  })

  it('matches sidereal rate on a fixed tripod (60 s → ~0.25°)', () => {
    const arcDeg = (timelapseStarTrailArcRad(60, 'fixed') * 180) / Math.PI
    expect(arcDeg).toBeCloseTo(60 * SIDEREAL_DEG_PER_S, 5)
    expect(arcDeg).toBeCloseTo(0.25, 2)
  })

  it('rule of 500 scales with focal length', () => {
    expect(timelapseRuleOf500PoseS(50)).toBe(10)
    expect(timelapseRuleOf500PoseS(24)).toBeCloseTo(20.8333, 4)
    expect(timelapseRuleOf500PoseS(50, 1.5)).toBeCloseTo(6.6667, 4)
    expect(timelapseRuleOf500PoseS(50, 1.6)).toBe(6.25)
  })
})
