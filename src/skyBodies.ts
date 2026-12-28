/**
 * Sun disc + Moon globe + day trajectories in the ImmersiveView ENU frame.
 * Visuals and sampling match Photo Sightline `realSky.ts` / `sunDisc` /
 * `moonGlobe` — not reinvented here.
 */
import * as THREE from 'three'
import {
  civilDateFromUtc,
  civilDayStartUtcMs,
  shiftIsoDate,
} from './celestial'
import { timeZoneEngineEpoch } from './timeZone'
import {
  CELESTIAL_SKY_DISTANCE_M,
  LUNAR_TRAJECTORY_COLOR,
  cloneMoonTopoModel,
  getMoonTopoAlbedo,
  loadMoonAlbedoTexture,
  moonAngularRadiusMeters,
  MOON_MODEL_CREDIT,
} from './celestialRender'
import { requestRender } from './renderInvalidation'
import {
  applyMoonSkyOrientation,
  createMoonGlobeMaterial,
  createMoonGlowMaterial,
  createMoonOrientationRig,
  setMoonGlobePhase,
} from './moonGlobe'
import {
  displayExtinctionRgb,
  extinctionAirmassFromAltitudeDeg,
  transmittanceRgb,
} from './moonHorizonExtinction'
import { solarEclipse } from './solarEclipse'
import { lunarShadowAt, localShadowOffset } from './lunarEclipse'
import { createSunDisc } from './sunDisc'
import { lunarGlare, moonVisibility, projectedFocalMm } from './celestialGlare'
import { sunDirectionFromAltAz } from './skyDome'
import {
  sampleMoonSkyAt,
  sampleMoonSkyPath,
  type SkySample,
} from './skySamples'
import {
  attachStelProjector,
  attachStelProjectorMv,
} from './stelProjector'

const DEG = Math.PI / 180

export { MOON_MODEL_CREDIT }

export type SkyBodiesHandle = {
  root: THREE.Group
  readonly moonSample: SkySample | undefined
  paths: readonly THREE.LineSegments[]
  update: (input: {
    utcMs: number
    lat: number
    lon: number
    elevationM: number
    camera: THREE.PerspectiveCamera
    showTrajectories?: boolean
    sunGlare?: boolean
    moonGlare?: boolean
    /** Foreground lunar veil strength, including the sky's twilight fade. */
    moonlightStrength?: number
    classicMoon?: boolean
    /** Synthetic sky for the lunar simulator, without date-based lunar shadows. */
    manualSky?: SkySample
    inspectMoon?: boolean
  }) => void
  dispose: () => void
}

function createPath(color: THREE.ColorRepresentation): THREE.LineSegments {
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.7,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  })
  // Same stel warp as stars / az grid — otherwise stereo pan makes arcs swim.
  attachStelProjector(material)
  const line = new THREE.LineSegments(new THREE.BufferGeometry(), material)
  line.frustumCulled = false
  line.visible = false
  // After constellation figures (23) and stars (24), before zodiacal (27).
  line.renderOrder = 25
  return line
}

/** Independent segments prevent a chord between setting and rising arcs. */
export function trajectorySegments(
  samples: SkySample[],
  body: 'sun' | 'moon',
): THREE.Vector3[] {
  const points: THREE.Vector3[] = []
  const radius = CELESTIAL_SKY_DISTANCE_M * (body === 'sun' ? 1.02 : 1.08)
  const cutoff = -1
  let previous: THREE.Vector3 | null = null
  let previousAlt = NaN
  for (const sample of samples) {
    const alt = body === 'sun' ? sample.sunAltitudeDeg : sample.altitudeApparentDeg
    const az = body === 'sun' ? sample.sunAzimuthDeg : sample.azimuthDeg
    if (!Number.isFinite(alt) || !Number.isFinite(az)) {
      previous = null
      continue
    }
    const current = sunDirectionFromAltAz(alt, az).multiplyScalar(radius)
    if (previous && (previousAlt >= cutoff || alt >= cutoff)) {
      if (previousAlt >= cutoff && alt >= cutoff) {
        points.push(previous, current)
      } else {
        const fraction = (cutoff - previousAlt) / (alt - previousAlt)
        const crossing = previous.clone().lerp(current, fraction).normalize().multiplyScalar(radius)
        if (previousAlt >= cutoff) points.push(previous, crossing)
        else points.push(crossing, current)
      }
    }
    previous = current
    previousAlt = alt
  }
  return points
}

function updatePaths(
  sunPath: THREE.LineSegments,
  moonPath: THREE.LineSegments,
  samples: SkySample[],
): void {
  for (const body of ['sun', 'moon'] as const) {
    const line = body === 'sun' ? sunPath : moonPath
    const points = trajectorySegments(samples, body)
    line.geometry.dispose()
    line.geometry = new THREE.BufferGeometry().setFromPoints(points)
    line.visible = points.length >= 2
  }
}

function pathKey(
  lat: number,
  lon: number,
  elevationM: number,
  civilDate: string,
): string {
  return `${civilDate}|${lat.toFixed(4)}|${lon.toFixed(4)}|${Math.round(elevationM)}`
}

/**
 * Sun + Moon discs and their civil-day arcs — same models as PlanetStudio.
 */
export function createSkyBodies(inspector?: { onReady: (loaded: boolean) => void }): SkyBodiesHandle {
  const root = new THREE.Group()
  root.name = 'skyBodies'

  const sunRig = createSunDisc()
  sunRig.root.name = 'immersiveSunDisc'
  sunRig.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const mat of mats) {
      if ((mat as THREE.ShaderMaterial).isShaderMaterial) {
        attachStelProjectorMv(mat as THREE.ShaderMaterial)
      }
    }
  })
  const moonGlowMat = createMoonGlowMaterial()
  attachStelProjectorMv(moonGlowMat)
  // As for the solar halo, anchor the centre on the projected lunar direction.
  const moonGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 16, 16), moonGlowMat)
  moonGlow.name = 'immersiveMoonGlow'
  moonGlow.renderOrder = 19.25
  moonGlow.visible = false

  let moonAlbedo: THREE.Texture | null = null
  let moonMat: ReturnType<typeof createMoonGlobeMaterial> | null = null
  let moonRig: ReturnType<typeof createMoonOrientationRig> | null = null
  let reliefDepth: THREE.ShaderMaterial | undefined
  let moonAlbedoReady = false
  let disposed = false

  const applyMoonGlobe = (
    texture: THREE.Texture | null,
    topoRoot: THREE.Object3D | null,
    pending = false,
  ): void => {
    if (disposed) return
    // Replace the temporary sphere once the shared LRO mesh is available.
    if (moonRig) {
      root.remove(moonRig.root)
      moonRig.root.traverse(node => {
        if (node instanceof THREE.Mesh && !node.geometry.userData.moonTopoShared) node.geometry.dispose()
      })
      moonMat?.dispose()
    }
    moonAlbedo = texture
    moonMat = createMoonGlobeMaterial(texture)
    const vertexShader = moonMat.vertexShader
    // The inspector owns a rectilinear camera independent of the stage projection.
    if (!inspector) attachStelProjectorMv(moonMat)
    moonRig = createMoonOrientationRig(moonMat, topoRoot)
    // Three sorts by the innermost Group before mesh.renderOrder. Normalize
    // the GLB and the fallback so both sit between nightVeil (19) and MW (20).
    moonRig.root.traverse(node => {
      if (node instanceof THREE.Group) node.renderOrder = 0
      if (node instanceof THREE.Mesh) node.renderOrder = 19.5
    })
    if (topoRoot && !inspector) {
      // At grazing angles several slopes cover the same pixel. Resolve the
      // nearest one before adding foreground light, otherwise it accumulates.
      reliefDepth = new THREE.ShaderMaterial({
        uniforms: moonMat.uniforms,
        vertexShader,
        fragmentShader: `
          #include <common>
          #include <logdepthbuf_pars_fragment>
          void main() {
            #include <logdepthbuf_fragment>
            gl_FragColor = vec4(0.);
          }`,
        transparent: true, colorWrite: false, depthWrite: true,
      })
      attachStelProjectorMv(reliefDepth)
      const surfaces: THREE.Mesh[] = []
      topoRoot.traverse(node => { if (node instanceof THREE.Mesh) surfaces.push(node) })
      for (const mesh of surfaces) {
        const depth = new THREE.Mesh(mesh.geometry, reliefDepth)
        depth.renderOrder = 19.4
        depth.frustumCulled = false
        mesh.add(depth)
      }
    }
    moonRig.root.name = pending ? 'pendingMoonGlobe' : 'immersiveMoonGlobe'
    moonRig.root.visible = false
    root.add(moonRig.root)
    moonAlbedoReady = true
    if (pending) return
    if (inspector) inspector.onReady(true)
    else requestRender()
  }

  let moonRequested = false
  const loadMoon = async () => {
    const topoRoot = await cloneMoonTopoModel()
    if (disposed) return
    const texture =
      (topoRoot ? getMoonTopoAlbedo() : null) ?? (await loadMoonAlbedoTexture())
    if (disposed) return
    if (!texture && !topoRoot) {
      console.error('[sky bodies] Moon albedo is unavailable')
      inspector?.onReady(false)
      return
    }
    applyMoonGlobe(texture, topoRoot)
  }

  root.add(sunRig.root, moonGlow)

  const sunPath = createPath(0xffc65a)
  sunPath.name = 'solarTrajectory'
  const moonPath = createPath(LUNAR_TRAJECTORY_COLOR)
  moonPath.name = 'lunarTrajectory'
  root.add(sunPath, moonPath)

  let cachedPathKey = ''
  let lastObservation: {
    utcMs: number
    lat: number
    lon: number
    elevationM: number
    sample: SkySample
    sunDir: THREE.Vector3
    eclipse: ReturnType<typeof solarEclipse>
    shadow: ReturnType<typeof lunarShadowAt>
    moonSize: number
  } | undefined
  const recentPaths = new Map<string, SkySample[]>()
  const localSun = new THREE.Vector3()
  const localMoon = new THREE.Vector3()
  const moonLightView = new THREE.Vector3()
  const glowSun = new THREE.Vector3()
  const glowInverse = new THREE.Quaternion()
  const shadowOffset = new THREE.Vector3()
  const shadowRotation = new THREE.Matrix3()
  const identityWorld = new THREE.Quaternion()

  const ensurePathSamples = (
    utcMs: number,
    lat: number,
    lon: number,
    elevationM: number,
  ): void => {
    const place = { lat, lon }
    const zoneEpoch = timeZoneEngineEpoch()
    const civilDate = civilDateFromUtc(utcMs, place)
    const key = `${pathKey(lat, lon, elevationM, civilDate)}|tz${zoneEpoch}`
    if (key === cachedPathKey) return
    const dayStart = civilDayStartUtcMs(civilDate, place)
    const nextDate = shiftIsoDate(civilDate, 1) ?? civilDate
    const dayEnd = civilDayStartUtcMs(nextDate, place)
    const exactKey = JSON.stringify([lat, lon, elevationM, dayStart, dayEnd, zoneEpoch])
    const pathSamples = recentPaths.get(exactKey) ?? sampleMoonSkyPath({
      latitude: lat,
      longitude: lon,
      elevationMeters: elevationM,
      startUtc: new Date(dayStart),
      endUtc: new Date(dayEnd),
    })
    recentPaths.delete(exactKey)
    recentPaths.set(exactKey, pathSamples)
    if (recentPaths.size > 4) recentPaths.delete(recentPaths.keys().next().value!)
    updatePaths(sunPath, moonPath, pathSamples)
    cachedPathKey = key
  }

  return {
    root,
    get moonSample() { return lastObservation?.sample },
    paths: [sunPath, moonPath],
    update: ({ utcMs, lat, lon, elevationM, camera, showTrajectories = true, sunGlare = true, moonGlare = true, moonlightStrength = 0, classicMoon = false, manualSky, inspectMoon = !!inspector }) => {
      if (disposed) return
      root.position.copy(camera.position)
      if (manualSky || !lastObservation || lastObservation.utcMs !== utcMs ||
          lastObservation.lat !== lat || lastObservation.lon !== lon ||
          lastObservation.elevationM !== elevationM) {
        if (!manualSky && !inspector) ensurePathSamples(utcMs, lat, lon, elevationM)
        const sample = manualSky ?? sampleMoonSkyAt({
          latitude: lat,
          longitude: lon,
          elevationMeters: elevationM,
          utcMs,
        })
        const sunDir = sunDirectionFromAltAz(sample.sunAltitudeDeg, sample.sunAzimuthDeg)
        const moonDir = sunDirectionFromAltAz(sample.altitudeApparentDeg, sample.azimuthDeg)
        const eclipse = solarEclipse(sample)
        if (eclipse.proximity > 0) {
          // Refract the pair together near contact so the low Sun does not
          // shift the apparent contact times of the circular discs.
          const axis = new THREE.Vector3().crossVectors(sunDir, moonDir).normalize()
          const correction = sample.separationDeg * DEG - sunDir.angleTo(moonDir)
          moonDir.applyAxisAngle(axis, correction * eclipse.proximity)
        }
        localSun.copy(sunDir).multiplyScalar(CELESTIAL_SKY_DISTANCE_M)
        localMoon.copy(moonDir).multiplyScalar(CELESTIAL_SKY_DISTANCE_M)
        const moonSize = moonAngularRadiusMeters(
          CELESTIAL_SKY_DISTANCE_M,
          Number.isFinite(sample.angularDiameterDeg) ? sample.angularDiameterDeg : 0.5,
        )
        const shadow = manualSky ? null : lunarShadowAt(utcMs, sample.illuminationFraction)
        if (shadow) shadowOffset.copy(localShadowOffset(shadow, lat, lon, elevationM))
        lastObservation = { utcMs, lat, lon, elevationM, sample, sunDir, moonSize, eclipse, shadow }
      }
      const { sample, sunDir, moonSize, eclipse, shadow } = lastObservation
      if (manualSky) lastObservation = undefined
      const classic = classicMoon && !inspectMoon && eclipse.proximity === 0
      const visibility = inspectMoon || classic ? 1 : moonVisibility(sample.separationDeg, eclipse.light,
        sample.sunAltitudeDeg, sample.altitudeApparentDeg)

      sunRig.root.position.copy(localSun)
      sunRig.root.scale.setScalar(CELESTIAL_SKY_DISTANCE_M * Math.tan(sample.sunRadiusDeg * DEG))
      sunRig.setAltitudeDeg(sample.sunAltitudeDeg, utcMs, sample.sunVerticalScale)
      sunRig.faceCamera(camera, sunGlare, localMoon, eclipse.light,
        sample.separationDeg / sample.sunRadiusDeg, sample.angularDiameterDeg / (2 * sample.sunRadiusDeg))

      // In front of the tessellated sky, behind the terrain (300 km).
      // Scale radius and distance together to preserve the angular diameter.
      const distanceScale = .95
      if (!moonRequested && (inspectMoon || sample.altitudeApparentDeg > -3)) {
        moonRequested = true
        // Occlude stars even on the first frame or a failed texture request.
        if (!inspector) applyMoonGlobe(null, null, true)
        void loadMoon()
      }
      moonRig?.root.position.copy(localMoon).multiplyScalar(distanceScale)
      moonRig?.root.scale.setScalar(moonSize * distanceScale)
      moonGlow.position.copy(localMoon)
      const focal = projectedFocalMm(camera)
      const { wide, day, strength, bloom } = lunarGlare(focal, sample.sunAltitudeDeg,
        sample.altitudeApparentDeg, sample.illuminationFraction)
      const effect = moonGlare && !inspectMoon && !classic ? (shadow?.light ?? 1) : 0
      const extent = 1.4 + wide * effect * Math.min(24, 570 / focal)
      moonGlow.scale.setScalar(moonSize * 2 * extent)
      moonGlowMat.uniforms.uExtent.value = extent
      moonGlowMat.uniforms.uGlare.value = moonGlare && !classic ? strength : 0
      moonGlow.lookAt(camera.position)
      glowSun.copy(sunDir).applyQuaternion(glowInverse.copy(moonGlow.quaternion).invert())
      moonGlowMat.uniforms.uArc.value.set(glowSun.x, glowSun.y).normalize()
        .multiplyScalar(.82 * (1 - sample.illuminationFraction))
      moonGlowMat.uniforms.uBloom.value = moonGlare && !classic ? bloom : 0

      camera.updateMatrixWorld(true)
      moonLightView
        .copy(sunDir)
        .transformDirection(camera.matrixWorldInverse)

      if (moonMat && moonRig) {
        const nightOpacity = inspectMoon ? 0 : THREE.MathUtils.smoothstep(-sample.sunAltitudeDeg, 5, 12)
        moonMat.uniforms.uNightOpacity.value = nightOpacity
        moonMat.uniforms.uMoonScatter.value = inspectMoon ? 0 : moonlightStrength
        // Keep normal alpha compositing for the opaque eclipse silhouette.
        const daylight = THREE.MathUtils.smoothstep(sample.sunAltitudeDeg, -7, 0)
        const screen = inspectMoon || (!classic && eclipse.proximity === 0)
        moonMat.uniforms.uClassic.value = classic
        moonMat.blending = screen ? THREE.CustomBlending : THREE.NormalBlending
        moonMat.blendSrc = THREE.OneFactor
        // Only air and local glare have been drawn at this point. Screen
        // against them even at night. Depth rejects the later sky layers.
        moonMat.blendDst = screen && !inspectMoon && !shadow && moonlightStrength > .001
          ? THREE.OneMinusSrcAlphaFactor : THREE.OneMinusSrcColorFactor
        moonMat.blendDstAlpha = THREE.OneMinusSrcAlphaFactor
        if (reliefDepth) reliefDepth.visible = screen && moonlightStrength > .001
        // A thin crescent sees a nearly full Earth. Fade earthshine as
        // the sunlit fraction grows, independently of the halo switch.
        const crescent = (1 - sample.illuminationFraction) ** 3
        const earthshine = (.105 + .21 * nightOpacity) * crescent *
          THREE.MathUtils.smoothstep(sample.separationDeg, 7, 23)
        moonMat.uniforms.uMoonGlare.value.set(effect, inspectMoon || classic ? 0 : daylight, classic ? 0 : strength,
          inspectMoon ? .48 : screen ? earthshine : -1)
        moonMat.uniforms.uShadowRadii.value.set(shadow?.umbra ?? 0, shadow?.penumbra ?? 0)
        if (shadow) {
          // Rotate without normalizing: the length carries the shadow displacement.
          moonMat.uniforms.uShadowOffset.value.copy(shadowOffset)
            .applyMatrix3(shadowRotation.setFromMatrix4(camera.matrixWorldInverse))
        }
        moonMat.uniforms.uVisibility.value = visibility
        moonMat.uniforms.uEclipse.value.set(eclipse.proximity, eclipse.light ** 0.39)
        setMoonGlobePhase(moonMat, {
          illuminationFraction: sample.illuminationFraction,
          waxing: sample.waxing,
          brightness: 1.16,
          // Below the horizon only the isolated inspector can see the globe.
          moonAltitudeDeg: inspectMoon && sample.altitudeApparentDeg < 0 ? 90 : sample.altitudeApparentDeg,
          angularDiameterDeg: sample.angularDiameterDeg,
          lightViewDir: moonLightView,
        })
        // Immersive ENU: +X east, +Z south → sightline south = 180° (PS realSky).
        applyMoonSkyOrientation(moonRig, camera, {
          datetimeUtc: sample.datetimeUtc,
          latitudeDeg: lat,
          longitudeDeg: lon,
          elevationMeters: elevationM,
          targetAzimuthDeg: 180,
          localToWorld: identityWorld,
        })
      }

      const centreT = displayExtinctionRgb(
        transmittanceRgb(
          extinctionAirmassFromAltitudeDeg(sample.altitudeApparentDeg),
        ),
        0.28,
      )
      moonGlowMat.uniforms.uBrightness.value = (0.45 + 1.16 * 0.15) * visibility *
        (1 - eclipse.proximity) * (shadow?.light ?? 1) * (classic ? 1 : 1 - day)
      moonGlowMat.uniforms.uLit.value = Math.min(
        1,
        0.3 + sample.illuminationFraction * 0.55,
      )
      ;(moonGlowMat.uniforms.uGlowTint.value as THREE.Color).setRGB(
        centreT[0] * 1.02,
        centreT[1],
        centreT[2] * 0.95,
      )

      sunRig.root.visible = !inspectMoon && sample.sunAltitudeDeg > -4
      const moonAboveHorizon = sample.altitudeApparentDeg > -0.75
      if (moonRig) {
        moonRig.root.visible = moonAlbedoReady && (inspectMoon || (moonAboveHorizon && (visibility > 0 || sample.sunAltitudeDeg < 0)))
      }
      moonGlow.visible = !inspectMoon && moonAlbedoReady && moonAboveHorizon && moonGlowMat.uniforms.uBrightness.value > 0
      sunPath.visible =
        showTrajectories &&
        sunPath.geometry.getAttribute('position')?.count >= 2
      moonPath.visible =
        showTrajectories &&
        moonPath.geometry.getAttribute('position')?.count >= 2
    },
    dispose: () => {
      disposed = true
      sunRig.dispose()
      moonGlow.geometry.dispose()
      moonGlowMat.dispose()
      reliefDepth?.dispose()
      moonRig?.root.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (!mesh.isMesh || !mesh.geometry) return
        if (mesh.geometry.userData?.moonTopoShared) return
        mesh.geometry.dispose()
      })
      moonMat?.dispose()
      if (moonAlbedo && !moonAlbedo.userData?.moonTopoShared) {
        moonAlbedo.dispose()
      }
      sunPath.geometry.dispose()
      ;(sunPath.material as THREE.Material).dispose()
      moonPath.geometry.dispose()
      ;(moonPath.material as THREE.Material).dispose()
    },
  }
}
