import * as THREE from 'three'
import type { NightSkyHandle } from './nightSky'
import type { PanoStripView } from './panoStripView'

// Pixel coordinates centred on the viewport, with positive Y upwards.
// A segment's second longitude is unwrapped relative to its first.
const projection = /* glsl */ `
  uniform mat3 rotation;
  uniform vec2 viewport;
  uniform float pxPerRad, centerAz, centerTan, turn;
  const float TAU = 6.28318530718;
  float wrapped(float a) { return mod(a + TAU * 0.5, TAU) - TAU * 0.5; }
  vec2 cylinder(vec3 p) {
    vec3 d = rotation * p;
    return vec2(atan(d.x, -d.z), d.y / max(length(d.xz), 0.00001));
  }
  vec2 screen(vec2 a) {
    return pxPerRad * vec2(wrapped(a.x - centerAz) + turn * TAU, a.y - centerTan);
  }
`

export function createPanoStripStars(sky: NightSkyHandle) {
  const source = sky.vectors
  const uniforms = {
    rotation: { value: new THREE.Matrix3() }, viewport: { value: new THREE.Vector2() },
    pxPerRad: { value: 1 }, centerAz: { value: 0 }, centerTan: { value: 0 },
    turn: { value: 0 }, dpr: { value: 1 },
  }
  const rotation = new THREE.Matrix4()
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const starSource = source.points.material as THREE.ShaderMaterial
  const starMaterial = new THREE.ShaderMaterial({
    uniforms: { ...starSource.uniforms, ...uniforms },
    transparent: true, depthWrite: false, toneMapped: false,
    vertexShader: `${projection}
      attribute float aMag, aBrightness, aHalo;
      attribute vec3 aColor;
      uniform float dpr, uMagLimit, uOpacity, uGlow, uSkyComp;
      varying vec3 tint;
      varying float strength, halo;
      void main() {
        vec2 xy = screen(cylinder(position));
        gl_Position = vec4(2.0 * xy / viewport, 0.0, 1.0);
        float bright = clamp((5.5 - aMag) / 6.5, 0.0, 1.0);
        halo = bright * aHalo * uGlow;
        gl_PointSize = dpr * (2.4 + 4.0 * bright + 4.0 * halo);
        tint = mix(vec3(1.0), aColor, 0.65);
        strength = clamp(aBrightness * uOpacity * uSkyComp, 0.0, 1.0)
          * (1.0 - smoothstep(uMagLimit - 0.25, uMagLimit + 0.7, aMag));
      }`,
    fragmentShader: `
      varying vec3 tint;
      varying float strength, halo;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float core = 1.0 - smoothstep(0.22, 0.94 - 0.2 * halo, r);
        float glow = halo * 0.33 * (1.0 - smoothstep(0.05, 1.0, r));
        gl_FragColor = vec4(tint, strength * min(1.0, core + glow));
      }`,
  })
  const stars = new THREE.Points(source.points.geometry, starMaterial)
  stars.renderOrder = 2
  stars.frustumCulled = false
  scene.add(stars)

  // Each pair of catalogue directions becomes a screen-width ribbon. The
  // existing figure geometry already subdivides each great-circle arc.
  function lines(original: THREE.LineSegments, trail: boolean) {
    const positions = original.geometry.getAttribute('position') as THREE.BufferAttribute
    const pairs = new THREE.InstancedInterleavedBuffer(positions.array as Float32Array, 6, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0,-1,0, 1,-1,0, 0,1,0, 1,1,0,
    ], 3))
    geometry.setIndex([0,1,2, 2,1,3])
    geometry.setAttribute('startDir', new THREE.InterleavedBufferAttribute(pairs, 3, 0))
    geometry.setAttribute('endDir', new THREE.InterleavedBufferAttribute(pairs, 3, 3))
    geometry.instanceCount = positions.count / 2
    const trailMaterial = source.trails.material as THREE.ShaderMaterial
    if (trail) {
      const mags = original.geometry.getAttribute('aMag') as THREE.BufferAttribute
      const magPairs = new THREE.InstancedInterleavedBuffer(mags.array as Float32Array, 2, 1)
      geometry.setAttribute('mag', new THREE.InterleavedBufferAttribute(magPairs, 1, 0))
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, ...trailMaterial.uniforms, opacity: { value: 1 } },
      defines: trail ? { TRAIL: 1 } : {},
      transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      vertexShader: `${projection}
        attribute vec3 startDir, endDir;
        varying float edge, gain;
        #ifdef TRAIL
        attribute float mag;
        uniform float uTrailArcRad, uMagLimit;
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
          gain = 1.0 - smoothstep(uMagLimit - 0.25, uMagLimit + 0.7, mag);
          #endif
          vec2 first = cylinder(a), last = cylinder(b);
          vec2 delta = pxPerRad * vec2(wrapped(last.x-first.x), last.y-first.y);
          vec2 normal = vec2(-delta.y, delta.x) / max(length(delta), 0.001);
          edge = position.y;
          vec2 xy = screen(first) + position.x * delta + normal * edge;
          gl_Position = vec4(2.0 * xy / viewport, 0.0, 1.0);
        }`,
      fragmentShader: `
        uniform float opacity;
        varying float edge, gain;
        void main() {
          gl_FragColor = vec4(0.78, 0.84, 0.95,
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
  return {
    render(renderer: THREE.WebGLRenderer, view: PanoStripView, width: number, height: number) {
      stars.visible = source.points.visible
      figures.visible = source.figures.visible
      trails.visible = source.trails.visible
      if (!stars.visible && !figures.visible && !trails.visible) return
      figures.material.uniforms.opacity.value = (source.figures.material as THREE.LineBasicMaterial).opacity
      trails.material.uniforms.opacity.value = (source.trails.material as THREE.ShaderMaterial).uniforms.uOpacity.value
      uniforms.rotation.value.setFromMatrix4(rotation.makeRotationFromQuaternion(sky.celestialRotation))
      uniforms.viewport.value.set(width, height)
      uniforms.pxPerRad.value = view.pxPerDeg * 180 / Math.PI
      uniforms.centerAz.value = view.centerAzDeg * Math.PI / 180
      uniforms.centerTan.value = view.centerTan
      uniforms.dpr.value = renderer.getPixelRatio()
      for (const turn of [-1, 0, 1]) {
        uniforms.turn.value = turn
        starMaterial.uniformsNeedUpdate = true
        figures.material.uniformsNeedUpdate = true
        trails.material.uniformsNeedUpdate = true
        renderer.render(scene, camera)
      }
    },
    dispose() {
      starMaterial.dispose()
      for (const mesh of [figures, trails]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    },
  }
}
