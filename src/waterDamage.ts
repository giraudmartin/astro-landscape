import * as THREE from 'three'

// Water only shades opaque terrain fragments. Prove that the upper part of
// the frame contains no geometry before retaining its colour between waves.
// The probe tests the actual projected depth, including bends and occluders.
export function createWaterDamage(renderer: THREE.WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const scene = new THREE.Scene()
  const camera = new THREE.Camera()
  const geometry = new THREE.PlaneGeometry(2, 2)
  const material = new THREE.ShaderMaterial({
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 1., 1.); }',
    fragmentShader: 'void main(){ gl_FragColor = vec4(0.); }',
    colorWrite: false, depthWrite: false, depthFunc: THREE.GreaterDepth,
  })
  const quad = new THREE.Mesh(geometry, material)
  quad.frustumCulled = false
  scene.add(quad)
  const rect = new THREE.Vector4()
  const view = new THREE.Matrix4()
  const projection = new THREE.Matrix4()
  let query: WebGLQuery | null = null
  let width = 0, height = 0, rows = 0
  let safe = false
  let checked = false
  let fullAt = -Infinity
  const reset = () => {
    if (query) gl.deleteQuery(query)
    query = null
    checked = safe = false
    fullAt = -Infinity
  }
  return {
    reset,
    // Poll on a later frame. Never wait for GPU completion or read pixels.
    region(cam: THREE.Camera, now: number, period: number) {
      cam.updateMatrixWorld()
      if (width !== gl.drawingBufferWidth || height !== gl.drawingBufferHeight ||
          !view.equals(cam.matrixWorld) || !projection.equals(cam.projectionMatrix)) {
        reset()
        width = gl.drawingBufferWidth
        height = gl.drawingBufferHeight
        view.copy(cam.matrixWorld)
        projection.copy(cam.projectionMatrix)
        rows = Math.ceil(height * 0.4)
      }
      if (query && gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        // Chromium can expose the GLuint result as 0/1 instead of a boolean.
        // Unknown values (including a lost context) must never enable reuse.
        const result = gl.getQueryParameter(query, gl.QUERY_RESULT)
        safe = result === false || result === 0
        gl.deleteQuery(query)
        query = null
      }
      if (!safe || now - fullAt >= period) {
        fullAt = now
        return null
      }
      return rect.set(0, 0, width, rows)
    },
    // Run before unbinding or discarding scene depth. Leave a guard band
    // around the cut for the neighbouring depth taps in the halo pass.
    probe() {
      if (checked) return
      checked = true
      query = gl.createQuery()
      if (!query) return
      const clear = renderer.autoClear
      renderer.autoClear = false
      const bottom = Math.max(0, rows - 16)
      renderer.state.scissor(rect.set(0, bottom, width, height - bottom))
      renderer.state.setScissorTest(true)
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, query)
      try {
        renderer.render(scene, camera)
      } finally {
        gl.endQuery(gl.ANY_SAMPLES_PASSED)
        renderer.state.setScissorTest(false)
        renderer.autoClear = clear
      }
    },
    dispose() {
      reset()
      geometry.dispose()
      material.dispose()
    },
  }
}
