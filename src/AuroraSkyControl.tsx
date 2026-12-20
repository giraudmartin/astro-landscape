import './auroraReport.css'
import { kpAt, kpURL, type KpReading } from './auroraKp'
import { useEffect, useRef, useState } from 'react'
import { useLocale } from './i18n'
import { forecastURL, magneticSite, projectForecast, sampleGrid } from './ovation'
import type { AuroraField } from './immersiveAurora'
import { sunPositionAt } from './celestial'
import { matchesForecast, type AuroraSettings } from './auroraSettings'

export function useAuroraForecast(active:boolean, south:boolean) {
  const [field,setField] = useState<AuroraField>()
  const [kp,setKp] = useState<KpReading | null>()
  const [failed,setFailed] = useState(false)
  // Keep only the most recent projected hemisphere for quick mode switches.
  const recent = useRef<{field:AuroraField; kp?:KpReading|null; expires:number} | undefined>(undefined)
  useEffect(()=>{
    setField(undefined)
    setKp(undefined)
    setFailed(false)
    if (!active) return
    const controller = new AbortController()
    let timer:number
    async function refresh() {
      try {
        let entry = recent.current
        if (!entry || entry.field.south!==south || entry.expires<=Date.now()) {
          const response = await fetch(forecastURL,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])})
          if (!response.ok) throw Error()
          const data = await response.json()
          if (controller.signal.aborted) return
          entry = {field:{...projectForecast(data,south),south},expires:Date.now()+300000}
          recent.current = entry
        }
        setField(entry.field)
        setFailed(false)
        // The extra feed must never delay or disable the OVATION rendering.
        setKp(entry.kp)
        if (entry.kp===undefined) {
          try {
            const index = await fetch(kpURL, {signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])})
            const rows = index.ok ? await index.json() : null
            if (controller.signal.aborted) return
            entry.kp = kpAt(rows,entry.field.date.getTime())
          } catch {
            if (controller.signal.aborted) return
            entry.kp = null
          }
          setKp(entry.kp)
        }
        timer = window.setTimeout(refresh,Math.max(1,entry.expires-Date.now()))
      } catch {
        if (!controller.signal.aborted) setFailed(true)
        if (!controller.signal.aborted) timer = window.setTimeout(refresh,300000)
      }
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  },[active,south])
  return {field,failed,kp}
}

export function AuroraSkyControl({value:a,onChange,lat,lon,utc,field,failed,seek,kp}:{
  kp?:KpReading | null
  seek?:(utc:number)=>void
  value:AuroraSettings; onChange:(next:AuroraSettings)=>void
  lat:number;lon:number;utc:number;field?:AuroraField;failed:boolean
}) {
  const {t,locale} = useLocale()
  const fr = locale==='fr'
  const site = magneticSite(lat,lon,a.forecast && field ? field.date.getTime() : utc)
  const validAt = field?.date.getTime()
  const aligned = validAt != null && matchesForecast(utc,validAt)
  const clock = (ms:number) => new Date(ms).toISOString().slice(11,16)
  const number = (value:number) => value.toLocaleString(locale,{maximumFractionDigits:2})
  const kpLabel = {observed:fr?'observé':'observed',estimated:fr?'estimé':'estimated',predicted:fr?'prévu':'predicted'}
  const sun = sunPositionAt(lat,lon,0,a.forecast && field ? field.date.getTime() : utc).altitudeDeg
  const toggle = (id:'enabled'|'forecast'|'peaks',title:string) =>
    <label className={id==='enabled' ? 'vf-weather-panel__power' : 'vf-landscape-menu__label aurora-switch'}>
      {title}
      <span className="vf-weather-panel__switch">
        <input type="checkbox" name={'aurora-'+id} checked={a[id]}
          onChange={e=>onChange({...a,[id]:e.target.checked})}/>
      </span>
    </label>
  return <>
    {toggle('enabled',fr ? 'Afficher les aurores' : 'Show auroras')}
    <small className="aurora-disclaimer" role="note">
      {fr ? 'Le rendu est simulé. NOAA estime la position et l’intensité des aurores. Leur aspect et leur visibilité sur place ne sont pas garantis.'
        : 'This view is simulated. NOAA estimates aurora location and intensity. Actual appearance and visibility may vary.'}
    </small>
    {a.enabled && <>
      {toggle('forecast','NOAA OVATION')}
      {a.forecast && <small className="settings-panel__hint">
        {fr ? 'Prévision à 30–90 min en général. Activer OVATION cale la frise sur l’heure prévue.'
          : 'Usually 30–90 min ahead. Enabling OVATION moves the timeline to the forecast time.'}
      </small>}
      {a.forecast ? <>
        <div role="status" className="aurora-report">
          {failed && <span>{t(field ? 'map.aurora.stale':'map.aurora.error')}</span>}
          {!field && !failed && t('map.aurora.loading')}
          {field && <>
            <strong>{fr?'Prévision':'Forecast'} · {field.date.toISOString().slice(0,16).replace('T',' ')} UTC</strong>
            <div className="aurora-report__stats">
              <div>
                <small>{fr?'Kp planétaire':'Planetary Kp'}</small>
                <b>{kp ? number(kp.value) : '—'} {kp?.scale && <span>{kp.scale}</span>}</b>
                {kp ? <small>{kpLabel[kp.status]}<br/>{clock(kp.start)}–{clock(kp.end)} UTC</small> :
                  <small>{kp === undefined ? t('map.aurora.loading') : fr?'Indisponible':'Unavailable'}</small>}
              </div>
              <div>
                <small>{fr?'Au zénith':'Overhead'}</small>
                <b>{number(Math.round(sampleGrid(field.grid,lon,lat)*10)/10)} <span>/ 100</span></b>
                <small>{fr?'Intensité OVATION':'OVATION intensity'}</small>
              </div>
            </div>
            <dl>
              {field.observed != null && <>
                <dt>Observation</dt>
                <dd>{field.date.toISOString().slice(0,10)!==new Date(field.observed).toISOString().slice(0,10)
                  ? new Date(field.observed).toISOString().slice(0,10)+' ' : ''}{clock(field.observed)} UTC</dd>
                <dt>{fr?'Échéance':'Lead time'}</dt>
                <dd>{Math.round((field.date.getTime()-field.observed)/60000)} min</dd>
              </>}
              <dt>{fr?'Latitude magnétique':'Magnetic latitude'}</dt>
              <dd>{number(Math.abs(site.latitude))}° {site.latitude<0?'S':'N'}</dd>
              <dt>{fr?'Heure magnétique':'Magnetic time'}</dt>
              <dd>{clock(Math.round(site.hour*60)*60000)} MLT</dd>
              <dt>{fr?'Hauteur du Soleil':'Sun altitude'}</dt>
              <dd>{number(Math.round(sun*10)/10)}°</dd>
            </dl>
            <small>{fr ? 'Une aurore peut apparaître à l’horizon même si l’intensité au zénith est nulle.'
              : 'Auroras can appear near the horizon even with zero overhead intensity.'}</small>
            {!aligned ? <>
              <span>{fr ? 'Prévision suspendue à cette heure.' : 'Forecast paused at this time.'}</span>
              {seek && <button type="button" className="vf-sky-panel__reset" onClick={()=>seek(field.date.getTime())}>
                {fr ? 'Revenir à la prévision' : 'Go to forecast time'}
              </button>}
            </> : sun >= -4 ?
              <span>{fr ? 'Ciel trop clair pour voir les aurores.' : 'Too bright to see auroras.'}</span> : null}
          </>}
        </div>
      </> : <>
      <div className="aurora-kp" role="group" aria-label="Kp">
        <div>
          <span className="vf-landscape-menu__label">{fr ? 'Indice Kp' : 'Kp index'}</span>
          <div className="aurora-kp__scale" aria-hidden="true">
            {Array.from({length:9}, (_,i) => <span key={i} className={i<a.kp ? 'is-lit' : undefined}/>)}
          </div>
        </div>
        <div className="moon-preview-stepper">
          <button type="button" aria-label={fr ? 'Diminuer le Kp' : 'Decrease Kp'}
            disabled={a.kp <= 0} onClick={() => onChange({...a, kp:a.kp-1})}>−</button>
          <output name="aurora-kp">{a.kp}</output>
          <button type="button" aria-label={fr ? 'Augmenter le Kp' : 'Increase Kp'}
            disabled={a.kp >= 9} onClick={() => onChange({...a, kp:a.kp+1})}>+</button>
        </div>
      </div>
      <label className="vf-landscape-menu__field">
        <span className="vf-landscape-menu__label">
          {fr ? 'Intensité' : 'Intensity'}
          <span className="vf-landscape-menu__value">{a.gain} %</span>
        </span>
        <input className="vf-landscape-menu__range" type="range" name="aurora-gain"
          min={0} max={100} step={1} value={a.gain}
          style={{'--range-progress': a.gain+'%'} as React.CSSProperties}
          onChange={e=>onChange({...a,gain:e.target.valueAsNumber})}/>
      </label>
      {toggle('peaks',fr ? 'Pics d’activité' : 'Activity peaks')}
      <small className="settings-panel__hint">
        {!a.gain ? (fr?'Intensité à zéro.':'Intensity is zero.') :
          sun>=-4 ? (fr?'Ciel trop clair pour voir les aurores.':'Too bright to see auroras.') :
          Math.abs(site.latitude)<66-2*a.kp-20 ? (fr?'Ovale trop éloigné à ce Kp.':'Oval too distant at this Kp.') :
          <>{fr ? 'Site' : 'Location'} · {number(Math.abs(site.latitude))}° {site.latitude<0?'S':'N'} · {clock(Math.round(site.hour*60)*60000)} MLT</>}
      </small>
      </>}
    </>}
  </>
}
