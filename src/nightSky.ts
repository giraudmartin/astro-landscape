import * as THREE from 'three'
import { Body, Equator, Illumination, Observer, Rotation_EQJ_HOR } from 'astronomy-engine'
import { CELESTIAL_SKY_DISTANCE_M } from './celestialRender'
import { createCelestialVectorLayers, MOON_CONTRAST_GLSL, starPointGeometry } from './celestialVectors'
import {
  createConstellationHtmlLabels,
  type ConstellationAltAz,
} from './constellationHtmlLabels'
import { createSkyGrid } from './skyGrid'
import { requestRender } from './renderInvalidation'
import { STAR_GLOW_DEFAULT, STAR_MAG_DEPTH_MAX, twilightStarCutoff } from './starRevealSettings'
import {
  createNasaSkyTileLayer,
  loadNasaSkyTilesManifest,
  type NasaSkyTileLayerHandle,
  type NasaSkyTileLayerId,
  type SkyTileNeighbors,
} from './nasaSkyTiles'
import { attachStelProjector } from './stelProjector'
import {
  DEFAULT_MILKY_WAY_NEB_LOOK,
  MILKY_WAY_NEB_EXPOSURE_NO_ATMO_RATIO,
  type MilkyWayNebLook,
} from './milkyWayNebLook'

/**
 * With atmosphere: keep the translucent glow in the sky (not a solid sheet).
 * Bumped slightly vs the old 0.34 / 5 so the band is less washed out.
 */
export const MILKY_WAY_EXPOSURE = 8.5
const EYE_MILKY_WAY: MilkyWayNebLook = {
  exposure: MILKY_WAY_EXPOSURE,
  brightness: 0.46,
  saturation: 0.62,
}
export const MILKY_WAY_DOME_OPACITY = 0.72
/** Atmosphere off: stronger read on a black sky. */
export const MILKY_WAY_DOME_OPACITY_NO_ATMO = 0.96
export const MILKY_WAY_EXPOSURE_NO_ATMO = 10
/** @deprecated Prefer milkyWayNebLook.exposure from the VL settings card. */
export const MILKY_WAY_EXPOSURE_NEB = DEFAULT_MILKY_WAY_NEB_LOOK.exposure
export const MILKY_WAY_EXPOSURE_NEB_NO_ATMO =
  DEFAULT_MILKY_WAY_NEB_LOOK.exposure * MILKY_WAY_NEB_EXPOSURE_NO_ATMO_RATIO
/** Shipping immersive MW tile layer (NASA SVS #4851 + photo nebulae). */
export const MILKY_WAY_TILE_LAYER: NasaSkyTileLayerId = 'milkyway'

/**
 * Astronomy Engine J2000 → Three local (X=east, Y=up, Z=south).
 * Same transform as Photo Sightline `realSky.ts`.
 */
export function getJ2000ToThreeLocalMatrix(
  when: Date,
  latitudeDeg: number,
  longitudeDeg: number,
  elevationM = 0,
): THREE.Matrix4 {
  const horizontal = Rotation_EQJ_HOR(
    when,
    new Observer(latitudeDeg, longitudeDeg, elevationM),
  ).rot
  return new THREE.Matrix4().set(
    -horizontal[0]![1]!,
    -horizontal[1]![1]!,
    -horizontal[2]![1]!,
    0,
    horizontal[0]![2]!,
    horizontal[1]![2]!,
    horizontal[2]![2]!,
    0,
    -horizontal[0]![0]!,
    -horizontal[1]![0]!,
    -horizontal[2]![0]!,
    0,
    0,
    0,
    0,
    1,
  )
}

/** NASA equirect map axes → Three local (via J2000). */
export function getNasaCelestialToThreeLocalMatrix(
  when: Date,
  latitudeDeg: number,
  longitudeDeg: number,
  elevationM = 0,
): THREE.Matrix4 {
  const nasaMapToJ2000 = new THREE.Matrix4().set(
    1,
    0,
    0,
    0,
    0,
    0,
    -1,
    0,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    1,
  )
  return getJ2000ToThreeLocalMatrix(
    when,
    latitudeDeg,
    longitudeDeg,
    elevationM,
  ).multiply(nasaMapToJ2000)
}

export type NightSkyHandle = {
  root: THREE.Group
  vectors: ReturnType<typeof createCelestialVectorLayers>
  horizonLines: readonly THREE.LineSegments[]
  celestialRotation: THREE.Quaternion
  update: (input: {
    utcMs: number
    lat: number
    lon: number
    elevationM: number
    sunAltitudeDeg: number
    solarLight?: number
    camera: THREE.PerspectiveCamera
    moonDirection?: THREE.Vector3
    moonStrength?: number
    nakedEye?: boolean
    showMilkyWay?: boolean
    /** Session grade from the VL settings card. */
    milkyWayNebLook?: MilkyWayNebLook
    /** Rayleigh amount 0…1 (legacy: showAtmosphere true/false). */
    atmosphereAmount?: number
    showAtmosphere?: boolean
    showConstellations?: boolean
    showCelestialGrid?: boolean
    showAzimuthGrid?: boolean
    /** Standalone shutter review only, including its clean and annotated renders. */
    photoCapture?: boolean
    /** Extra HYG magnitude depth (0 = default FOV curve). */
    starMagDepth?: number
    starMagLimit?: number
    /** Wide↔tele magnitude-span multiplier (1 = default). */
    starZoomSpan?: number
    /** Star luminance multiplier (1 = default). */
    starBrightness?: number
    /** Halo on bright stars (0 = cores only, 1 = default). */
    starGlow?: number
    /** Fixed-tripod exposure trail (rad of sky arc); 0 = pinpricks. */
    starTrailArcRad?: number
    /** Mag cut from local Bortle (0 = dark, ~2.2 = inner city). */
    lightPollutionMagPenalty?: number
    /** Extra star luminance crush under urban skyglow. */
    lightPollutionStarBrightMul?: number
    /** Milky Way opacity × local zenith pollution (0 = gone). */
    lightPollutionMilkyWayMul?: number
    /** CSS px size of the viewfinder canvas (for HTML constellation names). */
    viewSize?: { width: number; height: number }
    drawingHeight?: number
    /**
     * Cheap ridge occlusion for constellation HTML names (height samples).
     * Do NOT pass full terrain meshes — Mesh raycasts froze night frames.
     */
    terrainOccluded?: (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      maxDist: number,
    ) => boolean
    /**
     * HTML names follow the live camera. The panorama strip places them
     * itself, from altitude and azimuth, so it turns this off.
     */
    projectLabels?: boolean
  }) => void
  /** Figure centroids in local altitude / azimuth. Empty if labels were not mounted. */
  constellationAltAz: () => ConstellationAltAz[]
  dispose: () => void
}

/**
 * HYG stars + NASA milky-way tiles (Photo Sightline VF night sky),
 * oriented with Astronomy Engine for the observer.
 */
export function createNightSky(opts?: {
  mobile?: boolean
  onMilkyStatus?: (state: 'loading' | 'missing' | 'ready') => void
  /** Host for crisp HTML constellation names (same font as Paysage / Ciel). */
  labelHost?: HTMLElement | null
}): NightSkyHandle {
  const root = new THREE.Group()
  root.name = 'nightSky'

  const celestialLayers = new THREE.Group()
  celestialLayers.name = 'nasaCelestialLayers'
  root.add(celestialLayers)

  // Horizon-fixed (does NOT rotate with J2000 celestial layers).
  const azimuthGrid = createSkyGrid(CELESTIAL_SKY_DISTANCE_M * 0.988, false)
  root.add(azimuthGrid.lines)

  const vectorLayers = createCelestialVectorLayers(CELESTIAL_SKY_DISTANCE_M)
  const starMaterial = vectorLayers.points.material as THREE.ShaderMaterial
  const eclipsePlanets = new THREE.Points(new THREE.BufferGeometry(), starMaterial)
  eclipsePlanets.name = 'eclipsePlanets'
  eclipsePlanets.renderOrder = vectorLayers.points.renderOrder
  eclipsePlanets.frustumCulled = false
  eclipsePlanets.visible = false
  vectorLayers.root.add(eclipsePlanets)
  let planetKey = ''
  // After atmosphere (renderOrder 10). Celestial radius is beyond all DEM
  // (see CELESTIAL_SKY_DISTANCE_M); depthTest keeps every terrain ridge in front.
  vectorLayers.root.traverse((obj) => {
    if ((obj as THREE.Points).isPoints) {
      obj.renderOrder = 24
      return
    }
    if ((obj as THREE.LineSegments).isLineSegments && obj !== vectorLayers.grid) {
      obj.renderOrder = 23
    }
  })
  celestialLayers.add(vectorLayers.root)

  const htmlLabels = opts?.labelHost
    ? createConstellationHtmlLabels(opts.labelHost)
    : null
  htmlLabels?.setVisible(false)

  // Split normal blending into background * (1 - opacity) and additive
  // tile RGB * opacity. Keep the first pass even when tiles are hidden or
  // still loading, so toggling the Milky Way never changes airglow contrast.
  const nightVeilMaterial = new THREE.MeshBasicMaterial({
    color: 0x000000,
    side: THREE.BackSide,
    transparent: true,
    opacity: 0,
    depthTest: true,
    depthWrite: false,
    fog: false,
    blending: THREE.NormalBlending,
    toneMapped: false,
  })
  attachStelProjector(nightVeilMaterial)
  const nightVeil = new THREE.Mesh(
    new THREE.SphereGeometry(CELESTIAL_SKY_DISTANCE_M * 0.995, 48, 32),
    nightVeilMaterial,
  )
  nightVeil.name = 'nightSkyVeil'
  nightVeil.frustumCulled = false
  nightVeil.renderOrder = 19
  nightVeil.visible = false
  root.add(nightVeil)

  let milkyWayTiles: NasaSkyTileLayerHandle | null = null
  let milkyManifest: Awaited<
    ReturnType<typeof loadNasaSkyTilesManifest>
  > = null
  let milkyFolderMounted: NasaSkyTileLayerId | null = null
  const milkyLayers = new Map<NasaSkyTileLayerId, NasaSkyTileLayerHandle>()
  let lastRotation: { utcMs: number; lat: number; lon: number; elevationM: number } | undefined
  let disposed = false

  const exposureUniform = { value: MILKY_WAY_EXPOSURE }
  const milkyWayAmountUniform = { value: 1 }
  const mwPhotoUniform = { value: 0 }
  const mwBrightnessUniform = { value: 1 }
  const mwSaturationUniform = { value: 1 }
  const polarCaps = {
    uMwCap: { value: null as THREE.Texture | null },
    uMwPole: { value: 0 },
  }

  const milkyShaderHook = (material: THREE.MeshBasicMaterial, neighbors: SkyTileNeighbors) => {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, neighbors, polarCaps)
      shader.uniforms.uMwArc = vectorLayers.trailArcRad
      shader.uniforms.uMoonContrast = vectorLayers.moonContrast
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          ${MOON_CONTRAST_GLSL}
          varying vec3 vMwDirection;
          varying float vMoonContrast;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vMwDirection = normalize(position);
          vMoonContrast = moonContrast(1.0);`)
      shader.uniforms.uMilkyWayExposure = exposureUniform
      shader.uniforms.uMilkyWayAmount = milkyWayAmountUniform
      shader.uniforms.uMwPhoto = mwPhotoUniform
      shader.uniforms.uMwBrightness = mwBrightnessUniform
      shader.uniforms.uMwSaturation = mwSaturationUniform

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_pars_fragment>',
          /* glsl */ `
            #include <map_pars_fragment>
            varying vec3 vMwDirection;
            uniform sampler2D uMwCap;
            uniform float uMwPole;
            varying float vMoonContrast;
            uniform float uMilkyWayExposure;
            uniform float uMilkyWayAmount;
            uniform float uMwPhoto;
            uniform float uMwBrightness;
            uniform float uMwSaturation;
            uniform float uMwArc;
            uniform vec2 uMwGrid;
            uniform sampler2D uMwLeft, uMwRight;
            uniform vec3 uMwLeftUv, uMwRightUv;

            vec2 tileUv(vec2 uv) {
              return (uv - 0.5) * (1.0 - 1.0 / uMwGrid.y) + 0.5;
            }
            vec4 exposureSample(vec2 uv) {
              vec4 sampleColor = vec4(0.);
              if (uv.x < 0.0 && uMwLeftUv.z > 0.0) {
                vec2 left = (uv + vec2(1.,0.) + uMwLeftUv.xy) * uMwLeftUv.z;
                sampleColor = textureLod(uMwLeft, tileUv(left), 0.);
              } else if (uv.x > 1.0 && uMwRightUv.z > 0.0) {
                vec2 right = (uv - vec2(1.,0.) + uMwRightUv.xy) * uMwRightUv.z;
                sampleColor = textureLod(uMwRight, tileUv(right), 0.);
              } else {
                sampleColor = textureLod(map, tileUv(uv), 0.);
              }
              return sampleColor;
            }

            vec4 milkyDisplay(vec4 color) {
              color.rgb *= uMilkyWayAmount * uMilkyWayExposure;
              const vec3 weights = vec3(0.2126, 0.7152, 0.0722);
              vec3 rgb = max(color.rgb, vec3(0.0));
              float luma = dot(rgb, weights);
              if (uMwPhoto > 0.5) {
                // In linear light, keep faint dust distinct from the bright bulge.
                // Ease off the gain for HDR peaks to preserve their colours.
                float clouds = smoothstep(0.035, 0.30, luma);
                float peaks = smoothstep(0.45, 1.0, luma);
                float gain = mix(0.94, 1.12, clouds) - 0.12 * peaks;
                // Lift diffuse dust in photographic midtones, leaving black sky
                // and the bright core on their original exposure curve.
                gain += 0.24 * smoothstep(0.004, 0.045, luma) * (1.0 - clouds);
                rgb *= gain * mix(vec3(1.0), vec3(1.045, 1.01, 0.95), clouds * (1.0 - peaks));
                luma = dot(rgb, weights);
              }
              color.rgb = max(mix(vec3(luma), rgb, uMwSaturation), vec3(0.0)) * uMwBrightness;
              // Average the same displayed layer as in the viewfinder. Applying
              // the nonlinear output curve after averaging lifts dark dust lanes.
              return linearToOutputTexel(color);
            }
          `,
        )
        .replace(
          '#include <map_fragment>',
          /* glsl */ `
            // J2000 equirectangular tiles: a spin about celestial north is
            // a longitude shift. The sphere projection handles declination.
            if (uMwArc <= 0.0) {
              #include <map_fragment>
              // Same J2000 directions as the atlas, orthographic within 11.25°.
              // Blend before the display curve, leaving the layer opacity intact.
              if (uMwPhoto > 0.5 && uMwPole * vMwDirection.y > 0.9807) {
                vec2 disk = normalize(vMwDirection).xz / sin(PI / 16.0);
                float weight = 1.0 - smoothstep(0.74, 0.995, length(disk));
                vec3 cap = textureLod(uMwCap, disk * 0.5 + 0.5, 0.).rgb;
                diffuseColor.rgb = mix(diffuseColor.rgb, cap, weight);
              }
              diffuseColor = milkyDisplay(diffuseColor);
            } else {
              float span = uMwArc * uMwGrid.x / (2.0 * PI);
              int taps = int(clamp(ceil(span * uMwGrid.y), 2.0, 128.0));
              vec2 uv = (vMapUv - 0.5) / (1.0 - 1.0 / uMwGrid.y) + 0.5;
              vec4 sum = vec4(0.);
              for (int i = 0; i < taps; ++i) {
                float t = (float(i) + 0.5) / float(taps) - 0.5;
                sum += milkyDisplay(diffuseColor * exposureSample(uv + vec2(t * span, 0.)));
              }
              diffuseColor = sum / float(taps);
            }
            // Fade only the additive tiles, leaving the background veil stable.
            diffuseColor.a *= vMoonContrast;
          `,
        )
        .replace('#include <colorspace_fragment>', '')
    }
    material.customProgramCacheKey = () => 'astro-milky-way-v14'
    material.depthWrite = false
    material.needsUpdate = true
    attachStelProjector(material, { refractSky: true })
  }

  const remountMilkyFolder = (folder: NasaSkyTileLayerId): boolean => {
    if (!milkyManifest?.layers[folder]) {
      console.warn('[nightSky] milky folder missing in manifest', folder, milkyManifest?.layers)
      return false
    }
    if (milkyWayTiles && milkyFolderMounted === folder) return true
    // Retain the photo cache on toggles. The entire eye layer is two 1024² tiles.
    milkyWayTiles?.setVisible(false)
    const cached = milkyLayers.get(folder)
    if (cached) {
      milkyWayTiles = cached
      milkyFolderMounted = folder
      return true
    }
    milkyWayTiles = createNasaSkyTileLayer({
      polarCaps: folder === 'milkyway' ? polarCaps : undefined,
      mobile: opts?.mobile,
      layer: folder,
      manifest: milkyManifest,
      radius: CELESTIAL_SKY_DISTANCE_M * 0.995,
      renderOrder: 20,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthTest: true,
      cacheTag: folder === 'milkyway-eye' ? 'eye-v4' : 'milky-v19-exr',
      configureMaterial: milkyShaderHook,
    })
    if (!milkyWayTiles) {
      console.warn('[nightSky] createNasaSkyTileLayer returned null', folder)
      milkyFolderMounted = null
      return false
    }
    milkyWayTiles.setVisible(false)
    celestialLayers.add(milkyWayTiles.root)
    celestialLayers.remove(vectorLayers.root)
    celestialLayers.add(vectorLayers.root)
    milkyFolderMounted = folder
    milkyLayers.set(folder, milkyWayTiles)
    return true
  }

  let manifestPending = true
  let previousStatus: string | undefined
  void loadNasaSkyTilesManifest().then((manifest) => {
    if (disposed) return
    manifestPending = false
    if (!manifest) {
      requestRender()
      return
    }
    milkyManifest = manifest
    remountMilkyFolder(MILKY_WAY_TILE_LAYER)
    requestRender()
  })

  root.traverse((obj) => {
    obj.frustumCulled = false
  })

  return {
    root,
    vectors: vectorLayers,
    horizonLines: [azimuthGrid.lines],
    celestialRotation: celestialLayers.quaternion,
    constellationAltAz: () => htmlLabels?.readAltAz(celestialLayers) ?? [],
    update: ({
      utcMs,
      lat,
      lon,
      elevationM,
      sunAltitudeDeg,
      solarLight = 1,
      camera,
      moonDirection,
      moonStrength = 0,
      nakedEye = false,
      showMilkyWay = true,
      milkyWayNebLook = DEFAULT_MILKY_WAY_NEB_LOOK,
      showAtmosphere = true,
      atmosphereAmount,
      showConstellations = false,
      showCelestialGrid = false,
      showAzimuthGrid = false,
      photoCapture = false,
      starMagLimit,
      starMagDepth = STAR_MAG_DEPTH_MAX,
      starZoomSpan = 1,
      starBrightness = 1,
      starGlow = STAR_GLOW_DEFAULT,
      starTrailArcRad = 0,
      /** Mag cut from local Bortle (0 = dark, ~2.2 = inner city). */
      lightPollutionMagPenalty = 0,
      /** Extra star luminance crush under urban skyglow. */
      lightPollutionStarBrightMul = 1,
      /** Milky Way opacity × local zenith pollution (0 = gone). */
      lightPollutionMilkyWayMul = 1,
      viewSize,
      drawingHeight,
      terrainOccluded,
      projectLabels = true,
    }) => {
      if (disposed) return
      root.position.copy(camera.position)
      if (!lastRotation || lastRotation.utcMs !== utcMs ||
          lastRotation.lat !== lat || lastRotation.lon !== lon ||
          lastRotation.elevationM !== elevationM) {
        celestialLayers.quaternion.setFromRotationMatrix(
          getNasaCelestialToThreeLocalMatrix(new Date(utcMs), lat, lon, elevationM),
        )
        lastRotation = { utcMs, lat, lon, elevationM }
      }

      // Diffuse sky and constellation overlays have their own night clock.
      const deepNight = THREE.MathUtils.clamp(
        (-sunAltitudeDeg - 4) / 12,
        0,
        1,
      )
      const nightOn = deepNight > 0.02
      // Only point sources emerge in the umbra. Keep diffuse layers on the
      // real twilight clock, independent of the photographic star depth.
      const eclipseSky = 1 - THREE.MathUtils.smoothstep(solarLight, 0, 0.001)
      starMaterial.uniforms.uEclipseSky.value = eclipseSky
      eclipsePlanets.visible = eclipseSky > 0
      if (eclipsePlanets.visible) {
        const key = [Math.floor(utcMs / 60000), lat, lon, elevationM].join(':')
        if (key !== planetKey) {
          const date = new Date(utcMs)
          const observer = new Observer(lat, lon, elevationM)
          const planets = [Body.Mercury, Body.Venus, Body.Mars, Body.Jupiter, Body.Saturn].map(body => {
            const { ra, dec } = Equator(body, date, observer, false, true)
            return { raHours: ra, decDeg: dec, mag: Illumination(body, date).mag,
              ci: body === Body.Mars ? 1.4 : 0.6, hip: null, name: body }
          })
          eclipsePlanets.geometry.dispose()
          eclipsePlanets.geometry = starPointGeometry(planets, CELESTIAL_SKY_DISTANCE_M * 0.994)
          planetKey = key
        }
      }

      const atmoAmt =
        typeof atmosphereAmount === 'number' && Number.isFinite(atmosphereAmount)
          ? THREE.MathUtils.clamp(atmosphereAmount, 0, 1)
          : showAtmosphere
            ? 1
            : 0

      const contrast = vectorLayers.moonContrast.value
      contrast.w = 0
      if (moonDirection && moonStrength > 0) {
        const dark = 1 - THREE.MathUtils.smoothstep(sunAltitudeDeg, -14, -3)
        contrast.set(moonDirection.x, moonDirection.y, moonDirection.z, moonStrength * atmoAmt * dark)
      }

      const starsOn = sunAltitudeDeg < 0
      const layerOpacity = Math.max(THREE.MathUtils.smoothstep(-sunAltitudeDeg, 0, 10), eclipseSky * 0.46)
      const lpStarMul =
        Number.isFinite(lightPollutionStarBrightMul) &&
        lightPollutionStarBrightMul > 0
          ? Math.min(1, Math.max(0.2, lightPollutionStarBrightMul))
          : 1
      const lpMwMul =
        Number.isFinite(lightPollutionMilkyWayMul)
          ? Math.min(1, Math.max(0, lightPollutionMilkyWayMul))
          : 1
      // Visual preview: fixed limiting magnitude before site and lunar extinction.
      // Zooming changes framing only, independent of the photographic star controls.
      if (nakedEye) {
        starBrightness = 1.45
        starGlow = 0.65
        milkyWayNebLook = EYE_MILKY_WAY
      }
      vectorLayers.setOpacity(layerOpacity)
      vectorLayers.setStarBrightness(starBrightness * lpStarMul)
      // Show pinpoints first. Eclipse visibility follows its own sky model.
      const twilightGlow = eclipseSky > 0 ? 1 : THREE.MathUtils.smoothstep(-sunAltitudeDeg, 7, 15)
      vectorLayers.setStarGlow(starGlow * (0.55 + 0.45 * lpStarMul) * twilightGlow)
      // Punch through Rayleigh without depending on night-crush hacks.
      // Urban wash: less skyComp so stars don't look like deep-sky pinpricks.
      vectorLayers.setSkyComp((1.6 + atmoAmt * 0.5) * (0.65 + 0.35 * lpStarMul))
      const stageFov =
        typeof camera.userData.stageVfovDeg === 'number' &&
        Number.isFinite(camera.userData.stageVfovDeg)
          ? (camera.userData.stageVfovDeg as number)
          : camera.fov
      vectorLayers.setView(stageFov, {
        twilightCutoff: eclipseSky > 0 ? undefined : twilightStarCutoff(sunAltitudeDeg),
        nakedEye,
        limit: starMagLimit,
        photoCapture,
        depth: photoCapture ? STAR_MAG_DEPTH_MAX : starMagDepth,
        zoomSpan: starZoomSpan,
        magPenalty: lightPollutionMagPenalty,
      })
      vectorLayers.setStarTrailArcRad(
        starsOn ? starTrailArcRad : 0,
        drawingHeight ?? viewSize?.height,
      )
      vectorLayers.setStarsVisible(starsOn || eclipseSky > 0)
      const constellationsOn = nightOn && showConstellations
      vectorLayers.setConstellationsVisible(constellationsOn)
      vectorLayers.setGridVisible(showCelestialGrid)

      if (htmlLabels) {
        const showLabels = projectLabels && constellationsOn
        htmlLabels.setVisible(showLabels)
        htmlLabels.setOpacity(layerOpacity)
        if (showLabels) {
          const w = viewSize?.width ?? 0
          const h = viewSize?.height ?? 0
          htmlLabels.update({
            camera,
            celestialRoot: celestialLayers,
            stageVfovDeg: stageFov,
            canvasWidth: w,
            canvasHeight: h,
            terrainOccluded,
          })
        }
      }

      azimuthGrid.lines.visible = showAzimuthGrid
      const gridView = {
        camera, fov: stageFov, host: opts?.labelHost, strip: !projectLabels,
        width: viewSize?.width || 1024, height: viewSize?.height || 768,
        occupied: [], occluded: terrainOccluded,
      }
      vectorLayers.updateGrid(gridView)
      azimuthGrid.update(gridView)

      // The diffuse atlas contains unresolved stars. At telephoto scale
      // let the point catalogue take over without changing the sky veil.
      milkyWayAmountUniform.value = showMilkyWay
        ? THREE.MathUtils.lerp(.09, 1, THREE.MathUtils.smoothstep(Math.log2(stageFov), 0, 4))
        : 0
      if (milkyManifest) {
        const eyeLayer = nakedEye && milkyManifest.layers['milkyway-eye']
        remountMilkyFolder(eyeLayer ? 'milkyway-eye' : MILKY_WAY_TILE_LAYER)
      }
      const nebExp = milkyWayNebLook.exposure
      const expNoAtmo =
        Math.abs(nebExp - MILKY_WAY_EXPOSURE) < 0.05
          ? MILKY_WAY_EXPOSURE_NO_ATMO
          : nebExp * MILKY_WAY_NEB_EXPOSURE_NO_ATMO_RATIO
      const expAtmo =
        Math.abs(nebExp - MILKY_WAY_EXPOSURE) < 0.05
          ? MILKY_WAY_EXPOSURE
          : nebExp
      exposureUniform.value = THREE.MathUtils.lerp(expNoAtmo, expAtmo, atmoAmt)
      mwPhotoUniform.value = nakedEye ? 0 : 1
      mwBrightnessUniform.value = milkyWayNebLook.brightness
      mwSaturationUniform.value = milkyWayNebLook.saturation * (nakedEye ? 1 : 1.17)

      const deepEnough = nightOn && deepNight > 0.05
      const mwBaseOp =
        deepNight *
        THREE.MathUtils.lerp(
          MILKY_WAY_DOME_OPACITY_NO_ATMO,
          MILKY_WAY_DOME_OPACITY,
          atmoAmt,
        )
      const mwOp = mwBaseOp * lpMwMul
      const showVeil = deepEnough && lpMwMul > 0.02
      nightVeil.visible = showVeil
      nightVeilMaterial.opacity = showVeil ? mwOp : 0

      const showDome = showVeil && showMilkyWay
      if (milkyWayTiles) {
        milkyWayTiles.setVisible(showDome)
        milkyWayTiles.setOpacity(nakedEye ? mwOp * 0.7 : mwOp)
        if (showDome) milkyWayTiles.update(camera, drawingHeight ?? viewSize?.height, vectorLayers.trailArcRad.value)
      }
      if (!photoCapture && opts?.onMilkyStatus) {
        const status = !showDome ? 'ready' : milkyWayTiles?.status() ?? (manifestPending ? 'loading' : 'missing')
        if (previousStatus !== status) {
          previousStatus = status
          opts.onMilkyStatus(status)
        }
      }
    },
    dispose: () => {
      disposed = true
      htmlLabels?.dispose()
      eclipsePlanets.geometry.dispose()
      vectorLayers.dispose()
      azimuthGrid.dispose()
      nightVeil.visible = false
      root.remove(nightVeil)
      nightVeil.geometry.dispose()
      nightVeilMaterial.dispose()
      for (const layer of milkyLayers.values()) layer.dispose()
      milkyLayers.clear()
      milkyWayTiles = null
      milkyFolderMounted = null
      milkyManifest = null
    },
  }
}
