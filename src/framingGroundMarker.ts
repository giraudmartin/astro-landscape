import * as THREE from 'three'
import { attachStelProjector, stelProjectEye } from './stelProjector'
import type { PersonalFraming } from './personalFramings'
import { t } from './i18n'

type Point = { lat: number; lon: number }
type Ground = (east: number, north: number) => number
export type TripodSite = Point & { shots: PersonalFraming[] }
export type TripodSettings = { sites: TripodSite[]; activeId?: string }

// Group by actual camera position, independently of the library folder.
export function tripodSites(shots: PersonalFraming[]) {
  const sites = new Map<string, TripodSite>()
  for (const shot of shots) {
    const { lat, lon } = shot
    const key = lat.toFixed(7) + ',' + lon.toFixed(7)
    if (!sites.has(key)) sites.set(key, { lat, lon, shots: [] })
    sites.get(key)!.shots.push(shot)
  }
  return [...sites.values()]
}

type Pin = {
  site: TripodSite; selected: boolean; distance: number
  head: THREE.Vector3; feet: THREE.Vector3[]
  x: number; y: number; bottom: number; size: number
}

export function groupTripods(pins: Pin[]) {
  const groups: (Pin & { sites: TripodSite[] })[] = []
  pins.sort((a,b) => Number(b.selected) - Number(a.selected) || a.distance - b.distance)
  for (const pin of pins) {
    const near = groups.find(g => Math.abs(g.x - pin.x) < 98 &&
      Math.min(g.bottom, pin.bottom) + 10 > Math.max(g.y - g.size / 2 - 42, pin.y - pin.size / 2 - 42))
    if (near) near.sites.push(pin.site)
    else groups.push({ ...pin, sites: [pin.site] })
  }
  return groups
}

export function visibleTripods(settings: TripodSettings, origin: Point, camera: THREE.PerspectiveCamera,
  ground: Ground, w: number, h: number) {
  const { sites, activeId } = settings
  if (!w || !h) return []
  const eye = camera.position
  const inverse = camera.quaternion.clone().invert()
  const vfov = Number(camera.userData.stageVfovDeg) || camera.fov
  const project = (point: THREE.Vector3) => {
    const dir = point.clone().sub(eye).applyQuaternion(inverse)
    const p = stelProjectEye({ x: dir.x, y: dir.y, z: -dir.z }, vfov, camera.aspect)
    return p && { x: (1 + p.ndcX)*w/2, y: (1 - p.ndcY)*h/2 }
  }
  const pins: Pin[] = []
  const lonScale = 111320 * Math.cos(origin.lat * Math.PI / 180)
  for (const site of sites) {
    const selected = site.shots.some(s => s.id === activeId)
    const x = ((site.lon - origin.lon + 540) % 360 - 180) * lonScale
    const z = (origin.lat - site.lat) * 111320
    const distance = Math.hypot(x - eye.x, z - eye.z)
    if (distance < 1 || distance > 150) continue
    const y = ground(x, -z)
    if (!Number.isFinite(y)) continue
    const feet = [0,1,2].map(n => {
      const angle = n * 2 * Math.PI / 3 + .3
      const fx = x + .49 * Math.sin(angle), fz = z + .49 * Math.cos(angle)
      return new THREE.Vector3(fx, ground(fx, -fz), fz)
    })
    const head = new THREE.Vector3(x, Math.max(y + 1.35, ...feet.map(f => f.y + .32)), z)
    const pos = project(head)
    if (!pos || !(pos.x >= 0 && pos.x <= w && pos.y >= 0 && pos.y <= h)) continue
    // Hide the clickable badge too when the head is behind a ridge.
    const steps = Math.ceil(distance / .5)
    let blocked = false
    for (let i=1; i<steps; i++) {
      const p = i/steps
      if (ground(eye.x + (x-eye.x)*p, -eye.z - (z-eye.z)*p) > eye.y + (head.y-eye.y)*p) {
        blocked = true
        break
      }
    }
    if (blocked) continue
    const bottom = Math.max(pos.y, ...feet.map(f => project(f)?.y ?? pos.y))
    const size = THREE.MathUtils.clamp((bottom-pos.y)*.23, 16, 44)
    pins.push({ site, selected, distance, head, feet, ...pos, bottom, size })
  }
  return groupTripods(pins)
}

export function createFramingGroundMarker(layer: HTMLElement, onPick: (sites: TripodSite[]) => void) {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 8)
  const material = new THREE.MeshBasicMaterial({ toneMapped: false })
  attachStelProjector(material)
  const root = new THREE.Group()
  const makeLegs = (capacity: number) => {
    const legs = new THREE.InstancedMesh(geometry, material, capacity)
    legs.name = 'Framing tripods'
    legs.frustumCulled = false
    legs.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    legs.count = 0
    root.add(legs)
    return legs
  }
  let legs = makeLegs(32)
  const up = new THREE.Vector3(0,1,0)
  const rod = new THREE.Object3D()
  const buttons = new Map<TripodSite, HTMLButtonElement>()
  const mint = new THREE.Color(0x87edbc), white = new THREE.Color(0xe2e8f3)
  function update(settings: TripodSettings | null, origin: Point, camera: THREE.PerspectiveCamera, ground: Ground | null) {
    if ((!settings || !settings.sites.length || !ground) && !buttons.size) return
    const width = layer.clientWidth, height = layer.clientHeight
    const groups = settings && ground
      ? visibleTripods(settings, origin, camera, ground, width, height) : []
    if (groups.length*7 > legs.instanceMatrix.count) {
      legs.removeFromParent()
      legs.dispose()
      legs = makeLegs(groups.length*8)
    }
    legs.count = 0
    const used = new Set<TripodSite>()
    for (const g of groups) {
      const joint = g.head.clone()
      joint.y -= .21
      const radius = THREE.MathUtils.clamp(1.3*g.distance / height, .014, .085)
      for (const end of [...g.feet, g.head]) {
        const axis = end.clone().sub(joint)
        rod.position.lerpVectors(joint, end, .5)
        rod.scale.set(radius, axis.length(), radius)
        rod.quaternion.setFromUnitVectors(up, axis.normalize())
        rod.updateMatrix()
        legs.setMatrixAt(legs.count, rod.matrix)
        legs.setColorAt(legs.count++, g.selected ? mint : white)
        if (end !== g.head) {
          rod.position.copy(end)
          rod.quaternion.identity()
          rod.scale.set(radius*2, radius*3, radius*2)
          rod.updateMatrix()
          legs.setMatrixAt(legs.count, rod.matrix)
          legs.setColorAt(legs.count++, g.selected ? mint : white)
        }
      }
      used.add(g.site)
      let button = buttons.get(g.site)
      if (!button) {
        button = document.createElement('button')
        button.type = 'button'
        button.className = 'shot-tripod'
        button.innerHTML = '<span><b></b><small></small></span><i></i>'
        layer.append(button)
        buttons.set(g.site, button)
      }
      button.onclick = () => onPick(g.sites)
      const count = g.sites.reduce((n, site) => n + site.shots.length, 0)
      const distance = Math.round(g.distance*10)/10 + ' m'
      const badge = button.firstElementChild!
      if (badge.firstElementChild!.textContent !== String(count)) badge.firstElementChild!.textContent = String(count)
      if (badge.lastElementChild!.textContent !== distance) badge.lastElementChild!.textContent = distance
      const title = t(count === 1 ? 'framings.countOne' : 'framings.countOther', { n: count }) + ' · ' + distance
      if (button.title !== title) {
        button.title = title
        button.setAttribute('aria-label', title)
      }
      button.classList.toggle('is-selected', g.selected)
      // Keep the head attached to the same canvas pixel during rail transitions.
      button.style.left = (100 * g.x / width) + '%'
      button.style.top = (100 * g.y / height) + '%'
      button.style.setProperty('--size', g.size + 'px')
      button.style.setProperty('--legs', Math.max(0, g.bottom - g.y - 22) + 'px')
      button.style.setProperty('--shift', (THREE.MathUtils.clamp(g.x,52,width-92)-g.x)+'px')
      button.classList.toggle('below', g.y < 65)
    }
    if (legs.count) {
      legs.instanceMatrix.needsUpdate = true
      legs.instanceColor!.needsUpdate = true
    }
    for (const [site, button] of buttons) {
      if (!used.has(site)) { button.remove(); buttons.delete(site) }
    }
  }
  return { root, update, dispose() {
    layer.replaceChildren()
    root.removeFromParent()
    legs.dispose()
    geometry.dispose()
    material.dispose()
  } }
}
