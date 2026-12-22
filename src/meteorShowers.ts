import { Body, SearchSunLongitude } from 'astronomy-engine'
import { bodyToHorizontal, j2000ToHorizontal } from './celestialObjects/position'

// IMO 2026 tables 5–6. Solar longitude (J2000), activity offsets in days,
// radiant at maximum, approximate daily drift, entry speed and peak ZHR.
export const showers = [
  { fr:'Quadrantides', en:'Quadrantids', solar:283.15, before:6, after:9, ra:230, dec:49, dx:.6, dy:-.2, speed:41, zhr:80, width:.45 },
  { fr:'Lyrides', en:'Lyrids', solar:32.32, before:8, after:8, ra:271, dec:34, dx:1.05, dy:0, speed:49, zhr:18, width:1.2 },
  { fr:'Perséides', en:'Perseids', solar:140, before:27, after:11, ra:48, dec:58, dx:1.25, dy:.15, speed:59, zhr:100, width:2.6 },
  { fr:'Orionides', en:'Orionids', solar:208, before:19, after:17, ra:95, dec:16, dx:1, dy:.1, speed:66, zhr:20, width:4 },
  { fr:'Léonides', en:'Leonids', solar:235.27, before:11, after:13, ra:152, dec:22, dx:1, dy:-.4, speed:71, zhr:15, width:1.5 },
  { fr:'Géminides', en:'Geminids', solar:262.2, before:10, after:6, ra:112, dec:33, dx:1, dy:0, speed:35, zhr:150, width:1.5 },
  { fr:'Ursides', en:'Ursids', solar:270.7, before:5, after:4, ra:217, dec:76, dx:0, dy:0, speed:33, zhr:10, width:1 },
]
export type Shower = typeof showers[number]
const day = 86400000
const peaks = new Map<number, number>()
export function annualPeak(s: Shower, year: number) {
  const key = year * 360 + s.solar
  if (!peaks.has(key)) {
    // Convert the catalog longitude to the equinox of date.
    const approxDay = ((s.solar + 80) % 360) * 365.2422 / 360
    const start = new Date(Date.UTC(year, 0, 1) + (approxDay - 12) * day)
    const peak = SearchSunLongitude(s.solar + .01397 * (year - 2000), start, 24)
    if (!peak) throw new Error('Missing solar longitude')
    peaks.set(key, peak.date.getTime())
  }
  return peaks.get(key)!
}

export function peakFor(s: Shower, utc: number) {
  const year = new Date(utc).getUTCFullYear()
  const peak = annualPeak(s, year)
  const offset = Math.round((utc - peak) / (365.2422 * day))
  return offset ? annualPeak(s, year+offset) : peak
}

// IMO working lists, table 5. Enhanced years are not repeated in later seasons.
export function season(s: Shower, peak:number) {
  const year = new Date(peak).getUTCFullYear()
  const enhanced = year===2027 && ['Quadrantids','Perseids','Leonids'].includes(s.en)
  const zhr = year===2027 && s.en==='Perseids' ? 110 : s.zhr
  const anchor = new Date(annualPeak(s,2026))
  function boundary(offset:number) {
    const date = new Date(anchor.getTime()+offset*day)
    return Date.UTC(year+date.getUTCFullYear()-2026,date.getUTCMonth(),date.getUTCDate())
  }
  return {year,enhanced,zhr,start:boundary(-s.before),end:boundary(s.after+1)}
}

export function activity(s:Shower, days:number) {
  return 2 ** (-Math.abs(days)/s.width)
}

export function showerAt(s: Shower, utc: number, lat: number, lon: number) {
  const peak = peakFor(s, utc)
  const days = (utc - peak) / day
  const {start,end,zhr} = season(s,peak)
  const active = utc>=start && utc<end
  const offset = active ? days : 0
  const pos = j2000ToHorizontal((s.ra + offset*s.dx)/15, s.dec + offset*s.dy, lat, lon, 0, utc)
  const sun = bodyToHorizontal(Body.Sun, lat, lon, 0, utc).altitudeDeg
  // Illustrative half-widths and twilight fade, not measured hourly rates.
  const darkness = Math.min(1, Math.max(0, (-sun-6)/12))
  const height = Math.max(0, Math.sin(pos.altitudeDeg * Math.PI/180))
  const rate = active ? zhr * activity(s,days) * darkness * height / 60 : 0
  return { ...pos, peak, rate, active, darkness, speed:s.speed }
}

export function bestNight(s: Shower, utc: number, lat: number, lon: number) {
  const peak = peakFor(s, utc)
  let best = peak
  let max = -1
  for (let i=-48; i<=48; i++) {
    const time = peak + i*1800000
    const state = showerAt(s, time, lat, lon)
    const score = state.rate - Math.abs(i)*1e-7
    if (score > max) { best = time; max = score }
  }
  return best
}
