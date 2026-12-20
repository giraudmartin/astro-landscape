import { bottomAltitude, projectionGLSL, projections, topAltitude } from './panoProjection'
import { PANO_STRIP_BOT_DEG, PANO_STRIP_SPAN_DEG, PANO_STRIP_TOP_DEG } from './panoStrip'
/**
 * Offscreen rectilinear slices, resampled into the strip master.
 *
 * Each slice is a full scene render (terrain and sky together). Splitting
 * those two painted holes on the ridgeline in the cubemap pass, so a time
 * change repaints the whole strip progressively and keeps the previous
 * picture up until the new slices land.
 *
 * The live camera and the stage projection are restored before return.
 * Rectilinear is the existing perspective pass-through (uStelMode 2).
 * This file does not change that shader.
 */
import * as THREE from 'three'
import { RENDER_DIAG_DEFAULTS } from './renderDiagnostic'
import {
  sliceSampleUv,
  type PanoStripJob,
  type PanoStripSlice,
} from './panoStrip'
import { createPanoStripStars } from './panoStripStars'
import type { NightSkyHandle } from './nightSky'
import type { PanoStripView } from './panoStripView'
import {
  getStageProjection,
  setStageProjection,
  type StageProjection,
} from './stelProjector'

const D2R = Math.PI / 180

export function withRectilinearProjection<T>(fn: () => T): T {
  const prev: StageProjection = getStageProjection()
  setStageProjection('rectilinear')
  try {
    return fn()
  } finally {
    setStageProjection(prev)
  }
}

export function aimSliceCamera(
  camera: THREE.PerspectiveCamera,
  eye: THREE.Vector3,
  slice: Pick<PanoStripSlice, 'azimuthDeg' | 'elevDeg' | 'halfHDeg' | 'halfVDeg'>,
): void {
  const yaw = slice.azimuthDeg * D2R
  const pitch = slice.elevDeg * D2R
  const cp = Math.cos(pitch)
  const lookX = Math.sin(yaw) * cp
  const lookY = Math.sin(pitch)
  const lookZ = -Math.cos(yaw) * cp
  camera.up.set(0, 1, 0)
  camera.position.copy(eye)
  camera.lookAt(eye.x + lookX, eye.y + lookY, eye.z + lookZ)
  camera.fov = slice.halfVDeg * 2
  const tanH = Math.tan(slice.halfHDeg * D2R)
  const tanV = Math.tan(slice.halfVDeg * D2R)
  camera.aspect = tanH / Math.max(tanV, 1e-4)
  camera.updateProjectionMatrix()
  camera.updateMatrixWorld()
}

/** Slice target size. Caps the long side so a phone does not allocate a screen-sized target. */
export function sliceTargetSize(
  slice: Pick<PanoStripSlice, 'halfHDeg' | 'halfVDeg'>,
  ppd: number,
  maxSide: number,
): { width: number; height: number } {
  const k = Math.max(1, ppd) * (180 / Math.PI)
  const width = Math.ceil(2 * Math.tan(slice.halfHDeg * D2R) * k)
  const height = Math.ceil(2 * Math.tan(slice.halfVDeg * D2R) * k)
  const cap = Math.max(32, maxSide)
  const scale = Math.min(1, cap / Math.max(width, height, 1))
  return {
    width: Math.max(16, Math.round(width * scale)),
    height: Math.max(16, Math.round(height * scale)),
  }
}

const COMPOSITE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const COMPOSITE_FRAG = /* glsl */ `
precision highp float;
uniform vec4 gridRegion;
uniform sampler2D uSlice;
uniform sampler2D uSkyCoverage;
uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTanHalfH;
uniform float uTanHalfV;
uniform float uLo;
uniform float uHi;
varying vec2 vUv;

void main() {
  float az = radians(gridRegion.x + vUv.x * gridRegion.z);
  float altDeg = gridRegion.y + vUv.y * gridRegion.w;
  if (altDeg < uLo || altDeg > uHi) discard;
  float alt = altDeg * 0.01745329252;
  float cp = cos(alt);
  vec3 dir = vec3(sin(az) * cp, sin(alt), -cos(az) * cp);
  float x = dot(dir, uRight);
  float y = dot(dir, uUp);
  float z = dot(dir, uForward);
  if (z <= 0.02) discard;
  float u = 0.5 + (x / z) / (2.0 * uTanHalfH);
  float v = 0.5 + (y / z) / (2.0 * uTanHalfV);
  if (u < 0.0 || u > 1.0 || v < 0.0 || v > 1.0) discard;
  vec2 uv = vec2(u, v);
  gl_FragColor = vec4(texture2D(uSlice, uv).rgb, texture2D(uSkyCoverage, uv).r);
}
`

/** Screen window. Master v = 0 is −90°, v = 1 is +90° (top of the target). */
const PRESENT_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uMaster, detailMap;
uniform vec4 detailRegion;
uniform float uCenterAz;
uniform float uSpan;
uniform float mode, center, aspect, topAlt, botAlt, masterBot, masterSpan, originShift, reviewOffsetX;
varying vec2 vUv;
${projectionGLSL}
void main() {
  vec2 plane = (vUv - 0.5) * vec2(uSpan, uSpan / aspect);
  plane.x -= reviewOffsetX * uSpan;
  plane.y += originShift * uSpan / aspect;
  float az = stripInverse(mode, plane.x, plane.y, center, true);
  float altDeg = stripInverse(mode, plane.x, plane.y, center, false) * 57.295779513;
  float latitude = mode >= 6.0 ? sphereHeight(mode - 6.0, plane.y) * 57.295779513 : altDeg;
  if (((mode < 3.0 || mode >= 6.0) && abs(plane.x) > 3.141592654) || latitude < botAlt || latitude > topAlt) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    gl_FragDepth = 0.0;
    return;
  }
  float v = (altDeg - masterBot) / masterSpan;
  float u = fract((az + uCenterAz) / 6.28318530718);
  vec4 sampleColor = texture2D(uMaster, vec2(u, v));
  if (detailRegion.z > 0.0) {
    vec2 delta = vec2(mod(degrees(az + uCenterAz) - detailRegion.x + 540.0, 360.0)-180.0,
                      altDeg - detailRegion.y);
    vec2 detailUv = 0.5 + delta / detailRegion.zw;
    vec2 border = min(detailUv, 1.0-detailUv);
    if (min(border.x,border.y) > 0.0) {
      sampleColor = mix(sampleColor, texture2D(detailMap,detailUv), smoothstep(0.0,0.04,min(border.x,border.y)));
    }
  }
  gl_FragColor = vec4(sampleColor.rgb, 1.0);
  gl_FragDepth = step(0.5, sampleColor.a);
}
`

export type PanoStripPass = {
  refine: (scene: THREE.Scene, eye: THREE.Vector3, view: PanoStripView) => void
  beginDraft: () => void
  publishDraft: () => void
  /** Longest side of a slice target. */
  maxSliceSide: number
  clear: () => void
  renderSlice: (
    scene: THREE.Scene,
    eye: THREE.Vector3,
    slice: PanoStripSlice,
    ppd?: number,
  ) => void
  /** Blit the master into the screen. Does not render the scene. */
  present: (view: PanoStripView, viewportW: number, viewportH: number) => void
  dispose: () => void
}

export function createPanoStripPass(
  renderer: THREE.WebGLRenderer,
  job: PanoStripJob,
  maxSliceSide: number,
  renderOverlay: (camera: THREE.PerspectiveCamera) => void,
  renderVolume: (camera: THREE.PerspectiveCamera, width: number, height: number) => boolean,
  nightSky: NightSkyHandle,
  paths: readonly THREE.LineSegments[],
  prepareScene?: (camera: THREE.PerspectiveCamera, width: number, height: number) => void,
): PanoStripPass {
  let strip = new THREE.WebGLRenderTarget(job.width, job.height, {
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  })
  // Store display RGB bytes, already shaded exactly as on the live canvas.
  strip.texture.wrapS = THREE.ClampToEdgeWrapping
  strip.texture.wrapT = THREE.ClampToEdgeWrapping

  // The scene mixes display-referred sky shaders and Three.js materials
  // with an output transform. Capture their normal canvas output together.
  const sliceTexture = new THREE.FramebufferTexture(1, 1)
  sliceTexture.minFilter = sliceTexture.magFilter = THREE.LinearFilter
  const coverageTexture = new THREE.FramebufferTexture(1, 1)
  coverageTexture.minFilter = coverageTexture.magFilter = THREE.LinearFilter
  const stars = createPanoStripStars(nightSky, paths)
  const bufferSize = new THREE.Vector2()
  const viewport = new THREE.Vector4()

  const sliceCam = new THREE.PerspectiveCamera(
    40, 1, RENDER_DIAG_DEFAULTS.cameraNearM, RENDER_DIAG_DEFAULTS.cameraFarM,
  )
  const uniforms = {
    gridRegion: { value: new THREE.Vector4(0, PANO_STRIP_BOT_DEG, 360, PANO_STRIP_SPAN_DEG) },
    uSlice: { value: sliceTexture },
    uSkyCoverage: { value: coverageTexture },
    uForward: { value: new THREE.Vector3() },
    uRight: { value: new THREE.Vector3() },
    uUp: { value: new THREE.Vector3() },
    uTanHalfH: { value: 1 },
    uTanHalfV: { value: 1 },
    uLo: { value: PANO_STRIP_BOT_DEG },
    uHi: { value: PANO_STRIP_TOP_DEG },
  }
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: COMPOSITE_VERT,
    fragmentShader: COMPOSITE_FRAG,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  const quadScene = new THREE.Scene()
  quadScene.add(quad)
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  // Only fragments at clear depth pass. This records the actual terrain
  // silhouette, including nearby rocks, without another scene render.
  const coverageScene = new THREE.Scene()
  const coverageMaterial = new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    depthWrite: false,
  })
  coverageScene.add(new THREE.Mesh(quad.geometry, coverageMaterial))
  const clear = new THREE.Color()

  let detail: THREE.WebGLRenderTarget | null = null
  let spare: THREE.WebGLRenderTarget | null = null
  const presentUniforms = {
    detailMap: { value: strip.texture }, detailRegion: { value: new THREE.Vector4() },
    uMaster: { value: strip.texture },
    uCenterAz: { value: 0 },
    uSpan: { value: Math.PI * 2 },
    mode: { value: 0 }, center: { value: 0 }, aspect: { value: 1 },
    topAlt: { value: 80 }, botAlt: { value: -80 },
    masterBot: { value: PANO_STRIP_BOT_DEG }, masterSpan: { value: PANO_STRIP_SPAN_DEG },
    originShift: { value: 0 }, reviewOffsetX: { value: 0 },
  }
  const presentMat = new THREE.ShaderMaterial({
    uniforms: presentUniforms,
    vertexShader: COMPOSITE_VERT,
    fragmentShader: PRESENT_FRAG,
    depthTest: true,
    depthWrite: true,
    depthFunc: THREE.AlwaysDepth,
    toneMapped: false,
  })
  const presentQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), presentMat)
  const presentScene = new THREE.Scene()
  presentScene.add(presentQuad)

  const renderSlice = (
    scene: THREE.Scene,
    eye: THREE.Vector3,
    slice: PanoStripSlice,
    ppd?: number,
    patchSpan?: number,
  ) => {
    const prevTarget = renderer.getRenderTarget()
    const prevAuto = renderer.autoClear
    renderer.getClearColor(clear)
    const prevAlpha = renderer.getClearAlpha()
    renderer.getViewport(viewport)
    const scissorTest = renderer.getScissorTest()
    try {
      withRectilinearProjection(() => {
        aimSliceCamera(sliceCam, eye, slice)
        const density = ppd ?? job.ppd
        // Sample the finished terrain at a finer source mip before reprojection.
        const size = sliceTargetSize(slice, density === job.ppd ? density * 1.5 : density, patchSpan ? Math.min(maxSliceSide,384) : maxSliceSide)
        renderer.getDrawingBufferSize(bufferSize)
        const scale = Math.min(1, bufferSize.x / size.width, bufferSize.y / size.height)
        const width = Math.max(1, Math.floor(size.width * scale))
        const height = Math.max(1, Math.floor(size.height * scale))
        if (sliceTexture.image.width !== width || sliceTexture.image.height !== height) {
          for (const texture of [sliceTexture, coverageTexture]) {
            texture.dispose()
            texture.image = { width, height }
            texture.needsUpdate = true
          }
        }
        renderer.autoClear = true
        renderer.setRenderTarget(null)
        const ratio = renderer.getPixelRatio()
        renderer.setViewport(0, 0, width / ratio, height / ratio)
        renderer.setScissorTest(false)
        const catalog = nightSky.vectors
        const layers = [catalog.points, catalog.figures, catalog.trails, ...paths]
        const visibility = layers.map(layer => layer.visible)
        try {
          for (const layer of layers) layer.visible = false
          prepareScene?.(sliceCam, width, height)
          renderer.render(scene, sliceCam)
          renderOverlay(sliceCam)
          renderer.copyFramebufferToTexture(sliceTexture)
          renderer.autoClear = false
          renderer.setClearColor(0, 0)
          renderer.clear(true, false, false)
          renderer.render(coverageScene, quadCam)
          renderer.copyFramebufferToTexture(coverageTexture)
          renderer.setClearColor(clear, prevAlpha)
          renderer.autoClear = true
          if (renderVolume(sliceCam, width, height)) renderer.copyFramebufferToTexture(sliceTexture)
        } finally {
          layers.forEach((layer, i) => { layer.visible = visibility[i]! })
        }

        const basis = sliceCam.matrixWorld
        uniforms.uForward.value.setFromMatrixColumn(basis, 2).multiplyScalar(-1)
        uniforms.uRight.value.setFromMatrixColumn(basis, 0)
        uniforms.uUp.value.setFromMatrixColumn(basis, 1)
        uniforms.uTanHalfH.value = Math.tan(slice.halfHDeg * D2R)
        uniforms.uTanHalfV.value = Math.tan(slice.halfVDeg * D2R)
        uniforms.uLo.value = slice.loDeg
        uniforms.uHi.value = slice.hiDeg

        renderer.autoClear = false
        if (patchSpan && detail) {
          uniforms.gridRegion.value.set(slice.azimuthDeg-patchSpan/2,slice.elevDeg-patchSpan/2,patchSpan,patchSpan)
          renderer.setRenderTarget(detail)
        } else {
          uniforms.gridRegion.value.set(0, PANO_STRIP_BOT_DEG, 360, PANO_STRIP_SPAN_DEG)
          presentUniforms.detailRegion.value.z = 0
          const columnScale = job.ppd / (ppd ?? job.ppd)
          strip.scissor.set(Math.round(slice.x0 * columnScale), 0,
            Math.round((slice.x1 - slice.x0) * columnScale), job.height)
          strip.scissorTest = true
          renderer.setRenderTarget(strip)
        }
        renderer.render(quadScene, quadCam)
      })
    } finally {
      renderer.autoClear = prevAuto
      renderer.setViewport(viewport)
      renderer.setScissorTest(scissorTest)
      renderer.setClearColor(clear, prevAlpha)
      renderer.setRenderTarget(prevTarget)
    }
  }

  return {
    refine(scene, eye, view) {
      const density = Math.min(job.ppd * 4, view.pxPerDeg * renderer.getPixelRatio())
      const pitch = view.centerTan / D2R
      if (density <= job.ppd || pitch < -85 || pitch > 75) return
      // One reusable 256 KiB azimuth/altitude tile, independent of atlas size.
      const span = Math.min(20, 256 / density)
      if (!detail) {
        detail = new THREE.WebGLRenderTarget(256,256,{ depthBuffer:false, stencilBuffer:false })
        presentUniforms.detailMap.value = detail.texture
      }
      const slice = { ...job.slices[0]!, azimuthDeg:view.centerAzDeg, elevDeg:pitch,
        halfHDeg:span*0.65, halfVDeg:span*0.65, loDeg:-90, hiDeg:90 }
      renderSlice(scene,eye,slice,density,span)
      presentUniforms.detailRegion.value.set(view.centerAzDeg,pitch,span,span)
    },
    beginDraft: () => {
      spare ??= strip.clone()
      const previous = strip
      strip = spare
      spare = previous
    },
    publishDraft: () => { presentUniforms.uMaster.value = strip.texture },
    maxSliceSide,
    clear: () => {
      const prev = renderer.getRenderTarget()
      strip.scissorTest = false
      renderer.getClearColor(clear)
      const alpha = renderer.getClearAlpha()
      renderer.setRenderTarget(strip)
      renderer.setClearColor(0x000000, 0)
      renderer.clear(true, false, false)
      renderer.setClearColor(clear, alpha)
      renderer.setRenderTarget(prev)
    },
    renderSlice,
    present: (view, viewportW, viewportH) => {
      if (viewportW < 2 || viewportH < 2) return
      presentUniforms.uCenterAz.value = view.centerAzDeg * D2R
      presentUniforms.uSpan.value = viewportW / view.pxPerDeg * D2R
      presentUniforms.originShift.value = view.originShift
      presentUniforms.reviewOffsetX.value = view.reviewOffsetX ?? 0
      presentUniforms.mode.value = projections.indexOf(view.projection)
      presentUniforms.center.value = view.centerTan
      presentUniforms.aspect.value = viewportW / viewportH
      presentUniforms.topAlt.value = topAltitude(view.projection)
      presentUniforms.botAlt.value = bottomAltitude(view.projection)
      const prevTarget = renderer.getRenderTarget()
      const prevAuto = renderer.autoClear
      renderer.getClearColor(clear)
      const prevAlpha = renderer.getClearAlpha()
      renderer.autoClear = true
      renderer.setRenderTarget(null)
      renderer.setClearColor(0x000000, 1)
      renderer.clear(true, true, false)
      renderer.render(presentScene, quadCam)
      renderer.autoClear = false
      stars.render(renderer, view, viewportW, viewportH)
      renderer.autoClear = prevAuto
      renderer.setClearColor(clear, prevAlpha)
      renderer.setRenderTarget(prevTarget)
    },
    dispose: () => {
      detail?.dispose()
      spare?.dispose()
      strip.dispose()
      sliceTexture.dispose()
      coverageTexture.dispose()
      coverageMaterial.dispose()
      stars.dispose()
      material.dispose()
      quad.geometry.dispose()
      presentMat.dispose()
      presentQuad.geometry.dispose()
    },
  }
}

/** CPU twin of the composite shader, for tests. */
export function sliceCoversMasterPixel(
  slice: PanoStripSlice,
  azimuthDeg: number,
  altitudeDeg: number,
): boolean {
  return sliceSampleUv(azimuthDeg, altitudeDeg, slice) != null
}
