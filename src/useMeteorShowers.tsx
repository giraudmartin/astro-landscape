import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { activity, bestNight, peakFor, season, showerAt, showers } from './meteorShowers'
import { civilDateFromUtc } from './timeZone'
import { useLocale } from './i18n'

const day = 86400000
const frequencies = [1,10,60]
const params = () => new URLSearchParams(location.search)

export function useMeteorShowers(utc:number, lat:number, lon:number, enabled:boolean, seek:(time:number)=>void) {
  const {locale} = useLocale()
  const [selected, select] = useState(() => showers.find(s=>s.en.toLowerCase()===params().get('meteors')))
  const [density, setDensity] = useState(() => {
    const level = Number(params().get('meteorDensity'))
    if ([1,2,3].includes(level)) return level
    return [1,3,6].indexOf(Number(params().get('meteorHours')))+1
  })
  const [frequency, setFrequency] = useState(() => {
    const f = Number(params().get('meteorSpeed'))
    return frequencies.includes(f) ? f : 1
  })
  const [visible, setVisible] = useState(()=>params().get('meteorHide')!=='1')
  // The view synchronizer preserves extra query parameters in shared links.
  useEffect(()=>{
    const url = new URL(location.href)
    const query = url.searchParams
    const before = query.toString()
    const fields = {
      meteors: selected?.en.toLowerCase(), meteorDensity: density, meteorHours: 0,
      meteorSpeed: !density && frequency!==1 ? frequency : 0, meteorHide: !visible ? 1 : 0,
    }
    for (const [key,value] of Object.entries(fields)) {
      if (enabled && value) query.set(key,String(value))
      else query.delete(key)
    }
    if (before!==query.toString()) history.replaceState(history.state,'',url)
  },[selected,density,frequency,visible,enabled])
  const aim = useRef<((az:number,alt:number)=>void) | null>(null)
  const model = useMemo(() => {
    if (!enabled) return null
    const place = {lat,lon}
    const today = Date.parse(civilDateFromUtc(utc,place))
    const candidates = (selected ? [selected] : showers).flatMap(s=>{
      const peak = peakFor(s,utc)
      const period = season(s,peak)
      if (utc<period.start || utc>=period.end) return []
      if (!selected && Math.abs(today-Date.parse(civilDateFromUtc(peak,place)))>3*day) return []
      return [{ s, peak, score:activity(s,(utc-peak)/day)*period.zhr }]
    })
    const best = candidates.sort((a,b)=>b.score-a.score)[0]
    if (!best) return null
    const {s,peak} = best
    const state = showerAt(s,utc,lat,lon)
    const name = locale==='fr' ? s.fr : s.en
    return { s, state, peak, name, ...season(s,peak) }
  },[utc,lat,lon,locale,enabled,selected])
  const settings = useMemo(()=>model?.state.active && visible
    ? {...model.state,name:model.name,density,frequency} : null,[model,visible,density,frequency])
  return {model,settings,aim,utc,lat,lon,seek,selected,select,density,setDensity,frequency,setFrequency,visible,setVisible}
}

export type MeteorControl = ReturnType<typeof useMeteorShowers>

export function MeteorLegend({ control }: { control:MeteorControl }) {
  const { locale,t } = useLocale()
  const fr = locale==='fr'
  const { model,utc,lat,lon,seek,aim,selected,select,visible,setVisible,density,setDensity,frequency,setFrequency } = control
  const [open,setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  function close() {
    setOpen(false)
    trigger.current?.focus({preventScroll:true})
  }
  useEffect(()=>{
    if (!open) return
    const outside = (e:PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e:KeyboardEvent) => { if (e.key==='Escape') { e.stopPropagation(); close() } }
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('keydown',escape,true)
    return ()=>{
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('keydown',escape,true)
    }
  },[open])
  if (!model) return null
  const {s,state,peak,name,start,end,zhr,year,enhanced} = model
  const date = (time:number)=>new Date(time).toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'})
  const rate = state.rate*60
  const count = rate>0 && rate<1 ? '< 1' : '≈ '+Math.round(rate)
  const activityLabel = count+(fr?' météores/h':' meteors/h')
  const total = (end-start)/day
  const current = Math.floor((utc-start)/day)
  const mode = density ? 'Photo '+density : frequency>1 ? '×'+frequency : ''
  const known = year===2026 || year===2027
  function go(time:number) {
    if (!selected && time!==utc) select(s)
    const pos = showerAt(s,time,lat,lon)
    seek(time)
    if (pos.altitudeDeg>0) aim.current?.(pos.azimuthDeg,pos.altitudeDeg)
    close()
  }
  return <div ref={root} className="eclipse-legend meteor-legend">
    <button type="button" ref={trigger} className="eclipse-trigger" aria-expanded={open}
      aria-controls={open?id:undefined} onClick={()=>setOpen(!open)}>
      <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <path d="M5 11 14 2M8 14l10-10M11 16l6-6"/><circle cx="5" cy="15" r="2" fill="currentColor"/>
      </svg>
      {name} · {activityLabel}{state.active && visible && mode && ' · '+mode}
      <span aria-hidden="true">{open?'▾':'▴'}</span>
    </button>
    {open && <section className="eclipse-panel" id={id} aria-label={name}>
      <div className="eclipse-heading">{fr?'Pluies d’étoiles filantes':'Meteor showers'}
        <button type="button" aria-label={t('timeline.eclipse.close')} onClick={close}>×</button>
      </div>
      <label className="meteor-row">
        {fr?'Afficher toute la période':'Show throughout the season'}
        <span className="vf-weather-panel__switch"><input type="checkbox" checked={!!selected} onChange={e=>select(e.target.checked?s:undefined)}/></span>
      </label>
      <div className="meteor-row"><strong>{name} · {year}</strong><span>{date(start)} – {date(end-day)}</span></div>
      <div className="meteor-period">
        {Array.from({length:total},(_,i)=>{
          const time = start+i*day
          const label = date(time)
          return <button key={i} title={label} aria-label={label} aria-current={current===i?'date':undefined}
            onClick={()=>go(time+(utc%day))}>
            <span style={{height:(10+90*activity(s,(time+day/2-peak)/day))+'%'}}/>
          </button>
        })}
      </div>
      <div className="meteor-row"><span>{fr?'Pic estimé':'Estimated peak'} · {date(peak)} UTC</span>
        <span>{fr?'Vitesse':'Speed'} · {s.speed} km/s</span></div>
      <div className="meteor-row">
        <button onClick={()=>go(bestNight(s,peak,lat,lon))}>{fr?'Nuit du pic':'Peak night'}</button>
        <button disabled={!state.active || state.altitudeDeg<=0} onClick={()=>go(utc)}>{fr?'Centrer le radiant':'Center radiant'}</button>
      </div>
      <div className="meteor-row"><strong>{activityLabel}</strong>
        <span>{!state.active ? (fr?'Hors saison':'Out of season') : state.altitudeDeg<=0 ?
          (fr?'Radiant sous l’horizon':'Radiant below horizon') : !state.darkness ?
          (fr?'Ciel trop clair':'Sky too bright') : (fr?'Ciel entier':'Whole sky')}</span></div>
      <div className="meteor-row meteor-options" role="group" aria-label={fr?'Affichage des météores':'Meteor display'}>
        <button aria-pressed={!visible} onClick={()=>setVisible(false)}>{fr?'Masquer':'Hide'}</button>
        <button aria-pressed={visible && !density} onClick={()=>{setVisible(true);setDensity(0)}}>Animation</button>
        <button aria-pressed={visible && !!density} onClick={()=>{setVisible(true);setDensity(density||2)}}>{fr?'Photo cumulée':'Composite'}</button>
      </div>
      {visible && <div className="meteor-row">
        <span>{density ? (fr?'Densité visuelle':'Visual density') : (fr?'Fréquence visuelle':'Visual frequency')}</span>
        <div className="moon-preview-stepper meteor-levels">
          {(density ? [1,2,3] : frequencies).map(n=><button key={n}
            aria-pressed={n===(density||frequency)}
            onClick={()=>density?setDensity(n):setFrequency(n)}>{density?n:'×'+n}</button>)}
        </div>
      </div>}
      <p>{fr?'Au pic, en conditions idéales':'Ideal peak rate'} · {zhr}{enhanced?'+':''} {fr?'météores/h':'meteors/h'} (ZHR).<br/>
        {fr?'Estimation locale par ciel noir, sans Lune. Le rendu ne modifie pas cette estimation.':'Local estimate for a dark moonless sky, independent of display settings.'}
        {!known && (fr?' Saison extrapolée.':' Extrapolated season.')}<br/>
        Source · <a href="https://www.imo.net" target="_blank" rel="noreferrer">International Meteor Organization (IMO)</a> · {known?year:'2026–27'}
      </p>
    </section>}
  </div>
}
