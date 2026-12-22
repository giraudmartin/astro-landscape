import { useMemo, useState } from 'react'
import { useLocale } from './i18n'
import { inSeason, showerEvents, skyEvents, type SkyEvent } from './skyEvents'
import { civilClockFromUtc, civilDateFromUtc } from './timeZone'
import { season, showerAt } from './meteorShowers'
import type { MeteorControl } from './useMeteorShowers'

const categories = {
  meteor:['Pluie de météores','Meteor shower'],
  solar:['Éclipse solaire','Solar eclipse'],
  lunar:['Éclipse lunaire','Lunar eclipse'],
  conjunction:['Conjonction','Conjunction'],
  opposition:['Opposition','Opposition'],
  supermoon:['Super lune','Supermoon'],
}
const normalize = (s:string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()

export function SkyEventsPanel({control,onChoose}:{control:MeteorControl,onChoose:()=>void}) {
  const {utc,lat,lon,select,selected,aim,seek,visible,setVisible} = control
  const {locale,t} = useLocale()
  const fr = locale==='fr'
  const [year,setYear] = useState(new Date(utc).getUTCFullYear())
  const [query,filter] = useState('')
  const currentYear = new Date(utc).getUTCFullYear()
  const events = useMemo(()=>{
    const list = skyEvents(year,lat,lon)
    if (year===currentYear && year<2100) list.push(...showerEvents(year+1,lat,lon))
    return list
  },[year,currentYear,lat,lon])
  const place = {lat,lon}
  const date = (time:number)=>new Date(civilDateFromUtc(time,place)).toLocaleDateString(locale,{day:'numeric',month:'short',timeZone:'UTC'})
  const label = (e:SkyEvent) => {
    const category = categories[e.kind][fr?0:1]
    if (e.shower) return fr ? e.shower.fr : e.shower.en
    const planet = fr ? ({Venus:'Vénus',Saturn:'Saturne'} as Record<string,string>)[e.body!] ?? e.body : e.body
    if (e.kind==='conjunction') return (fr?'Lune':'Moon')+' · '+planet
    if (e.kind==='opposition') return planet+' · '+category
    return category
  }
  function visit(e:SkyEvent,now=false) {
    const time = now ? utc : e.time
    const pos = now && e.shower ? showerAt(e.shower,time,lat,lon) : null
    if (e.shower && !now) setYear(new Date(e.peak).getUTCFullYear())
    onChoose()
    select(e.shower)
    if (e.shower) setVisible(true)
    if (!now) seek(time)
    const alt = pos?.altitudeDeg ?? e.altitude
    if (alt>0) aim.current?.(pos?.azimuthDeg ?? e.azimuth,alt)
  }
  const matches = events.filter(e=>normalize([label(e),...categories[e.kind],e.shower?'étoiles filantes pluie':''].join(' ')).includes(normalize(query.trim())))
  const current = matches.filter(e=>inSeason(e,utc))
  const upcoming = matches.filter(e=>!inSeason(e,utc) && e.peak>=utc && new Date(e.peak).getUTCFullYear()===year)
  const next = matches.filter(e=>!inSeason(e,utc) && new Date(e.peak).getUTCFullYear()>year)
  const past = matches.filter(e=>!inSeason(e,utc) && e.peak<utc)
  return <>
    <div className="library-filters sky-search-form">
      <input type="search" className="celestial-search__input" value={query} onChange={e=>filter(e.target.value)}
        placeholder={fr?'Perséides, éclipse, Jupiter…':'Perseids, eclipse, Jupiter…'} aria-label={fr?'Filtrer les événements':'Filter events'}/>
    </div>
    <div className="library-filter-row">
      <div className="framings-cal__nav sky-year">
      <button className="framings-cal__nav-btn" aria-label={fr?'Année précédente':'Previous year'} disabled={year<=1900} onClick={()=>setYear(year-1)}>‹</button>
      <h3 aria-live="polite">{year}</h3>
      <button className="framings-cal__nav-btn" aria-label={fr?'Année suivante':'Next year'} disabled={year>=2100} onClick={()=>setYear(year+1)}>›</button>
      </div>
    </div>
    <div className="framings-panel__scroll sky-events" key={year+query}>
      {!matches.length && <p className="celestial-search__hint">{t('common.searchNoResultsDot')}</p>}
      {[current,upcoming,next,past].map((group,i)=>group.length ? <section key={i} className="framings-night">
        <header className="framings-night__header"><h3>{(fr?['En cours','À venir','Pluies de '+(year+1),'Passés']:['In progress','Upcoming','Showers in '+(year+1),'Past'])[i]}</h3><small>{group.length}</small></header>
        {group.map(e=>{
          const s = e.shower && season(e.shower,e.peak)
          const type = categories[e.kind][fr?0:1]
          const detail = s ? date(s.start+43200000)+' – '+date(s.end-43200000)
            : (e.kind==='supermoon'?' < 360 000 km · ':e.kind==='conjunction'?type+' · ':'')+date(e.time)+' · '+civilClockFromUtc(e.time,place).slice(0,5)+' · '+Math.round(e.altitude)+'°'
          const active = visible && !!e.shower && selected === e.shower && inSeason(e,utc)
          return <div key={e.kind+e.peak} className={active ? 'framings-item sky-event is-active' : 'framings-item sky-event'}>
            <div className="framings-item__details">
              <strong className="framings-item__name">{label(e)}</strong>
              <span className="framings-item__meta"><span className="framings-item__type">{detail}</span></span>
              {s && <small className="framings-item__planning">{fr?'Pic idéal':'Ideal peak'} · {s.zhr}{s.enhanced?'+':''} {fr?'météores/h':'meteors/h'}
                {s.year>2027 || s.year<2026 ? (fr?' · projection':' · projected') : ''}</small>}
              {s && <small className="framings-item__planning">{e.altitude<=0 ? (fr?'Non visible ici au pic':'Not visible here at peak') : (fr?'Nuit du pic · ':'Peak night · ')+date(e.time)+' · '+Math.round(e.altitude)+'°'}</small>}
            </div>
            <div className="library-row-actions sky-actions">
              {i===0 && e.shower && <button className="library-toggle" data-active={active}
                onClick={()=>active ? select(undefined) : visit(e,true)}>
                {active ? (fr?'Désactiver':'Disable') : (fr?'Activer':'Enable')}
              </button>}
              <button className="library-toggle" disabled={e.altitude<=0} onClick={()=>visit(e)}>{s?(fr?'Voir le pic':'View peak'):(fr?'Voir':'View')}</button>
            </div>
          </div>
        })}
      </section>:null)}
      <p className="framings-panel__hint">{fr?'Heures locales et hauteurs estimées, hors relief et météo. Pluies automatiques à ±3 jours du pic.':'Local times and estimated altitudes excluding terrain and weather. Automatic showers within 3 days of peak.'}</p>
      <p className="framings-panel__hint"><a href="https://www.imo.net" target="_blank" rel="noreferrer">International Meteor Organization (IMO)</a> · 2026–27
        {year!==2026 && year!==2027 && (fr?' · Pluies extrapolées':' · Extrapolated showers')}</p>
    </div>
  </>
}
