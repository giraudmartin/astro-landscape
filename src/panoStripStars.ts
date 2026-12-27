import { SKY_LIFT_GLSL } from './skyRefraction'
import { projectionGLSL, projections } from './panoProjection'
import * as THREE from 'three'
import { STAR_FRAGMENT_GLSL, STAR_POINT_SIZE_GLSL, STAR_REVEAL_GLSL } from './celestialVectors'
import type { NightSkyHandle } from './nightSky'
import type { PanoStripView } from './panoStripView'

// Pixel coordinates centred on the viewport, with positive Y upwards.
// A segment's second longitude is unwrapped relative to its first.
const projection = /* glsl */ `
  uniform mat3 rotation;
  uniform vec2 viewport;
  ${projectionGLSL}
  ${SKY_LIFT_GLSL}
  uniform float mode, originShift, reviewOffsetX;
  uniform float pxPerRad, centerAz, centerTan, turn;
  const float TAU = 6.28318530718;
  float wrapped(float a) { return mod(a + TAU * 0.5, TAU) - TAU * 0.5; }
  vec2 cylinder(vec3 p) {
    vec3 d = rotation * p;
    float horizontal = length(d.xz);
    float alt = atan(d.y, horizontal);
    #ifndef LOCAL_PATH
      alt += skyLift(d.y, horizontal, length(d));
    #endif
    return vec2(wrapped(atan(d.x, -d.z) - centerAz), alt);
  }
  bool behind(vec2 a) {
    return mode == 3.0 && cos(a.y)*cos(a.x)*cos(centerTan) + sin(a.y)*sin(centerTan) <= 0.000001;
  }
  vec2 screen(vec2 a) {
    return pxPerRad * vec2(forward(mode,a.x,a.y,centerTan,true) + turn * TAU, forward(mode,a.x,a.y,centerTan,false)) - vec2(-reviewOffsetX * viewport.x, originShift * viewport.y);
  }
`

export function createPanoStripStars(sky: NightSkyHandle, paths: readonly THREE.LineSegments[]) {
  const source = sky.vectors
  const uniforms = {
    rotation: { value: new THREE.Matrix3() }, viewport: { value: new THREE.Vector2() },
    pxPerRad: { value: 1 }, centerAz: { value: 0 }, centerTan: { value: 0 },
    mode: { value: 0 }, originShift: { value: 0 }, reviewOffsetX: { value: 0 }, turn: { value: 0 }, dpr: { value: 1 },
  }
  const rotation = new THREE.Matrix4()
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const starSource = source.points.material as THREE.ShaderMaterial
  const starMaterial = starSource.clone()
  starMaterial.uniforms = { ...starSource.uniforms, ...uniforms }
  starMaterial.vertexShader = `${projection}
    ${STAR_REVEAL_GLSL}
    attribute float aMag, aBrightness, aHalo, aSize;
    attribute vec3 aColor;
    uniform float uMagLimit, uZoomBoost, uGlow, uPixelRatio, uMaxPointSize, uEyeCore;
    varying vec3 vColor;
    varying float vBrightness, vHalo, vDiameter, vSpread;
    void main() {
      vec2 point = cylinder(position);
      gl_Position = vec4(2.0 * screen(point) / viewport, 0.0, 1.0);
      if (behind(point)) gl_Position = vec4(2.0,2.0,2.0,1.0);
      vColor = aColor;
      vec3 direction = rotation * position;
      float transmission = horizonTransmission(normalize(direction).y, aMag);
      vBrightness = aBrightness * starReveal(direction, aMag, uMagLimit) * transmission;
      ${STAR_POINT_SIZE_GLSL}
      vHalo *= transmission * twilightGain(aMag);
    }`
  starMaterial.fragmentShader = `
    uniform float uOpacity, uSkyComp;
    varying vec3 vColor;
    varying float vBrightness, vHalo, vDiameter, vSpread;
    void main() {
      ${STAR_FRAGMENT_GLSL}
    }`
  const stars = new THREE.Points(source.points.geometry, starMaterial)
  stars.renderOrder = 2
  stars.frustumCulled = false
  scene.add(stars)

  // Each pair of catalogue directions becomes a screen-width ribbon. The
  // existing figure geometry already subdivides each great-circle arc.
  function lines(original: THREE.LineSegments, trail: boolean, local = false) {
    const positions = original.geometry.getAttribute('position') as THREE.BufferAttribute
    const pairs = new THREE.InstancedInterleavedBuffer(positions?.array as Float32Array ?? new Float32Array(0), 6, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0,-1,0, 1,-1,0, 0,1,0, 1,1,0,
    ], 3))
    geometry.setIndex([0,1,2, 2,1,3])
    geometry.setAttribute('startDir', new THREE.InterleavedBufferAttribute(pairs, 3, 0))
    geometry.setAttribute('endDir', new THREE.InterleavedBufferAttribute(pairs, 3, 3))
    geometry.instanceCount = (positions?.count ?? 0) / 2
    const trailMaterial = source.trails.material as THREE.ShaderMaterial
    if (trail) {
      const mags = original.geometry.getAttribute('aMag') as THREE.BufferAttribute
      const magPairs = new THREE.InstancedInterleavedBuffer(mags.array as Float32Array, 2, 1)
      geometry.setAttribute('mag', new THREE.InterleavedBufferAttribute(magPairs, 1, 0))
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...trailMaterial.uniforms,
        rotation: local ? { value: new THREE.Matrix3() } : uniforms.rotation,
        tint: { value: local ? (original.material as THREE.LineBasicMaterial).color.clone().convertLinearToSRGB()
          : new THREE.Color(0.78, 0.84, 0.95) }, opacity: { value: 1 } },
      defines: local ? { LOCAL_PATH: 1 } : trail ? { TRAIL: 1 } : {},
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: `${projection}
        attribute vec3 startDir, endDir;
        varying float edge, gain;
        #ifdef TRAIL
        attribute float mag;
        uniform float uTrailArcRad, uMagLimit;
        ${STAR_REVEAL_GLSL}
        vec3 spin(vec3 p, float a) {
          return vec3(p.x*cos(a)+p.z*sin(a), p.y, p.z*cos(a)-p.x*sin(a));
        }
        #endif
        void main() {
          vec3 a = startDir, b = endDir;
          gain = 1.0;
          #ifdef TRAIL
          a = spin(a, -0.5*uTrailArcRad);
          b = spin(b, 0.5*uTrailArcRad);
          vec3 direction = rotation * startDir;
          gain = starReveal(direction, mag, uMagLimit) * horizonTransmission(normalize(direction).y, mag);
          #endif
          vec2 first = cylinder(a), last = cylinder(b);
          vec2 delta = screen(last) - screen(first);
          if (mode < 3.0 || mode >= 6.0) delta.x = pxPerRad * wrapped(delta.x / pxPerRad);
          vec2 normal = vec2(-delta.y, delta.x) / max(length(delta), 0.001);
          edge = position.y;
          vec2 xy = screen(first) + position.x * delta + normal * edge;
          gl_Position = vec4(2.0 * xy / viewport, 0.0, 1.0);
          if (behind(first) || behind(last)) gl_Position = vec4(2.0,2.0,2.0,1.0);
        }`,
      fragmentShader: `
        uniform float opacity;
        uniform vec3 tint;
        varying float edge, gain;
        void main() {
          gl_FragColor = vec4(tint,
            opacity * gain * (1.0 - smoothstep(0.22, 1.0, abs(edge))));
        }`,
    })
    material.forceSinglePass = true
    const mesh = new THREE.Mesh(geometry, material)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  const figures = lines(source.figures, false)
  const trails = lines(source.trails, true)
  const overlays = paths.map(path => ({
    path, geometry: path.geometry, mesh: lines(path, false, path !== source.grid),
  }))
  return {
    render(renderer: THREE.WebGLRenderer, view: PanoStripView, width: number, height: number) {
      const clean = view.reviewOffsetX != null
      stars.visible = source.points.visible
      figures.visible = !clean && source.figures.visible
      trails.visible = !clean && source.trails.visible
      for (const overlay of overlays) {
        const { path } = overlay
        if (overlay.geometry !== path.geometry) {
          scene.remove(overlay.mesh)
          overlay.mesh.geometry.dispose()
          overlay.mesh.material.dispose()
          overlay.mesh = lines(path, false, path !== source.grid)
          overlay.geometry = path.geometry
        }
        overlay.mesh.visible = !clean && path.visible
        overlay.mesh.material.uniforms.opacity.value = (path.material as THREE.LineBasicMaterial).opacity
      }
      if (!stars.visible && !figures.visible && !trails.visible && !paths.some(path => path.visible)) return
      figures.material.uniforms.opacity.value = (source.figures.material as THREE.LineBasicMaterial).opacity
      trails.material.uniforms.opacity.value = (source.trails.material as THREE.ShaderMaterial).uniforms.uOpacity.value
      uniforms.rotation.value.setFromMatrix4(rotation.makeRotationFromQuaternion(sky.celestialRotation))
      uniforms.viewport.value.set(width, height)
      uniforms.pxPerRad.value = view.pxPerDeg * 180 / Math.PI
      uniforms.centerAz.value = view.centerAzDeg * Math.PI / 180
      uniforms.centerTan.value = view.centerTan
      uniforms.dpr.value = renderer.getPixelRatio()
      starMaterial.uniforms.uPixelRatio.value = uniforms.dpr.value
      uniforms.originShift.value = view.originShift
      uniforms.reviewOffsetX.value = view.reviewOffsetX ?? 0
      uniforms.mode.value = projections.indexOf(view.projection)
      for (const turn of uniforms.mode.value < 3 || uniforms.mode.value >= 6 ? [-1, 0, 1] : [0]) {
        uniforms.turn.value = turn
        starMaterial.uniformsNeedUpdate = true
        figures.material.uniformsNeedUpdate = true
        trails.material.uniformsNeedUpdate = true
        for (const { mesh } of overlays) mesh.material.uniformsNeedUpdate = true
        renderer.render(scene, camera)
      }
    },
    dispose() {
      starMaterial.dispose()
      for (const mesh of [figures, trails, ...overlays.map(o => o.mesh)]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    },
  }
}
