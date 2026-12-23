/**
 * Local light-pollution halo + volumetric clouds — screen pass (Chamonix HTML
 * prototype port).
 *
 * When active, the frame is drawn into an offscreen target (colour + depth),
 * then one fullscreen shader:
 *   1. rebuilds the view ray for the active projection (recti / stereo / …),
 *   2. stops it at the opaque depth (terrain / LOD rings),
 *   3. integrates PL volume (when loaded) and/or three cloud layers,
 *   4. composites attenuated scene + glow (stars / MW behind clouds fade).
 *
 * Inactive (no clouds, no halo, no diagnostic) → caller keeps a direct path.
 */

/** Bump when the composite shader changes so ImmersiveView remounts the pass. */
export const LOCAL_HALO_PASS_REV = 61
import * as THREE from 'three'
import { nightGlowGain } from './localHaloSettings'
import { EARTH_RADIUS_M } from '../../globeConstants'
import { stelModeUniform } from '../../stelProjector'
import type { ViewfinderWeather } from '../../viewfinderWeather'
import { weatherLayersForShader, weatherWantsVolumePass } from '../../viewfinderWeather'
import {
  ENU_M_PER_DEG,
  HALO_FIELD_SPEC,
  toHalfBits,
  type HaloGroundGrid,
  type HaloProjector,
  type HaloRaster,
} from './haloFieldCore'

/** Prototype tint mapping (artistic, not a blackbody conversion). */
export function localHaloTint(tempK: number): [number, number, number] {
  const f = (tempK - 1800) / 3700
  return [1, 0.3 + f * 0.58, 0.075 + f * 0.7]
}

/** Prototype diagnostic palette scale: log(1 + r) / log(1 + 35). */
export function viirsDiagnosticT(radiance: number): number {
  return Math.min(1, Math.max(0, Math.log1p(radiance) / Math.log1p(35)))
}

export type LocalHaloTuning = {
  nakedEye?: boolean
  enabled: boolean
  /** 0…2.5 (prototype slider / 100). */
  intensity: number
  heightKm: number
  /** 0.05…1 (prototype slider / 100). */
  haze: number
  tempK: number
  groundView: boolean
  groundAlpha: number
  /** 0…1 — 1 at full night, 0 in daylight (halo only, not the diagnostic). */
  night: number
}

export type LocalHaloField = {
  field: Uint16Array
  raster: HaloRaster
  /** Relief used by the screening — also stops rays where depth has holes. */
  ground: HaloGroundGrid
  projector: HaloProjector
  /** Volume vertical bounds (km MSL). */
  yMinKm: number
  yMaxKm: number
  referenceAltitudeKm: number
  /** Zone centre in scene metres (x east, z south). */
  centerScene: { x: number; z: number }
}

export type LocalHaloTerrainFrame = {
  baseElevationM: number
  verticalExaggeration: number
}

export type LocalHaloCloudFrame = {
  weather: ViewfinderWeather
  /** Display-referred sky colour driving cloud ambient (daytime). */
  moonDirection: THREE.Vector3
  moonStrength: number
  sunDirection: THREE.Vector3
  skyLight: THREE.Color
  /** Wind-adjusted animation time shared by the sky and its reflection. */
  cloudTimeSec: number
  cloudExposure?: number
  auroraLight: THREE.Texture | null
  /** Integrate inside the prototype box when comparing Chamonix. */
  reference: boolean
  /** Regional sky contribution before twilight attenuation. */
  skyLp: number
  /** 0 at night → force proto #0b1423 ambient; 1 = use skyLight. */
  dayFactor: number
}

const STEPS_HALO = 112
const STEPS_CLOUDS = 192
/** Below the screening relief by more than this → the ray is inside rock. */
const GROUND_STOP_MARGIN_KM = '0.05'

const VERTEX = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const FRAGMENT = /* glsl */ `
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform sampler2D uMotionVolume;
uniform sampler3D uVolume;
uniform sampler3D uNoise;
uniform sampler2D uRaw;
uniform sampler2D uGround;
uniform float uGroundExtentKm;
uniform float uHasVolume;
uniform float uStelMode;
uniform vec2 uNdcScale;
uniform mat3 uCamRot;
uniform vec3 uEye;
uniform float uLog2Far;

// Scene (m, x east, z south, y mesh) → prototype frame (km, y MSL).
uniform vec2 uCenter;
uniform float uBaseElevM;
uniform float uExag;
uniform float uEarthR;
uniform vec3 uBoxMinScene;
uniform vec3 uBoxMaxScene;
uniform vec3 uBoxMinKm;
uniform vec3 uBoxSizeKm;
uniform float uRefAltKm;

uniform float uPower;
uniform float uGlowGain;
/** 1 when local-halo toggle is on — gates AIR glow only (not cloud city fill). */
#ifdef CLOUDS_WITHOUT_HALO
#define uHaloAir 0.0
#else
uniform float uHaloAir;
#endif
uniform float uVertical;
uniform float uHaze;
uniform float uBlocking;
uniform vec3 uTint;
#ifdef CLOUDS_WITHOUT_HALO
#define uReference 0.0
#define uCloudOn 1.0
#else
uniform float uReference;

uniform float uCloudOn;
#endif
uniform float uCloudTime, uCloudExposure;
uniform sampler2D uAuroraLight;
uniform bool uHasAurora;

uniform vec3 uSkyLight, uSunDir, uMoonDir;
uniform float uMoonStrength;
uniform vec4 uLayers[3];
uniform float uCloudSteps;
/** Max ray length for full-sky cloud slabs (scene metres). */
uniform float uCloudFarM;
/** Sky-panel PL × night (≈0…2) — under-lights clouds when volume ill is weak. */
uniform float uSkyLp;
/** 0 = full night ambient (#0b1423), 1 = daytime skyLight. */
#ifdef NIGHT_CLOUDS
#define uDayFactor 0.0
#else
uniform float uDayFactor;
#endif

uniform float uGroundView;
uniform float uGroundAlpha;
uniform int uGeoMode;
uniform vec2 uGeoOrigin;
uniform vec2 uGeoScale;
uniform vec4 uRaster;
uniform ivec2 uRasterSize;

vec3 viewDirFromScreen(vec2 uv) {
  vec2 st = (uv * 2.0 - 1.0) * uNdcScale;
  if (uStelMode < 0.5) {
    float s2 = dot(st, st);
    float denom = s2 + 4.0;
    return normalize(vec3(st * (4.0 / denom), (s2 - 4.0) / denom));
  } else if (uStelMode < 1.5) {
    float ca = cos(st.y);
    return normalize(vec3(sin(st.x) * ca, sin(st.y), -cos(st.x) * ca));
  }
  return normalize(vec3(st, -1.0));
}

vec2 boxRange(vec3 ro, vec3 rd) {
  vec3 inv = 1.0 / (rd + vec3(1e-9));
  vec3 a = (uBoxMinScene - ro) * inv;
  vec3 b = (uBoxMaxScene - ro) * inv;
  vec3 lo = min(a, b);
  vec3 hi = max(a, b);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}

vec3 toProtoKm(vec3 p) {
  float r2 = dot(p.xz, p.xz);
  float msl = (p.y + r2 / (2.0 * uEarthR)) / uExag + uBaseElevM;
  return vec3((p.x - uCenter.x) * 0.001, msl * 0.001, (p.z - uCenter.y) * 0.001);
}

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

float srgbToLinear(float c) {
  return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}
vec3 srgbToLinear(vec3 c) {
  return vec3(srgbToLinear(c.r), srgbToLinear(c.g), srgbToLinear(c.b));
}
vec2 geoFromProto(vec2 xz) {
  if (uGeoMode == 1) {
    vec2 merc = uGeoOrigin + xz * uGeoScale.x;
    return vec2(merc.x * 360.0 - 180.0,
      atan(sinh(3.14159265359 * (1.0 - 2.0 * merc.y))) * 57.2957795131);
  }
  return vec2(uGeoOrigin.x + xz.x * uGeoScale.x, uGeoOrigin.y - xz.y * uGeoScale.y);
}

// The noise volume has one mip level. No screen-space derivatives are needed
// for any of the density or lighting probes inside the divergent march.
vec4 cloudNoise(vec3 q) {
  return textureLod(uNoise, q, 0.0);
}

float noiseField(vec3 q) {
  return cloudNoise(q).r * 0.62
    + cloudNoise(q * 2.07 + vec3(0.17, 0.41, 0.31)).r * 0.26
    + cloudNoise(q * 4.13 + vec3(0.53, 0.23, 0.67)).r * 0.12;
}

// Prototype cloudLayer — p in km, y = MSL km. layers = (alt, thick, cover, density).
float cloudSampleTime;
float cloudLayer(vec3 p, int k) {
  vec4 layer = uLayers[k];
  float h = (p.y - layer.x) / max(layer.y, 1e-4);
  if (h <= 0.0 || h >= 1.0 || layer.z <= 0.0 || layer.w <= 0.0) return 0.0;
  if (uReference < 0.5 && ((k == 0 && h <= 0.05) || (k == 1 && h <= 0.04))) return 0.0;
  vec3 q = p * vec3(0.023, 0.055, 0.023) + vec3(float(k) * 0.31, float(k) * 0.17, float(k) * 0.43);
  if (k == 1) q *= vec3(1.5, 0.8, 1.5);
  if (k == 2) q *= vec3(0.35, 1.7, 3.2);
  vec2 wind = vec2(0.00009, 0.000045) * cloudSampleTime * (1.0 + float(k) * 0.6);
  q.xz += wind;
  if (uReference < 0.5) {
    float rangeKm = length(p.xz - (uEye.xz - uCenter) * 0.001);
    vec2 xy = p.xz + wind / 0.023;
    // Broad variations break up the deck into groups with their own orientation.
    vec2 warp = vec2(cloudNoise(vec3(xy * 0.0027, 0.27)).r,
                     cloudNoise(vec3(xy * 0.0039, 0.71)).r) - 0.5;
    vec2 local = vec2(dot(vec2(0.95, 0.31), xy), dot(vec2(-0.31, 0.95), xy));
    float envelope = cloudNoise(vec3(xy * 0.006 + warp * 0.07, 0.38)).r;
    // Soften 5 km envelope swings at horizon distance so grazing banks don't
    // compress into alternating light/dark horizontal ribbons.
    float envFar = smoothstep(32.0, 115.0, rangeKm);
    envelope = mix(envelope, 0.5 + (envelope - 0.5) * 0.35, envFar);
    float threshold = mix(0.78, 0.18, layer.z);
    if (k == 1) {

      float fineLod = 1.0 - smoothstep(20.0, 75.0, rangeKm);
      float lobeLod = 1.0 - smoothstep(45.0, 150.0, rangeKm);
      float coreLod = 1.0 - smoothstep(90.0, 240.0, rangeKm);
      // A broad footprint feeds several rising lobes above a common cloud base.
      // An oblique slice through the volume avoids repeating the same row of cells.
      vec2 footprint = (xy + 8.0 * warp) * 0.046;
      vec3 bankPos = vec3(0.86, 0.48, 0.17) * footprint.x
                   + vec3(-0.39, 0.83, -0.40) * footprint.y;
      float core = coreLod > 0.0
        ? mix(0.5, cloudNoise(bankPos + vec3(0.0, 0.0, 0.42 + h * 0.09)).g, coreLod)
        : 0.5;
      vec3 lobePos = bankPos.yzx * 2.65 + vec3(0.19, 0.37, 0.31 + h * 0.16);
      float lobes = lobeLod > 0.0
        ? mix(core, cloudNoise(lobePos).g, lobeLod)
        : core;
      float surface = 0.44 * core + 0.23 * envelope + 0.33 * lobes;
      // Strong updrafts fill the slab vertically; their flanks taper sooner.
      float updraft = smoothstep(0.40, 0.77, 0.58 * core + 0.42 * lobes);
      float crownHeight = mix(0.44, 1.0, updraft);
      surface -= 0.21 * pow(h / crownHeight, 2.0);
      surface += 0.13 * updraft * smoothstep(0.15, 0.6, h);
      if (fineLod > 0.0) {
        vec2 detail = cloudNoise(lobePos * 2.3).rg;
        surface += fineLod * (0.12 * (detail.g - 0.5) + 0.035 * (detail.r - 0.5));
      }
      // Moist regions sustain a lower base; drier gaps lift and fray the bank.
      float humidity = cloudNoise(vec3(xy * 0.0013 + warp * 0.018, 0.63)).r;
      float dry = 1.0 - smoothstep(0.25, 0.72, humidity);
      float base = 0.04 + 0.22 * dry + 0.14 * (1.0 - lobes) * (1.0 - core);
      // Cluster neighbouring cumulus in humid patches and open wider clearings between them.
      surface += (0.10 - 0.33 * dry) * (1.0 - layer.z);
      return smoothstep(base, base + 0.13, h) * (1.0 - smoothstep(0.90, 1.0, h))
        * smoothstep(threshold - 0.14, threshold + 0.10, surface) * layer.w;
    }
    if (k == 0) {
      // Rounded updrafts share a condensation level, but reach different tops.
      // Filter sub-pixel cells at long range to prevent horizon ripple aliasing
      // while saving 3D noise taps on distant samples.
      float fineLod = 1.0 - smoothstep(14.0, 50.0, rangeKm);
      float cellLod = 1.0 - smoothstep(28.0, 100.0, rangeKm);
      vec3 cellPos = vec3((xy + warp * 2.2) * 0.14, h * 0.14);
      float turret = cellLod > 0.0
        ? mix(0.5, cloudNoise(cellPos).g, cellLod)
        : 0.5;
      float smallLobes = fineLod > 0.0
        ? mix(turret, cloudNoise(cellPos * 2.13 + vec3(0.19, 0.33, 0.51)).g, fineLod)
        : turret;
      float billows = 0.72 * turret + 0.28 * smallLobes;
      float mass = 0.50 * envelope + 0.50 * billows;
      float cloudTop = clamp(0.20 + 0.90 * billows + 0.22 * (envelope - 0.5), 0.22, 1.0);
      float base = 0.05 + 0.06 * (1.0 - smallLobes);
      float profile = smoothstep(base, base + 0.12, h)
        * (1.0 - smoothstep(cloudTop - 0.19, cloudTop, h));
      if (profile == 0.0 || mass <= threshold - 0.09) return 0.0;
      float erosion = fineLod > 0.0
        ? mix(0.5, cloudNoise(cellPos * 1.7 + vec3(0.27)).r, fineLod)
        : 0.5;
      return smoothstep(threshold - 0.09, threshold + 0.14, mass - 0.09 * erosion)
        * profile * layer.w;
    }
    // A continuous moisture field creates cloud families and clear gaps.
    // Backtrace the falling ice through shear: a compact source aloft can
    // spread into several fine streaks lower down, all in world coordinates.
    float fall = (1.0 - h) * (1.0 - h);
    vec2 flow = local + warp * vec2(5.7, 4.4);
    flow -= fall * vec2(3.6 + 5.3 * envelope, 2.8 * warp.y);
    vec2 oblique = vec2(0.83 * flow.x + 0.56 * flow.y,
                        -0.56 * flow.x + 0.83 * flow.y);
    float bank = noiseField(vec3(oblique * vec2(0.0026, 0.0053), 0.38));
    float moisture = 0.70 * bank + 0.30 * envelope;
    float family = smoothstep(threshold - 0.11, threshold + 0.13, moisture);
    if (family == 0.0) return 0.0;
    float source = noiseField(vec3(flow * vec2(0.011, 0.024), 0.57));
    if (source <= 0.26) return 0.0; // Both heads and veil are zero.
    float heads = smoothstep(0.52, 0.76, source);
    float curl = cloudNoise(vec3(oblique * 0.014, 0.72)).r - 0.5;
    vec2 fibrePos = vec2(flow.x, flow.y + 1.7 * curl + fall * warp.x);
    float coarse = noiseField(vec3(fibrePos * vec2(0.0057, 0.047), 0.21));
    float fineLod = 1.0 - smoothstep(45.0, 140.0, rangeKm);
    float fine = fineLod > 0.0
      ? mix(coarse, cloudNoise(vec3(fibrePos * vec2(0.012, 0.12), 0.46)).r, fineLod)
      : coarse;
    float wisps = smoothstep(0.37, 0.72, coarse * 0.73 + fine * 0.27);
    float veil = smoothstep(0.26, 0.62, source);
    float profile = smoothstep(0.0, 0.23, h) * (1.0 - smoothstep(0.66, 1.0, h));
    return family * (heads * smoothstep(0.25, 0.72, h) + veil * wisps * 1.4)
      * profile * layer.w;
  }
  float n = noiseField(q);
  float threshold = mix(0.78, 0.18, layer.z);
  float body = smoothstep(threshold, threshold + 0.19, n);
  float profile = smoothstep(0.0, 0.18, h) * (1.0 - smoothstep(0.65, 1.0, h));
  return body * profile * layer.w;
}

float cloudDensity(vec3 p) {
  if (uCloudOn < 0.5) return 0.0;
  return cloudLayer(p, 0) + cloudLayer(p, 1) + cloudLayer(p, 2);
}

// The air is sampled inside the VIIRS box. For cloud lighting only, extend
// its boundary values with a smooth falloff and filter over a wider footprint.
float fieldLight(vec3 p) {
  vec3 uvw = clamp((p - uBoxMinKm) / uBoxSizeKm, vec3(0.0), vec3(1.0));
  vec2 light = texture(uVolume, uvw).rg;
  return mix(light.g, light.r, uBlocking) * exp(-max(p.y - 8.3, 0.0) / 2.0);
}

float cloudLightTap(vec3 p, float reach) {
  vec2 outside = max(abs(p.xz) - vec2(12.0), vec2(0.0));
  return fieldLight(p) * exp(-dot(outside, outside) / (reach * reach));
}

float diffuseCloudLight(vec3 p) {
  float height = max(p.y - uRefAltKm, 0.0);
  float radius = clamp(0.45 * height, 0.6, 3.6);
  float reach = 2.0 + radius;
  vec3 dx = vec3(radius, 0.0, 0.0);
  vec3 dz = dx.yyx;
  return 0.36 * cloudLightTap(p, reach) + 0.16 * (
    cloudLightTap(p + dx, reach) + cloudLightTap(p - dx, reach) +
    cloudLightTap(p + dz, reach) + cloudLightTap(p - dz, reach));
}

vec2 layerOcclusion(vec3 p, int k) {
  vec4 l = uLayers[k];
  // Below-cloud occlusion only modulates city light.
  if (l.z <= 0.0 || l.w <= 0.0 ||
      (p.y >= l.x + l.y && uPower * uHaloAir == 0.0 && uSkyLp == 0.0)) return vec2(0.0);
  float mid = l.x + l.y * 0.45;
  float local = cloudLayer(vec3(p.x, mid, p.z), k);
  return vec2(local * clamp(l.x + l.y - p.y, 0.0, l.y) * 1.4,
              local * clamp(p.y - l.x, 0.0, l.y) * 0.65);
}

vec2 columnOcclusion(vec3 p) {
  // Literal indices let the compiler discard the other layers' noise models.
  return exp(-(layerOcclusion(p, 0) + layerOcclusion(p, 1) + layerOcclusion(p, 2)));
}

float depthAt(ivec2 px, ivec2 hi) {
  return texelFetch(uDepth, clamp(px, ivec2(0), hi), 0).r;
}
float holeFilledDepth(ivec2 px) {
  ivec2 hi = textureSize(uDepth, 0) - 1;
  float depth = depthAt(px, hi);
  for (int d = 1; d <= 2; d++) {
    float h = max(depthAt(px - ivec2(d, 0), hi), depthAt(px + ivec2(d, 0), hi));
    float v = max(depthAt(px - ivec2(0, d), hi), depthAt(px + ivec2(0, d), hi));
    float pair = min(h, v);
    if (pair < depth - 0.01) depth = pair;
  }
  return depth;
}

// Sorted intersections with a curved cloud boundary (curve > 0).
// Near the zenith sqrt(d) almost equals slope. Use the product of the
// roots to recover the small one without subtracting nearly equal floats.
vec2 slabRoots(float curve, float slope, float height, float d) {
  float q = -0.5 * (slope + (slope < 0.0 ? -sqrt(d) : sqrt(d)));
  if (q == 0.0) return vec2(0.0);
  vec2 roots = vec2(q / curve, height / q);
  return roots.x <= roots.y ? roots : roots.yx;
}

void main() {
  ivec2 depthSize = textureSize(uDepth, 0);
#ifdef WRITE_VOLUME
  ivec2 pixel = ivec2(vUv * vec2(depthSize));
#else
  ivec2 pixel = ivec2(gl_FragCoord.xy);
#endif
  float depth = holeFilledDepth(pixel);
  vec3 nView = viewDirFromScreen(vUv);
  float w = exp2(depth * uLog2Far) - 1.0;
  float dist = uStelMode < 1.5 ? w : w / max(-nView.z, 1e-4);
  vec3 rd = normalize(uCamRot * nView);
  vec3 auroraLight = vec3(0.);
  if (uHasAurora && rd.y > 0.) {
    // Same equal-area projection as immersiveAurora. Blur the local arc and
    // add wider spill so adjacent clouds catch light beyond its silhouette.
    vec2 uv = .5 + .5 * rd.xz / sqrt(1. + rd.y);
    vec3 localArc = textureLod(uAuroraLight, uv, 2.5).rgb;
    vec3 diffuseArc = textureLod(uAuroraLight, uv, 4.5).rgb;
    // Soft response to preserve coloured spill from narrow, dim curtains.
    auroraLight = .48 * localArc + .24 * diffuseArc;
  }
  vec3 endPoint = uEye + rd * dist;

  vec3 glow = vec3(0.0);
  float trans = 1.0;
#ifdef RESOLVE_VOLUME
  // Interpolate lighting only among samples on the same side of a ridge.
  ivec2 grid = textureSize(uMotionVolume, 0);
  vec2 pos = vUv * vec2(grid) - 0.5;
  ivec2 base = ivec2(floor(pos));
  vec2 f = fract(pos);
  vec4 sum = vec4(0.0);
  float weights = 0.0;
  for (int y = 0; y < 2; y++) {
    for (int x = 0; x < 2; x++) {
      ivec2 tap = clamp(base + ivec2(x, y), ivec2(0), grid - 1);
      ivec2 fullPixel = ivec2((vec2(tap) + 0.5) * vec2(depthSize) / vec2(grid));
      float tapDepth = depthAt(fullPixel, depthSize - 1);
      if ((depth >= 0.99999) != (tapDepth >= 0.99999)) continue;
      float weight = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y)
        / (1.0 + 256.0 * abs(depth - tapDepth));
      sum += texelFetch(uMotionVolume, tap, 0) * weight;
      weights += weight;
    }
  }
  if (weights > 0.0) {
    glow = sum.rgb / weights;
    trans = sum.a / weights;
  }
#else
  vec2 box = boxRange(uEye, rd);
#ifdef HALO_ONLY
  // With no cloud slabs, the sorted union contains just the clipped halo box.
  vec2 haloRange = vec2(max(0.0, box.x), min(dist, box.y));
  float total = max(0.0, haloRange.y - haloRange.x);
  if (total > 0.0 && uHaloAir > 0.0) {
    float stride = total / float(${STEPS_HALO});
#else
  vec2 ranges[7];
  int nRanges = 0;
  if (uHaloAir > 0.0 || uReference >= 0.5) {
    vec2 hr = vec2(max(0.0, box.x), min(dist, box.y));
    if (hr.y > hr.x) ranges[nRanges++] = hr;
  }
  float farM = min(dist, uCloudFarM);
  // Enclose each curved MSL slab with one or two ray intervals, skipping the
  // empty air beneath a slab when a grazing ray dips below and re-enters it.
  float eyeKm = toProtoKm(uEye).y;
  float slope = (rd.y + dot(uEye.xz, rd.xz) / uEarthR) * 0.001 / uExag;
  float curve = dot(rd.xz, rd.xz) * 0.001 / (2.0 * uEarthR * uExag);
  for (int k = 0; k < 3; k++) {
    vec4 layer = uLayers[k];
    if (uReference < 0.5 && uCloudOn > 0.5 && layer.z * layer.w > 0.0) {
      float top = eyeKm - layer.x - layer.y;
      if (curve * farM * farM < 0.00001) {
        vec2 r = vec2(0.0);
        if (abs(slope) * farM < 0.00001) {
          if (top <= 0.0 && top + layer.y >= 0.0) r.y = farM;
        } else {
          vec2 t = -vec2(top, top + layer.y) / slope;
          r = vec2(max(0.0, min(t.x, t.y)), min(farM, max(t.x, t.y)));
        }
        if (r.y > r.x) ranges[nRanges++] = r;
      } else {
        float d = slope * slope - 4.0 * curve * top;
        if (d >= 0.0) {
          vec2 r = slabRoots(curve, slope, top, d);
          r = clamp(r, 0.0, farM);
          if (r.y > r.x) {
            float lowerD = d - 4.0 * curve * layer.y;
            if (lowerD > 0.0) {
              vec2 gap = slabRoots(curve, slope, top + layer.y, lowerD);
              if (r.x >= gap.x) {
                r.x = max(r.x, gap.y);
                if (r.y > r.x) ranges[nRanges++] = r;
              } else if (r.y <= gap.y) {
                r.y = min(r.y, gap.x);
                if (r.y > r.x) ranges[nRanges++] = r;
              } else {
                if (gap.x > r.x) ranges[nRanges++] = vec2(r.x, gap.x);
                if (r.y > gap.y) ranges[nRanges++] = vec2(gap.y, r.y);
              }
            } else {
              ranges[nRanges++] = r;
            }
          }
        }
      }
    }
  }
  // Sort and merge occupied intervals before distributing samples.
  for (int i = 1; i < 7; i++) {
    if (i >= nRanges) break;
    for (int j = i; j > 0; j--) {
      if (ranges[j].x >= ranges[j - 1].x) break;
      vec2 tmp = ranges[j]; ranges[j] = ranges[j - 1]; ranges[j - 1] = tmp;
    }
  }
  int mRanges = 0;
  float total = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= nRanges) break;
    vec2 cur = ranges[i];
    if (mRanges > 0 && cur.x <= ranges[mRanges - 1].y) {
      if (cur.y > ranges[mRanges - 1].y) {
        total += cur.y - ranges[mRanges - 1].y;
        ranges[mRanges - 1].y = cur.y;
      }
    } else {
      ranges[mRanges] = cur;
      total += cur.y - cur.x;
      mRanges++;
    }
  }
  if (total > 0.0 && (uHaloAir > 0.0 || uCloudOn > 0.5)) {
    float rdScale = length(vec3(rd.x, rd.y / uExag, rd.z));
    int steps = int(uCloudSteps + 0.5);
    if (uCloudOn > 0.5 && uHaloAir <= 0.0 && uReference < 0.5) {
      // Short paths need fewer samples; grazing rays retain the full budget.
      float metres = total * rdScale;
      steps = int(clamp(ceil(metres / 35.0), 40.0, uCloudSteps));
    }
    // Integrate transmission and scattered light separately. Averaging density
    // first would darken stars even when a cloud only briefly crosses the ray.
    int times = uCloudExposure < 1. ? 1 : int(clamp(ceil(uCloudExposure/35.),2.,5.));
    vec4 integrated = vec4(0.);
    steps = int(ceil(float(steps)/sqrt(float(times))));
    float stride = total / float(steps);
    // Concentrate samples nearer the camera on long grazing paths (same step count).
    float prog = (uReference < 0.5 && uCloudOn > 0.5)
      ? clamp((total - 30000.0) / 150000.0, 0.0, 0.65)
      : 0.0;
#endif
    // Blue-noise-like IGN phase on coarse grazing steps breaks up slice banding
    // without introducing white-noise grain on fine close-up clouds.
#ifdef HALO_ONLY
    float strideKm = stride * 0.001 * length(vec3(rd.x, rd.y / uExag, rd.z));
    float jitter = hash(vec2(pixel) + 0.5);
    for (int i = 0; i < ${STEPS_HALO}; i++) {
      if (trans < 0.002) break;
      float t = (float(i) + jitter) * stride;
      vec3 pScene = uEye + rd * (haloRange.x + t);
#else
    float jitter = uCloudOn > 0.5
      ? (uReference < 0.5 ? mix(0.5, ign(vec2(pixel) + 0.5), smoothstep(80.0, 320.0, stride)) : 0.5)
      : hash(vec2(pixel) + 0.5);
    float invSteps = 1.0 / float(steps);
    for (int sampleIndex=0; sampleIndex<5; ++sampleIndex) {
      if (sampleIndex>=times) break;
      float shutter = (float(sampleIndex)+.5)/float(times)-.5;
      cloudSampleTime = uCloudTime + shutter*uCloudExposure;
      trans = 1.;
      glow = vec3(0.);
    int band = 0;
    float offset = 0.0;
    for (int i = 0; i < ${STEPS_CLOUDS}; i++) {
      if (i >= steps || trans < 0.002) break;
      float u = (float(i) + fract(jitter + shutter)) * invSteps;
      float t = total * ((1.0 - prog) * u + prog * u * u);
      float strideKm = total * ((1.0 - prog) + 2.0 * prog * u) * invSteps * 0.001 * rdScale;
      while (band < mRanges - 1) {
        float span = ranges[band].y - ranges[band].x;
        if (t < offset + span) break;
        offset += span;
        band++;
      }
      float distAlong = ranges[band].x + t - offset;
      vec3 pScene = uEye + rd * distAlong;
#endif
      vec3 p = toProtoKm(pScene);
      // Skip underground samples but KEEP marching. A ridge false-positive used
      // to break the whole sky ray before it reached the cloud slab (Meteo ON
      // showed no clouds, yet path/lighting differed from Meteo OFF).
      if (uHasVolume > 0.5 && abs(p.x) < uGroundExtentKm * 0.5
          && abs(p.z) < uGroundExtentKm * 0.5) {
        float groundKm = texture(uGround, p.xz / uGroundExtentKm + 0.5).r;
        if (p.y < groundKm - ${GROUND_STOP_MARGIN_KM}) continue;
      }
      // Prototype edge / lighting coefficients — verbatim from chamonix-threejs.html.
      float edge = 1.0 - smoothstep(11.0, 12.0, max(abs(p.x), abs(p.z)));
      float ill = uHasVolume > 0.5 && uHaloAir > 0.0 && max(abs(p.x), abs(p.z)) <= 12.0 ? fieldLight(p) : 0.0;
      // Air glow ONLY when local halo is enabled — not when clouds alone boost power.
      float air = uHaloAir > 0.0
        ? exp(-max(p.y - uRefAltKm, 0.0) / max(uVertical, 1e-3)) * uHaloAir * uHaze * edge * 0.045
        : 0.0;
#ifdef HALO_ONLY
        if (air > 0.0) {
          float opacity = 1.0 - exp(-air * strideKm);
          vec3 incident = air * uTint * ill * uPower * 3.5 / max(air, 1e-6);
          glow += trans * incident * opacity;
          trans *= 1.0 - opacity;
        }
#else
      float midDensity = cloudLayer(p, 1);
      float lowDensity = cloudLayer(p, 0);
      float density = midDensity + lowDensity + cloudLayer(p, 2);
      // Empty space contributes neither light nor extinction.
      if (density == 0.0 && air == 0.0) continue;
      float rangeKm = length(pScene.xz - uEye.xz) * 0.001;
      float distant = exp(-rangeKm / 95.0) * (1.0 - smoothstep(120.0, 390.0, rangeKm));
      float cd = density * mix(distant, edge, uReference);
      float cloudExt = cd * 2.2;
      vec3 cloudColour = vec3(0.0);
      if (cd > 0.001) {
        float farShade = uReference < 0.5 ? smoothstep(25.0, 95.0, rangeKm) : 0.0;
        vec2 occ = farShade < 0.99
          ? mix(columnOcclusion(p), vec2(0.60, 0.42), farShade)
          : vec2(0.60, 0.42);
        float selfShade = farShade < 0.99
          ? mix(exp(-cloudDensity(p + vec3(0.12, 0.18, 0.08)) * 0.8), 0.72, farShade)
          : 0.72;
        // Proto night sky #0b1423 — never the washed PL horizon (that → chalk white).
        vec3 nightSky = srgbToLinear(vec3(11., 20., 35.) / 255.);
        vec3 skyAmb = mix(nightSky, srgbToLinear(uSkyLight), clamp(uDayFactor, 0.0, 1.0));
        vec3 ambient = (skyAmb * 3.2 + vec3(0.009, 0.012, 0.019))
          * mix(0.16, 1.0, occ.x) * selfShade;
        if (uReference < 0.5) {
          vec3 daylight = ambient * 0.55;
          if (uDayFactor > 0.001) {
            // Two sunward samples distinguish a lit rim from a shaded interior.
            float tau = cloudDensity(p + uSunDir * 0.22) * 0.65
                      + cloudDensity(p + uSunDir * 0.85) * 1.35;
            float silver = pow(max(dot(rd, uSunDir), 0.0), 8.0);
            float sun = smoothstep(-0.06, 0.12, uSunDir.y);
            vec3 sunColor = mix(vec3(1.0, 0.53, 0.28), vec3(1.0, 0.97, 0.90),
                                smoothstep(0.0, 0.32, uSunDir.y));
            daylight += sunColor * sun * exp(-tau) * (0.50 + 0.55 * silver) * mix(0.28, 1.0, occ.x);
            // Diffuse skylight reaches the underside even where the direct sun is blocked.
            float midShare = midDensity / density;
            vec3 skyFill = vec3(0.28, 0.34, 0.46) * (0.55 + 0.45 * occ.x);
            daylight += midShare * (skyFill + sunColor * sun * 0.45 * exp(-0.55 * tau));
            // Aerial perspective softens the dark, closely spaced banks near the horizon.
            float haze = midShare * (1.0 - exp(-rangeKm / 36.0));
            daylight = mix(daylight, vec3(0.58, 0.68, 0.83) * (0.45 + 0.55 * sun), haze);
          }
          ambient = mix(ambient, daylight, smoothstep(0.0, 0.65, uDayFactor));
        }
        if (uMoonStrength > 0.001 && uDayFactor < 0.65) {
          float moonDepth = cloudDensity(p + 0.26 * uMoonDir) * 0.75
                          + cloudDensity(p + 0.94 * uMoonDir) * 1.35;
          float ridgeLight = 1.0;
          if (uHasVolume > 0.5 && uMoonDir.y < 0.65) {
            float distanceKm = 0.5;
            for (int k = 0; k < 5; ++k) {
              vec3 probe = p + distanceKm * uMoonDir;
              vec2 uv = probe.xz / uGroundExtentKm + 0.5;
              if (all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)))) {
                float clearance = probe.y - texture(uGround, uv).r;
                ridgeLight = min(ridgeLight, smoothstep(-0.06, 0.12, clearance));
              }
              distanceKm *= 2.2;
            }
            ridgeLight = mix(ridgeLight, 1.0, smoothstep(0.5, 0.65, uMoonDir.y));
          }
          float rim = pow(max(dot(rd, uMoonDir), 0.0), 6.0);
          ambient += vec3(0.94, 0.98, 1.0) * uMoonStrength * ridgeLight
                     * (1.0 - smoothstep(0.0, 0.65, uDayFactor)) * exp(-moonDepth) * (0.035 + 0.045 * rim) * mix(0.3, 1.0, occ.x);
        }
        float under = exp(-max(p.y - uRefAltKm, 0.0) / max(uVertical, 1e-3));
        float cloudIll = ill;
        if (uReference < 0.5 && uHasVolume > 0.5 && uPower * uHaloAir > 0.0
            && max(abs(p.x), abs(p.z)) < 26.0)
          cloudIll = diffuseCloudLight(p);
        float cityAmt = cloudIll * uPower * uHaloAir + uSkyLp * 1.25 * under;
        vec3 city = uTint * cityAmt * 0.9 * mix(0.12, 1.0, occ.y);
        // Light arrives from above. Dense columns shield the cloud base.
        cloudColour = ambient + city + auroraLight * sqrt(occ.x) * selfShade;
      }
      float extinction = air + cloudExt;
      float opacity = 1.0 - exp(-extinction * strideKm);
      vec3 incident = (air * uTint * ill * uPower * 3.5 + cloudExt * cloudColour)
        / max(extinction, 1e-6);
      glow += trans * incident * opacity;
      trans *= 1.0 - opacity;
#endif
    }
#ifndef HALO_ONLY
      integrated += vec4(glow, trans);
    }
    glow = integrated.rgb/float(times);
    trans = integrated.a/float(times);
#endif
  }

#endif
#ifdef WRITE_VOLUME
  fragColor = vec4(glow, trans);
#else
  vec3 sceneDisplay = texture(uScene, vUv).rgb;
  // Apply once after upsampling, preserving cloud occlusion and terrain detail.
  glow *= uGlowGain;
  vec3 col = sceneDisplay;
  if (trans < 1.0 || any(greaterThan(glow, vec3(0.0)))) {
    // The backdrop already has its display look. Recover the equivalent input
    // of the reference curve so an empty volume round-trips unchanged.
    vec3 background = -log(max(vec3(1e-5), 1.0 - pow(sceneDisplay, vec3(2.2)))) / 1.5;
    col = pow(1.0 - exp(-1.5 * (background * trans + glow)), vec3(1.0 / 2.2));
  }

  vec3 pk = toProtoKm(endPoint);
  if (uGroundView > 0.5 && depth < 0.99999 && abs(pk.x) < 12.0 && abs(pk.z) < 12.0) {
    vec2 geo = geoFromProto(pk.xz);
    ivec2 px = ivec2(floor((geo - uRaster.xy) / uRaster.zw));
    px = clamp(px, ivec2(0), uRasterSize - 1);
    float r = texelFetch(uRaw, px, 0).r;
    vec3 diagnostic = vec3(0.085, 0.11, 0.15);
    if (r < 0.0) diagnostic = vec3(0.5);
    else if (r > 0.0) {
      float t = clamp(log(1.0 + r) / log(1.0 + 35.0), 0.0, 1.0);
      diagnostic = mix(vec3(0.02, 0.95, 1.0), vec3(1.0, 0.04, 0.78), t);
    }
    col = mix(col, diagnostic, uGroundAlpha);
  }
  fragColor = vec4(col, 1.0);
#endif
}
`

export type LocalHaloPass = {
  /** True when the frame must go through {@link LocalHaloPass.begin}. */
  isActive: (
    tuning: LocalHaloTuning,
    clouds?: ViewfinderWeather | null,
  ) => boolean
  setField: (field: LocalHaloField | null) => void
  hasField: () => boolean
  /** Bind the offscreen target; draw the scene (and its overlays) after. */
  begin: (renderer: THREE.WebGLRenderer, width?: number, height?: number) => void
  /** Composite to the canvas or a display-encoded reflection target. */
  end: (
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    terrain: LocalHaloTerrainFrame,
    tuning: LocalHaloTuning,
    clouds?: LocalHaloCloudFrame | null,
    rotating?: boolean,
    output?: THREE.WebGLRenderTarget | null,
  ) => number
  dispose: () => void
}

const NOISE_SIZE = 32
let cachedNoise: Uint8Array<ArrayBuffer> | undefined

function generateNoise(size: number) {
  const bytes = new Uint8Array(size ** 3 * 2)
  let seed = 7823
  for (let i = 0; i < size ** 3; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    bytes[i * 2] = seed >>> 24
  }
  // Periodic Worley noise in green. Red retains the original reference noise.
  const cells = 4
  const centers = new Float32Array(cells ** 3 * 3)
  for (let i = 0; i < centers.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    centers[i] = 0.15 + 0.7 * (seed / 4294967296)
  }
  for (let i = 0; i < size ** 3; i++) {
    const x = (i % size + 0.5) * cells / size
    const y = (Math.floor(i / size) % size + 0.5) * cells / size
    const z = (Math.floor(i / (size * size)) + 0.5) * cells / size
    let nearest = 1
    for (let k = Math.floor(z) - 1; k <= Math.floor(z) + 1; k++) {
      for (let j = Math.floor(y) - 1; j <= Math.floor(y) + 1; j++) {
        for (let h = Math.floor(x) - 1; h <= Math.floor(x) + 1; h++) {
          const index = ((k & 3) * 16 + (j & 3) * 4 + (h & 3)) * 3
          const dx = h + centers[index]! - x
          const dy = j + centers[index + 1]! - y
          const dz = k + centers[index + 2]! - z
          nearest = Math.min(nearest, dx * dx + dy * dy + dz * dz)
        }
      }
    }
    bytes[i * 2 + 1] = Math.round(255 * (1 - Math.sqrt(nearest)))
  }
  return bytes
}

function makeNoise3D(): THREE.Data3DTexture {
  cachedNoise ??= generateNoise(NOISE_SIZE)
  const tex = new THREE.Data3DTexture(cachedNoise, NOISE_SIZE, NOISE_SIZE, NOISE_SIZE)
  tex.format = THREE.RGFormat
  tex.type = THREE.UnsignedByteType
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.wrapR = THREE.RepeatWrapping
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  return tex
}

export function createLocalHaloPass(): LocalHaloPass {
  const depthTexture = new THREE.DepthTexture(1, 1)
  // Single-sampled like the prototype: an MSAA depth resolve keeps one sample
  // per pixel, so ridge-edge pixels would take the far air's glow (needles).
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.UnsignedByteType,
    samples: 0,
    depthBuffer: true,
    depthTexture,
  })
  // Same storage and blending as the sRGB canvas: shaders encode to sRGB and
  // additive layers (stars, Milky Way, sky PL) blend on encoded 8-bit values.
  // Three only encodes into XR-flagged targets; RGBA8 avoids hardware sRGB.
  target.texture.colorSpace = THREE.SRGBColorSpace
  target.texture.internalFormat = 'RGBA8'
  ;(target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true

  const emptyVolume = new THREE.Data3DTexture(new Uint16Array(2), 1, 1, 1)
  const motionTarget = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    depthBuffer: false,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
  })
  emptyVolume.format = THREE.RGFormat
  emptyVolume.type = THREE.HalfFloatType
  emptyVolume.needsUpdate = true
  const emptyRaw = new THREE.DataTexture(
    new Float32Array([0]),
    1,
    1,
    THREE.RedFormat,
    THREE.FloatType,
  )
  emptyRaw.needsUpdate = true
  const emptyGround = new THREE.DataTexture(
    new Uint16Array([0]),
    1,
    1,
    THREE.RedFormat,
    THREE.HalfFloatType,
  )
  emptyGround.needsUpdate = true
  const noiseTex = makeNoise3D()

  let volumeTex: THREE.Data3DTexture | null = null
  let rawTex: THREE.DataTexture | null = null
  let groundTex: THREE.DataTexture | null = null
  let current: LocalHaloField | null = null
  let packedWeather: ViewfinderWeather | undefined

  const uniforms = {
    uScene: { value: target.texture as THREE.Texture },
    uDepth: { value: depthTexture as THREE.Texture },
    uMotionVolume: { value: motionTarget.texture },
    uVolume: { value: emptyVolume as THREE.Texture },
    uNoise: { value: noiseTex as THREE.Texture },
    uRaw: { value: emptyRaw as THREE.Texture },
    uGround: { value: emptyGround as THREE.Texture },
    uGroundExtentKm: { value: 1 },
    uHasVolume: { value: 0 },
    uStelMode: stelModeUniform,
    uNdcScale: { value: new THREE.Vector2(1, 1) },
    uCamRot: { value: new THREE.Matrix3() },
    uEye: { value: new THREE.Vector3() },
    uLog2Far: { value: 1 },
    uCenter: { value: new THREE.Vector2() },
    uBaseElevM: { value: 0 },
    uExag: { value: 1 },
    uEarthR: { value: EARTH_RADIUS_M },
    uBoxMinScene: { value: new THREE.Vector3() },
    uBoxMaxScene: { value: new THREE.Vector3() },
    uBoxMinKm: { value: new THREE.Vector3() },
    uBoxSizeKm: { value: new THREE.Vector3(1, 1, 1) },
    uRefAltKm: { value: 1.03 },
    uPower: { value: 0 },
    uGlowGain: { value: 1 },
    uHaloAir: { value: 0 },
    uVertical: { value: 1.4 },
    uHaze: { value: 0.45 },
    uBlocking: { value: 1 },
    uTint: { value: new THREE.Vector3(1, 0.48, 0.19) },
    uReference: { value: 0 },
    uCloudOn: { value: 0 },
    uCloudTime: { value: 0 },
    uCloudExposure: { value: 0 },
    uAuroraLight: { value: null as THREE.Texture | null },
    uHasAurora: { value: false },
    uMoonStrength: { value: 0 },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSkyLight: { value: new THREE.Color(0.4, 0.55, 0.75) },
    uLayers: {
      value: [
        new THREE.Vector4(2.2, 1.1, 0, 1.1),
        new THREE.Vector4(4.6, 1.4, 0, 0.7),
        new THREE.Vector4(7.4, 0.7, 0, 0.35),
      ],
    },
    uCloudSteps: { value: STEPS_HALO },
    // ~80 km: enough for horizon rays to cross ASL slabs without the ±12 km boule.
    uCloudFarM: { value: 400_000 },
    uSkyLp: { value: 0 },
    uDayFactor: { value: 0 },
    uGroundView: { value: 0 },
    uGroundAlpha: { value: 0.85 },
    uGeoMode: { value: 0 },
    uGeoOrigin: { value: new THREE.Vector2() },
    uGeoScale: { value: new THREE.Vector2(1, 1) },
    uRaster: { value: new THREE.Vector4(0, 0, 1, 1) },
    uRasterSize: { value: new THREE.Vector2(1, 1) },
  }

  const shaderOptions = {
    glslVersion: THREE.GLSL3,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  }
  const material = new THREE.ShaderMaterial(shaderOptions)
  material.name = 'localHaloComposite'
  const haloMaterial = new THREE.ShaderMaterial({
    ...shaderOptions,
    defines: { HALO_ONLY: 1 },
  })
  haloMaterial.name = 'localHaloWithoutClouds'
  const nightMaterial = new THREE.ShaderMaterial({
    ...shaderOptions,
    defines: { NIGHT_CLOUDS: 1 },
  })
  // Most daytime views and sites without a local light field only march clouds.
  // Compile out the halo box, ground-light probes and reference noise model.
  const cloudsOnly = new THREE.ShaderMaterial({
    ...shaderOptions,
    defines: { CLOUDS_WITHOUT_HALO: 1 },
  })
  const cloudsOnlyNight = new THREE.ShaderMaterial({
    ...shaderOptions,
    defines: { CLOUDS_WITHOUT_HALO: 1, NIGHT_CLOUDS: 1 },
  })
  const movingClouds = new THREE.ShaderMaterial({
    ...shaderOptions,
    defines: { WRITE_VOLUME: 1 },
  })
  const movingHalo = new THREE.ShaderMaterial({
    ...shaderOptions,
    defines: { WRITE_VOLUME: 1, HALO_ONLY: 1 },
  })
  const resolveVolume = new THREE.ShaderMaterial({
    ...shaderOptions,
    defines: { RESOLVE_VOLUME: 1 },
  })
  nightMaterial.name = 'localHaloNightClouds'
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const postScene = new THREE.Scene()
  postScene.add(quad)
  const postCamera = new THREE.Camera()
  const size = new THREE.Vector2()

  const setField = (field: LocalHaloField | null) => {
    volumeTex?.dispose()
    rawTex?.dispose()
    groundTex?.dispose()
    volumeTex = null
    rawTex = null
    groundTex = null
    current = field
    if (!field) {
      uniforms.uVolume.value = emptyVolume
      uniforms.uRaw.value = emptyRaw
      uniforms.uGround.value = emptyGround
      uniforms.uHasVolume.value = 0
      return
    }
    uniforms.uHasVolume.value = 1
    const g = field.ground
    const groundTexture = new THREE.DataTexture(
      Uint16Array.from(g.heightsKm, toHalfBits),
      g.size,
      g.size,
      THREE.RedFormat,
      THREE.HalfFloatType,
    )
    groundTexture.minFilter = THREE.LinearFilter
    groundTexture.magFilter = THREE.LinearFilter
    groundTexture.wrapS = THREE.ClampToEdgeWrapping
    groundTexture.wrapT = THREE.ClampToEdgeWrapping
    groundTexture.flipY = false
    groundTexture.unpackAlignment = 2
    groundTexture.needsUpdate = true
    groundTex = groundTexture
    uniforms.uGround.value = groundTexture
    uniforms.uGroundExtentKm.value = g.extentKm
    const spec = HALO_FIELD_SPEC
    const vol = new THREE.Data3DTexture(field.field, spec.nx, spec.ny, spec.nz)
    vol.format = THREE.RGFormat
    vol.type = THREE.HalfFloatType
    vol.minFilter = THREE.LinearFilter
    vol.magFilter = THREE.LinearFilter
    vol.unpackAlignment = 1
    vol.needsUpdate = true
    volumeTex = vol
    uniforms.uVolume.value = vol

    const r = field.raster
    const raw = new THREE.DataTexture(
      r.values,
      r.width,
      r.height,
      THREE.RedFormat,
      THREE.FloatType,
    )
    raw.minFilter = THREE.NearestFilter
    raw.magFilter = THREE.NearestFilter
    raw.flipY = false
    raw.needsUpdate = true
    rawTex = raw
    uniforms.uRaw.value = raw
    const gt = r.geotransform
    uniforms.uRaster.value.set(gt[0], gt[3], gt[1], gt[5])
    uniforms.uRasterSize.value.set(r.width, r.height)

    const p = field.projector
    if (p.kind === 'mercator') {
      uniforms.uGeoMode.value = 1
      uniforms.uGeoOrigin.value.set(p.mercator[0], p.mercator[1])
      uniforms.uGeoScale.value.set(p.unit, p.unit)
    } else {
      uniforms.uGeoMode.value = 0
      uniforms.uGeoOrigin.value.set(p.lon0, p.lat0)
      uniforms.uGeoScale.value.set(
        1000 / (ENU_M_PER_DEG * Math.cos((p.lat0 * Math.PI) / 180)),
        1000 / ENU_M_PER_DEG,
      )
    }
    uniforms.uCenter.value.set(field.centerScene.x, field.centerScene.z)
    uniforms.uRefAltKm.value = field.referenceAltitudeKm
    uniforms.uBoxMinKm.value.set(-spec.halfExtentKm, field.yMinKm, -spec.halfExtentKm)
    uniforms.uBoxSizeKm.value.set(
      spec.halfExtentKm * 2,
      field.yMaxKm - field.yMinKm,
      spec.halfExtentKm * 2,
    )
  }

  const isActive = (
    t: LocalHaloTuning,
    clouds?: ViewfinderWeather | null,
  ) => {
    if (clouds && weatherWantsVolumePass(clouds)) return true
    if (!current) return false
    const halo = t.enabled && t.intensity > 0 && t.night > 0.001
    return halo || t.groundView
  }

  const begin = (renderer: THREE.WebGLRenderer, width?: number, height?: number) => {
    if (width && height) size.set(width, height)
    else renderer.getDrawingBufferSize(size)
    if (target.width !== size.x || target.height !== size.y) {
      target.setSize(size.x, size.y)
    }
    renderer.setRenderTarget(target)
  }

  const end = (
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    terrain: LocalHaloTerrainFrame,
    t: LocalHaloTuning,
    clouds: LocalHaloCloudFrame | null = null,
    rotating = false,
    output: THREE.WebGLRenderTarget | null = null,
  ) => {
    renderer.setRenderTarget(output)
    const cloudsOn = clouds != null && weatherWantsVolumePass(clouds.weather)
    if (!current && !cloudsOn && !t.groundView) return 0

    const spec = HALO_FIELD_SPEC
    camera.updateMatrixWorld(true)
    const pe = camera.projectionMatrix.elements
    uniforms.uNdcScale.value.set(1 / pe[0]!, 1 / pe[5]!)
    uniforms.uCamRot.value.setFromMatrix4(camera.matrixWorld)
    uniforms.uEye.value.setFromMatrixPosition(camera.matrixWorld)
    uniforms.uLog2Far.value = Math.log2(camera.far + 1)

    const exag = terrain.verticalExaggeration
    const base = terrain.baseElevationM
    uniforms.uExag.value = exag
    uniforms.uBaseElevM.value = base

    const halfKm = current ? spec.halfExtentKm : 48
    const half = halfKm * 1000
    const cx = current?.centerScene.x ?? uniforms.uEye.value.x
    const cz = current?.centerScene.z ?? uniforms.uEye.value.z
    uniforms.uCenter.value.set(cx, cz)
    const yMinKm = current?.yMinKm ?? 0.2
    const yMaxKm = Math.max(current?.yMaxKm ?? 9.5, cloudsOn ? (clouds?.reference ? 11.5 : 9.5) : yMinKm + 1)
    const far = Math.hypot(Math.abs(cx) + half, Math.abs(cz) + half)
    const maxDrop = (far * far) / (2 * EARTH_RADIUS_M)
    uniforms.uBoxMinScene.value.set(
      cx - half,
      (yMinKm * 1000 - base) * exag - maxDrop,
      cz - half,
    )
    uniforms.uBoxMaxScene.value.set(
      cx + half,
      (yMaxKm * 1000 - base) * exag,
      cz + half,
    )
    if (!current) {
      uniforms.uBoxMinKm.value.set(-halfKm, yMinKm, -halfKm)
      uniforms.uBoxSizeKm.value.set(halfKm * 2, yMaxKm - yMinKm, halfKm * 2)
      uniforms.uRefAltKm.value = base * 0.001
      uniforms.uHasVolume.value = 0
    }

    const night01 = Math.min(1, Math.max(0, t.night))
    // Volume radiance is linear before the 1/2.2 display curve.
    uniforms.uGlowGain.value = nightGlowGain(!!t.nakedEye, night01) ** 2.2
    const haloOn = Boolean(current) && t.enabled && night01 > 0.001
    uniforms.uPower.value = haloOn ? t.intensity : 0
    uniforms.uHaloAir.value = haloOn && t.intensity > 0 ? night01 : 0
    uniforms.uVertical.value = t.heightKm
    uniforms.uHaze.value = t.haze
    // Relief screening always on (R channel of the precomputed field).
    uniforms.uBlocking.value = 1
    const tint = localHaloTint(t.tempK)
    uniforms.uTint.value.set(tint[0], tint[1], tint[2])
    uniforms.uReference.value = clouds?.reference ? 1 : 0
    uniforms.uGroundView.value = t.groundView && current ? 1 : 0
    uniforms.uGroundAlpha.value = t.groundAlpha

    uniforms.uCloudOn.value = cloudsOn ? 1 : 0
    uniforms.uCloudExposure.value = clouds?.cloudExposure ?? 0
    uniforms.uAuroraLight.value = clouds?.auroraLight ?? null
    uniforms.uHasAurora.value = !!clouds?.auroraLight
    uniforms.uCloudSteps.value = cloudsOn ? STEPS_CLOUDS : STEPS_HALO
    if (clouds) {
      uniforms.uCloudTime.value = clouds.cloudTimeSec
      uniforms.uMoonStrength.value = clouds.moonStrength
      uniforms.uMoonDir.value.copy(clouds.moonDirection)
      uniforms.uSunDir.value.copy(clouds.sunDirection)
      uniforms.uSkyLight.value.copy(clouds.skyLight)
      const skyLp = clouds.reference ? 0 : Math.max(0, clouds.skyLp) * night01
      uniforms.uSkyLp.value = skyLp
      // Day factor from skyLight vs proto night — ImmersiveView also sets this.
      uniforms.uDayFactor.value = Math.min(
        1,
        Math.max(0, clouds.dayFactor ?? 1 - night01),
      )
      if (clouds.weather !== packedWeather) {
        uniforms.uLayers.value = weatherLayersForShader(clouds.weather)
        packedWeather = clouds.weather
      }
    } else {
      packedWeather = undefined
      uniforms.uSkyLp.value = 0
      uniforms.uDayFactor.value = 0
      const layers = uniforms.uLayers.value as THREE.Vector4[]
      layers[0]!.z = 0
      layers[1]!.z = 0
      layers[2]!.z = 0
    }

    if (rotating && (cloudsOn || uniforms.uHaloAir.value > 0) &&
        renderer.extensions.has('EXT_color_buffer_float')) {
      motionTarget.setSize(Math.ceil(size.x / 2), Math.ceil(size.y / 2))
      renderer.setRenderTarget(motionTarget)
      quad.material = cloudsOn ? movingClouds : movingHalo
      renderer.render(postScene, postCamera)
      renderer.setRenderTarget(output)
      quad.material = resolveVolume
    } else if (!cloudsOn) quad.material = haloMaterial
    else if (!clouds?.reference && uniforms.uHaloAir.value === 0) {
      quad.material = uniforms.uDayFactor.value === 0 ? cloudsOnlyNight : cloudsOnly
    } else if (uniforms.uDayFactor.value === 0) quad.material = nightMaterial
    else quad.material = material
    renderer.render(postScene, postCamera)
    return quad.material === resolveVolume ? 2 : 1
  }

  return {
    isActive,
    setField,
    hasField: () => current != null,
    begin,
    end,
    dispose: () => {
      setField(null)
      emptyVolume.dispose()
      emptyRaw.dispose()
      emptyGround.dispose()
      noiseTex.dispose()
      target.dispose()
      depthTexture.dispose()
      material.dispose()
      haloMaterial.dispose()
      nightMaterial.dispose()
      cloudsOnly.dispose()
      cloudsOnlyNight.dispose()
      movingClouds.dispose()
      movingHalo.dispose()
      resolveVolume.dispose()
      motionTarget.dispose()
      quad.geometry.dispose()
    },
  }
}
