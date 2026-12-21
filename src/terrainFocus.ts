import { Mesh, PlaneGeometry, ShaderMaterial, Vector3, type Material } from 'three'
import { focusPlan } from './photoPlanning'

export type FocusState = {
  mode: 'hyper' | 'infinity' | 'manual' | 'stack'
  manual: number
  nearest: number
  step: number | 'all' | 'stars'
  missed: boolean
}

export const initialFocus: FocusState = {
  mode: 'hyper', manual: 5, nearest: 0, step: 'all', missed: false,
}

// Sample the full captured frame, including its edges, independent of review zoom.
// Zero means the frame contains no measurable ground.
export function nearestTerrainDepth(depthAt: (u: number, v: number) => number) {
  let nearest = Infinity
  for (let j = 0; j <= 6; j++) for (let i = 0; i <= 8; i++) {
    const depth = depthAt(i / 8, j / 6)
    if (depth > 0 && depth < nearest) nearest = depth
  }
  return Number.isFinite(nearest) ? nearest : 0
}

export function focusTargets(settings: FocusState, plan: ReturnType<typeof focusPlan>) {
  if (settings.mode === 'infinity') return [Infinity]
  if (settings.mode === 'hyper') return [plan.hyper]
  if (settings.mode === 'manual') return [settings.manual]
  if (!plan.complete) return []
  if (settings.step === 'stars') return [Infinity]
  const step = settings.step === 'all' ? undefined : plan.distances[settings.step]
  return step === undefined ? [...plan.distances, Infinity] : [step]
}

// For axial depth z in metres the defocus circle / tolerated circle is
// abs(A - B / z). This also gives a finite expression at infinity.
export function blurCoefficients(focal: number, hyper: number, target: number) {
  const f = focal / 1000
  if (target === Infinity) return [0, hyper - f] as const
  const a = (hyper - f) / (target - f)
  return [a, a * target] as const
}

export type FocusPass = {
  focal: number; hyper: number; targets: number[]; yaw: number; pitch: number
}

// At infinity B/z vanishes. The best plane determines the combined stack.
export function skyFocus({ focal, hyper, targets }: Pick<FocusPass, 'focal' | 'hyper' | 'targets'>) {
  const ratio = Math.min(...targets.map(target => blurCoefficients(focal, hyper, target)[0]))
  const level = ratio < 1 ? 'sharp' : ratio <= 1.25 ? 'borderline' : 'soft'
  return { ratio, level } as const
}

const focusColors = {
  sharp: [0.12, 0.87, 0.55],
  borderline: [1, 0.63, 0.12],
  soft: [0.99, 0.23, 0.26],
}

export function createSkyFocusOverlay() {
  // Draw at the cleared depth. The actual terrain depth buffer masks the
  // skyline, including rotated frames and the offscreen rectilinear camera.
  const tint = new Vector3()
  const material = new ShaderMaterial({
    transparent:true, depthWrite:false, toneMapped:false,
    uniforms:{ tint:{ value:tint } },
    vertexShader:'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
    fragmentShader:'uniform vec3 tint; void main() { gl_FragColor = vec4(tint, .26); }',
  })
  const mesh = new Mesh(new PlaneGeometry(2, 2), material)
  mesh.name = 'skyFocusOverlay'
  mesh.frustumCulled = false
  mesh.renderOrder = 1000
  mesh.visible = false
  return {
    mesh,
    show(pass:FocusPass) {
      tint.fromArray(focusColors[skyFocus(pass).level])
      mesh.visible = true
    },
    dispose() {
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}

function makeUniforms() {
  return {
    uFocusCount: { value: 0 },
    uFocusForward: { value: new Vector3() },
    uFocusLens: { value: new Float32Array(50) },
  }
}

// Terrain materials can survive a view remount in the terrain cache.
const attached = new WeakMap<Material, ReturnType<typeof makeUniforms>>()

export function updateTerrainFocus(material: Material, pass: FocusPass | null) {
  let uniforms = attached.get(material)
  if (!uniforms) {
    if (!pass) return
    const values = makeUniforms()
    uniforms = values
    attached.set(material, values)
    const previous = material.onBeforeCompile
    const key = material.customProgramCacheKey.bind(material)
    material.onBeforeCompile = function(shader, renderer) {
      previous.call(this, shader, renderer)
      Object.assign(shader.uniforms, values)
      shader.vertexShader = 'varying vec3 vFocusOffset;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFocusOffset = (modelMatrix * vec4(transformed, 1.)).xyz - cameraPosition;')
      shader.fragmentShader = `
        varying vec3 vFocusOffset;
        uniform int uFocusCount;
        uniform vec3 uFocusForward;
        uniform vec2 uFocusLens[25];
      ` + shader.fragmentShader.replace(/}\s*$/, `
        if (uFocusCount > 0) {
          float depthM = dot(vFocusOffset, uFocusForward);
          if (depthM > 0.0) {
            float blur = 1e8;
            for (int i = 0; i < 25; ++i) {
              if (i >= uFocusCount) break;
              blur = min(blur, abs(uFocusLens[i].x - uFocusLens[i].y / depthM));
            }
            vec3 tint = blur < 1.0 ? vec3(${focusColors.sharp.join(',')})
              : (blur <= 1.25 ? vec3(${focusColors.borderline.join(',')}) : vec3(${focusColors.soft.join(',')}));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, tint, .47);
          }
        }
      }`)
    }
    material.customProgramCacheKey = () => key() + ':terrain-focus-v1'
    material.needsUpdate = true
  }
  uniforms.uFocusCount.value = pass?.targets.length ?? 0
  if (!pass) return
  const yaw = pass.yaw * Math.PI / 180, pitch = pass.pitch * Math.PI / 180
  uniforms.uFocusForward.value.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
  pass.targets.forEach((distance, i) => {
    uniforms.uFocusLens.value.set(blurCoefficients(pass.focal, pass.hyper, distance), 2 * i)
  })
}
