import { refractSkyRay } from './skyRefraction'
import * as THREE from 'three'
import { attachStelProjector, perspectiveFovDeg, getStageProjection } from './stelProjector'

const rad = Math.PI / 180
// Integral arcminutes (time seconds for RA) avoid drift at the 24h seam.
const angles = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900]
const times = [5, 10, 15, 20, 30, 60, 120, 240, 300, 600, 1200, 1800, 3600]

function nearest(steps: number[], target: number) {
  return steps.reduce((a, b) => target * target > a * b ? b : a)
}

export function gridSteps(fov: number, height: number, latitude: number, equatorial: boolean) {
  const spacing = fov * 110 / Math.max(480, height)
  const longitude = spacing / Math.max(0.001, Math.cos(latitude * rad))
  return {
    lat: nearest(angles, spacing * 60) / 60,
    // Keep a readable fan of meridians when looking at either pole.
    lon: equatorial ? nearest(times, longitude * 240) / 240
      : nearest(angles, longitude * 60) / 60,
  }
}

export function gridText(value: number, longitude: boolean, equatorial: boolean) {
  const pad = (n: number) => String(n).padStart(2, '0')
  if (longitude && equatorial) {
    const s = ((Math.round(value * 240) % 86400) + 86400) % 86400
    return pad(Math.floor(s / 3600)) + 'h' +
      (s % 3600 ? pad(Math.floor(s / 60) % 60) + 'm' : '') +
      (s % 60 ? pad(s % 60) + 's' : '')
  }
  const m = Math.round(value * 60)
  const n = longitude ? ((m % 21600) + 21600) % 21600 : Math.abs(m)
  const sign = longitude || !m ? '' : m < 0 ? '−' : '+'
  return sign + Math.floor(n / 60) + '°' + (n % 60 ? pad(n % 60) + '′' : '')
}

type Point = { x: number; y: number }
type View = {
  camera: THREE.Camera
  width: number
  height: number
  fov: number
  host?: HTMLElement | null
  strip: boolean
  occupied: Point[]
  occluded?: (origin: THREE.Vector3, dir: THREE.Vector3, dist: number) => boolean
}

type Tick = Point & { value: number; dir: THREE.Vector3 }

// Trace the four inset screen edges in grid coordinates. Work scales with
// screen perimeter, independently of how finely the sphere is tessellated.
function ticksOnEdge(horizontal: boolean, fixed: number, view: View,
  cameraRotation: THREE.Quaternion, toGrid: THREE.Quaternion, equatorial: boolean,
  step: { lat: number; lon: number }, scale: number) {
  const { width, height } = view
  const pad = horizontal ? Math.min(110, width * 0.18) : Math.min(130, height * 0.24)
  const length = (horizontal ? width : height) - 2 * pad
  const count = Math.ceil(length / 24)
  const result: [Tick[], Tick[]] = [[], []]
  const ray = new THREE.Vector3()
  const local = new THREE.Vector3()
  const previous = new THREE.Vector3()
  const mode = getStageProjection()
  let prevLon = 0
  let prevLat = 0
  for (let i = 0; i <= count; i++) {
    const pos = pad + length * i / count
    const u = (2 * (horizontal ? pos : fixed) - width) * scale / height
    const v = (height - 2 * (horizontal ? fixed : pos)) * scale / height
    if (mode === 'stereographic') {
      ray.set(u, v, (u * u + v * v) / 4 - 1).normalize()
    } else if (mode === 'rectilinear') {
      ray.set(u, v, -1).normalize()
    } else {
      ray.set(Math.sin(u) * Math.cos(v), Math.sin(v), -Math.cos(u) * Math.cos(v))
    }
    ray.applyQuaternion(cameraRotation)
    local.copy(ray)
    if (equatorial) refractSkyRay(local, true)
    local.applyQuaternion(toGrid)
    const lat = Math.asin(THREE.MathUtils.clamp(local.y, -1, 1)) / rad
    const lon = (equatorial ? Math.atan2(-local.z, local.x) : Math.atan2(local.x, -local.z)) / rad
    if (i > 0) {
      for (const axis of [0, 1] as const) {
        const a = axis === 0 ? prevLon : prevLat
        const delta = axis === 0 ? (lon - a + 540) % 360 - 180 : lat - a
        const spacing = axis === 0 ? step.lon : step.lat
        // Suppress converging spokes instead of stacking labels at a pole.
        if (!delta || Math.abs(delta) > spacing * 0.65) continue
        const value = (delta > 0 ? Math.floor(a / spacing) + 1 : Math.ceil(a / spacing) - 1) * spacing
        const t = (value - a) / delta
        if (t <= 0 || t > 1 || (axis === 1 && (Math.abs(value) >= 90 || (!equatorial && value < 0)))) continue
        const dir = previous.clone().lerp(ray, t).normalize()
        if (dir.y < -0.01) continue
        const at = pos - (1 - t) * length / count
        const x = horizontal ? at : fixed
        const y = horizontal ? fixed : at
        const ticks = result[axis]
        if (ticks.some(p => Math.abs(x - p.x) < 88 && Math.abs(y - p.y) < 38)) continue
        if (ticks.some(p => Math.abs(p.value - value) < 1e-6)) continue
        ticks.push({ x, y, value, dir })
      }
    }
    previous.copy(ray)
    prevLat = lat
    prevLon = lon
  }
  return result
}

export function createSkyGrid(radius: number, equatorial: boolean) {
  const material = new THREE.LineBasicMaterial({
    color: equatorial ? 0x62beff : 0x20dfa8,
    transparent: true, opacity: 0.62, depthWrite: false, fog: false, toneMapped: false,
  })
  attachStelProjector(material, { refractSky: equatorial })
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), material)
  lines.name = equatorial ? 'celestialRaDecGrid' : 'horizonAzimuthGrid'
  lines.frustumCulled = false
  // Above the night veil and all Milky Way tiles [20, 21), below figures (23).
  lines.renderOrder = equatorial ? 22 : 21
  lines.visible = false
  const labels: HTMLSpanElement[] = []
  let key = ''
  const dir = new THREE.Vector3()
  const cameraRotation = new THREE.Quaternion()
  const toGrid = new THREE.Quaternion()

  function rebuild(lat: number, lon: number, span: number, height: number, fov: number) {
    const step = gridSteps(fov, height, lat, equatorial)
    const dy = step.lat
    const dx = step.lon
    // Cache a padded spherical cap in grid coordinates while panning.
    const bottom = Math.max(equatorial ? -90 : -5, (Math.floor((lat - span) / dy) - 1) * dy)
    const top = Math.min(90, (Math.ceil((lat + span) / dy) + 1) * dy)
    const half = Math.abs(lat) + span >= 90 ? 180 :
      Math.asin(Math.sin(span * rad) / Math.cos(lat * rad)) / rad
    const left = half === 180 ? 0 : (Math.floor((lon - half) / dx) - 1) * dx
    const right = Math.min(left + 360, half === 180 ? 360 : (Math.ceil((lon + half) / dx) + 1) * dx)
    const next = [dx, dy, bottom, top, left, right].join('/')
    if (key === next) return
    key = next
    const positions: number[] = []
    function curve(meridian: boolean, fixed: number, from: number, to: number) {
      const count = Math.ceil((to - from) / (meridian ? Math.min(2, dy / 4) : Math.min(2, dx / 4)))
      for (let j = 0; j <= count; j++) {
        const angle = from + (to - from) * j / count
        const a = (meridian ? fixed : angle) * rad
        const b = (meridian ? angle : fixed) * rad
        const r = Math.cos(b) * radius
        const x = r * (equatorial ? Math.cos(a) : Math.sin(a))
        const z = -r * (equatorial ? Math.sin(a) : Math.cos(a))
        const y = Math.sin(b) * radius
        positions.push(x, y, z)
        if (j > 0 && j < count) positions.push(x, y, z)
      }
    }
    if (top > bottom) {
      for (let i = Math.round(left / dx); i < Math.round(right / dx); i++)
        curve(true, i * dx, bottom, top)
      for (let i = Math.ceil(bottom / dy - 1e-6); i <= Math.round(top / dy); i++)
        if (Math.abs(i * dy) < 90 && (equatorial || i >= 0)) curve(false, i * dy, left, right)
    }
    lines.geometry.dispose()
    lines.geometry = new THREE.BufferGeometry()
    lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  }

  function update(view: View) {
    const { camera, width, height, fov, host, strip, occupied } = view
    let used = 0
    if (lines.visible) {
      lines.getWorldQuaternion(toGrid).invert()
      camera.getWorldQuaternion(cameraRotation)
      dir.set(0, 0, -1).applyQuaternion(cameraRotation)
      if (equatorial) refractSkyRay(dir, true)
      dir.applyQuaternion(toGrid)
      const lat = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)) / rad
      const lon = (equatorial ? Math.atan2(-dir.z, dir.x) : Math.atan2(dir.x, -dir.z)) / rad
      const aspect = width / height
      const scale = Math.tan(perspectiveFovDeg(fov) * rad / 2)
      if (strip) rebuild(0, 0, 180, 720, 90)
      else rebuild(lat, lon, Math.min(180, scale * Math.hypot(aspect, 1) / rad), height, fov)

      if (host && !strip && width > 140 && height > 140) {
        const insetY = Math.min(100, height * 0.18)
        const insetX = Math.min(90, width * 0.14)
        const step = gridSteps(fov, height, lat, equatorial)
        const edge = (horizontal: boolean, fixed: number) =>
          ticksOnEdge(horizontal, fixed, view, cameraRotation, toGrid, equatorial, step, scale)
        // In split view the compass and altitude occupy a second toolbar row.
        // Project on the lower edge so each value stays on its actual line.
        const adapted = host.closest?.<HTMLElement>('.immersive--chrome-adapted')
        const barHeight = parseFloat(adapted?.style.getPropertyValue('--toolbar-height') ?? '') || 44
        const topY = adapted ? Math.min(barHeight + 100, height * 0.35) : insetY
        const top = edge(true, topY)
        const bottom = edge(true, height - insetY)
        const left = edge(false, insetX)
        const right = edge(false, width - insetX)
        const choose = (a: Tick[], b: Tick[]) => b.length > a.length + (a.length ? 1 : 0) ? b : a
        // Use the opposite pair of edges when both grids are enabled.
        const second = occupied.length > 0
        const row = top.map((ticks, i) => second ? choose(bottom[i], ticks) : choose(ticks, bottom[i]))
        const column = left.map((ticks, i) => second ? choose(right[i], ticks) : choose(ticks, right[i]))
        // Prefer a complete pair of scales, even if a pole offers many more spokes.
        const score = (a: Tick[], b: Tick[]) =>
          (a.length && b.length ? 100 : 0) + a.length + b.length
        const swap = score(column[0], row[1]) > score(row[0], column[1]) + 1
        for (const axis of [0, 1] as const) {
          const ticks = (axis === 0) !== swap ? row[axis] : column[axis]
          for (const tick of ticks) {
            // The pitch scale's horizon readout starts 42px from the left.
            if (tick.x < 148 && Math.abs(tick.y - height / 2) < 20) continue
            if (occupied.some(p => Math.abs(tick.x - p.x) < 88 && Math.abs(tick.y - p.y) < 32)) continue
            if (tick.dir.y < 0.58 && view.occluded?.(camera.position, tick.dir, radius)) continue
            occupied.push(tick)
            const text = gridText(tick.value, axis === 0, equatorial)
            let el = labels[used++]
            if (!el) {
              el = document.createElement('span')
              el.className = 'sky-grid-value'
              el.style.color = equatorial ? '#9cdaff' : '#6ff2cb'
              host.appendChild(el)
              labels.push(el)
            }
            if (el.hidden) el.hidden = false
            if (el.textContent !== text) el.textContent = text
            el.style.transform = `translate(${tick.x}px,${tick.y}px) translate(-50%,-50%)`
          }
        }
      }
    }
    for (let i = used; i < labels.length; i++) if (!labels[i].hidden) labels[i].hidden = true
  }

  return {
    lines, update,
    dispose() {
      labels.forEach(el => el.remove())
      lines.geometry.dispose()
      material.dispose()
    },
  }
}
