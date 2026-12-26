import type { Material } from 'three'

import { DEFAULT_GROUND_NIGHT, type GroundNight } from './skyLighting'

// Estimate the cast from muted midtones only. A forest, sand or snow
// should retain its own colour, even when it fills most of the view.
export function satelliteCorrection(pixels: Uint8ClampedArray): GroundNight {
  let sum = 0, squares = 0, spread = 0, count = 0
  let warm = 0, green = 0, muted = 0
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2]
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if (y < 12 || y > 245) continue
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    spread += chroma
    sum += y
    squares += y * y
    count++
    if (chroma < 42 && y > 35 && y < 215) {
      warm += r - b
      green += g - (r + b) / 2
      muted++
    }
  }
  if (!count) return DEFAULT_GROUND_NIGHT
  const mean = sum / count
  const deviation = Math.sqrt(Math.max(0, squares / count - mean * mean))
  const limit = (x: number, cap: number, base = 0) =>
    Math.round((base + Math.max(-cap, Math.min(cap, x))) * 100) / 100 || 0
  const weight = Math.max(muted, count * 0.25)
  return {
    brightness: limit((110 - mean) / 230, 0.22, 1),
    contrast: limit((44 - deviation) / 180, 0.14, 1),
    temperature: limit(-warm / weight / 95, 0.22),
    tint: limit(green / weight / 80, 0.2),
    saturation: limit(-Math.max(0, spread / count - 48) * 0.003, 0.12, 1),
  }
}

export function sampleSatellite(canvas: HTMLCanvasElement): GroundNight {
  const small = document.createElement('canvas')
  small.width = small.height = 32
  const ctx = small.getContext('2d')
  if (!ctx) return DEFAULT_GROUND_NIGHT
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(canvas, 0, 0, 32, 32)
  return satelliteCorrection(ctx.getImageData(0, 0, 32, 32).data)
}

// All atlas blends precede color_fragment. Reuse the shaded pixel and
// preserve the lighting colour by mixing toward a grey lit by the same sky.
export function attachSatelliteCorrection(material: Material) {
  const amount = { value: 0 }
  material.userData.satelliteCorrection = amount
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey.bind(material)
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    shader.uniforms.uSatelliteCorrection = amount
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSatelliteCorrection;')
      .replace('#include <color_fragment>', `
        #ifdef USE_MAP
        if (uSatelliteCorrection != 0.0) {
          const vec3 luma = vec3(0.2126, 0.7152, 0.0722);
          float grey = dot(diffuseColor.rgb, luma) / max(dot(diffuse, luma), 0.000001);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * grey, uSatelliteCorrection);
        }
        #endif
        #include <color_fragment>`)
  }
  material.customProgramCacheKey = () => 'satellite-auto|' + key()
}
