import { type Quaternion, type Vector3 } from 'three'
import { j2000ToNasaMapDirection } from './celestialVectors'
import { HYG_BRIGHT_STARS } from './hygBrightStars'
import eye from './hygEyeStars.json'
import polar from './hygPolarStars.json'
import { refractSkyRay } from './skyRefraction'

const minRadius = 4
const maxRadius = 18
const referenceRadius = 274

// Relative flux, compressed for a display. The response has a soft shoulder
// so bright guides stay distinct without clipping most stars to white.
export function scopePhotometry(mag: number) {
  const flux = 10 ** (-0.4 * (mag - 7))
  const opacity = -Math.expm1(-(flux ** 0.48))
  const radius = minRadius + (maxRadius-minRadius) / (1 + 10 ** (0.25 * (mag - 5)))
  return { opacity, radius }
}

// HYG v4.1 (Astronexus, CC BY-SA 4.0). See scripts/build-eye-stars.py.
function makeCatalogue() {
  const rows = HYG_BRIGHT_STARS.map(s => [s.raHours, s.decDeg, s.mag])
  return [...rows, ...eye, ...polar].map(([ra, dec, mag], id) => ({
    id, ...scopePhotometry(mag!), ray: j2000ToNasaMapDirection(ra!, dec!),
  }))
}
let catalogue: ReturnType<typeof makeCatalogue> | undefined
export type ScopeCatalogue = ReturnType<typeof makeCatalogue>
let enriched: ScopeCatalogue | undefined

export async function loadScopeCatalogue(): Promise<ScopeCatalogue> {
  const { default: rows } = await import('./gaiaPolarStars.json')
  if (enriched) return enriched
  const hyg = catalogue ??= makeCatalogue()
  const caps = hyg.filter(s => Math.abs(s.ray.y) > Math.sin(81*Math.PI/180))
  // Keep the existing magnitudes and positions of HYG stars, including the guides.
  const match = Math.cos(5*Math.PI/(180*3600))
  const extra = rows.map(([ra, dec, mag], i) => ({
    id: hyg.length+i, ...scopePhotometry(mag), ray: j2000ToNasaMapDirection(ra, dec),
  })).filter(s => !caps.some(h => h.ray.dot(s.ray) > match))
  return enriched = [...extra, ...hyg]
}

export function polarField(aim: Vector3, sky: Quaternion, right: Vector3, up: Vector3, scale: number,
  stars: ScopeCatalogue | undefined, aperture: {x:number; y:number; radius:number}) {
  // Cull in catalogue space before applying atmospheric refraction.
  const center = refractSkyRay(aim.clone(), true).applyQuaternion(sky.clone().invert())
  const pointScale = aperture.radius / referenceRadius
  const extent = Math.hypot(aperture.x, aperture.y) + aperture.radius + maxRadius * pointScale
  const cutoff = Math.cos(Math.min(Math.PI,extent/scale + Math.PI/180))
  const field = []
  for (const {id, ray, opacity, radius} of stars ?? (catalogue ??= makeCatalogue())) {
    if (ray.dot(center) < cutoff) continue
    const local = refractSkyRay(ray.clone().applyQuaternion(sky))
    const angle = local.angleTo(aim)
    if (angle*scale > extent) continue
    const factor = scale * (angle ? angle/Math.sin(angle) : 1)
    const x = local.dot(right)*factor, y = -local.dot(up)*factor
    // Scale to the same apparent point size in either field of view.
    const r = radius * pointScale
    if (Math.hypot(x-aperture.x, y-aperture.y) <= aperture.radius+r) field.push({id, opacity, r, x, y})
  }
  return field
}
