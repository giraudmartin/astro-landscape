import { FULL_FRAME_SENSOR_HEIGHT_MM, FULL_FRAME_SENSOR_WIDTH_MM, type ViewfinderOrientation } from './lensFov'
import { motionAtShot, timelapseShotCount, type TimelapseAim, type TimelapsePlan } from './timelapse'
import { cameraProfile } from './cameraProfiles'

const rad = Math.PI / 180

// Pick a conventional exposure at or below the strict bound. For long
// exposures use whole seconds that can be set on an intervalometer.
export function suggestedPose(strict: number) {
  if (strict >= 30) return Math.floor(strict)
  return [25, 20, 15, 13, 10, 8, 6, 5, 4, 3.2, 2.5, 2, 1.6, 1.3, 1,
    0.8, 0.6, 0.5, 0.4, 0.3, 0.25, 0.2, 0.125, 0.1, 0.05, 0.025]
    .find(seconds => seconds <= strict) ?? strict
}

export function pixelPitchUm(plan: TimelapsePlan, crop: number) {
  // 1 mm / sqrt(1 million pixels) = 1 µm. Assume square photosites.
  const model = cameraProfile(plan.cameraModel)
  if (model) return Math.sqrt(model.width * model.height / model.megapixels)
  return Math.sqrt(FULL_FRAME_SENSOR_WIDTH_MM * FULL_FRAME_SENSOR_HEIGHT_MM / plan.megapixels) / crop
}

export type NpfFrame = {
  lat: number
  crop: number
  focalMm: number
  orientation: ViewfinderOrientation
  frameRollDeg: number
}

// The pole's dot product with a unit direction equals sin(declination).
// If the equator misses the rectilinear frame, the corner nearest it
// gives the fastest drift. A change of sign means the equator crosses it.
export function frameDriftFactor(frame: NpfFrame, aim: TimelapseAim) {
  const lat = frame.lat * rad
  const az = aim.yaw * rad
  const alt = aim.pitch * rad
  const roll = frame.frameRollDeg * rad
  const north = Math.cos(lat) * Math.cos(az)
  const forward = north * Math.cos(alt) + Math.sin(lat) * Math.sin(alt)
  const up = Math.sin(lat) * Math.cos(alt) - north * Math.sin(alt)
  const right = -Math.cos(lat) * Math.sin(az)
  const portrait = frame.orientation === 'portrait'
  const scale = 1 / (2 * frame.crop * frame.focalMm)
  const x = scale * (portrait ? FULL_FRAME_SENSOR_HEIGHT_MM : FULL_FRAME_SENSOR_WIDTH_MM)
  const y = scale * (portrait ? FULL_FRAME_SENSOR_WIDTH_MM : FULL_FRAME_SENSOR_HEIGHT_MM)
  const dx = right * Math.cos(roll) - up * Math.sin(roll)
  const dy = up * Math.cos(roll) + right * Math.sin(roll)
  const nearest = Math.max(0, Math.abs(forward) - x * Math.abs(dx) - y * Math.abs(dy))
  return Math.sqrt(Math.max(0, 1 - nearest ** 2 / (1 + x*x + y*y)))
}

// Full NPF, k = 1 (strict) and k = 2 (standard).
// https://sahavre.fr/wp/les-coulisses-de-la-regle-npf/
export function npfLimits(plan: TimelapsePlan, frame: NpfFrame, aim: TimelapseAim, shotIndex?: number) {
  if (plan.support === 'equatorial') return null
  let drift = frameDriftFactor(frame, aim)
  if (plan.support === 'motorized' && plan.motion) {
    const count = timelapseShotCount(plan.durationMin, plan.intervalS)
    drift = 0
    const end = shotIndex ?? count - 1
    for (let i = shotIndex ?? 0; i <= end && drift < 1; i++) {
      drift = Math.max(drift, frameDriftFactor(frame, motionAtShot(plan.motion, i, count)))
    }
  }
  const pitch = pixelPitchUm(plan, frame.crop)
  const strict = (16.9 * plan.aperture + 13.7 * pitch + 0.1 * frame.focalMm) / (frame.focalMm * drift)
  const standard = 2 * strict
  const level = plan.poseS <= strict ? 'strict' : plan.poseS <= standard ? 'standard' : 'over'
  return { strict, standard, level } as const
}
