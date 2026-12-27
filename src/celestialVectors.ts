import { createSkyGrid } from './skyGrid'
import { SIDEREAL_DAY_S } from './timelapse'
import { SKY_REFRACTION_GLSL, skyLiftUniform } from './skyRefraction'
import * as THREE from 'three'
import {
  STEL_FRAGMENT_GLSL,
  STEL_PROJECT_GLSL,
  attachStelProjector,
  stelModeUniform,
} from './stelProjector'
import { CELESTIAL_SKY_DISTANCE_M } from './celestialRender'
import {
  CONSTELLATION_FIGURES,
  type ConstellationFigure,
} from './constellationFigures'
import eyeRows from './hygEyeStars.json'
import { HYG_BRIGHT_STARS, type HygBrightStar } from './hygBrightStars'
import {
  clampStarBrightness,
  clampStarGlow,
  moonStarBackground,
  DARK_SKY_CUTOFF,
  TWILIGHT_FADE,
  STAR_GLOW_DEFAULT,
  previewStarCutoff,
  STAR_WIDE_FADE,
  STAR_MAG_LIMIT_FLOOR,
  starMagLimitForFov,
  type StarRevealOptions,
} from './starRevealSettings'

export {
  STAR_BRIGHTNESS_DEFAULT,
  STAR_BRIGHTNESS_MAX,
  STAR_BRIGHTNESS_MIN,
  STAR_GLOW_DEFAULT,
  STAR_GLOW_MAX,
  STAR_GLOW_MIN,
  STAR_MAG_DEPTH_DEFAULT,
  STAR_MAG_DEPTH_MAX,
  STAR_MAG_DEPTH_MIN,
  STAR_ZOOM_SPAN_DEFAULT,
  STAR_ZOOM_SPAN_MAX,
  STAR_ZOOM_SPAN_MIN,
  clampStarBrightness,
  clampStarGlow,
  clampStarMagDepth,
  clampStarZoomSpan,
  starMagLimitForFov,
  type StarRevealOptions,
} from './starRevealSettings'

/**
 * Base star disc radius (CSS px at ~40° FOV) from visual magnitude.
 * Inspired by Stellarium's computeRCMag: bright stars get a clearly larger halo.
 */
export function celestialStarSizePx(mag: number): number {
  const m = THREE.MathUtils.clamp(mag, -1.5, 6.5)
  // Base footprint before zoom and the minimum sampling diameter.
  const flux = 10 ** (-0.4 * (m - 4))
  return 2.0 + flux ** 0.32 * 3.2
}

/**
 * Additive luminance weight (Stellarium "cmag"-like), before FOV adaptation.
 * Soft floor so the full HYG bright extract stays readable under atmosphere.
 */
export function celestialStarBrightness(mag: number): number {
  const m = THREE.MathUtils.clamp(mag, -1.5, 6.5)
  return THREE.MathUtils.clamp(10 ** (-0.2 * (m - 2)) * 0.55, 0.5, 1.25)
}

/**
 * Soft halo weight — brighter stars bloom more (Stellarium big-halo path).
 * Faint density stars → ~0 (pinprick); bright stars keep a soft halo.
 */
export function celestialStarHalo(mag: number): number {
  const m = THREE.MathUtils.clamp(mag, -1.5, 6.5)
  // Bright stars get a strong bloom weight; faint stay near pinprick.
  // uGlow scales this in the shader (0 = cores only).
  return THREE.MathUtils.clamp((5.0 - m) / 5.5, 0.05, 1.0)
}

/** Match stage default: tele→default keep old sizing; only past this shrink. */
const STAR_ZOOM_WIDE_FOV_DEG = 72

/**
 * Stellarium-style FOV adaptation: stars grow brighter/larger as FOV shrinks
 * (halos stay readable when zoomed on Orion, etc.).
 * Reference ~40° → 1; telephoto 8° → ~3.2; ≤72° (default) → ≥0.85 floor.
 * Past default (heavy dezoom / stereo up to 270°): keep shrinking so bright
 * soft blooms don't dominate small mobile viewports.
 */
export function starZoomBoostForFov(fovYDeg: number): number {
  const fov = THREE.MathUtils.clamp(
    Number.isFinite(fovYDeg) ? fovYDeg : 40,
    8,
    270,
  )
  if (fov <= STAR_ZOOM_WIDE_FOV_DEG) {
    // Same as historical clamp(fov, 8, 70) path — default 72° stays at 0.85.
    return THREE.MathUtils.clamp(40 / Math.min(fov, 70), 0.85, 3.4)
  }
  // Continuous at 72° (0.85); ~0.34 at 180°, ~0.23 at 270°.
  return THREE.MathUtils.clamp(
    0.85 * (STAR_ZOOM_WIDE_FOV_DEG / fov),
    0.2,
    0.85,
  )
}

const GLOW_FADE_START = 120
const GLOW_FADE_END = 205

/** Delay halo attenuation independently of the core's zoom curve. */
export function starGlowMulForFov(fovYDeg: number): number {
  const fov = THREE.MathUtils.clamp(
    Number.isFinite(fovYDeg) ? fovYDeg : 40,
    8,
    270,
  )
  const fade = THREE.MathUtils.smoothstep(fov, GLOW_FADE_START, GLOW_FADE_END)
  return THREE.MathUtils.lerp(1, Math.max(0.3, STAR_ZOOM_WIDE_FOV_DEG / fov), fade)
}

// Shared by the stars, their trails and the Milky Way. Evaluate per vertex
// in world space so the falloff follows the Moon through every projection.
export const MOON_CONTRAST_GLSL = /* glsl */ `
  uniform vec4 uMoonContrast;
  float moonContrast(float sensitivity) {
    if (uMoonContrast.w <= 0.0) return 1.0;
    vec3 ray = normalize(mat3(modelMatrix) * position);
    float d = 1.15 - dot(ray, uMoonContrast.xyz);
    return d / (d + sensitivity * uMoonContrast.w * (0.38 * d + 2.4));
  }
`

// Same north/east convention as the sky dome. The site-wide loss is already
// in uMagLimit. Only the excess glow in this direction needs a second cut.
export const STAR_REVEAL_GLSL = /* glsl */ `
  uniform float uPreviewCutoff;
  uniform float uTwilightCutoff;
  float twilightGain(float magnitude) {
    return smoothstep(0.0, ${TWILIGHT_FADE}, uTwilightCutoff - magnitude);
  }
  uniform sampler2D uStarProfile;
  uniform vec2 uStarPollution; // absolute peak × slider, mean of normalized ring
  uniform vec4 uMoonGlare; // local direction and excess light relative to the diffuse sky
  float horizonTransmission(float up, float magnitude) {
    float clearSky = smoothstep(0.0, sin(radians(10.0)), up);
    float faint = smoothstep(2.0, 6.5, magnitude);
    return mix(0.12, 1.0, clearSky) * mix(1.0, clearSky, faint);
  }
  float starReveal(vec3 direction, float magnitude, float limit) {
    vec3 ray = normalize(direction);
    float cityLoss = 0.0;
    if (uStarPollution.x > 0.0) {
      if (ray.y < 0.8) {
        float az = fract(atan(ray.x, -ray.z) / 6.2831853 + 1.0);
        float city = texture2D(uStarProfile, vec2(az, 0.5)).r;
        float excess = max(0.0, city - uStarPollution.y);
        float falloff = exp(-3.0 * max(ray.y, 0.0)) * (1.0 - smoothstep(0.45, 0.8, ray.y));
        cityLoss = 3.2 * uStarPollution.x * excess * falloff;
      }
    }
    limit -= cityLoss;
    if (uMoonGlare.w > 0.0) {
      // Concentrate the extra glare near the Moon. The diffuse loss has
      // already been applied to the catalogue, including the site's Bortle.
      float separation = 1.0 - clamp(dot(ray, uMoonGlare.xyz), -1.0, 1.0);
      float glare = uMoonGlare.w / pow(1.0 + 32.0 * separation, 1.5);
      float loss = 1.25 * log(1.0 + glare * pow(10.0, -cityLoss / 1.25)) / log(10.0);
      limit -= min(loss, max(0.0, limit - ${STAR_MAG_LIMIT_FLOOR}));
    }
    float visibility = 1.0 - smoothstep(limit - 0.25, limit + 0.7, magnitude);
    float wideFade = smoothstep(uPreviewCutoff - ${STAR_WIDE_FADE}, uPreviewCutoff, magnitude);
    return visibility * (1.0 - wideFade) * twilightGain(magnitude);
  }
`

export type CelestialVectorLayerHandle = {
  starProfile: { value: THREE.Texture | null }
  starPollution: THREE.Vector2
  moonContrast: { value: THREE.Vector4 }
  trailArcRad: { value: number }
  root: THREE.Group
  points: THREE.Points
  updateGrid: ReturnType<typeof createSkyGrid>['update']
  grid: THREE.LineSegments
  figures: THREE.LineSegments
  trails: THREE.LineSegments
  setStarsVisible: (visible: boolean) => void
  setConstellationsVisible: (visible: boolean) => void
  setGridVisible: (visible: boolean) => void
  setOpacity: (opacity: number) => void
  /** User star luminance multiplier (1 = default), on top of night fade. */
  setStarBrightness: (brightness: number) => void
  /** Halo strength on bright stars (0 = cores only, 1 = default). */
  setStarGlow: (glow: number) => void
  /** Extra gain so stars punch through residual atmosphere (1 = none). */
  setSkyComp: (comp: number) => void
  /** Drive mag reveal + zoom punch from the viewfinder FOV. */
  setView: (fovYDeg: number, reveal?: StarRevealOptions & { photoCapture?: boolean }) => void
  /**
   * Fixed-tripod star trail: sky arc (rad) swept during the exposure.
   * 0 hides trails; equatorial tracking should pass 0.
   */
  setStarTrailArcRad: (arcRad: number, drawingHeight?: number, captureFov?: number) => void
  dispose: () => void
}

const DEG = Math.PI / 180

/**
 * Convert J2000 RA/Dec into the NASA map sphere frame used by `celestialLayers`
 * (see `getNasaCelestialToThreeLocalMatrix` in realSky.ts).
 *
 * J2000: (+X RA0, +Y RA6h, +Z NCP)
 * NASA map: (+X RA0, +Y NCP, +Z RA6h) with the historical inside-sphere U flip
 * handled by the parent texture path — vectors sit in the same parent group.
 */
export function j2000ToNasaMapDirection(
  raHours: number,
  decDeg: number,
): THREE.Vector3 {
  const ra = raHours * 15 * DEG
  const dec = decDeg * DEG
  const jx = Math.cos(dec) * Math.cos(ra)
  const jy = Math.cos(dec) * Math.sin(ra)
  const jz = Math.sin(dec)
  return new THREE.Vector3(jx, jz, -jy)
}

function starColorFromBv(ci: number | null | undefined): [number, number, number] {
  if (ci == null || !Number.isFinite(ci)) return [0.9, 0.94, 1]
  const bv = THREE.MathUtils.clamp(ci, -0.4, 2)
  const kelvin = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
  const temperature = THREE.MathUtils.clamp(kelvin / 100, 10, 400)
  const red =
    temperature <= 66
      ? 1
      : THREE.MathUtils.clamp(1.292936186 * (temperature - 60) ** -0.1332047592, 0, 1)
  const green =
    temperature <= 66
      ? THREE.MathUtils.clamp(0.3900815788 * Math.log(temperature) - 0.6318414438, 0, 1)
      : THREE.MathUtils.clamp(1.129890861 * (temperature - 60) ** -0.0755148492, 0, 1)
  const blue =
    temperature >= 66
      ? 1
      : temperature <= 19
        ? 0
        : THREE.MathUtils.clamp(
            0.5432067891 * Math.log(temperature - 10) - 1.1962540891,
            0,
            1,
          )
  return [red, green, blue]
}

/**
 * B−V → display RGB for cores + glow. Saturates chroma so spectral types
 * (B blue / K–M orange-red) read clearly — no white wash that pastels them.
 */
export function starDisplayColorFromBv(
  ci: number | null | undefined,
): [number, number, number] {
  const [r, g, b] = starColorFromBv(ci)
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const sat = 2.2
  return [
    THREE.MathUtils.clamp(lum + (r - lum) * sat, 0, 1),
    THREE.MathUtils.clamp(lum + (g - lum) * sat, 0, 1),
    THREE.MathUtils.clamp(lum + (b - lum) * sat, 0, 1),
  ]
}

const STAR_PROFILE_GLSL = /* glsl */ `
        float g = uGlow;
        // Compute the core diameter before adding room for the halo.
        vHalo = aHalo * g;
        float diameter = min(aSize * uPixelRatio * uZoomBoost, uMaxPointSize);
        // Blend the two Météore sizes by magnitude, keeping the adjustable photo bloom.
        float bright = 1.0 - smoothstep(2.0, 5.5, aMag);
        // From 144° to 270°, taper the bright-star footprint without losing faint samples.
        float wide = 1.0 - smoothstep(${starZoomBoostForFov(270)}, ${starZoomBoostForFov(144)}, uZoomBoost);
        float compactBright = bright * (1.0 - 0.65 * wide);
        if (uEyeCore > 0.5) {
          diameter = min(mix(6.0, 12.0, compactBright) * uPixelRatio, uMaxPointSize);
          // Restore contrast where the photographic brightness floor flattens faint stars.
          vBrightness *= mix(0.10, 0.74, 1.0 - smoothstep(2.0, 7.2, aMag));
          vHalo = compactBright * g;
          vColor = mix(vColor, vec3(0.94), 0.85 - 0.25 * bright);
        } else {
          // Keep faint cores sampled even between pixels at wide angles.
          float minDiameter = mix(13.0, 17.0, compactBright) * uPixelRatio;
          diameter = min(max(diameter, minDiameter), uMaxPointSize);
          vBrightness *= mix(0.19, 1.0, 1.0 - smoothstep(2.0, 7.2, aMag));
          vHalo *= compactBright;
        }
        // Shrink the core independently of glow as the field gets wider.
        float invZoom = 1.0 / max(uZoomBoost, 0.2);
        float overview = smoothstep(${1 / starZoomBoostForFov(72)}, ${1 / starZoomBoostForFov(150)}, invZoom);
        float panorama = smoothstep(${1 / starZoomBoostForFov(120)}, ${1 / starZoomBoostForFov(240)}, invZoom);
        float sampleFloor = (uEyeCore > 0.5 ? 4.0 : 8.0) * uPixelRatio;
        diameter = min(diameter, max(sampleFloor, diameter * (1.0 - 0.32 * overview - 0.18 * panorama)));
`

// Allocate extra halo pixels only for the brightest stars. Keep the core
// diameter independent of the glow slider, including at the point size cap.
const STAR_SPREAD_GLSL = /* glsl */ `
        float luminous = (1.0 - smoothstep(-1.0, 2.0, aMag)) * (1.0 - wide);
        // Bring out constellation stars against the Milky Way. Fade this
        // extra light and width gradually in field-angle space.
        float detail = 1.0 - smoothstep(${1 / starZoomBoostForFov(GLOW_FADE_START)}, ${1 / starZoomBoostForFov(GLOW_FADE_END)}, invZoom);
        float accent = detail * (1.0 - smoothstep(1.5, 3.6, aMag));
        if (uEyeCore < 0.5) vHalo *= 1.0 + 0.95 * accent;
        float wings = max(1.6 * luminous, accent * (1.45 + 1.75 * aHalo * aHalo));
        // Leave room for the brightest halos on Retina without raising the core cap.
        float haloLimit = uMaxPointSize + (32.0 + 40.0 * max(g - 1.0, 0.0)) * detail;
        float spread = uEyeCore > 0.5 ? 1.0 : min(1.0 + wings * g, haloLimit / diameter);
`
const STAR_SPRITE_GLSL = STAR_SPREAD_GLSL + /* glsl */ `
        vDiameter = diameter;
        vSpread = spread;
        gl_PointSize = diameter * spread;
`
export const STAR_POINT_SIZE_GLSL = STAR_PROFILE_GLSL + STAR_SPRITE_GLSL

const STAR_ENERGY_GLSL = /* glsl */ `
        // Long soft fade — never a hard disc rim.
        float edge = 1.0 - smoothstep(0.2, 1.0, r2);
        // Approximate a pixel box filter with variance 1/12 px². Conserve
        // integrated energy when the star falls between pixel centres.
        float shape = 115.0;
        float filterGain = 1.0 / (1.0 + shape * (2.0 / 3.0) / (diameter * diameter));
        float peak = 1.0 - exp(-1.6 * vBrightness * uOpacity * uSkyComp);
        float coreE = peak * filterGain * exp(-r2 * spread * spread * shape * filterGain);
        float bloomGain = (0.55 + 0.45 * vBrightness) * uOpacity
          * mix(0.9, 1.1, clamp(uSkyComp - 1.0, 0.0, 1.0));
        float mid = exp(-r2 * 26.0) * vHalo * 0.29 * bloomGain;
        float outer = exp(-r2 * 7.0) * vHalo * 0.12 * bloomGain;
        float far = exp(-r2 * 2.5) * vHalo * 0.035 * bloomGain;
        float energy = (coreE + mid + outer + far) * edge;
`

export const STAR_FRAGMENT_GLSL = /* glsl */ `
        float diameter = vDiameter;
        float spread = vSpread;
        if (vBrightness <= 0.0) discard;
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        ${STAR_ENERGY_GLSL}
        gl_FragColor = vec4(vColor * energy, energy);
`

// Near a celestial pole even a long exposure can stay within a single pixel.
const TRAIL_WEIGHT_GLSL = /* glsl */ `
  uniform float uPhotoCapture;
  uniform float uEquatorTrailPx;
  float trailWeight() {
    float pixels = uEquatorTrailPx * length(position.xz) / length(position);
    return smoothstep(0.5, 2.0, pixels);
  }
`

// Keep faint cores from falling between pixels in the shutter review.
// Both the point and the line must start with the same stellar profile.
const PHOTO_PROFILE_GLSL = /* glsl */ `
  float lift = uPhotoCapture * smoothstep(1.0, 4.5, aMag);
  diameter = max(diameter, 9.0 * lift);
  vBrightness *= 1.0 + 0.65 * lift;
`

type PointStar = Pick<HygBrightStar, 'raHours' | 'decDeg' | 'mag' | 'ci'>

// Both HYG extracts are sorted by magnitude. Points and trails share the same cutoff.
const pointStars: PointStar[] = [
  ...HYG_BRIGHT_STARS,
  ...(eyeRows as [number, number, number, number | null][]).map(
    ([raHours, decDeg, mag, ci]) => ({ raHours, decDeg, mag, ci }),
  ),
]

function visibleStarCount(limit: number) {
  let lo = 0
  let hi = pointStars.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (pointStars[mid].mag <= limit) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function starPointGeometry(
  catalog: readonly PointStar[],
  radius: number,
) {
  const count = catalog.length
  const positions = new Float32Array(count * 3)
  const sizes = new Float32Array(count)
  const brightness = new Float32Array(count)
  const halos = new Float32Array(count)
  const mags = new Float32Array(count)
  const colors = new Float32Array(count * 3)
  const dir = new THREE.Vector3()
  for (let i = 0; i < count; i += 1) {
    const star = catalog[i]!
    dir.copy(j2000ToNasaMapDirection(star.raHours, star.decDeg)).multiplyScalar(radius)
    positions[i * 3] = dir.x
    positions[i * 3 + 1] = dir.y
    positions[i * 3 + 2] = dir.z
    sizes[i] = celestialStarSizePx(star.mag)
    brightness[i] = celestialStarBrightness(star.mag)
    halos[i] = celestialStarHalo(star.mag)
    mags[i] = star.mag
    const [r, g, b] = starDisplayColorFromBv(star.ci)
    colors[i * 3] = r
    colors[i * 3 + 1] = g
    colors[i * 3 + 2] = b
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aBrightness', new THREE.BufferAttribute(brightness, 1))
  geometry.setAttribute('aHalo', new THREE.BufferAttribute(halos, 1))
  geometry.setAttribute('aMag', new THREE.BufferAttribute(mags, 1))
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3))
  return geometry
}

function starPixelRatio(renderer: THREE.WebGLRenderer, camera: THREE.Camera, photo: boolean) {
  return (photo ? 2 : renderer.getPixelRatio()) * (camera?.userData.waterStarScale ?? 1)
}

function createHygStarPoints(
  catalog: readonly PointStar[],
  radius: number,
): { points: THREE.Points; dispose: () => void } {
  const geometry = starPointGeometry(catalog, radius)
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    // Stellarium-style GL_ONE, GL_ONE — soft halo adds directly (no SrcAlpha² kill).
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
    fog: false,
    toneMapped: false,
    uniforms: {
      uSkyLift: skyLiftUniform,
      uMoonContrast: { value: new THREE.Vector4(0, 1, 0, 0) },
      uStelMode: stelModeUniform,
      uOpacity: { value: 1 },
      uPixelRatio: {
        value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
      },
      // Diffuse max-glow needs a wide sprite; energy stays soft (no white pâté).
      uMaxPointSize: { value: 72 },
      uMagLimit: { value: 7 },
      uEclipseSky: { value: 0 },
      uStarProfile: { value: null },
      uStarPollution: { value: new THREE.Vector2() },
      // FOV adaptation (Stellarium lnfovFactor): grows as FOV shrinks.
      uZoomBoost: { value: 1 },
      uEyeCore: { value: 0 },
      // >1 helps stars punch through residual Rayleigh glow.
      uSkyComp: { value: 1 },
      // User glow on bright stars (0 = cores only).
      uGlow: { value: 1 },
    },
    vertexShader: /* glsl */ `
      ${STEL_PROJECT_GLSL}
      ${SKY_REFRACTION_GLSL}
      // Match Mesh*Materials under logarithmicDepthBuffer (Points don't get
      // Three's logdepthbuf chunks — without this they lose the depth test
      // against the sky dome and vanish).
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        varying float vFragDepth;
        varying float vIsPerspective;
        bool isPerspectiveMatrix(mat4 m) { return m[2][3] == -1.0; }
      #endif
      attribute float aSize;
      attribute float aBrightness;
      attribute float aHalo;
      attribute float aMag;
      attribute vec3 aColor;
      uniform float uPixelRatio;
      uniform float uMaxPointSize;
      ${MOON_CONTRAST_GLSL}
      ${STAR_REVEAL_GLSL}
      ${TRAIL_WEIGHT_GLSL}
      uniform float uMagLimit;
      uniform float uEclipseSky;
      uniform float uZoomBoost;
      uniform float uEyeCore;
      uniform float uGlow;
      varying float vPointWeight;
      varying vec3 vColor;
      varying float vBrightness;
      varying float vHalo, vDiameter, vSpread;
      void main() {
        float reveal = starReveal(mat3(modelMatrix) * position, aMag, uMagLimit);
        float transmission = 1.0;
        if (uEclipseSky <= 0.0) {
          // Local up is sin(elevation), independent of camera tilt and zoom.
          float up = normalize(mat3(modelMatrix) * position).y;
          // Atmospheric extinction hides faint stars first near the horizon.
          transmission = horizonTransmission(up, aMag);
          reveal *= transmission;
          if (uEyeCore > 0.5) reveal *= 1.0 + 0.45 * smoothstep(0.25, 0.75, up);
        }
        if (uEclipseSky > 0.0) {
          // Bright horizon and short dark adaptation during totality.
          float altitude = normalize(mat3(modelMatrix) * position).y;
          float limit = mix(-4.5, 3.5, uEclipseSky) - 2.8 * exp(-max(altitude,0.0)*5.0);
          reveal *= smoothstep(0.0, .13, altitude) * (1.0 - smoothstep(limit - 1.4, limit, aMag));
          reveal *= 1.0 - .78 * smoothstep(0., 3.5, aMag);
        }
        vColor = aColor;
        vBrightness = aBrightness * reveal * moonContrast(0.18 + 0.35 * smoothstep(0.0, 6.0, aMag));
        if (vBrightness <= 0.0) {
          vStelRay = vec3(0.0, 0.0, -1.0);
          vStelSt = vec2(0.0);
          vStelBad = 1.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          return;
        }
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = stelProject(apparentSkyPosition(mv));
        #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
          vFragDepth = 1.0 + gl_Position.w;
          vIsPerspective = float(isPerspectiveMatrix(projectionMatrix));
        #endif
        // Wide sprite only for bloom room (PSF stays soft & dim in the fringe).
        ${STAR_PROFILE_GLSL}
        ${PHOTO_PROFILE_GLSL}
        ${STAR_SPRITE_GLSL}
        if (uEclipseSky > 0.0) vHalo *= reveal;
        else if (uEyeCore < 0.5) vHalo *= transmission;
        vHalo *= twilightGain(aMag);
        vPointWeight = 1.0 - trailWeight();
      }
    `,
    fragmentShader: /* glsl */ `
      ${STEL_FRAGMENT_GLSL}
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        uniform float logDepthBufFC;
        varying float vFragDepth;
        varying float vIsPerspective;
      #endif
      uniform float uOpacity;
      uniform float uSkyComp;
      uniform float uEyeCore;
      varying float vPointWeight;
      varying vec3 vColor;
      varying float vBrightness;
      varying float vHalo, vDiameter, vSpread;
      void main() {
        #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
          gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(vFragDepth) * logDepthBufFC * 0.5;
        #endif
        stelDiscardBow();
        if (uEyeCore > 0.5) {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r2 = dot(p, p);
          float peak = 1.0 - exp(-vBrightness * uOpacity * uSkyComp);
          float energy = peak * (exp(-r2 * 16.0) + 0.18 * vHalo * exp(-r2 * 5.0));
          gl_FragColor = vec4(vColor * energy, energy);
        } else {
          ${STAR_FRAGMENT_GLSL}
        }
        gl_FragColor *= vPointWeight;
      }
    `,
  })

  const points = new THREE.Points(geometry, material)
  points.onBeforeRender = (renderer, _scene, camera) => {
    material.uniforms.uPixelRatio.value = starPixelRatio(renderer, camera, material.uniforms.uPhotoCapture.value)
  }
  points.name = 'hygCelestialStars'
  points.frustumCulled = false
  // Above milky way / grid / figures so pinpricks stay readable.
  points.renderOrder = -5
  return {
    points,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    },
  }
}

/**
 * Each instance draws one time slice of the exposure for the entire catalogue.
 * The shot timestamp is the midpoint of the rotation around the NCP (+Y).
 */
function createHygStarTrails(
  catalog: readonly PointStar[],
  radius: number,
): {
  lines: THREE.LineSegments
  material: THREE.ShaderMaterial
  dispose: () => void
} {
  const count = catalog.length
  const positions = new Float32Array(count * 2 * 3)
  const ends = new Float32Array(count * 2)
  const sizes = new Float32Array(count * 2)
  const halos = new Float32Array(count * 2)
  const brightness = new Float32Array(count * 2)
  const mags = new Float32Array(count * 2)
  const colors = new Float32Array(count * 2 * 3)
  const dir = new THREE.Vector3()
  for (let i = 0; i < count; i += 1) {
    const star = catalog[i]!
    dir.copy(j2000ToNasaMapDirection(star.raHours, star.decDeg)).multiplyScalar(
      radius,
    )
    const bright = celestialStarBrightness(star.mag)
    const [cr, cg, cb] = starDisplayColorFromBv(star.ci)
    for (let e = 0; e < 2; e += 1) {
      const idx = i * 2 + e
      positions[idx * 3] = dir.x
      positions[idx * 3 + 1] = dir.y
      positions[idx * 3 + 2] = dir.z
      ends[idx] = e === 0 ? -1 : 1
      sizes[idx] = celestialStarSizePx(star.mag)
      halos[idx] = celestialStarHalo(star.mag)
      brightness[idx] = bright
      mags[idx] = star.mag
      colors[idx * 3] = cr
      colors[idx * 3 + 1] = cg
      colors[idx * 3 + 2] = cb
    }
  }

  const geometry = new THREE.InstancedBufferGeometry()
  geometry.instanceCount = 1
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aEnd', new THREE.BufferAttribute(ends, 1))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  geometry.setAttribute('aHalo', new THREE.BufferAttribute(halos, 1))
  geometry.setAttribute('aBrightness', new THREE.BufferAttribute(brightness, 1))
  geometry.setAttribute('aMag', new THREE.BufferAttribute(mags, 1))
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3))

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    fog: false,
    toneMapped: false,
    uniforms: {
      uSkyLift: skyLiftUniform,
      uMoonContrast: { value: new THREE.Vector4(0, 1, 0, 0) },
      uStelMode: stelModeUniform,
      uOpacity: { value: 1 },
      uTrailArcRad: { value: 0 },
      uViewport: { value: new THREE.Vector4() },
      uTrailSegments: { value: 1 },
      uMagLimit: { value: 7 },
    },
    vertexShader: /* glsl */ `
      ${STEL_PROJECT_GLSL}
      ${SKY_REFRACTION_GLSL}
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        varying float vFragDepth;
        varying float vIsPerspective;
        bool isPerspectiveMatrix(mat4 m) { return m[2][3] == -1.0; }
      #endif
      attribute float aEnd;
      attribute float aSize, aHalo;
      uniform float uPixelRatio, uZoomBoost, uMaxPointSize, uGlow, uEyeCore, uSkyComp, uOpacity;
      uniform vec4 uViewport;
      attribute float aBrightness;
      attribute float aMag;
      attribute vec3 aColor;
      uniform float uTrailArcRad;
      uniform float uTrailSegments;
      ${MOON_CONTRAST_GLSL}
      ${STAR_REVEAL_GLSL}
      ${TRAIL_WEIGHT_GLSL}
      uniform float uMagLimit;
      varying vec3 vColor;
      varying float vBrightness;
      float sampleEnergy(vec2 offset, float diameter, float spread, float vBrightness, float vHalo) {
        float r2 = 4.0 * dot(offset, offset) / (diameter * diameter * spread * spread);
        ${STAR_ENERGY_GLSL}
        return energy;
      }
      void main() {
        vec3 direction = mat3(modelMatrix) * position;
        float transmission = horizonTransmission(normalize(direction).y, aMag);
        float reveal = starReveal(direction, aMag, uMagLimit) * transmission;
        vColor = aColor;
        vBrightness = aBrightness * reveal * moonContrast(0.18 + 0.35 * smoothstep(0.0, 6.0, aMag));
        float weight = trailWeight();
        if (vBrightness <= 0.0 || weight == 0.0 || uTrailArcRad < 1.0e-5) {
          vStelRay = vec3(0.0, 0.0, -1.0);
          vStelSt = vec2(0.0);
          vStelBad = 1.0;
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        // Match the static sprite at its actual subpixel position. A thin
        // line otherwise turns even an undersampled faint core into a bright streak.
        float vHalo;
        ${STAR_PROFILE_GLSL}
        vHalo *= transmission * twilightGain(aMag);
        ${PHOTO_PROFILE_GLSL}
        ${STAR_SPREAD_GLSL}
        vec4 center = stelProject(apparentSkyPosition(modelViewMatrix * vec4(position, 1.0)));
        vec2 pixel = uViewport.xy + (0.5 + 0.5 * center.xy / center.w) * uViewport.zw;
        vec2 d = abs(fract(pixel) - 0.5);
        float peak = sampleEnergy(d, diameter, spread, vBrightness, vHalo);
        float flux = peak
          + sampleEnergy(vec2(1.0-d.x, d.y), diameter, spread, vBrightness, vHalo)
          + sampleEnergy(vec2(d.x, 1.0-d.y), diameter, spread, vBrightness, vHalo)
          + sampleEnergy(1.0-d, diameter, spread, vBrightness, vHalo);
        // Once the sprite spans more than the four central samples, integrate
        // concentric rings, with finer spacing near the sharp core.
        if (diameter > 6.0) {
          float integral = 0.0;
          float radius = diameter * spread * 0.5;
          float inner = 0.0;
          for (int i = 1; i <= 12; ++i) {
            float t = float(i) / 12.0;
            float outer = radius * t * t;
            float energy = sampleEnergy(vec2(0.5*(inner+outer), 0.0), diameter, spread, vBrightness, vHalo);
            integral += energy * 3.14159265 * (outer*outer - inner*inner);
            inner = outer;
          }
          flux = max(flux, integral);
        }
        // Rotate around NASA-map NCP (+Y): equatorial stars trail the most.
        float t = (float(gl_InstanceID) + 0.5 * (aEnd + 1.0)) / uTrailSegments;
        float a = (t - 0.5) * uTrailArcRad;
        float c = cos(a);
        float s = sin(a);
        vec3 p = vec3(
          position.x * c + position.z * s,
          position.y,
          -position.x * s + position.z * c
        );
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = stelProject(apparentSkyPosition(mv));
        float lengthPx = uEquatorTrailPx * length(position.xz) / length(position);
        if (uTrailSegments == 1.0 && center.w > 0.0 && gl_Position.w > 0.0) {
          lengthPx = length((gl_Position.xy/gl_Position.w - center.xy/center.w) * uViewport.zw);
        }
        // Once the star has crossed a pixel its contribution there is fixed.
        // Normalize by travel per minute, not the length of the entire arc.
        float minutes = uTrailArcRad / ${2 * Math.PI * 60 / SIDEREAL_DAY_S};
        float exposure = flux * max(1.0, minutes) / max(1.0, lengthPx);
        // Roll off bright overlaps by catalogue magnitude for long previews.
        // Preserve the short-exposure profile and the original core peak.
        float ceiling = min(0.9, pow(10.0, -0.2 * (aMag - 2.0)));
        float display = ceiling * (1.0 - exp(-exposure / ceiling));
        float intensity = mix(exposure, display, smoothstep(1.0, 5.0, minutes));
        vBrightness = weight * min(peak, intensity);
        #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
          vFragDepth = 1.0 + gl_Position.w;
          vIsPerspective = float(isPerspectiveMatrix(projectionMatrix));
        #endif
      }
    `,
    fragmentShader: /* glsl */ `
      ${STEL_FRAGMENT_GLSL}
      #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
        uniform float logDepthBufFC;
        varying float vFragDepth;
        varying float vIsPerspective;
      #endif
      varying vec3 vColor;
      varying float vBrightness;
      void main() {
        #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
          gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(vFragDepth) * logDepthBufFC * 0.5;
        #endif
        stelDiscardBow();
        gl_FragColor = vec4(vColor * vBrightness, vBrightness);
      }
    `,
  })

  const lines = new THREE.LineSegments(geometry, material)
  lines.name = 'hygCelestialStarTrails'
  lines.onBeforeRender = (renderer, _scene, camera) => {
    material.uniforms.uPixelRatio.value = starPixelRatio(renderer, camera, material.uniforms.uPhotoCapture.value)
    renderer.getCurrentViewport(material.uniforms.uViewport.value)
  }
  lines.frustumCulled = false
  lines.visible = false
  lines.renderOrder = -4
  return {
    lines,
    material,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    },
  }
}

function createConstellationLines(
  figures: readonly ConstellationFigure[],
  radius: number,
): { lines: THREE.LineSegments; dispose: () => void } {
  const positions: number[] = []
  const dirA = new THREE.Vector3()
  const dirB = new THREE.Vector3()
  const previous = new THREE.Vector3()
  const current = new THREE.Vector3()
  for (const figure of figures) {
    for (let i = 0; i < figure.points.length - 1; i += 1) {
      const a = figure.points[i]!
      const b = figure.points[i + 1]!
      dirA.copy(j2000ToNasaMapDirection(a.raHours, a.decDeg)).multiplyScalar(radius)
      dirB.copy(j2000ToNasaMapDirection(b.raHours, b.decDeg)).multiplyScalar(radius)
      // Sample inside the projector's rear exclusion cap (~3.6°) even
      // when both stars lie outside it on opposite sides of the antipode.
      const steps = Math.max(1, Math.ceil(THREE.MathUtils.radToDeg(dirA.angleTo(dirB))))
      previous.copy(dirA)
      for (let step = 1; step <= steps; step += 1) {
        current.lerpVectors(dirA, dirB, step / steps).setLength(radius)
        positions.push(previous.x, previous.y, previous.z, current.x, current.y, current.z)
        previous.copy(current)
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3),
  )
  const material = new THREE.LineBasicMaterial({
    color: 0xb8c4d8,
    transparent: true,
    opacity: 0.38,
    depthTest: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
  })
  attachStelProjector(material, { refractSky: true })
  const lines = new THREE.LineSegments(geometry, material)
  lines.name = 'iauConstellationFigures'
  lines.frustumCulled = false
  lines.renderOrder = -8
  return {
    lines,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    },
  }
}

/**
 * Vector celestial overlays (HYG stars, IAU figures, RA/Dec grid) that live in
 * the same NASA celestial parent as the milky-way texture/tiles.
 */
export function createCelestialVectorLayers(
  radius = CELESTIAL_SKY_DISTANCE_M,
): CelestialVectorLayerHandle {
  const root = new THREE.Group()
  root.name = 'celestialVectorLayers'

  const stars = createHygStarPoints(pointStars, radius * 0.994)
  const trails = createHygStarTrails(pointStars, radius * 0.994)
  const figures = createConstellationLines(CONSTELLATION_FIGURES, radius * 0.993)
  const grid = createSkyGrid(radius * 0.992, true)

  stars.points.visible = false
  trails.lines.visible = false
  figures.lines.visible = false
  grid.lines.visible = false
  root.add(trails.lines, stars.points, figures.lines, grid.lines)

  const starMat = stars.points.material as THREE.ShaderMaterial
  const trailMat = trails.material
  for (const key of ['uPixelRatio', 'uZoomBoost', 'uMaxPointSize', 'uGlow', 'uEyeCore', 'uSkyComp', 'uStarProfile', 'uStarPollution']) {
    trailMat.uniforms[key] = starMat.uniforms[key]
  }
  starMat.uniforms.uEquatorTrailPx = trailMat.uniforms.uEquatorTrailPx = { value: 0 }
  starMat.uniforms.uPhotoCapture = trailMat.uniforms.uPhotoCapture = { value: 0 }
  const moonContrast = starMat.uniforms.uMoonContrast
  trailMat.uniforms.uMoonContrast = moonContrast
  const moonGlare = new THREE.Vector4(0, 1, 0, 0)
  starMat.uniforms.uPreviewCutoff = trailMat.uniforms.uPreviewCutoff = { value: previewStarCutoff(40) }
  starMat.uniforms.uTwilightCutoff = trailMat.uniforms.uTwilightCutoff = { value: DARK_SKY_CUTOFF }
  starMat.uniforms.uMoonGlare = trailMat.uniforms.uMoonGlare = { value: moonGlare }
  const figureMat = figures.lines.material as THREE.LineBasicMaterial
  const figureBase = figureMat.opacity
  let starsWanted = false
  let trailArcRad = 0
  let layerOpacity = 1
  let starBrightness = 1
  let starGlow = STAR_GLOW_DEFAULT
  let skyComp = 1
  let viewFovDeg = 40

  const applyStarOpacity = () => {
    const gain = layerOpacity * starBrightness
    starMat.uniforms.uOpacity.value = gain
    trailMat.uniforms.uOpacity.value = gain
    starMat.uniforms.uSkyComp.value = skyComp
    const glowScale = starGlowMulForFov(viewFovDeg)
    starMat.uniforms.uGlow.value = starGlow * (starMat.uniforms.uEyeCore.value
      ? Math.max(0.8, glowScale)
      : 0.94 * glowScale / STAR_GLOW_DEFAULT)
  }

  const syncTrailVisibility = () => {
    trails.lines.visible = starsWanted && trailArcRad > 1e-5
    trailMat.uniforms.uTrailArcRad.value = trailArcRad
    applyStarOpacity()
  }

  return {
    root,
    moonContrast,
    starProfile: starMat.uniforms.uStarProfile,
    starPollution: starMat.uniforms.uStarPollution.value,
    trailArcRad: trailMat.uniforms.uTrailArcRad,
    points: stars.points,
    figures: figures.lines,
    grid: grid.lines,
    updateGrid: grid.update,
    trails: trails.lines,
    setStarsVisible: (visible) => {
      starsWanted = visible
      stars.points.visible = visible
      syncTrailVisibility()
    },
    setConstellationsVisible: (visible) => {
      figures.lines.visible = visible
    },
    setGridVisible: (visible) => {
      grid.lines.visible = visible
    },
    setOpacity: (opacity) => {
      layerOpacity = THREE.MathUtils.clamp(opacity, 0, 1)
      applyStarOpacity()
      figureMat.opacity = figureBase * layerOpacity
    },
    setStarBrightness: (brightness) => {
      starBrightness = clampStarBrightness(brightness)
      applyStarOpacity()
    },
    setStarGlow: (glow) => {
      starGlow = clampStarGlow(glow)
      applyStarOpacity()
    },
    setSkyComp: (comp) => {
      skyComp =
        Number.isFinite(comp) && comp > 0 ? Math.min(3, Math.max(0.5, comp)) : 1
      applyStarOpacity()
    },
    setView: (fovYDeg, reveal) => {
      viewFovDeg = Number.isFinite(fovYDeg) ? fovYDeg : 40
      const moon = moonContrast.value
      const siteLoss = Math.max(0, reveal?.magPenalty ?? 0)
      const background = moonStarBackground(moon.w, moon.y, siteLoss)
      moonGlare.set(moon.x, moon.y, moon.z, 20 * background / (1 + background))
      const mag = starMagLimitForFov(viewFovDeg, background > 0
        ? { ...reveal, magPenalty: siteLoss + 1.25 * Math.log10(1 + background) }
        : reveal)
      const cutoff = previewStarCutoff(viewFovDeg, reveal)
      starMat.uniforms.uPreviewCutoff.value = cutoff
      const twilight = reveal?.twilightCutoff ?? DARK_SKY_CUTOFF
      starMat.uniforms.uTwilightCutoff.value = twilight
      const count = visibleStarCount(Math.min(mag, cutoff, twilight))
      stars.points.geometry.setDrawRange(0, count)
      trails.lines.geometry.setDrawRange(0, count * 2)
      starMat.uniforms.uMagLimit.value = mag
      starMat.uniforms.uEyeCore.value = reveal?.nakedEye ? 1 : 0
      starMat.uniforms.uPhotoCapture.value = reveal?.photoCapture ? 1 : 0
      starMat.uniforms.uZoomBoost.value = starZoomBoostForFov(viewFovDeg)
      trailMat.uniforms.uMagLimit.value = mag
      // Glow mul depends on FOV — refresh uGlow without waiting for slider.
      applyStarOpacity()
    },
    setStarTrailArcRad: (arcRad, drawingHeight = 768, captureFov) => {
      trailArcRad =
        Number.isFinite(arcRad) && arcRad > 0 ? Math.min(arcRad, Math.PI) : 0
      const pxPerRad = captureFov
        ? drawingHeight / (2 * Math.tan(captureFov * DEG / 2))
        : drawingHeight / (Math.max(0.01, viewFovDeg) * DEG)
      starMat.uniforms.uEquatorTrailPx.value = trailArcRad * pxPerRad
      // Bound the chord error (radius × angle² / 8) to about ¼ pixel.
      // Zoom only changes the sampling density, never the swept angle.
      const segments = Math.max(1, Math.ceil(trailArcRad * Math.sqrt(pxPerRad / 2)))
      const geometry = trails.lines.geometry as THREE.InstancedBufferGeometry
      geometry.instanceCount = segments
      trailMat.uniforms.uTrailSegments.value = segments
      syncTrailVisibility()
    },
    dispose: () => {
      stars.dispose()
      trails.dispose()
      figures.dispose()
      grid.dispose()
    },
  }
}
