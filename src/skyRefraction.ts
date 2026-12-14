import { InverseRefraction, Refraction } from 'astronomy-engine'
import type { Vector3 } from 'three'

const rad = Math.PI / 180

/** Unit local ray, +Y up. Keep the catalogue's normal atmosphere in both directions. */
export function refractSkyRay(ray: Vector3, inverse = false) {
  const horizontal = Math.hypot(ray.x, ray.z)
  if (horizontal < 1e-8) return ray
  const alt = Math.atan2(ray.y, horizontal) / rad
  const delta = inverse ? InverseRefraction('normal', alt) : Refraction('normal', alt)
  const angle = Math.min(90, alt + delta) * rad
  const scale = Math.cos(angle) / horizontal
  return ray.set(ray.x * scale, Math.sin(angle), ray.z * scale)
}

// Astronomy Engine Refraction('normal'), applied in eye space to sky vertices only.
export const SKY_LIFT_GLSL = /* glsl */ `
float skyLift(float alt) {
  float h = max(-1.0, alt);
  float lift = radians(1.02 / 60.0) / tan(radians(h + 10.3 / (h + 5.11)));
  lift *= clamp((alt + 90.0) / 89.0, 0.0, 1.0);
  return lift;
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
  if (horizontal < 1e-7 * length(mv.xyz)) return mv;
  float alt = degrees(atan(vertical, horizontal));
  float lift = skyLift(alt);
  vec3 tangent = horizontal * up - (vertical / horizontal) * flatRay;
  // Max lift is < 0.012 rad. Second order rotation avoids two trig calls.
  return vec4(mv.xyz * (1.0 - 0.5 * lift * lift) + tangent * lift, mv.w);
}
`
