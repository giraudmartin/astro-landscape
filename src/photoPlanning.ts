import { SIDEREAL_DEG_PER_S } from './timelapse'

export function stackPlan(count: number, pose: number, interval: number) {
  const span = (count - 1) * Math.max(pose, interval)
  return { span, duration: span + pose, integration: count * pose, gain: Math.sqrt(count) }
}

export function focusPlan(focal: number, aperture: number, crop: number, nearestM: number) {
  // Thin lens distances from the principal plane, in mm. Allow 30 µm on FF.
  const coc = 0.03 / crop
  const k = focal * focal / (aperture * coc)
  const hyper = k + focal
  let near = nearestM * 1000
  const distances: number[] = []
  // Place the near edge of each successive depth range inside the previous
  // one, reserving 20% overlap. Finish with a separate infinity exposure.
  while (near > focal && near < k && distances.length < 24) {
    const distance = Math.min(hyper, near * (k - focal) / (k - near))
    distances.push(distance / 1000)
    if (distance >= hyper) { near = Infinity; break }
    const far = distance * k / (hyper - distance)
    near += (far - near) * 0.8
  }
  return { coc, hyper: hyper / 1000, distances, complete: near >= k }
}

export type SkyFrame = {
  lat: number; yaw: number; pitch: number; roll: number
  vfov: number; stereo: boolean
}

// Test a first-frame direction at subsequent shot starts. The equatorial
// pole in camera coordinates is the axis of apparent sidereal rotation.
export function stackMask(frame: SkyFrame, aspect: number, count: number, span: number) {
  const rad = Math.PI / 180
  const { cos, sin, tan } = Math
  const lat = frame.lat * rad, az = frame.yaw * rad, alt = frame.pitch * rad, roll = frame.roll * rad
  const north = cos(lat) * cos(az)
  const right = -cos(lat) * sin(az)
  const up = sin(lat) * cos(alt) - north * sin(alt)
  const a = right * cos(roll) - up * sin(roll)
  const b = up * cos(roll) + right * sin(roll)
  const c = -(north * cos(alt) + sin(lat) * sin(alt))
  const half = tan(frame.vfov * rad / (frame.stereo ? 4 : 2))
  const width = Math.round(240 * Math.min(aspect, 1))
  const height = Math.round(240 * Math.min(1 / aspect, 1))
  const pixels = new Uint8ClampedArray(width * height * 4)
  const steps = Math.min(64, count - 1)
  const angles = Array.from({ length: steps }, (_, i) => {
    const shot = Math.round((i + 1) * (count - 1) / steps)
    const angle = -span * SIDEREAL_DEG_PER_S * rad * shot / (count - 1)
    return { s: sin(angle), t: cos(angle) }
  })
  let lost = 0
  for (let i = 0; i < width * height; i++) {
    const u = (2 * ((i % width) + 0.5) / width - 1) * half * aspect
    const v = (1 - 2 * (Math.floor(i / width) + 0.5) / height) * half
    const r2 = u*u + v*v
    const factor = frame.stereo ? 2 / (1 + r2) : 1
    const x = factor*u, y = factor*v, z = frame.stereo ? 1 - factor : -1
    const dot = a*x + b*y + c*z
    for (const {s,t} of angles) {
      const d = dot * (1 - t)
      const rz = z*t + (a*y - b*x)*s + c*d
      const limit = half * ((frame.stereo ? 1 : 0) - rz)
      if (Math.abs(x*t + (b*z - c*y)*s + a*d) > limit * aspect ||
          Math.abs(y*t + (c*x - a*z)*s + b*d) > limit) {
        pixels.set([255, 112, 62, 132], i * 4)
        lost++
        break
      }
    }
  }
  const crop = commonCrop(pixels, width, height)
  // Map the last frame's perimeter back into the first frame. Sample each
  // edge because the projected sides can curve in stereographic view.
  const angle = span * SIDEREAL_DEG_PER_S * rad
  const s = sin(angle), t = cos(angle)
  const outline = Array.from({length:257}, (_,i) => {
    const side = Math.floor(i / 64) % 4, p = (i % 64) / 32 - 1
    const u = [p,1,-p,-1][side]! * half * aspect
    const v = [1,-p,-1,p][side]! * half
    const factor = frame.stereo ? 2 / (1 + u*u + v*v) : 1
    const x = factor*u, y = factor*v, z = frame.stereo ? 1 - factor : -1
    const d = (a*x + b*y + c*z) * (1 - t)
    const rz = z*t + (a*y - b*x)*s + c*d
    const limit = half * ((frame.stereo ? 1 : 0) - rz)
    if (limit <= 1e-8) return null
    return {
      x: .5 + (x*t + (b*z - c*y)*s + a*d) / (2 * limit * aspect),
      y: .5 - (y*t + (c*x - a*z)*s + b*d) / (2 * limit),
    }
  })
  return { width, height, pixels, retained: 1 - lost / (width * height), crop, outline }
}

// Each row gives a histogram of consecutive usable pixels. Fit the original
// aspect into each maximal empty rectangle, preferring a centred crop on ties.
function commonCrop(pixels: Uint8ClampedArray, width: number, height: number) {
  const heights = new Uint16Array(width + 1)
  const columns: number[] = []
  let scale = 0, x = 0, y = 0, bestOffset = Infinity
  for (let row = 0; row < height; row++) {
    columns.length = 0
    for (let col = 0; col <= width; col++) {
      if (col < width) heights[col] = pixels[4 * (row * width + col) + 3] ? 0 : heights[col]! + 1
      while (columns.length && heights[columns[columns.length - 1]!]! > heights[col]!) {
        const h = heights[columns.pop()!]!
        const left = (columns[columns.length - 1] ?? -1) + 1
        const size = Math.min((col - left) / width, h / height)
        if (size < scale) continue
        const centre = (1 - size) / 2
        const u = Math.max(left / width, Math.min(centre, col / width - size))
        const v = Math.max((row + 1 - h) / height, Math.min(centre, (row + 1) / height - size))
        const offset = (u - centre)**2 + (v - centre)**2
        if (size > scale || offset < bestOffset) {
          scale = size
          x = u
          y = v
          bestOffset = offset
        }
      }
      columns.push(col)
    }
  }
  return { x, y, scale }
}
