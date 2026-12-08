/**
 * Graduations and constellation names for the strip. Names are placed from
 * altitude and azimuth. This layer never raycasts the terrain.
 */
import { forwardRef, useImperativeHandle, useRef } from 'react'
import type { ConstellationAltAz } from './constellationHtmlLabels'
import { constellationLabel } from './celestialObjects/liveInfo'
import {
  stripXForAzimuth,
  stripYForAltitude,
  type PanoStripView,
} from './panoStripView'

export type PanoStripCardinals = {
  n: string
  e: string
  s: string
  w: string
}

export type PanoStripOverlayHandle = {
  sync: (
    view: PanoStripView,
    viewportW: number,
    viewportH: number,
    marks: readonly ConstellationAltAz[],
  ) => void
}

type Tick = { el: HTMLSpanElement; label: HTMLSpanElement }

function cardinalAt(az: number, names: PanoStripCardinals): string | null {
  const d = ((az % 360) + 360) % 360
  if (d === 0) return names.n
  if (d === 90) return names.e
  if (d === 180) return names.s
  if (d === 270) return names.w
  return null
}

export const PanoStripOverlay = forwardRef<
  PanoStripOverlayHandle,
  { visible: boolean; cardinals: PanoStripCardinals }
>(function PanoStripOverlay({ visible, cardinals }, ref) {
  const rootRef = useRef<HTMLDivElement>(null)
  const horizonRef = useRef<HTMLDivElement>(null)
  const azRef = useRef<HTMLDivElement>(null)
  const altRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const cardinalsRef = useRef(cardinals)
  cardinalsRef.current = cardinals
  const azPool = useRef<Tick[]>([])
  const altPool = useRef<HTMLSpanElement[]>([])
  const labelPool = useRef<HTMLSpanElement[]>([])
  const labelWidths = useRef(new Map<string, number>())

  useImperativeHandle(ref, () => ({
    sync: (view, viewportW, viewportH, marks) => {
      const horizon = horizonRef.current
      const azHost = azRef.current
      const altHost = altRef.current
      const labelHost = labelsRef.current
      if (!horizon || !azHost || !altHost || !labelHost || viewportW < 2 || viewportH < 2) return
      const names = cardinalsRef.current

      const y0 = stripYForAltitude(view, viewportH, 0)
      const horizonOn = y0 > -2 && y0 < viewportH + 2
      horizon.style.display = horizonOn ? 'block' : 'none'
      if (horizonOn) horizon.style.transform = `translateY(${y0}px)`

      const span = viewportW / view.pxPerDeg
      const half = Math.min(180, span / 2 + 10)
      const start = view.centerAzDeg - half
      const end = view.centerAzDeg + half
      let azCount = 0
      for (let deg = Math.ceil(start / 10) * 10; deg <= end; deg += 10) {
        const az = ((deg % 360) + 360) % 360
        const x = viewportW / 2 + (deg - view.centerAzDeg) * view.pxPerDeg
        if (x < -24 || x > viewportW + 24) continue
        let tick = azPool.current[azCount]
        if (!tick) {
          const el = document.createElement('span')
          el.className = 'pano-strip-tick'
          const label = document.createElement('span')
          label.className = 'pano-strip-tick__label'
          el.appendChild(label)
          azHost.appendChild(el)
          tick = { el, label }
          azPool.current.push(tick)
        }
        const card = cardinalAt(az, names)
        const major = card != null || az % 30 === 0
        tick.el.style.display = 'block'
        tick.el.style.transform = `translate(${x}px, 0)`
        tick.el.classList.toggle('is-major', major)
        tick.el.classList.toggle('is-cardinal', card != null)
        tick.label.textContent = card ?? (major ? `${Math.round(az)}°` : '')
        azCount += 1
      }
      for (let i = azCount; i < azPool.current.length; i += 1) {
        azPool.current[i]!.el.style.display = 'none'
      }

      let altCount = 0
      for (let alt = -40; alt <= 70; alt += 10) {
        const y = stripYForAltitude(view, viewportH, alt)
        if (y < 8 || y > viewportH - 8) continue
        let el = altPool.current[altCount]
        if (!el) {
          el = document.createElement('span')
          el.className = 'pano-strip-alt'
          altHost.appendChild(el)
          altPool.current.push(el)
        }
        el.style.display = 'block'
        el.style.transform = `translateY(${y}px)`
        el.textContent = `${alt}°`
        el.classList.toggle('is-horizon', alt === 0)
        altCount += 1
      }
      for (let i = altCount; i < altPool.current.length; i += 1) {
        altPool.current[i]!.style.display = 'none'
      }

      let labelCount = 0
      const placed: { x: number; y: number; halfWidth: number }[] = []
      for (const mark of marks) {
        if (mark.altitudeDeg < 0.7 || mark.altitudeDeg > 78) continue
        const x = stripXForAzimuth(view, viewportW, mark.azimuthDeg)
        const y = stripYForAltitude(view, viewportH, mark.altitudeDeg)
        if (x < -80 || x > viewportW + 80 || y < -20 || y > viewportH + 20) continue
        const name = constellationLabel(mark.name) ?? mark.name
        let halfWidth = labelWidths.current.get(name)
        let el = labelPool.current[labelCount]
        if (!el) {
          el = document.createElement('span')
          el.className = 'constellation-label'
          labelHost.appendChild(el)
          labelPool.current.push(el)
        }
        el.style.display = 'block'
        el.dataset.code = mark.name
        if (el.textContent !== name) el.textContent = name
        if (halfWidth == null) {
          halfWidth = el.offsetWidth / 2 + 5
          labelWidths.current.set(name, halfWidth)
        }
        if (placed.some(p => Math.abs(p.y - y) < 17 && Math.abs(p.x - x) < p.halfWidth + halfWidth)) {
          el.style.display = 'none'
          continue
        }
        placed.push({ x, y, halfWidth })
        el.style.transform = `translate(-50%, -50%) translate(${x}px, ${y}px)`
        labelCount += 1
      }
      for (let i = labelCount; i < labelPool.current.length; i += 1) {
        labelPool.current[i]!.style.display = 'none'
      }
    },
  }))

  return (
    <div
      ref={rootRef}
      className={visible ? 'pano-strip-overlay is-on' : 'pano-strip-overlay'}
      aria-hidden="true"
    >
      <div ref={horizonRef} className="pano-strip-horizon" />
      <div ref={azRef} className="pano-strip-az" />
      <div ref={altRef} className="pano-strip-alt-col" />
      <div ref={labelsRef} className="constellation-label-layer pano-strip-labels" />
    </div>
  )
})
