import * as THREE from 'three'
import {
  celestialObjectDisplayName,
  objectHorizontalAt,
  type CelestialObject,
} from './celestialObjects'
import { t, subscribeLocale } from './i18n'
import { projectSky } from './panoProjection'
import { stripClip, type PanoStripView } from './panoStripView'
import { sunDirectionFromAltAz } from './skyDome'
import { stelProjectEye } from './stelProjector'

export type CelestialTargetSkyMarkerHandle = {
  setTarget: (object: CelestialObject | null) => void
  setLocked: (locked: boolean) => void
  /**
   * Project the selected target into the stereographic / rectilinear stage
   * (same eye → stel path as constellation HTML names).
   */
  updateStel: (input: {
    camera: THREE.Camera
    stageVfovDeg: number
    canvasWidth: number
    canvasHeight: number
    lat: number
    lon: number
    elevationM: number
    utcMs: number
    terrainOccluded?: (
      origin: THREE.Vector3,
      dir: THREE.Vector3,
      maxDist: number,
    ) => boolean
  }) => void
  /** Project onto the equirect strip (same math as constellation strip labels). */
  updateStrip: (input: {
    view: PanoStripView
    canvasWidth: number
    canvasHeight: number
    lat: number
    lon: number
    elevationM: number
    utcMs: number
  }) => void
  hide: () => void
  dispose: () => void
}

const _dir = new THREE.Vector3()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3()
const _forward = new THREE.Vector3()
const _camPos = new THREE.Vector3()
/** ~35° elev — above this, DEM ridges almost never occlude the sky. */
const OCCLUSION_MAX_DIR_Y = Math.sin((35 * Math.PI) / 180)
const SKY_DIST_M = 330_000

const MARKER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`

/**
 * DOM crosshair on the immersive canvas host — marks the selected / locked
 * celestial object on the VL. No mesh raycasts (height-field occlusion only).
 */
export function createCelestialTargetSkyMarker(
  host: HTMLElement,
): CelestialTargetSkyMarkerHandle {
  const layer = document.createElement('div')
  layer.className = 'celestial-sky-marker-layer'
  host.appendChild(layer)

  const el = document.createElement('div')
  el.className = 'celestial-sky-marker'
  el.setAttribute('role', 'img')
  el.innerHTML = MARKER_SVG
  el.style.display = 'none'
  layer.appendChild(el)

  let object: CelestialObject | null = null
  let locked = false

  const refreshLabel = () => {
    if (!object) {
      el.removeAttribute('aria-label')
      return
    }
    const name = celestialObjectDisplayName(object)
    el.setAttribute(
      'aria-label',
      t(
        locked
          ? 'celestial.target.skyMarkerLocked'
          : 'celestial.target.skyMarker',
        { name },
      ),
    )
  }

  const applyLockedClass = () => {
    el.classList.toggle('is-locked', locked)
    refreshLabel()
  }

  const unsubscribeLocale = subscribeLocale(refreshLabel)

  const hide = () => {
    el.style.display = 'none'
  }

  const place = (x: number, y: number) => {
    el.style.display = 'block'
    el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`
  }

  const resolvePosition = (
    lat: number,
    lon: number,
    elevationM: number,
    utcMs: number,
  ) => {
    if (!object) return null
    return objectHorizontalAt(object, lat, lon, elevationM, utcMs)
  }

  return {
    setTarget: (next) => {
      if (object === next) return
      object = next
      if (!next) {
        hide()
        el.removeAttribute('aria-label')
        return
      }
      refreshLabel()
    },
    setLocked: (next) => {
      if (locked === next) return
      locked = next
      applyLockedClass()
    },
    hide,
    updateStel: ({
      camera,
      stageVfovDeg,
      canvasWidth,
      canvasHeight,
      lat,
      lon,
      elevationM,
      utcMs,
      terrainOccluded,
    }) => {
      if (!object || canvasWidth < 2 || canvasHeight < 2) {
        hide()
        return
      }
      const pos = resolvePosition(lat, lon, elevationM, utcMs)
      if (!pos || pos.altitudeDeg < 0.5) {
        hide()
        return
      }

      layer.style.clipPath = ''
      _dir.copy(sunDirectionFromAltAz(pos.altitudeDeg, pos.azimuthDeg))

      camera.getWorldPosition(_camPos)
      camera.matrixWorld.extractBasis(_right, _up, _forward)
      _forward.negate()

      const eye = {
        x: _dir.dot(_right),
        y: _dir.dot(_up),
        z: _dir.dot(_forward),
      }
      const aspect = canvasWidth / canvasHeight
      const ndc = stelProjectEye(eye, stageVfovDeg, aspect)
      const margin = 0.06
      if (
        !ndc ||
        !Number.isFinite(ndc.ndcX) ||
        !Number.isFinite(ndc.ndcY) ||
        Math.abs(ndc.ndcX) > 1 + margin ||
        Math.abs(ndc.ndcY) > 1 + margin
      ) {
        hide()
        return
      }

      if (
        terrainOccluded &&
        _dir.y < OCCLUSION_MAX_DIR_Y &&
        terrainOccluded(_camPos, _dir, SKY_DIST_M)
      ) {
        hide()
        return
      }

      place(
        ((ndc.ndcX + 1) / 2) * canvasWidth,
        ((1 - ndc.ndcY) / 2) * canvasHeight,
      )
    },
    updateStrip: ({
      view,
      canvasWidth,
      canvasHeight,
      lat,
      lon,
      elevationM,
      utcMs,
    }) => {
      if (!object || canvasWidth < 2 || canvasHeight < 2) {
        hide()
        return
      }
      const pos = resolvePosition(lat, lon, elevationM, utcMs)
      if (!pos || pos.altitudeDeg < 0.7) {
        hide()
        return
      }
      layer.style.clipPath = stripClip(view, canvasWidth, canvasHeight)
      const { x, y, visible } = projectSky(
        view,
        canvasWidth,
        canvasHeight,
        pos.azimuthDeg,
        pos.altitudeDeg,
      )
      if (
        !visible ||
        x < -40 ||
        x > canvasWidth + 40 ||
        y < -40 ||
        y > canvasHeight + 40
      ) {
        hide()
        return
      }
      place(x, y)
    },
    dispose: () => {
      unsubscribeLocale()
      layer.remove()
      object = null
    },
  }
}
