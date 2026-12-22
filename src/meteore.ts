import * as T from 'three'
import sky from './aurores.frag?raw'
import atmosphere from './aurora.glsl?raw'
import meteor from './meteor.glsl?raw'
import { direction, drawTrack, makeTracks, marker, type ProjectMeteor } from './meteorTracks'

const renderer = new T.WebGLRenderer({ canvas: document.querySelector('canvas')! })
const scene = new T.Scene()
const camera = new T.Camera()
const galaxy = new T.TextureLoader().load('/sky/milkyway_globe.webp')
galaxy.flipY = false
galaxy.wrapS = T.RepeatWrapping
const uniforms = {
  galaxy: { value: galaxy },
  pan: { value: new T.Vector2(0, .34) },
  time: { value: 0 }, aspect: { value: 1 }, clarity: { value: 1 },
  light: { value: 1.4 }, water: { value: .65 },
  span: { value: 0 }, pixel: { value: 0 }, age: { value: -.35 },
}
scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
  uniforms, defines: { METEOR: 1 },
  fragmentShader: atmosphere + meteor + sky,
  vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}',
})))

const photo = document.querySelector<HTMLButtonElement>('#photo')!
const overlay = document.querySelector<HTMLCanvasElement>('#tracks')!
const ctx = overlay.getContext('2d')!
function composite() {
  const scale = renderer.getPixelRatio()
  overlay.width = innerWidth*scale
  overlay.height = innerHeight*scale
  if (photo.ariaPressed !== 'true') return
  ctx.scale(scale,scale)
  ctx.globalCompositeOperation = 'lighter'
  const radiant = direction(48, -Math.min(28, innerWidth/innerHeight*25))
  const project:ProjectMeteor = dir => {
    if (dir.y<.14) return null
    const eye = dir.clone().applyAxisAngle(new T.Vector3(1,0,0),-.34)
    const k = 2*innerHeight/(1.52*(1-eye.z))
    return { x:innerWidth/2+eye.x*k, y:innerHeight/2-eye.y*k }
  }
  for (const track of makeTracks(223,427)) drawTrack(ctx,project,radiant,track,59)
  marker(ctx,project(radiant),'Perséides')
}
function resize() {
  const aspect = innerWidth / innerHeight
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(innerWidth, innerHeight, false)
  uniforms.aspect.value = aspect
  uniforms.span.value = Math.min(.61, aspect * .55)
  uniforms.pixel.value = 1.52 / renderer.domElement.height
  composite()
}
resize()
window.addEventListener('resize', resize)
const slow = document.querySelector<HTMLButtonElement>('#slow')!
slow.onclick = () => {
  if (photo.ariaPressed === 'true') photo.click()
  slow.ariaPressed = String(slow.ariaPressed !== 'true')
}
photo.onclick = () => {
  photo.ariaPressed = String(photo.ariaPressed !== 'true')
  slow.ariaPressed = 'false'
  uniforms.age.value = 0
  composite()
}
document.querySelector<HTMLButtonElement>('#restart')!.onclick = () => {
  photo.ariaPressed = 'false'
  composite()
  uniforms.age.value = 0
}

if (new URLSearchParams(location.search).has('photo')) photo.click()

let last = performance.now()
renderer.setAnimationLoop(now => {
  const dt = Math.min(.1, (now - last) / 1000)
  last = now
  uniforms.time.value += dt
  const age = uniforms.age
  age.value += dt * (slow.ariaPressed === 'true' && age.value < 1.4 ? .36 : 1.44)
  if (photo.ariaPressed === 'true') age.value = -1
  if (age.value >= 3) age.value = 0
  renderer.render(scene, camera)
})
