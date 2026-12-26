import type { PerspectiveCamera } from 'three'
import { t } from './i18n'
import {
  getLandscapeTarget, landscapeEyeRay, landscapeDirection, openLandscapeMenu,
  pickLandscape, reticleSvg, sightLabel, type GroundPoint,
} from './landscapeTarget'
import { projectSky, skyAt } from './panoProjection'
import { stripClip, type PanoStripView } from './panoStripView'
import { stelProjectEye } from './stelProjector'
import { sunDirectionFromAltAz } from './skyDome'
import type { HorizontalPosition } from './celestialObjects/types'
import { createAlignmentGuide, type AlignmentGuideState } from './alignmentGuide'

type Surface = (east: number, north: number) => number

export function createLandscapeOverlay(
  host: HTMLElement,
  camera: PerspectiveCamera,
  radius: number,
  siteAt: (east: number, z: number) => GroundPoint,
  terrain: () => { ground: Surface | null; elevation: Surface | null; origin: GroundPoint
    detail?: { east: number; north: number } },
  getStrip: () => PanoStripView | null,
  skyObserver: () => GroundPoint & { elevationM: number; utcMs: number },
  onTripodPlaceRequest: (lat: number, lon: number, distanceFromRegionM: number) => void,
) {
  const layer = document.createElement('div')
  layer.className = 'celestial-sky-marker-layer'
  const pin = document.createElement('button')
  pin.type = 'button'
  pin.className = 'landscape-pin landscape-pin--scene'
  pin.innerHTML = reticleSvg
  pin.hidden = true
  layer.append(pin)
  host.append(layer)
  const fov = () => Number(camera.userData.stageVfovDeg) || camera.fov
  const rayAt = (x: number, y: number) => {
    const { width, height, left, top } = host.getBoundingClientRect()
    const strip = getStrip()
    let dir
    if (strip) {
      const { az, alt } = skyAt(strip, width, height, x - left, y - top)
      if (!projectSky(strip, width, height, az, alt).visible) return null
      dir = sunDirectionFromAltAz(alt, az)
    } else {
      dir = landscapeEyeRay((x - left) * 2 / width - 1, 1 - (y - top) * 2 / height, fov(), width / height)
      if (!dir) return null
      dir.applyQuaternion(camera.quaternion)
    }
    return dir
  }
  const guide = createAlignmentGuide(layer, (x, y) => {
    const dir = rayAt(x, y)
    if (!dir) return null
    return {
      az: Math.atan2(dir.x, -dir.z) * 180 / Math.PI,
      alt: Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) * 180 / Math.PI,
    }
  })
  const pick = (x: number, y: number) => {
    const dir = rayAt(x, y)
    if (!dir) return
    const { ground, origin, detail } = terrain()
    const hit = ground && pickLandscape(camera.position, dir, ground, radius, detail)
    const point = hit ? siteAt(hit.x, hit.z) : null
    if (point || dir.y < 0) {
      openLandscapeMenu({
        x, y, point, scenePick: { origin, eye: camera.position.clone(), dir },
        // Hit coordinates are relative to the loaded region, even after walking.
        moveTripod: point && hit
          ? () => onTripodPlaceRequest(point.lat, point.lon, Math.hypot(hit.x, hit.z))
          : undefined,
      })
      return
    }
    const offset = rayAt(x + 16, y) ?? rayAt(x - 16, y)
    const sky = {
      ...skyObserver(),
      az: (Math.atan2(dir.x, -dir.z) * 180 / Math.PI + 360) % 360,
      alt: Math.atan2(dir.y, Math.hypot(dir.x, dir.z)) * 180 / Math.PI,
      toleranceDeg: offset ? Math.min(2, dir.angleTo(offset) * 180 / Math.PI) : 0.5,
    }
    openLandscapeMenu({ x, y, point: null, sky })
  }
  let hold: { x: number; y: number; timer: number } | null = null
  const cancelHold = () => {
    if (hold) window.clearTimeout(hold.timer)
    hold = null
  }
  const startHold = (event: PointerEvent) => {
    cancelHold()
    if (event.pointerType !== 'touch' || !event.isPrimary) return
    const { clientX: x, clientY: y } = event
    hold = { x, y, timer: window.setTimeout(() => {
      hold = null
      pick(x, y)
    }, 480) }
  }
  const moveHold = (event: PointerEvent) => {
    if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 8) cancelHold()
  }
  const context = (event: MouseEvent) => {
    event.preventDefault()
    cancelHold()
    pick(event.clientX, event.clientY)
  }
  host.addEventListener('pointerdown', startHold)
  host.addEventListener('pointermove', moveHold)
  host.addEventListener('pointerup', cancelHold)
  host.addEventListener('pointercancel', cancelHold)
  host.addEventListener('contextmenu', context)
  pin.onpointerdown = e => e.stopPropagation()
  pin.onclick = pin.oncontextmenu = (e: MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    const rect = pin.getBoundingClientRect()
    openLandscapeMenu({ x: rect.left, y: rect.bottom, point: getLandscapeTarget(), existing: true, info: pin.title })
  }

  function direction() {
    const point = getLandscapeTarget()
    if (!point) return
    const { ground, origin, elevation } = terrain()
    if (!ground || !elevation) return
    const d = landscapeDirection(origin, point, camera.position, ground, radius)
    if (d) return { ...d, elevation: elevation(d.east, d.north) }
  }
  function update(strip: PanoStripView | null, box: AlignmentGuideState | null, sky: HorizontalPosition | null = null) {
    const d = direction()
    if (!d) { pin.hidden = true; guide.hide(); return }
    const w = host.clientWidth
    const h = host.clientHeight
    layer.style.clipPath = strip ? stripClip(strip, w, h) : ''
    if (box) {
      const inverse = camera.quaternion.clone().invert()
      guide.draw(d.az, d.alt, box, (az, alt) => {
        if (strip) {
          const point = projectSky(strip, w, h, az, alt)
          return point.visible ? point : null
        }
        const eye = sunDirectionFromAltAz(alt, az).applyQuaternion(inverse)
        const p = stelProjectEye({ x: eye.x, y: eye.y, z: -eye.z }, fov(), w / h)
        return p && { x: (1 + p.ndcX) * w / 2, y: (1 - p.ndcY) * h / 2 }
      }, w, h, sky)
    } else guide.hide()
    let x, y
    if (strip) {
      const p = projectSky(strip, w, h, d.az, d.alt)
      if (!p.visible) { pin.hidden = true; return }
      x = p.x
      y = p.y
    } else {
      const eye = d.dir.applyQuaternion(camera.quaternion.clone().invert())
      const p = stelProjectEye({ x: eye.x, y: eye.y, z: -eye.z }, fov(), w / h)
      if (!p) { pin.hidden = true; return }
      x = (1 + p.ndcX) * w / 2
      y = (1 - p.ndcY) * h / 2
    }
    pin.hidden = !(x >= 0 && x <= w && y >= 0 && y <= h)
    if (pin.hidden) return
    pin.style.transform = `translate(-50%, -50%) translate(${x}px,${y}px)`
    pin.title = sightLabel(d.meters, d.az) + ' · ' + (d.alt > 0 ? '+' : '') + d.alt.toFixed(2) + '° · ' + Math.round(d.elevation) + ' m'
    pin.setAttribute('aria-label', t('landscape.title') + ' · ' + pin.title)
    pin.classList.toggle('is-locked', !!getLandscapeTarget()?.locked)
  }
  return {
    direction, update, rayAt,
    screenAt(point:PerspectiveCamera['position']){
      const {width:w,height:h,left,top}=host.getBoundingClientRect()
      const dir=point.clone().sub(camera.position).normalize()
      const strip=getStrip()
      if(strip){
        const p=projectSky(strip,w,h,Math.atan2(dir.x,-dir.z)*180/Math.PI,Math.asin(dir.y)*180/Math.PI)
        return {x:left+p.x,y:top+p.y}
      }
      const eye=dir.applyQuaternion(camera.quaternion.clone().invert())
      const p=stelProjectEye({x:eye.x,y:eye.y,z:-eye.z},fov(),w/h)
      return p&&{x:left+(1+p.ndcX)*w/2,y:top+(1-p.ndcY)*h/2}
    },
    dispose() {
      cancelHold()
      host.removeEventListener('pointerdown', startHold)
      host.removeEventListener('pointermove', moveHold)
      host.removeEventListener('pointerup', cancelHold)
      host.removeEventListener('pointercancel', cancelHold)
      host.removeEventListener('contextmenu', context)
      layer.remove()
    },
  }
}
