import {
  Body, GeoMoon, KM_PER_AU, MakeTime, Observer, PairLongitude, Search,
  SearchLocalSolarEclipse, SearchLunarEclipse, SearchMoonPhase, SearchRelativeLongitude,
} from 'astronomy-engine'
import { bodyToHorizontal } from './celestialObjects/position'
import { annualPeak, bestNight, season, showerAt, showers, type Shower } from './meteorShowers'

const day = 86400000
export type SkyEvent = {
  kind: 'meteor' | 'solar' | 'lunar' | 'opposition' | 'conjunction' | 'supermoon'
  peak: number
  time: number
  body?: Body
  shower?: Shower
  altitude: number
  azimuth: number
}

export function showerEvents(year:number, lat:number, lon:number): SkyEvent[] {
  return showers.map(shower=>{
    const peak = annualPeak(shower,year)
    const time = bestNight(shower,peak,lat,lon)
    const pos = showerAt(shower,time,lat,lon)
    return {kind:'meteor',shower,time,peak,altitude:pos.rate ? pos.altitudeDeg : -1,azimuth:pos.azimuthDeg}
  })
}

// Find a nearby observable instant, keeping the astronomical peak separate.
export function skyEvents(year:number, lat:number, lon:number): SkyEvent[] {
  const events = showerEvents(year,lat,lon)
  const start = Date.UTC(year,0,1)
  const end = Date.UTC(year+1,0,1)
  const observer = new Observer(lat,lon,0)
  const position = (body:Body,time:number) => bodyToHorizontal(body,lat,lon,0,time)
  function add(kind:SkyEvent['kind'], body:Body, peak:number, from:number, until:number) {
    let time = peak
    let best = -Infinity
    const eclipse = kind==='lunar' || kind==='solar'
    const step = eclipse ? 60000 : 1800000
    if (eclipse && position(body,peak).altitudeDeg>0) best=0
    for (let t=from;t<=until && !(eclipse && best===0);t+=step) {
      const alt = position(body,t).altitudeDeg
      if (alt<=0 || (kind==='conjunction' && position(Body.Moon,t).altitudeDeg<=0)) continue
      if (!eclipse && position(Body.Sun,t).altitudeDeg>-6) continue
      const score = eclipse ? -Math.abs(t-peak) : alt-100*Math.abs(t-peak)/day
      if (score>best) { best=score; time=t }
    }
    if (!Number.isFinite(best)) return
    const pos = position(body,time)
    events.push({kind,body,time,peak,altitude:pos.altitudeDeg,azimuth:pos.azimuthDeg})
  }
  for (let cursor=start;cursor<end;) {
    const e = SearchLocalSolarEclipse(new Date(cursor),observer)
    const peak = +e.peak.time.date
    if (peak>=end) break
    add('solar',Body.Sun,peak,+e.partial_begin.time.date,+e.partial_end.time.date)
    cursor = peak+day
  }
  for (let cursor=start;cursor<end;) {
    const e = SearchLunarEclipse(new Date(cursor))
    const peak = +e.peak.date
    if (peak>=end) break
    add('lunar',Body.Moon,peak,peak-e.sd_penum*60000,peak+e.sd_penum*60000)
    cursor = peak+day
  }
  for (const body of [Body.Mars,Body.Jupiter,Body.Saturn,Body.Uranus,Body.Neptune]) {
    const peak = +SearchRelativeLongitude(body,0,new Date(start)).date
    if (peak<end) add('opposition',body,peak,peak-day/2,peak+day/2)
  }
  for (let cursor=start;cursor<end;) {
    const full = SearchMoonPhase(180,new Date(cursor),32)
    if (!full || +full.date>=end) break
    const peak = +full.date
    // Explicit distance cutoff for this informal category.
    if (GeoMoon(full).Length()*KM_PER_AU<360000) add('supermoon',Body.Moon,peak,peak-day/2,peak+day/2)
    cursor = peak+day
  }
  for (const body of [Body.Jupiter,Body.Saturn,Body.Venus]) {
    const delta = (t:ReturnType<typeof MakeTime>) => (PairLongitude(Body.Moon,body,t)+180)%360-180
    let a = MakeTime(new Date(start))
    for (let cursor=start;cursor<end;cursor+=5*day) {
      const b = MakeTime(new Date(Math.min(cursor+5*day,end)))
      if (delta(a)<0 && delta(b)>=0) {
        const match = Search(delta,a,b)
        if (match) {
          const peak = +match.date
          add('conjunction',body,peak,peak-day/6,peak+day/6)
        }
      }
      a=b
    }
  }
  return events.sort((a,b)=>a.peak-b.peak)
}

export function inSeason(event:SkyEvent,utc:number) {
  if (!event.shower) return false
  const {start,end} = season(event.shower,event.peak)
  return utc>=start && utc<end
}
