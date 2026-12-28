import { MathUtils, type Camera } from 'three'

// Use the longer screen axis as the 36 mm reference in both orientations.
export function projectedFocalMm(camera: Camera): number {
  const projection = camera.projectionMatrix.elements
  return 18 * Math.min(projection[0], projection[5])
}

export function coronaVisibility(light: number): number {
  return 1 - MathUtils.smoothstep(light, 0, .004)
}

// In conjunction the solar shader already masks the photosphere. The lunar
// globe is only visible against the corona, not against the adjacent sky.
export function moonVisibility(separationDeg: number, light: number, sunAltitude = 0, moonAltitude = 90): number {
  // Forward scattering washes out thin daytime crescents. Once the Sun
  // sets, the same elongation can be visible against the twilight sky.
  const day = MathUtils.smoothstep(sunAltitude, -6, 4)
  // Near the horizon extinction also hides the narrowest crescents.
  // Apply it to the surface and its optical halo together.
  const low = 1 - MathUtils.smoothstep(moonAltitude, 0, 5)
  const crescent = MathUtils.smoothstep(separationDeg, 5 + 6 * day + 5 * low, 13 + 13 * day + 4 * low)
  return Math.max(crescent, coronaVisibility(light))
}

export function solarGlare(focal: number, altitude: number, light: number): number {
  const wide = 1 - MathUtils.smoothstep(Math.log2(focal), 5, 8.5)
  // Compress the visible photosphere's dynamic range, then extinguish the
  // diffuse veil quickly as the last sliver disappears.
  return wide * MathUtils.smoothstep(altitude, .25, 10) *
    light ** .26 * MathUtils.smoothstep(light, 0, .018)
}

export function diamondGain(light: number, separation: number, radiusRatio: number): number {
  if (light <= 0 || light >= .025 || radiusRatio <= 1 || separation <= 0) return 0
  // Intersection chord measured toward the exposed limb, in solar radii.
  // Only concentrate the light when the remaining arc is short.
  const chord = (radiusRatio ** 2 - 1 - separation ** 2) / (2 * separation)
  return MathUtils.smoothstep(chord, .32, .87) * MathUtils.smoothstep(light, 0, .00018)
    * (1 - MathUtils.smoothstep(light, .002, .008))
}

export function lunarGlare(focal: number, sunAlt: number, moonAlt: number, phase: number) {
  const wide = 1 - MathUtils.smoothstep(Math.log2(focal), 4.8, 8)
  const day = MathUtils.smoothstep(sunAlt, -7, 5)
  const transmission = .32 + .68 * MathUtils.smoothstep(moonAlt, -1, 13)
  // Expose the unresolved sunlit arc for the surrounding night sky. Its
  // peak stays bright even when the illuminated area is small.
  const night = MathUtils.smoothstep(-sunAlt, 2, 9)
  const arc = MathUtils.smoothstep(phase, 0, .035)
  // Compress extinction for the exposed core. The much fainter outer
  // halo still loses more light near the horizon than the arc itself.
  const strength = wide * MathUtils.lerp(transmission * phase ** 2 * (1 - .97 * day),
    transmission ** .32 * arc, night)
  const bloom = wide * transmission ** .54 * night * arc * Math.pow(phase, .36)
  return { wide, day, strength, bloom }
}
