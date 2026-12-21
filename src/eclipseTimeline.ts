import { Body, EclipseKind, Equator, Horizon, MoonPhase, Observer, SearchLocalSolarEclipse, SearchLunarEclipse } from 'astronomy-engine'
import { earthShadow } from './lunarEclipse'

export type EclipseContact = {
  id: 'c1' | 'c2' | 'peak' | 'c3' | 'c4' | 'p1' | 'u1' | 'u2' | 'u3' | 'u4' | 'p4'
  utcMs: number
  altitude: number
}

function lunarDay(start: number, end: number, observer: Observer) {
  const event = SearchLunarEclipse(new Date(start - 86400000))
  const peak = +event.peak.date
  if (peak - event.sd_penum * 60000 >= end || peak + event.sd_penum * 60000 < start) return null
  const altitude = (ms: number) => {
    const date = new Date(ms)
    const eq = Equator(Body.Moon, date, observer, true, true)
    return Horizon(date, observer, eq.ra, eq.dec, 'normal').altitude
  }
  // The library reports averaged semi-durations. Solve each limb crossing
  // separately so clicking a contact matches the geometry on the globe.
  const contacts: EclipseContact[] = [{ id: 'peak', utcMs: peak, altitude: altitude(peak) }]
  function pair(first: EclipseContact['id'], last: EclipseContact['id'], radius: 'umbra' | 'penumbra', limb: number) {
    for (const sign of [-1, 1]) {
      let inside = peak
      let outside = peak + sign * 4 * 3600000
      while (Math.abs(outside - inside) > 100) {
        const mid = Math.round((inside + outside) / 2)
        const s = earthShadow(mid)
        if (s.distance < s[radius] + limb) inside = mid
        else outside = mid
      }
      contacts.push({ id: sign < 0 ? first : last, utcMs: inside, altitude: altitude(inside) })
    }
  }
  pair('p1', 'p4', 'penumbra', 1)
  if (event.sd_partial > 0) pair('u1', 'u4', 'umbra', 1)
  if (event.sd_total > 0) pair('u2', 'u3', 'umbra', -1)
  contacts.sort((a, b) => a.utcMs - b.utcMs)
  const from = Math.max(start, contacts[0].utcMs)
  const until = Math.min(end - 1, contacts[contacts.length - 1].utcMs)
  if (from > until) return null
  let visible = false
  for (let ms = from; ms <= until; ms += 10 * 60000) {
    if (altitude(ms) >= -0.25) { visible = true; break }
  }
  if (!visible && altitude(until) < -0.25) return null
  const kind = event.sd_total ? 'total' : event.sd_partial ? 'partial' : 'penumbral'
  return { body: 'moon', contacts, kind } as const
}

export function eclipseForDay(start: number, end: number, lat: number, lon: number, elevation: number) {
  if (![start, end, lat, lon, elevation].every(Number.isFinite)) return null
  // Only search close to new moon. Include contacts across local midnight.
  const phase = MoonPhase(new Date((start + end) / 2))
  if (Math.abs(phase - 180) <= 16) return lunarDay(start, end, new Observer(lat, lon, elevation))
  if (Math.min(phase, 360 - phase) > 16) return null
  const event = SearchLocalSolarEclipse(new Date(start - 86400000), new Observer(lat, lon, elevation))
  if (+event.partial_begin.time.date >= end || +event.partial_end.time.date < start) return null
  const contacts: EclipseContact[] = []
  function add(id: EclipseContact['id'], contact: typeof event.peak | undefined) {
    if (contact) contacts.push({ id, utcMs: +contact.time.date, altitude: contact.altitude })
  }
  add('c1', event.partial_begin)
  add('c2', event.total_begin)
  add('peak', event.peak)
  add('c3', event.total_end)
  add('c4', event.partial_end)
  const kind = event.kind === EclipseKind.Total ? 'total' :
    event.kind === EclipseKind.Annular ? 'annular' : 'partial'
  return { body: 'sun', contacts, kind } as const
}

export type EclipseDay = ReturnType<typeof eclipseForDay>

// Add stops around the short central phase even when the ordinary altitude
// samples are many minutes apart. Keep the altitude chart's regular grid.
export function eclipseStopTimes(day: NonNullable<EclipseDay>, start: number, end: number) {
  const times = new Set<number>()
  for (const contact of day.contacts) {
    for (const offset of [-180, -60, -15, 0, 15, 60, 180]) {
      const time = contact.utcMs + offset * 1000
      if (time >= start && time <= end) times.add(time)
    }
  }
  return [...times]
}

export function eclipsePhase(day: EclipseDay, time: number) {
  if (!day) return null
  const { contacts } = day
  if (time < contacts[0].utcMs || time > contacts[contacts.length - 1].utcMs) return null
  if (day.body === 'moon') {
    if (contacts.length === 7 && time >= contacts[2].utcMs && time <= contacts[4].utcMs) return 'total'
    if (contacts.length >= 5 && time >= contacts[1].utcMs && time <= contacts[contacts.length - 2].utcMs) return 'partial'
    return 'penumbral'
  }
  if (contacts.length === 5 && time >= contacts[1].utcMs && time <= contacts[3].utcMs) return day.kind
  return 'partial'
}
