import { useMemo, useState } from 'react'
import type { SkySite } from './skySearch'
import { bodyToHorizontal, objectHorizontalAt, type CelestialObject } from './celestialObjects'
import { useLocale } from './i18n'
import { showerAt } from './meteorShowers'
import type { SkyEvent } from './skyEvents'
import { civilClockFromUtc } from './timeZone'
import { bearingToCardinal } from './viewCompass'

const hour = 3600000

export function DirectionFilter({value,onChange}:{value:number;onChange:(sector:number)=>void}) {
  const [expanded,setExpanded] = useState(false)
  const fr = useLocale().locale==='fr'
  const labels = fr ? ['Tout','Nord','Est','Sud','Ouest'] : ['All','North','East','South','West']
  return <div className="sky-filter">
    <button type="button" className="sky-filter-toggle" aria-expanded={expanded}
      aria-label={'Direction · '+labels[value]} onClick={()=>setExpanded(!expanded)}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5"/><path d="M16.5 7.5 14 14l-6.5 2.5L10 10Z"/>
      </svg>
      {value>0 && labels[value]}
    </button>
    {expanded && <div className="sky-sectors">{labels.map((label,i)=>
      <button key={i} type="button" aria-pressed={i===value} onClick={()=>{onChange(i);setExpanded(false)}}>{label}</button>)}</div>}
  </div>
}

export function SkyBearing({alt,az,blocked=false}:{alt:number;az:number;blocked?:boolean}) {
  const fr = useLocale().locale==='fr'
  const cardinal = fr ? bearingToCardinal(az) : bearingToCardinal(az).replaceAll('O','W')
  const note = alt<0 ? (fr?'Sous l’horizon':'Below horizon') : blocked ? (fr?'Derrière le relief':'Behind terrain') : ''
  const degrees = Math.round(az)%360+'°'
  return <span className={'sky-bearing'+(note?' is-hidden':alt<10?' is-low':'')} title={cardinal+' · '+degrees}>
    <span>{cardinal} · <strong>{alt>0?'+':''}{Math.round(alt)}°</strong></span>
    {note && <small>{note}</small>}
  </span>
}

type CurveProps = SkySite & {target:CelestialObject | SkyEvent; utc:number; large?:boolean}

// Keep the samples stable while the playhead moves within the same hour.
export function AltitudeCurve({target,utc,lat,lon,elevationM,large=false}:CurveProps) {
  const fr = useLocale().locale==='fr'
  const event = 'kind' in target
  const center = event ? target.time : Math.floor(utc/hour)*hour
  const span = (event ? 4 : 12)*hour
  const start = center-span/2
  const samples = useMemo(()=>{
    const count = large ? 48 : 16
    return Array.from({length:count+1},(_,i)=>{
      const time = start + i*span/count
      if ('kind' in target) {
        if (target.shower) return showerAt(target.shower,time,lat,lon).altitudeDeg
        return bodyToHorizontal(target.body!,lat,lon,0,time).altitudeDeg
      }
      return objectHorizontalAt(target,lat,lon,elevationM,time)?.altitudeDeg ?? 0
    })
  },[target,lat,lon,elevationM,start,span,large])
  const y = (h:number)=> 84-Math.max(-12,h)*.86
  const x = event ? .5 : (utc-start)/span
  const at = x*(samples.length-1)
  const i = Math.floor(at)
  const height = samples[i]!+(samples[i+1]!-samples[i]!)*(at-i)
  const points = samples.map((h,n)=>n*300/(samples.length-1)+','+y(h)).join(' ')
  return <span className={'sky-curve'+(large?' sky-curve--large':'')} aria-hidden={!large}
    title={event && target.shower ? (fr?'Hauteur du radiant':'Radiant altitude') : (fr?'Hauteur':'Altitude')}>
    <span className="sky-plot">
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">
        {large && <path d="M0 24H300 M0 54H300" stroke="currentColor" opacity=".18" strokeDasharray="3 5"/>}
        <path d="M0 84H300" stroke="currentColor" opacity=".32"/>
        <polygon points={'0,100 '+points+' 300,100'} fill="currentColor" opacity=".09"/>
        <polyline points={points} fill="none" vectorEffect="non-scaling-stroke" stroke="currentColor" strokeWidth="1.6"/>
        <path d={'M'+x*300+' 0v100'} stroke="currentColor" opacity=".48" vectorEffect="non-scaling-stroke"/>
      </svg>
      <i style={{left:x*100+'%',top:y(height)+'%'}}/>
    </span>
    {large && <span className="sky-axis">{[0,1,2,3,4].map(n=>
      <span key={n}>{civilClockFromUtc(start+n*span/4,{lat,lon}).slice(0,5)}</span>)}</span>}
  </span>
}
