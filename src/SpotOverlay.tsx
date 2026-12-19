import { memo, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Map as DockMap, MapMouseEvent } from 'maplibre-gl'
import { objectHorizontalAt } from './celestialObjects/position'
import type { CelestialObject } from './celestialObjects/types'
import { useT } from './i18n'
import { getImmersiveCommands, getImmersiveView } from './immersiveViewBridge'
import type { GroundPoint } from './landscapeTarget'
import { analyzeSection, clipScore, levels, sectionGrid, sectionLength, spotScorer, unknown, type Heat } from './spotAnalysis'
import { spotContours, type SpotPreview, type SpotWindow } from './spotCorridor'

type Point = [number, number]
// Smooth the score in the red channel before converting it to mint opacity.
const ramp = Array.from({ length: levels }, (_, i) => 'rgb(' + Math.round(255 * (i + 1) / levels) + ',0,0)')
export type Geometry = {
  initialSection?: number
  target: GroundPoint; polygons: Point[][]; preview: SpotPreview
  corner: (distance: number, offset: number) => Point
  utc: number; box: SpotWindow; object: CelestialObject; eye: number
}

export function fitSpot(map: DockMap, polygons: Point[][], anchor = polygons[0]?.[0]) {
  if (!anchor) return
  let [west, south] = anchor
  let east = west, north = south
  for (const polygon of polygons) for (const [x, y] of polygon) {
    west = Math.min(west, x)
    east = Math.max(east, x)
    north = Math.max(north, y)
    south = Math.min(south, y)
  }
  map.fitBounds([[west, south], [east, north]], {
    padding: { left: 30, right: 30, top: 72, bottom: 36 },
    maxZoom: 16, duration: 300,
  })
}

function heatPaths(section: number, heat: Heat, tolerance: number, project: (d: number, a: number) => string) {
  const { rows, cols, point } = sectionGrid(section, tolerance)
  const paths = Array<string>(levels + 3).fill('')
  const valueAt = (index: number) => index < heat.done ? heat.scores[index] : levels + 2
  const xy = (r: number, c: number) => {
    const p = point(r, c)
    return project(p.distance, p.offset)
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols;) {
      const index = r * cols + c
      const value = valueAt(index)
      const start = c++
      while (c < cols && valueAt(r * cols + c) === value) c++
      if (!value) continue
      paths[value === unknown ? levels + 1 : value] +=
        'M' + xy(r, start) + 'L' + xy(r, c) + 'L' + xy(r + 1, c) + 'L' + xy(r + 1, start) + 'Z'
    }
  }
  return paths
}

// Only reproject completed sections when the map itself moves.
const HeatLayer = memo(function HeatLayer({ map, result, section, heat, id }: {
  map: DockMap; result: Geometry; section: number; heat: Heat; id: string
}) {
  const colors = useRef<SVGGElement>(null)
  const missing = useRef<SVGPathElement>(null)
  const pending = useRef<SVGPathElement>(null)
  useEffect(() => {
    const draw = () => {
      if (!colors.current) return
      const paths = heatPaths(section, heat, result.box.tolerance, (d, a) => {
        const p = map.project(result.corner(d, a))
        return p.x.toFixed(1) + ',' + p.y.toFixed(1)
      })
      Array.from(colors.current.children).forEach((path, i) => path.setAttribute('d', paths[i + 1]!))
      missing.current?.setAttribute('d', paths[levels + 1]!)
      pending.current?.setAttribute('d', paths[levels + 2]!)
    }
    draw()
    map.on('move', draw)
    map.on('resize', draw)
    return () => {
      map.off('move', draw)
      map.off('resize', draw)
    }
  }, [map, result, section, heat])
  return <>
    <defs>
      <g ref={colors} id={`${id}-colors-${section}`} strokeWidth=".7">
        {ramp.map((color, level) => <path key={level} fill={color} stroke={color} />)}
      </g>
    </defs>
    <path ref={missing} stroke="none" fill={`url(#${id}-missing)`} />
    <path ref={pending} stroke="none" fill={`url(#${id}-wait)`} />
  </>
})

export function SpotOverlay({ map, result, active, pollution, picking, onSectionChange }: {
  map: DockMap; result: Geometry; active: boolean; pollution: boolean; picking?: boolean
  onSectionChange?: (section: number | undefined) => void
}) {
  const t = useT()
  const id = useId()
  const outline = useRef<SVGPathElement>(null)
  const highlight = useRef<SVGPathElement>(null)
  const strips = useRef<SVGGElement>(null)
  const blur = useRef<SVGFEGaussianBlurElement>(null)
  const [allowRidge, setAllowRidge] = useState(true)
  const [hovered, setHover] = useState<{ section: number; result: Geometry }>()
  const hover = hovered?.result === result ? hovered.section : undefined
  const [choice, select] = useState<{ section: number; result: Geometry } | undefined>(() => {
    const n = result.initialSection
    if (n !== undefined && result.preview.bands.some(b =>
      b.inner < (n + 1) * sectionLength && b.outer > n * sectionLength)) return { section: n, result }
  })
  const [progress, update] = useState<{ choice: typeof choice; heat: Heat }>()
  const [cache, save] = useState<{ result: Geometry; sections: Map<number, Heat> }>()
  const enabled = active && !pollution
  const section = enabled && choice?.result === result ? choice.section : undefined
  useEffect(() => { onSectionChange?.(section) }, [section, onSectionChange])
  const completed = enabled && cache?.result === result ? cache.sections : undefined
  const finished = section !== undefined && !!completed?.has(section)
  const heat = section === undefined ? undefined :
    completed?.get(section) ?? (progress?.choice === choice ? progress?.heat : undefined)
  const { box, preview, target, corner, object, eye, utc } = result
  const first = Math.floor(Math.min(...preview.bands.map(b => b.inner)) / sectionLength)
  const last = Math.ceil(Math.max(...preview.bands.map(b => b.outer)) / sectionLength)
  const sections = Array.from({ length: last - first }, (_, i) => first + i)
  const hasHeat = !!(completed || heat)
  if ((choice && section === undefined) || (cache && !completed)) {
    select(undefined)
    update(undefined)
    if (!completed) save(undefined)
  }

  useEffect(() => {
    if (section === undefined || finished) return
    const view = getImmersiveView()
    const sample = getImmersiveCommands()?.spotTerrain?.()
    if (!view || !sample) return
    const score = spotScorer({ lat: view.regionLat, lon: view.regionLon }, target, preview,
      eye, box, sample, (lat, lon, alt) => objectHorizontalAt(object, lat, lon, alt, utc), allowRidge)
    const grid = sectionGrid(section, box.tolerance)
    return analyzeSection(grid, clipScore(preview, grid, score), next => {
      if (next.done < next.scores.length) update({ choice, heat: next })
      else {
        save(previous => ({ result, sections: new Map(previous?.result === result ? previous.sections : undefined).set(section, next) }))
        update(undefined)
      }
    })
  }, [choice, section, target, preview, eye, box, object, utc, result, finished, allowRidge])

  useEffect(() => {
    if (section === undefined) return
    const start = section * sectionLength
    const bands = preview.bands
      .map(b => ({ ...b, inner: Math.max(start, b.inner), outer: Math.min(start + sectionLength, b.outer) }))
      .filter(b => b.inner < b.outer)
    const rings = spotContours(bands).map(ring => ring.map(([d, a]) => corner(d, a)))
    fitSpot(map, rings)
    const draw = () => {
      if (!highlight.current) return
      highlight.current.setAttribute('d', rings.map(ring => 'M' + ring.map(point => {
        const p = map.project(point)
        return p.x + ',' + p.y
      }).join('L') + 'Z').join(''))
    }
    draw()
    map.on('move', draw)
    map.on('resize', draw)
    return () => {
      map.off('move', draw)
      map.off('resize', draw)
    }
  }, [map, section, preview, corner])

  useEffect(() => {
    const project = (point: Point) => {
      const p = map.project(point)
      return p.x.toFixed(1) + ',' + p.y.toFixed(1)
    }
    const xy = (d: number, a: number) => project(corner(d, a))
    const draw = () => {
      outline.current?.setAttribute('d', result.polygons.map(points => 'M' + points.map(project).join('L') + 'Z').join(''))
      const width = box.tolerance * Math.PI / 180
      const arc = (d: number) => Array.from({ length: 9 }, (_, i) =>
        xy(d, width * (i / 4 - 1)))
      let inner = arc(first * sectionLength)
      if (strips.current) Array.from(strips.current.children).forEach((path, i) => {
        const outer = arc((first + i + 1) * sectionLength)
        path.setAttribute('d', 'M' + inner.join('L') + 'L' + outer.toReversed().join('L') + 'Z')
        inner = outer
      })
    }
    draw()
    map.on('move', draw)
    map.on('resize', draw)
    return () => {
      map.off('move', draw)
      map.off('resize', draw)
    }
  }, [map, result, first, corner, box])

  useEffect(() => {
    if (!hasHeat) return
    // Keep the kernel proportional to a 50 m cell, capped at high zoom.
    const scale = () => {
      const start = map.project(corner(1000, 0))
      const end = map.project(corner(1050, 0))
      const radius = Math.max(0.7, Math.min(16, start.dist(end) * 0.95))
      blur.current?.setAttribute('stdDeviation', radius.toFixed(1))
    }
    scale()
    map.on('zoom', scale)
    return () => { map.off('zoom', scale) }
  }, [map, corner, hasHeat])

  useEffect(() => {
    if (!enabled || picking) return
    const hit = (event: MapMouseEvent) => {
      const p = new DOMPoint(event.point.x, event.point.y)
      if (!outline.current?.isPointInFill(p) || !strips.current) return
      const index = Array.from(strips.current.children).findIndex(path => (path as SVGPathElement).isPointInFill(p))
      return index < 0 ? undefined : first + index
    }
    const move = (event: MapMouseEvent) => {
      const next = hit(event)
      setHover(prev => next === undefined ? undefined :
        prev?.section === next && prev.result === result ? prev : { section: next, result })
    }
    const leave = () => setHover(undefined)
    const click = (event: MapMouseEvent) => {
      const next = hit(event)
      if (next !== undefined && next !== section) select({ section: next, result })
    }
    map.on('mousemove', move)
    map.on('mouseout', leave)
    map.on('movestart', leave)
    map.on('click', click)
    return () => {
      map.off('mousemove', move)
      map.off('mouseout', leave)
      map.off('movestart', leave)
      map.off('click', click)
    }
  }, [map, enabled, section, result, first, picking])

  const status = (h: Heat) => {
    if (h.ridgeCount) return t(h.ridgeCount === h.valid ? 'findSpot.ridgeOnly' : 'findSpot.ridgeMixed')
    if (h.valid) return t('findSpot.visible')
    if (h.missing) return t('findSpot.uncheckedArea')
    if (h.blockedTarget && !h.blockedSky) return t('findSpot.targetBlocked')
    if (h.blockedSky && !h.blockedTarget) return t('findSpot.skyBlocked')
    return t('findSpot.blocked')
  }
  const range = section ?? hover
  return <>
    {createPortal(<svg className="spot-corridor" aria-hidden="true">
      <defs>
        <filter id={id + '-soft'} colorInterpolationFilters="sRGB">
          <feGaussianBlur ref={blur} in="SourceGraphic" stdDeviation="1" result="smooth" />
          <feColorMatrix in="smooth" values="
            0 0 0 0 .36
            0 0 0 0 1
            0 0 0 0 .72
            .84 0 0 0 .04" />
          {/* Keep blocked and unverified cells transparent. */}
          <feComposite operator="in" in2="SourceAlpha" />
        </filter>
        <path ref={outline} id={id} fillRule="evenodd" clipRule="evenodd" />
        <clipPath id={id + '-clip'}><use href={'#' + id} /></clipPath>
        <pattern id={id + '-wait'} patternUnits="userSpaceOnUse" width="8" height="8">
          <path d="M0 8L8 0" stroke="#fff9" />
        </pattern>
        <pattern id={id + '-missing'} patternUnits="userSpaceOnUse" width="6" height="6">
          <circle cx="3" cy="3" r="1.25" fill="#ddd" stroke="none" />
        </pattern>
      </defs>
      <g clipPath={`url(#${id}-clip)`}>
        <g ref={strips}>
          {sections.map(n => {
            const selected = n === section
            const analyzed = selected || completed?.has(n)
            return <path key={n} data-section={n} strokeWidth={1}
              stroke={analyzed ? 'none' : '#ffe4a07a'}
              fill={analyzed ? 'none' : enabled && n === hover ? '#ffe5a08a' : hasHeat ? '#ffc96630' : '#ffc96660'} />
          })}
        </g>
        {sections.map(n => {
          const layer = n === section ? heat : completed?.get(n)
          return layer && <HeatLayer key={n} section={n} heat={layer} result={result} map={map} id={id} />
        })}
        {/* Smooth adjacent sections together, keeping status patterns sharp. */}
        {hasHeat && <g filter={`url(#${id}-soft)`}>
          {sections.map(n => (n === section ? heat : completed?.get(n)) &&
            <use key={n} data-heat={n} href={`#${id}-colors-${n}`} />)}
        </g>}
      </g>
      <use href={'#' + id} fill="none" strokeOpacity={hasHeat ? 0.6 : 1} />
      {section !== undefined && <path ref={highlight} fill="none" stroke="white" strokeWidth="2"
        style={{ filter: 'drop-shadow(0 0 2px #000)' }} />}
    </svg>, map.getContainer())}
    {active && <div className="spot-analysis spot-loading">
      {pollution ? <small>{t('findSpot.pollution')}</small> : <>
        <select aria-label={t('findSpot.distance')} value={section ?? ''} data-analyzed={finished}
          onChange={event => select({ section: Number(event.target.value), result })}>
          <option value="" disabled>{t('findSpot.distance')}</option>
          {sections.filter(n => preview.bands.some(b => b.inner < (n + 1) * sectionLength && b.outer > n * sectionLength))
            .map(n => {
              const analyzed = completed?.has(n)
              const distance = `${n}–${n + 1} km`
              return <option key={n} value={n} data-analyzed={analyzed}
                aria-label={analyzed ? `${distance}, ${t('findSpot.analyzed')}` : undefined}>
                {distance}{analyzed && '  ●'}
              </option>
            })}
        </select>
        <small role="status">{section === undefined && range !== undefined && `${range}–${range + 1} km · `}
          {section === undefined ? t('findSpot.select') : finished && heat ? status(heat) : t('findSpot.analyzing')}</small>
        {section !== undefined && !finished && <>
          <progress aria-label={t('findSpot.analyzing')} max={heat?.scores.length ?? 1} value={heat?.done ?? 0} />
          <button onClick={() => { select(undefined); update(undefined) }}>{t('findSpot.cancel')}</button>
        </>}
        <div className="spot-key">
          <label className="spot-ridge">
            <input type="checkbox" checked={allowRidge} onChange={event => {
              setAllowRidge(event.target.checked)
              save(undefined)
              update(undefined)
            }} />
            {t('findSpot.allowRidge')}
          </label>
          <strong>{t('findSpot.legend')}</strong>
          <div className="spot-scale">
            <div />
            <span>{t('findSpot.edge')}</span><span>{t('findSpot.center')}</span>
          </div>
          <span className="spot-unchecked">{t('findSpot.unanalyzed')}</span>
          <span className="spot-empty">{t('findSpot.incompatible')}</span>
          {section !== undefined && !finished && <span className="spot-pending">{t('findSpot.analyzing')}</span>}
          {(heat?.missing || (completed && [...completed.values()].some(h => h.missing))) ?
            <span className="spot-missing">{t('findSpot.gaps')}</span> : null}
        </div>
        {completed && <button onClick={() => { select(undefined); update(undefined); save(undefined) }}>
          {t('findSpot.clear')} ({completed.size})
        </button>}
      </>}
    </div>}
  </>
}
