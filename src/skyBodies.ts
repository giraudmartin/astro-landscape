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
  paths: readonly THREE.LineSegments[]
  update: (input: {
    utcMs: number
    lat: number
    lon: number
    elevationM: number
    camera: THREE.PerspectiveCamera
    showTrajectories?: boolean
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
export function createSkyBodies(): SkyBodiesHandle {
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
  const moonGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), moonGlowMat)
  moonGlow.name = 'immersiveMoonGlow'
  moonGlow.renderOrder = 1
  moonGlow.visible = false

  let moonAlbedo: THREE.Texture | null = null
  let moonMat: ReturnType<typeof createMoonGlobeMaterial> | null = null
  let moonRig: ReturnType<typeof createMoonOrientationRig> | null = null
  let moonAlbedoReady = false
  let disposed = false

  const applyMoonGlobe = (
    texture: THREE.Texture | null,
    topoRoot: THREE.Object3D | null,
  ): void => {
    if (disposed) return
    moonAlbedo = texture
    moonMat = createMoonGlobeMaterial(texture)
    attachStelProjectorMv(moonMat)
    moonRig = createMoonOrientationRig(moonMat, topoRoot)
    moonRig.root.name = 'immersiveMoonGlobe'
    moonRig.root.visible = false
    root.add(moonRig.root)
    moonAlbedoReady = true
    requestRender()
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
    paths: [sunPath, moonPath],
    update: ({ utcMs, lat, lon, elevationM, camera, showTrajectories = true }) => {
      if (disposed) return
      root.position.copy(camera.position)
      if (!lastObservation || lastObservation.utcMs !== utcMs ||
          lastObservation.lat !== lat || lastObservation.lon !== lon ||
          lastObservation.elevationM !== elevationM) {
        ensurePathSamples(utcMs, lat, lon, elevationM)
        const sample = sampleMoonSkyAt({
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
        const shadow = lunarShadowAt(utcMs, sample.illuminationFraction)
        if (shadow) shadowOffset.copy(localShadowOffset(shadow, lat, lon, elevationM))
        lastObservation = { utcMs, lat, lon, elevationM, sample, sunDir, moonSize, eclipse, shadow }
      }
      const { sample, sunDir, moonSize, eclipse, shadow } = lastObservation

      sunRig.root.position.copy(localSun)
      sunRig.root.scale.setScalar(CELESTIAL_SKY_DISTANCE_M * Math.tan(sample.sunRadiusDeg * DEG))
      sunRig.setSolarLight(eclipse.light)
      sunRig.faceCamera(camera)
      sunRig.setAltitudeDeg(sample.sunAltitudeDeg)

      // Separate the two depth shells without changing apparent angular size.
      const distanceScale = 1 - 0.1 * eclipse.proximity
      moonRig?.root.position.copy(localMoon).multiplyScalar(distanceScale)
      moonRig?.root.scale.setScalar(moonSize * distanceScale)
      moonGlow.position.copy(localMoon)
      moonGlow.scale.setScalar(moonSize * 2.8)
      moonGlow.lookAt(camera.position)

      camera.updateMatrixWorld(true)
      moonLightView
        .copy(sunDir)
        .transformDirection(camera.matrixWorldInverse)

      if (moonMat && moonRig) {
        moonMat.uniforms.uShadowRadii.value.set(shadow?.umbra ?? 0, shadow?.penumbra ?? 0)
        if (shadow) {
          // Rotate without normalizing: the length carries the shadow displacement.
          moonMat.uniforms.uShadowOffset.value.copy(shadowOffset)
            .applyMatrix3(shadowRotation.setFromMatrix4(camera.matrixWorldInverse))
        }
        moonMat.uniforms.uEclipse.value.set(eclipse.proximity, eclipse.light ** 0.39)
        setMoonGlobePhase(moonMat, {
          illuminationFraction: sample.illuminationFraction,
          waxing: sample.waxing,
          brightness: 1.16,
          moonAltitudeDeg: sample.altitudeApparentDeg,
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
      moonGlowMat.uniforms.uBrightness.value = (0.45 + 1.16 * 0.15) * (1 - eclipse.proximity) * (shadow?.light ?? 1)
      moonGlowMat.uniforms.uLit.value = Math.min(
        1,
        0.3 + sample.illuminationFraction * 0.55,
      )
      ;(moonGlowMat.uniforms.uGlowTint.value as THREE.Color).setRGB(
        centreT[0] * 1.02,
        centreT[1],
        centreT[2] * 0.95,
      )

      sunRig.root.visible = sample.sunAltitudeDeg > -4
      const moonAboveHorizon = sample.altitudeApparentDeg > -0.75
      // Prefetch before moonrise, including when scrubbing across the horizon.
      if (!moonRequested && sample.altitudeApparentDeg > -3) {
        moonRequested = true
        void loadMoon()
      }
      if (moonRig) {
        moonRig.root.visible = moonAlbedoReady && moonAboveHorizon
      }
      moonGlow.visible = moonAlbedoReady && moonAboveHorizon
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
