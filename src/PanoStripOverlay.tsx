/**
 * Graduations and constellation names for the strip. Names are placed from
 * altitude and azimuth. This layer never raycasts the terrain.
 */
import { forwardRef, useImperativeHandle, useRef } from 'react'
import type { ConstellationAltAz } from './constellationHtmlLabels'
import { constellationLabel } from './celestialObjects/liveInfo'
import {
  stripClip,
  stripXForAzimuth,
  stripYForAltitude,
  type PanoStripView,
} from './panoStripView'

export type PanoStripOverlayHandle = {
  sync: (
    view: PanoStripView,
    viewportW: number,
    viewportH: number,
    marks: readonly ConstellationAltAz[],
  ) => void
}

export const PanoStripOverlay = forwardRef<
  PanoStripOverlayHandle,
  { visible: boolean }
>(function PanoStripOverlay({ visible }, ref) {
  const rootRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const labelPool = useRef<HTMLSpanElement[]>([])
  const labelWidths = useRef(new Map<string, number>())

  useImperativeHandle(ref, () => ({
    sync: (view, viewportW, viewportH, marks) => {
      const labelHost = labelsRef.current
      if (!labelHost) return
      labelHost.style.clipPath = stripClip(view, viewportW, viewportH)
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
      <div ref={labelsRef} className="constellation-label-layer pano-strip-labels" />
    </div>
  )
})
