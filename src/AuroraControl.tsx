import { useEffect, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { ExpressionSpecification, Map, RasterTileSource } from 'maplibre-gl'
import { paintGlobe } from './auroraGlobe'
import { PL_MAP_OVERLAY_LAYER_ID } from './lightPollution/plMapOverlay'
import { forecastURL, readForecast } from './ovation'
import { useT } from './i18n'
import './auroraControl.css'

const id = 'ovation-globe'
const ttl = 300_000
const opacity: ExpressionSpecification = ['interpolate',['linear'],['zoom'],5,1,7,0]
function releaseTile(map: Map) {
  if (map.getLayer(id)) map.removeLayer(id)
  if (map.getSource(id)) map.removeSource(id)
}
type Forecast = { url: string; date: Date; fetched: number }
let cached: Forecast | undefined

// One Web Mercator world tile. MapLibre handles reprojection and globe occlusion.
async function loadTile(signal: AbortSignal): Promise<Forecast> {
  const response = await fetch(forecastURL, { signal })
  if (!response.ok) throw Error('OVATION unavailable')
  const data = await response.json()
  signal.throwIfAborted()
  const { grid, date } = readForecast(data)
  const canvas = document.createElement('canvas')
  const n = 1024
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(n,n)
  paintGlobe(grid,image)
  ctx.putImageData(image,0,0)
  return cached = { url: canvas.toDataURL(), date, fetched: Date.now() }
}

export function AuroraControl({ mapRef, enabled, onEnabledChange, onLegendChange }: {
  mapRef: RefObject<Map | null>
  enabled: boolean
  onEnabledChange: (enabled:boolean) => void
  onLegendChange: (next:{validAt?:number} | null) => void
}) {
  const t = useT()
  const [visible,setVisible] = useState(false)
  const [date,setDate] = useState<Date>()
  const [failed,setFailed] = useState(false)
  const [pole,setPole] = useState<'north'|'south'|null>(null)
  const legendOpen = visible && enabled
  useEffect(()=>{
    const map = mapRef.current
    if (!legendOpen || !map) return
    const sync = () => {
      const {lat} = map.getCenter()
      setPole(lat >= 55 ? 'north' : lat <= -55 ? 'south' : null)
    }
    sync()
    map.on('moveend',sync)
    return () => { map.off('moveend',sync) }
  },[legendOpen,mapRef])
  useEffect(() => {
    onLegendChange(legendOpen ? {validAt:date?.getTime()} : null)
  }, [legendOpen,date,onLegendChange])
  useEffect(() => () => onLegendChange(null), [onLegendChange])

  useEffect(() => {
    let map: Map | null = null
    const zoom = () => setVisible(!!map && map.getZoom()<7)
    const frame = requestAnimationFrame(() => {
      map = mapRef.current
      map?.on('zoom',zoom)
      zoom()
    })
    return () => {
      cancelAnimationFrame(frame)
      map?.off('zoom',zoom)
      if (map && mapRef.current === map) releaseTile(map)
    }
  },[mapRef])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!enabled || !visible) {
      setDate(undefined)
      if (!map.getSource(id)) return
      // Hide immediately. Keep one decoded tile briefly for rapid toggles.
      if (map.getLayer(id)) map.setPaintProperty(id,'raster-opacity',0)
      const release = window.setTimeout(()=> {
        if (mapRef.current === map) releaseTile(map)
      },visible ? 3000 : 0)
      return () => clearTimeout(release)
    }
    const controller = new AbortController()
    let current: Forecast | undefined
    let timer: number
    const install = () => {
      if (!current || controller.signal.aborted) return
      const source = map.getSource<RasterTileSource>(id)
      if (!source) {
        map.addSource(id,{type:'raster', tiles:[current.url], tileSize:512, maxzoom:0})
      } else if (source.tiles[0] !== current.url) source.setTiles([current.url])
      if (!map.getLayer(id)) {
        map.addLayer({ id, source:id, type:'raster', maxzoom:7,
          paint:{'raster-fade-duration':0,'raster-opacity':opacity,'raster-opacity-transition':{duration:0,delay:0}} },
          map.getLayer(PL_MAP_OVERLAY_LAYER_ID) ? PL_MAP_OVERLAY_LAYER_ID : undefined)
      } else map.setPaintProperty(id,'raster-opacity',opacity)
    }
    const refresh = async () => {
      let delay = ttl
      try {
        const next = cached && Date.now()-cached.fetched < ttl ? cached :
          await loadTile(AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]))
        if (controller.signal.aborted) return
        current = next
        delay = Math.max(1,ttl-(Date.now()-next.fetched))
        if (map.isStyleLoaded() || map.getLayer('hillshade')) install()
        else map.once('idle',install)
        setDate(next.date)
        setFailed(false)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh,delay)
    }
    setDate(undefined)
    setFailed(false)
    map.on('style.load',install)
    void refresh()
    return () => {
      controller.abort()
      clearTimeout(timer)
      map.off('style.load',install)
      map.off('idle',install)
    }
  },[mapRef,enabled,visible])

  function focusPole(north: boolean) {
    mapRef.current?.easeTo({
      center: north ? [-72.76, 69] : [107.24, -69],
      zoom: .8, pitch: 0, bearing: 0, duration: 950,
    })
  }
  return <div className="aurora-control">
    <button type="button" className="aurora-control__toggle" aria-pressed={legendOpen}
      title={t('map.aurora.title')} aria-label={t('map.aurora.title')} onClick={()=>{
        if (!visible) mapRef.current?.easeTo({zoom:.8,pitch:0,duration:900})
        onEnabledChange(!legendOpen)
      }}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 16C8 5 15 21 22 9M3 14.5V9M7 12V5M12 13V3M17 13V7M21 10V5"/>
      </svg>
    </button>
    {legendOpen && createPortal(<aside className="pl-map-legend is-open aurora-legend" aria-label={t('map.aurora.title')}>
      <div className="aurora-legend__summary">
      <header className="pl-map-legend__head">
        <span className="pl-map-legend__title">{t('map.aurora.title')} · {t('map.aurora.forecast')}</span>
        {date && <time className="pl-map-legend__subtitle" dateTime={date.toISOString()}>{date.toISOString().slice(0,16).replace('T',' ')} UTC</time>}
      </header>
      {date &&
        <div className="pl-map-legend__scale">
          <div className="pl-map-legend__bar" />
          <div className="pl-map-legend__ticks">
            <span className="pl-map-legend__tick">{t('map.aurora.low')}</span>
            <span className="pl-map-legend__tick">{t('map.aurora.high')}</span>
          </div>
        </div>
      }
      {(failed || !date) && <span role="status">{failed ? t(date ? 'map.aurora.stale' : 'map.aurora.error') : t('map.aurora.loading')}</span>}
      </div>
      {date && <div className="aurora-legend__actions">
        {(['north','south'] as const).map(side=>
          <button key={side} type="button" aria-pressed={pole===side} onClick={()=>focusPole(side==='north')}>
            {side==='north' ? t('map.aurora.north') : t('map.aurora.south')}
          </button>)}
      </div>}
    </aside>,document.body)}
  </div>
}
