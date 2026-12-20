import { distantOval, ovalBoundary, forecastURL, projectForecast, sampleForecast, size } from './ovation'
import * as T from 'three'
import skyShader from './aurores.frag?raw'
import curtains from './aurora.glsl?raw'

const canvas = document.querySelector('canvas')!
const renderer = new T.WebGLRenderer({ canvas })
const scene = new T.Scene()
const camera = new T.Camera()
const element = (id: string) => document.getElementById(id)!
const input = (id: string) => element(id) as HTMLInputElement
const rad = Math.PI / 180
const field = new T.DataTexture(new Uint8Array(size*size),size,size,T.RedFormat)
field.magFilter = field.minFilter = T.LinearFilter
field.needsUpdate = true
let forecast: ReturnType<typeof projectForecast> | undefined
let request: AbortController | undefined
const uniforms = {
  storm: {value:new T.Vector3()},
  field: { value: field }, forecast: { value: false }, mlt: { value: 0 }, tilt: { value: 1 },
  latitude: { value: 0 }, oval: { value: new T.Vector4() },
  distant: { value: 0 }, drift: { value: 0 }, pulse: { value: 0 }, time: { value: 0 }, phase: { value: 0 }, aspect: { value: 1 }, pan: { value: new T.Vector2(0, 20 * rad) },
  kp: { value: 6 }, light: { value: 1 }, clarity: { value: 1 }, water: { value: 1 },
}
scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
  uniforms, fragmentShader: curtains + skyShader,
  vertexShader: 'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,0.,1.);}',
})))
const draw = () => renderer.render(scene, camera)
function resize() {
  uniforms.aspect.value = innerWidth / innerHeight
  const scale = Math.min(devicePixelRatio, Math.sqrt(1700000 / (innerWidth * innerHeight)))
  renderer.setSize(innerWidth * scale, innerHeight * scale, false)
  draw()
}
function aimAt(yaw: number, elevation: number) {
  uniforms.pan.value.set(yaw, elevation)
  const heading = (Math.round(yaw / rad) % 360 + 360) % 360
  element('view').textContent = 'Cap ' + heading + '° · Hauteur ' + Math.round(elevation / rad) + '°'
  draw()
}
let tracking = false
function track(enabled: boolean) {
  tracking = enabled
  element('aim').setAttribute('aria-pressed', String(enabled))
}
element('aim').onclick = () => {
  track(!tracking)
  update()
}
function selectMode(live: boolean) {
  uniforms.forecast.value = live
  element('manual').setAttribute('aria-pressed',String(!live))
  element('noaa').setAttribute('aria-pressed',String(live))
  element('geometry').hidden = live
  element('ring').style.display = live ? 'none' : ''
  element('field').style.display = live ? '' : 'none'
  input('kp').disabled = live
  input('kp').parentElement!.hidden = live
  element('value').parentElement!.style.gridColumn = live ? '1 / -1' : ''
  update()
}
element('manual').onclick = () => {
  request?.abort()
  request = undefined
  element('status').textContent = 'OVATION charge la dernière prévision NOAA.'
  selectMode(false)
}
element('noaa').onclick = async () => {
  request?.abort()
  const controller = request = new AbortController()
  const timer = setTimeout(() => controller.abort(), 15000)
  element('status').textContent = 'Chargement de la grille NOAA…'
  try {
    const response = await fetch(forecastURL, { signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw Error()
    const data = await response.json()
    if (request !== controller) return
    forecast = projectForecast(data)
    field.image.data!.set(forecast.pixels)
    field.needsUpdate = true
    const map = document.createElement('canvas')
    map.width = map.height = size
    const ctx = map.getContext('2d')!
    const img = ctx.createImageData(size,size)
    for (let i=0;i<forecast.pixels.length;i++) {
      const offset=4*i
      img.data[offset]=102
      img.data[offset+1]=255
      img.data[offset+2]=190
      img.data[offset+3]=Math.sqrt(forecast.pixels[i])*40
    }
    ctx.putImageData(img,0,0)
    element('field').setAttribute('href',map.toDataURL())
    element('status').textContent = 'Prévision du ' + forecast.date.toLocaleString('fr',{timeZone:'UTC'}) +
      ' UTC. Cliquez sur OVATION pour actualiser. La grille pilote la répartition, les détails sont simulés.'
    selectMode(true)
  } catch {
    if (request !== controller) return
    element('status').textContent = 'Grille NOAA indisponible. Mode manuel actif.'
    selectMode(false)
  } finally {
    clearTimeout(timer)
  }
}
function update() {
  for (const id of ['kp', 'light', 'clarity', 'water'] as const)
    uniforms[id].value = input(id).valueAsNumber
  const k = uniforms.kp.value
  const lat = input('latitude').valueAsNumber
  uniforms.latitude.value = lat * rad
  // NOAA midnight approximation. Polar map units are degrees of colatitude.
  const low = 66 - 2 * k
  const width = (5 + k * .65) * input('width').valueAsNumber
  const shape = input('shape').valueAsNumber
  // Illustrative nightside expansion, preserving the midnight boundary.
  const shift = 2.5 + .25*k
  const radius = 90 - low - shift
  uniforms.oval.value.set(radius, width, shape, shift)
  const ellipse = (r: number) => {
    const x = r * (1 - shape)
    return `M0 ${shift-r} a${x} ${r} 0 1 1 0 ${2*r} a${x} ${r} 0 1 1 0 ${-2*r}`
  }
  element('ring').setAttribute('d', ellipse(radius) + ellipse(radius-width))
  const hour = input('mlt').valueAsNumber
  const angle = uniforms.mlt.value = hour*Math.PI/12
  const east = Math.sin(angle), midnight = Math.cos(angle)
  const live = uniforms.forecast.value ? forecast : undefined
  uniforms.tilt.value = Number(input('tilt').checked)
  const inclination = Math.atan(2*Math.tan(lat*rad))/rad
  element('dip').textContent = uniforms.tilt.value ? 'Inclinaison ' + inclination.toFixed(1) + '°' : 'Rideaux verticaux'
  element('clock').textContent = Math.floor(hour) + ' h ' + String(hour%1*60).padStart(2,'0') + ' MLT'
  element('mode').textContent = live ? 'OVATION · '+live.date.toISOString().slice(11,16)+' UTC' : 'Kp manuel'
  element('observer').setAttribute('cx', String((90-lat)*east))
  element('observer').setAttribute('cy', String((90-lat)*midnight))
  element('latText').textContent = lat.toLocaleString('fr') + '° N'
  element('widthText').textContent = width.toFixed(1) + '°'
  // Intersect the selected MLT meridian with both ellipse boundaries.
  const south = ovalBoundary(angle,radius,shape,shift)
  const north = ovalBoundary(angle,radius-width,shape,shift)
  uniforms.distant.value = live ? 0 : distantOval(lat,south,k)
  let delta = T.MathUtils.clamp(lat,south,north) - lat
  element('bounds').textContent = 'Ovale ' + south.toFixed(1) + '° – ' + north.toFixed(1) + '° N'
  if (live) {
    // Follow the strongest part of the selected meridian within sight.
    let best = 0
    delta = Infinity
    for (let r=0; r<=55; r+=.25) {
      const offset = 90-r-lat
      const strength = sampleForecast(live.pixels,r*east,r*midnight)
      const score = strength/(1+Math.abs(offset)*.12)
      if (Math.abs(offset)<18 && score>best) {
        best = score
        delta = offset
      }
    }
    element('bounds').textContent = 'Secteur MLT sélectionné'
  }
  // Apparent altitude of the nearest boundary above a spherical Earth.
  const elevation = (height: number) => Math.atan2(Math.cos(delta*rad) - 6371/(6371+height), Math.abs(Math.sin(delta*rad)))
  const peak = Number.isFinite(delta) ? elevation(330) : 0
  const direction = delta < 0 ? 'sud' : 'nord'
  element('position').textContent = delta === 0 ? 'Sous l’ovale' :
    peak <= 0 ? 'Sous l’horizon' : (peak < 15*rad ? 'Horizon ' : 'Ciel ') + direction
  if (!Number.isFinite(delta)) element('position').textContent = 'Aucun signal local'
  if (tracking && Number.isFinite(delta)) aimAt(delta < 0 ? Math.PI : 0,
    Math.max(12*rad, (elevation(110) + peak) / 2))
  element('value').textContent = 'Kp ' + k
  element('state').textContent = k < 3 ? 'Calme' : k < 5 ? 'Agité' : 'Tempête G' + (k - 4)
  if (live) {
    element('value').textContent = 'OVATION '
    element('state').textContent = live.date.toLocaleString('fr',{timeZone:'UTC',dateStyle:'short',timeStyle:'short'})+' UTC'
  }
  draw()
}
element('ticks').innerHTML = Array.from('0123456789', n => '<span>'+n+'</span>').join('')
document.addEventListener('input', update)
window.addEventListener('resize', resize)
resize()
aimAt(0, 20*rad)
element('zenith').onclick = () => { track(false); aimAt(0, Math.PI/2) }
update()
let paused = false
let last = performance.now()
function frame(now: number) {
  const dt = Math.min(.1, (now - last) / 1000) * input('speed').valueAsNumber
  uniforms.time.value += dt
  uniforms.phase.value += dt * (uniforms.forecast.value ? .16 : .08 + .15 * uniforms.kp.value / 9)
  draw()
  last = now
  frameId = requestAnimationFrame(frame)
}
let frameId = requestAnimationFrame(frame)
element('pause').onclick = () => {
  paused = !paused
  if (paused) cancelAnimationFrame(frameId)
  else {
    last = performance.now()
    frameId = requestAnimationFrame(frame)
  }
  element('pause').textContent = paused ? '▶' : '❚❚'
  element('pause').ariaLabel = paused ? 'Reprendre' : 'Pause'
}
element('settings').onclick = () => {
  const panel = element('panel')
  panel.hidden = !panel.hidden
  element('settings').ariaExpanded = String(!panel.hidden)
}
element('close').onclick = () => element('settings').click()
element('hide').onclick = () => { document.body.classList.toggle('clean') }
element('reset').onclick = () => {
  document.querySelectorAll('input').forEach(el => { el.value = el.defaultValue })
  input('tilt').checked = true
  track(false)
  element('manual').click()
  aimAt(0,20*rad)
  uniforms.phase.value = uniforms.time.value = 0
  update()
}
element('save').onclick = () => {
  draw()
  const a = document.createElement('a')
  a.href = canvas.toDataURL()
  a.download = uniforms.forecast.value ? 'ovation.png' : 'aurore-kp' + uniforms.kp.value + '.png'
  a.click()
}
canvas.onpointerdown = e => canvas.setPointerCapture(e.pointerId)
canvas.onpointermove = e => {
  if (!canvas.hasPointerCapture(e.pointerId)) return
  track(false)
  const p = uniforms.pan.value
  aimAt(p.x - 1.8*e.movementX / innerHeight, T.MathUtils.clamp(p.y + 1.8*e.movementY / innerHeight, 0, Math.PI/2))
}
