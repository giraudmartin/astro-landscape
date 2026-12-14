import { Refraction } from 'astronomy-engine'
import { DataTexture, FloatType, RGFormat, type Vector3 } from 'three'

const rad = Math.PI / 180

// Below -1° the normal model is linear down to the nadir. Above it,
// resample the monotone forward curve once at uniform apparent altitudes.
// No convergence loop (or per-ray search) on the grid's render path.
const horizonLift = Refraction('normal', -1)
const start = -1 + horizonLift
const samplesPerDegree = 500
function buildInverseTable() {
  const table = new Float32Array(Math.ceil((90 - start) * samplesPerDegree) + 1)
  let previous = horizonLift
  let index = 0
  for (let i = 1; i <= 91 * samplesPerDegree; i++) {
    const geometric = i / samplesPerDegree - 1
    const lift = Refraction('normal', geometric)
    const end = geometric + lift
    const begin = geometric - 1 / samplesPerDegree + previous
    for (; index < table.length && start + index / samplesPerDegree <= end; index++) {
      const t = (start + index / samplesPerDegree - begin) / (end - begin)
      table[index] = -(previous + t * (lift - previous))
    }
    previous = lift
  }
  // The model's tiny negative lift near zenith stops just short of 90°.
  table.fill(-previous, index)
  return table
}

let inverseTable: Float32Array | undefined
function inverseLift(apparent: number) {
  if (apparent <= start) return -horizonLift * (apparent + 90) / (start + 90)
  const table = inverseTable ??= buildInverseTable()
  const x = (apparent - start) * samplesPerDegree
  const i = Math.min(Math.floor(x), table.length - 2)
  return table[i]! + (x - i) * (table[i + 1]! - table[i]!)
}

/** Unit local ray, +Y up. Keep the catalogue's normal atmosphere in both directions. */
export function refractSkyRay(ray: Vector3, inverse = false) {
  const horizontal = Math.hypot(ray.x, ray.z)
  if (horizontal < 1e-8) return ray
  const alt = Math.atan2(ray.y, horizontal) / rad
  const delta = inverse ? inverseLift(alt) : Refraction('normal', alt)
  const angle = Math.min(90, alt + delta) * rad
  const scale = Math.cos(angle) / horizontal
  return ray.set(ray.x * scale, Math.sin(angle), ray.z * scale)
}

// tan(alt/2) = vertical / (radius + horizontal). Put the model's -1°
// breakpoint exactly on a texel so interpolation never crosses the kink.
export const liftScale = 1000
const kink = liftScale * Math.tan(-rad / 2)
export const liftOffset = Math.ceil(liftScale + kink) - kink
const width = Math.ceil(liftOffset + liftScale)
// Store the lift and its increment together for a single fetch per vertex.
const segments = new Float32Array(width * 2)
let previousLift = 0
for (let i = 0; i < width; i++) {
  const alt = 2 * Math.atan((i + 1 - liftOffset) / liftScale) / rad
  const lift = Refraction('normal', Math.min(90, alt)) * rad
  segments[2 * i] = previousLift
  segments[2 * i + 1] = lift - previousLift
  previousLift = lift
}
const texture = new DataTexture(segments, width, 1, RGFormat, FloatType)
texture.needsUpdate = true
export const skyLiftUniform = { value: texture }

// Manual interpolation avoids requiring floating-point linear filtering on mobile.
export const SKY_LIFT_GLSL = /* glsl */ `
uniform highp sampler2D uSkyLift;
float skyLift(float vertical, float horizontal, float radius) {
  float x = ${liftOffset} + ${liftScale.toFixed(1)} * vertical / max(radius + horizontal, 1e-12);
  vec2 segment = texelFetch(uSkyLift, ivec2(int(x), 0), 0).rg;
  return segment.x + fract(x) * segment.y;
}
`

// viewMatrix[1] is local up in eye coordinates, including camera roll.
export const SKY_REFRACTION_GLSL = /* glsl */ `
${SKY_LIFT_GLSL}
vec4 apparentSkyPosition(vec4 mv) {
  vec3 up = viewMatrix[1].xyz;
  float vertical = dot(mv.xyz, up);
  vec3 flatRay = mv.xyz - vertical * up;
  float horizontal = length(flatRay);
  float radius = length(mv.xyz);
  if (horizontal <= 1e-7 * radius) return mv;
  float lift = skyLift(vertical, horizontal, radius);
  vec3 tangent = horizontal * up - (vertical / horizontal) * flatRay;
  // Max lift is < 0.012 rad. Second order rotation avoids two trig calls.
  return vec4(mv.xyz * (1.0 - 0.5 * lift * lift) + tangent * lift, mv.w);
}
`
