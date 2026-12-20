import { useEffect, useState, type RefObject } from 'react'
import type { Map, RasterTileSource } from 'maplibre-gl'
import { forecastURL, readForecast, sampleGrid } from './ovation'
import { useT } from './i18n'
import './auroraControl.css'

const id = 'ovation-globe'
const ttl = 300_000
type Forecast = { url: string; date: Date; fetched: number }
let cached: Forecast | undefined

// One Web Mercator world tile. MapLibre handles reprojection and globe occlusion.
async function loadTile(signal: AbortSignal): Promise<Forecast> {
  if (cached && Date.now()-cached.fetched < ttl) return cached
  const response = await fetch(forecastURL, { signal })
  if (!response.ok) throw Error('OVATION unavailable')
  const { grid, date } = readForecast(await response.json())
  const canvas = document.createElement('canvas')
  const n = 1024
  canvas.width = canvas.height = n
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(n,n)
  for (let y=0; y<n; y++) {
    const lat = Math.atan(Math.sinh(Math.PI*(1-2*(y+.5)/n)))*180/Math.PI
    for (let x=0; x<n; x++) {
      const value = sampleGrid(grid,360*(x+.5)/n-180,lat)
      if (!value) continue
      const i = 4*(y*n+x)
      image.data[i] = 38+value*5
      image.data[i+1] = 255-Math.max(0,value-40)*3.2
      image.data[i+2] = 156-value*2
      image.data[i+3] = 245*(1-Math.exp(-value/4))
    }
  }
  ctx.putImageData(image,0,0)
  return cached = { url: canvas.toDataURL(), date, fetched: Date.now() }
}

export function AuroraControl({ mapRef }: {mapRef: RefObject<Map | null>}) {
  const t = useT()
  const [enabled,setEnabled] = useState(false)
  const [visible,setVisible] = useState(false)
  const [date,setDate] = useState<Date>()
  const [failed,setFailed] = useState(false)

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
    }
  },[mapRef])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !enabled || !visible) return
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
          paint:{'raster-fade-duration':0,'raster-opacity':['interpolate',['linear'],['zoom'],5,1,7,0]} },
          map.getLayer('hillshade') ? 'hillshade' : undefined)
      }
    }
    const refresh = async () => {
      try {
        const next = await loadTile(AbortSignal.any([controller.signal,AbortSignal.timeout(15000)]))
        if (controller.signal.aborted) return
        current = next
        if (map.isStyleLoaded() || map.getLayer('hillshade')) install()
        else map.once('idle',install)
        setDate(next.date)
        setFailed(false)
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh,ttl)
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
      if (mapRef.current !== map) return
      if (map.getLayer(id)) map.removeLayer(id)
      if (map.getSource(id)) map.removeSource(id)
    }
  },[mapRef,enabled,visible])

  function focusPole(north: boolean) {
    mapRef.current?.easeTo({
      center: north ? [-72.76, 69] : [107.24, -69],
      zoom: .8, pitch: 0, bearing: 0, duration: 950,
    })
  }
  if (!visible) return null
  return <div className="aurora-control">
    <button type="button" className="map-quick-actions__button" aria-pressed={enabled}
      title={t('map.aurora.title')} aria-label={t('map.aurora.title')} onClick={()=>setEnabled(!enabled)}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M2 14C8 3 12 20 22 7M4 11V7M8 11V4M12 12V6M16 12V7M20 9V3M3 20l5-5 4 4 4-3 5 4"/>
      </svg>
    </button>
    {enabled && <div className="aurora-legend" role="status">
      <b>{t('map.aurora.title')} · {t('map.aurora.forecast')}</b>
      {date && <>
        <time dateTime={date.toISOString()}>{date.toISOString().slice(0,16).replace('T',' ')} UTC</time>
        <div>{t('map.aurora.low')}<i/>{t('map.aurora.high')}</div>
        <div>
          <button type="button" onClick={()=>focusPole(true)}>{t('map.aurora.north')}</button>
          <button type="button" onClick={()=>focusPole(false)}>{t('map.aurora.south')}</button>
        </div>
      </>}
      {failed ? t(date ? 'map.aurora.stale' : 'map.aurora.error') : !date && t('map.aurora.loading')}
    </div>}
  </div>
}
