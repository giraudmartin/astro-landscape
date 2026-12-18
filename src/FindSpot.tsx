import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react'
import { fitSpot, SpotOverlay, type Geometry } from './SpotOverlay'
import type { Map as DockMap } from 'maplibre-gl'
import { ChevronRightIcon, FrameRecenterIcon } from './psIcons'
import type { CelestialObject } from './celestialObjects'
import { objectHorizontalAt } from './celestialObjects/position'
import type { AlignmentSite } from './alignmentSearch'
import { useT } from './i18n'
import { getTerrainStatus, subscribeTerrainStatus, getImmersiveCommands, getImmersiveView, subscribeImmersiveView } from './immersiveViewBridge'
import { getLandscapeTarget, landscapeOffset, setLandscapeTarget, type GroundPoint } from './landscapeTarget'
import { maxCorridorRangeM, spotContours, spotCorridor, spotLimits, type SpotPreview, type SpotWindow } from './spotCorridor'
import './alignmentFinder.css'
import './findSpot.css'

type Point = [number, number]
type ActiveProps = { pollution: boolean; object: CelestialObject; utc: number; map: DockMap }

function geometry(target: GroundPoint, preview: SpotPreview) {
  const corner = (distance: number, offset: number): Point => {
    const angle = preview.bearing + preview.turn * distance + offset
    return [target.lon + Math.sin(angle) * distance / preview.lonScale,
      target.lat + Math.cos(angle) * distance / 111320]
  }
  const polygons = spotContours(preview.bands).map(ring => {
    const points: Point[] = []
    for (const [i, [distance, angle]] of ring.entries()) {
      points.push(corner(distance, angle))
      // A long straight chord can miss the tripod when the azimuth varies
      // along a narrow corridor. Follow the same bend as the heatmap.
      const [next, nextAngle] = ring[(i + 1) % ring.length]!
      if (angle !== nextAngle || preview.rangeM <= 30_000) continue
      const steps = Math.ceil(Math.abs(next - distance) / 5000)
      for (let k = 1; k < steps; k++) {
        points.push(corner(distance + (next - distance) * k / steps, angle))
      }
    }
    return points
  })
  return { target, corner, polygons, preview }
}

const readGuide = () => getImmersiveCommands()?.setSpotGuide
const reloading = () => getImmersiveView()?.teleportPending === true
const terrain = () => getImmersiveCommands()?.spotTerrain?.()
const tripod = () => {
  const view = getImmersiveView()
  return view && [view.lat, view.lon, view.eyeHeightM, view.groundElevM].join('|')
}
const eyeHeight = () => getImmersiveView()?.eyeHeightM

function Preview({ map, pollution, utc, object, box, edit, target, picking, targetPending }: ActiveProps & {
  targetPending: boolean
  target: GroundPoint
  picking: boolean
  box: SpotWindow
  edit: (next: SpotWindow) => void
}) {
  const t = useT()
  // Look-only camera updates must not schedule another scan.
  const status = useSyncExternalStore(subscribeTerrainStatus, getTerrainStatus)
  const loading = useSyncExternalStore(subscribeImmersiveView, reloading)
  const surface = useSyncExternalStore(subscribeImmersiveView, terrain)
  const sample = targetPending ? undefined : surface
  const eye = useSyncExternalStore(subscribeImmersiveView, eyeHeight)
  const setGuide = useSyncExternalStore(subscribeImmersiveView, readGuide)
  const position = useSyncExternalStore(subscribeImmersiveView, tripod)
  const [horizon, setHorizon] = useState<{
    position: string; target: GroundPoint; site: AlignmentSite | null
  } | null>(null)
  const profile = horizon && horizon.position === position && horizon.target === target
    ? horizon.site : undefined
  const enabled = !!object
  useEffect(() => {
    const getSite = getImmersiveCommands()?.alignmentSite
    if (!getSite || !enabled || !target || !position || !sample || loading) return
    // Same ±5° horizon as Find Alignment. Wait for walking/dragging to settle.
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void getSite(5, controller.signal).then(site => {
        if (!controller.signal.aborted) setHorizon({ position, target, site })
      }).catch(() => {
        if (!controller.signal.aborted) setHorizon({ position, target, site: null })
      })
    }, 180)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [enabled, target, position, sample, loading])

  useEffect(() => {
    // The scene can project the guide as soon as its preview mesh exists,
    // even while the detailed DEM is still unavailable for a corridor scan.
    if (!setGuide || !target || !object) return
    setGuide({ ...box, edit, profile: sample && !loading ? profile ?? null : null })
    return () => setGuide(null)
  }, [setGuide, target, object, box, edit, profile, sample, loading])
  const [result, setResult] = useState<Geometry | null | 'tooFar'>()
  const selectedSection = useRef<number | undefined>(undefined)
  const resume = useRef<{ target: GroundPoint; section: number } | null>(null)
  const pending = useRef<number | null>(null)
  const last = useRef(-Infinity)
  const scan = useEffectEvent(() => {
    pending.current = null
    last.current = performance.now()
    const view = getImmersiveView()
    if (view?.teleportPending) return
    if (!view || !sample || sample !== terrain() || eye == null || !object || !target) {
      setResult(null)
      return
    }
    const origin = { lat: view.regionLat, lon: view.regionLon }
    const preview = spotCorridor(origin, target, eye, sample,
      (lat, lon, alt) => objectHorizontalAt(object, lat, lon, alt, utc), box)
    if (!preview) {
      const { east, north } = landscapeOffset(origin, target)
      setResult(Math.hypot(east, north) > spotLimits.maxTargetM ? 'tooFar' : null)
      return
    }
    const initialSection = resume.current?.target === target ? resume.current.section : undefined
    resume.current = null
    setResult({ ...geometry(target, preview), utc, box, object, eye, initialSection })
  })
  // Coalesce scrubbing into at most 12 scans/s. Always use the newest inputs.
  useEffect(() => {
    if (pending.current === null) {
      pending.current = window.setTimeout(scan, Math.max(0, 84 - (performance.now() - last.current)))
    }
  }, [target, sample, eye, object, utc, box, loading])
  useEffect(() => () => {
    if (pending.current !== null) clearTimeout(pending.current)
    pending.current = null
  }, [])

  if (!object) return null
  if (targetPending) return <small role="status">{t('immersive.terrain.targetLoading')}</small>
  if (status === 'failed') return <small role="alert">{t('immersive.terrain.loadFailed')}</small>
  if (status === 'flat') return <small>{t('findSpot.flat')}</small>
  if (loading || typeof status === 'number' || !sample) {
    // Reuse only the geographic outline. Never hold the outgoing DEM alive.
    const unchanged = result && result !== 'tooFar' && result.target === target && result.object === object &&
      result.utc === utc && result.box === box && result.eye === eye
    return <>
      {unchanged && result.polygons.length > 0 && <SpotOverlay map={map} result={result} active={false} pollution={pollution} />}
      <div className="spot-loading" role="status">
        <small>{t('findSpot.loading')} {typeof status === 'number' && status > 0 && `${status}%`}</small>
        <progress aria-label={t('findSpot.loading')} max={100}
          value={typeof status === 'number' && status > 0 ? status : undefined} />
        <small>{t('findSpot.waiting')}</small>
      </div>
    </>
  }
  const max = String(spotLimits.maxTargetM / 1000)
  if (result === 'tooFar') return <small role="status">{t('findSpot.tooFar', { max })}</small>
  if (result === null) return <small>{t('findSpot.missing')}</small>
  if (!result || result.target !== target) return <small role="status">{t('findSpot.checking')}</small>
  const found = result.polygons.length > 0
  const surfacePoint = profile?.visibleSurface
  return <>
    <div className="spot-result">
      <div>
        <strong>{t(found ? 'findSpot.found' : 'findSpot.empty')}</strong>
        <small>{t('findSpot.hint', { start: String(spotLimits.startM), km: String(maxCorridorRangeM / 1000) })}</small>
        {profile == null && <small role="status">{t(profile === undefined ? 'findSpot.checking' : 'findSpot.unchecked')}</small>}
        {result.preview.partial && <small>{t('findSpot.partial')}</small>}
      </div>
      {found && <button className="spot-fit" onClick={() => fitSpot(map, result.polygons, [result.target.lon, result.target.lat])}>
        <FrameRecenterIcon />{t('findSpot.fit')}
      </button>}
    </div>
    {surfacePoint && <div className="spot-surface spot-analysis">
      <small>{t('findSpot.behindRidge')}</small>
      <button type="button" onClick={() => {
        const current = getLandscapeTarget()
        if (current && current.lat === target.lat && current.lon === target.lon) {
          const next = { ...surfacePoint, locked: current.locked }
          const section = selectedSection.current
          if (found && section !== undefined) resume.current = { target: next, section }
          setLandscapeTarget(next)
        }
      }}>{t('findSpot.useSurface')}</button>
    </div>}
    {found && <SpotOverlay map={map} result={result} pollution={pollution} picking={picking}
      onSectionChange={section => { selectedSection.current = section }}
      active={result.utc === utc && result.box === box && result.object === object && result.eye === eye} />}
  </>
}


export default function FindSpot(props: Parameters<typeof Preview>[0]) {
  const t = useT()
  const [settings, setSettings] = useState(false)
  const { box, edit } = props
  return <>
    <Preview {...props} />
    <button className="alignment-settings" type="button" aria-expanded={settings}
      onClick={() => setSettings(!settings)}>{t('findSpot.settings')}<ChevronRightIcon /></button>
    {settings && <div className="alignment-preview">
      {(['offset', 'tolerance', 'vertical'] as const).map(key => {
        const label = key === 'tolerance' ? 'horizontal' : key
        return <label key={key} className={'alignment-' + label}>{t(`alignment.${label}`)}
          <input type="range" min={key === 'offset' ? 0 : 0.05} max={key === 'offset' ? 30 : 5}
            step={0.01} value={box[key]}
            onChange={event => edit({ ...box, [key]: event.target.valueAsNumber })} />
          <b>{Number(box[key].toFixed(2))}°</b>
        </label>
      })}
    </div>}
  </>
}
