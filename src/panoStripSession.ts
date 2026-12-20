import { requestRender } from './renderInvalidation'
import { isOblique, topAltitude, projections, type StripProjection } from './panoProjection'
import { planeHeight } from './panoProjectionMath'
/**
 * Builds the strip one or two slices at a time, then blits the same texture
 * for scroll and zoom. The previous picture stays up: draft and sharp write
 * the same master, and nothing here clears it once the first slice has landed.
 */
import * as THREE from 'three'
import {
  createPanoStripBuild,
  panoStripSlicesPerFrame,
  takePanoStripSlices,
  type PanoStripBuild,
} from './panoStrip'
import { createPanoStripPass, type PanoStripPass } from './panoStripPass'
import type { NightSkyHandle } from './nightSky'
import type { TerrainQuality } from './terrainQuality'
import {
  clampStripVertical,
  fitPanoStripView,
  panoStripMinPxPerDeg,
  panPanoStripView,
  zoomPanoStripView,
  type PanoStripView,
} from './panoStripView'

export type PanoStripSession = {
  setProjection: (projection: StripProjection, az: number, alt: number, width: number, height: number) => void
  readonly view: PanoStripView
  review: PanoStripView | null
  setLook: (azimuth: number, pitch: number, height: number) => void
  readonly displayedUtc: number
  captureTime: (requested: number) => number
  readonly building: boolean
  refreshTerrain: (eye: THREE.Vector3) => void
  refreshTime: () => void
  /** Take this frame's slices (if any) and blit. True while slices remain. */
  frame: (scene: THREE.Scene, viewportW: number, viewportH: number, beforePresent: (utc: number) => void) => boolean
  present: (viewportW: number, viewportH: number) => void
  pan: (dxPx: number, dyPx: number, viewportW: number, viewportH: number) => void
  zoomAt: (
    factor: number,
    xPx: number,
    yPx: number,
    viewportW: number,
    viewportH: number,
  ) => void
  /** Pinch: `factor` is applied to `start`, not to the live view. */
  zoomFrom: (
    start: PanoStripView,
    factor: number,
    xPx: number,
    yPx: number,
    viewportW: number,
    viewportH: number,
  ) => void
  dispose: () => void
}

export function createPanoStripSession(input: {
  renderer: THREE.WebGLRenderer
  prepareScene?: (camera: THREE.PerspectiveCamera, width: number, height: number) => void
  renderVolume: (camera: THREE.PerspectiveCamera, width: number, height: number) => boolean
  renderOverlay: (camera: THREE.PerspectiveCamera) => void
  paths: readonly THREE.LineSegments[]
  nightSky: NightSkyHandle
  initialUtc: number
  quality: TerrainQuality
  phone: boolean
  startAzimuthDeg: number
  startPitch: number
  projection: StripProjection
  eye: THREE.Vector3
}): PanoStripSession {
  let build: PanoStripBuild = createPanoStripBuild({
    quality: input.quality,
    phone: input.phone,
    startAzimuthDeg: input.startAzimuthDeg,
  })
  const pass: PanoStripPass = createPanoStripPass(
    input.renderer,
    build.sharp,
    input.phone ? 512 : 1280,
    input.renderOverlay,
    input.renderVolume,
    input.nightSky,
    input.paths,
    input.prepareScene,
  )
  pass.clear()
  const eye = input.eye.clone()
  let view = fitPanoStripView(1, 1, input.startAzimuthDeg, input.projection)
  let review: PanoStripView | null = null
  let fitted = false
  const budget = panoStripSlicesPerFrame(input.phone)

  const ensureFit = (viewportW: number, viewportH: number) => {
    if (fitted || viewportW < 2 || viewportH < 2) return
    view = fitPanoStripView(viewportW, viewportH, view.centerAzDeg, view.projection)
    const limit = isOblique(view.projection) ? 90 : topAltitude(view.projection)
    const pitch = Math.max(-limit, Math.min(limit, input.startPitch))
    view.centerTan = planeHeight(projections.indexOf(view.projection), pitch * Math.PI / 180)
    fitted = true
  }

  const ppdFor = (slice: (typeof build.draft.slices)[number]): number =>
    build.draft.slices.includes(slice) ? build.draft.ppd : build.sharp.ppd

  let displayedUtc = input.initialUtc
  let captureUtc = input.initialUtc
  let staging = false
  let detailTimer = 0
  let detailPending = false
  const queueDetail = () => {
    window.clearTimeout(detailTimer)
    detailPending = false
    if (view.projection !== 'rectilinear' && view.projection !== 'panini') return
    if (view.pxPerDeg * input.renderer.getPixelRatio() <= build.sharp.ppd) return
    detailTimer = window.setTimeout(() => { detailPending = true; requestRender() }, 140)
  }

  return {
    get review() { return review },
    set review(next) { review = next },
    get displayedUtc() { return displayedUtc },
    captureTime(requested) {
      if (!staging && requested !== displayedUtc) {
        captureUtc = requested
        staging = true
        build = createPanoStripBuild({quality: input.quality, phone: input.phone, startAzimuthDeg: view.centerAzDeg})
        pass.beginDraft()
        pass.clear()
      }
      return captureUtc
    },
    setProjection(projection, az, alt, width, height) {
      if (view.projection === projection) return
      window.clearTimeout(detailTimer)
      detailPending = false
      if (isOblique(view.projection) && isOblique(projection)) {
        view = { ...view, projection,
          pxPerDeg: Math.max(view.pxPerDeg, panoStripMinPxPerDeg(width, height, projection)) }
        return
      }
      view = fitPanoStripView(width, height, az, projection)
      const limit = isOblique(projection) ? 90 : topAltitude(projection)
      const pitch = Math.max(-limit, Math.min(limit, alt))
      view.centerTan = planeHeight(projections.indexOf(projection), pitch * Math.PI / 180)
    },
    get view() {
      return view
    },
    setLook: (azimuth, pitch, height) => {
      view = clampStripVertical({ ...view, centerAzDeg: azimuth,
        centerTan: planeHeight(projections.indexOf(view.projection), pitch * Math.PI / 180) }, height)
    },
    get building() {
      return build.phase !== 'done'
    },
    refreshTime: () => {
      // Keep advancing while the thumb is moving. Restarting at slice zero
      // on every input would starve the other directions during a drag.
      if (!staging && build.phase !== 'draft') {
        build = createPanoStripBuild({
          quality: input.quality, phone: input.phone, startAzimuthDeg: view.centerAzDeg,
        })
      }
    },
    refreshTerrain: nextEye => {
      eye.copy(nextEye)
      build = { ...build, phase: staging ? 'draft' : 'sharp', cursor: 0 }
    },
    frame: (scene, viewportW, viewportH, beforePresent) => {
      ensureFit(viewportW, viewportH)
      if (build.phase === 'done' && detailPending && !staging) {
        detailPending = false
        pass.refine(scene,eye,view)
      }
      if (build.phase !== 'done') {
        const taken = takePanoStripSlices(build, budget)
        build = taken.build
        for (const slice of taken.slices) {
          pass.renderSlice(scene, eye, slice, ppdFor(slice))
        }
      }
      if (staging && (build.phase !== 'draft' || build.cursor >= build.draft.slices.length)) {
        pass.publishDraft()
        displayedUtc = captureUtc
        staging = false
      }
      beforePresent(displayedUtc)
      pass.present(review ?? view, viewportW, viewportH)
      return build.phase !== 'done' || detailPending
    },
    present: (viewportW, viewportH) => {
      ensureFit(viewportW, viewportH)
      pass.present(review ?? view, viewportW, viewportH)
    },
    pan: (dxPx, dyPx, _viewportW, viewportH) => {
      view = panPanoStripView(view, dxPx, dyPx, viewportH)
      queueDetail()
    },
    zoomAt: (factor, xPx, yPx, viewportW, viewportH) => {
      view = zoomPanoStripView(view, factor, xPx, yPx, viewportW, viewportH)
      queueDetail()
    },
    zoomFrom: (start, factor, xPx, yPx, viewportW, viewportH) => {
      view = zoomPanoStripView(start, factor, xPx, yPx, viewportW, viewportH)
      queueDetail()
    },
    dispose: () => {
      window.clearTimeout(detailTimer)
      pass.dispose()
    },
  }
}
