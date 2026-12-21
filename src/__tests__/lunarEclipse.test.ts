import { describe, expect, it } from 'vitest'
import { eclipseForDay, eclipsePhase } from '../eclipseTimeline'
import { earthShadow, localShadowOffset, lunarShadowAt } from '../lunarEclipse'

function localDay(start: string, lat = 28.61, lon = 77.21) {
  const ms = Date.parse(start)
  return eclipseForDay(ms, ms + 86400000, lat, lon, 0)
}

describe('lunar eclipses', () => {
  it('uses the same curved shadow for every contact, even across midnight', () => {
    const day = localDay('2025-09-07T00:00:00+05:30')!
    expect(day.body).toBe('moon')
    expect(day.kind).toBe('total')
    expect(day.contacts.map(c => c.id)).toEqual(['p1','u1','u2','peak','u3','u4','p4'])
    expect(localDay('2025-09-08T00:00:00+05:30')?.contacts).toEqual(day.contacts)
    for (const contact of day.contacts) {
      for (const delta of [-1000, 1000]) {
        const time = contact.utcMs + delta
        const s = earthShadow(time)
        const phase = s.distance >= s.penumbra + 1 ? null : s.distance >= s.umbra + 1 ?
          'penumbral' : s.distance >= s.umbra - 1 ? 'partial' : 'total'
        expect(eclipsePhase(day, time)).toBe(phase)
      }
    }
    const peak = day.contacts[3].utcMs
    // NASA GSFC LE2025Sep07T, greatest eclipse 18:11:43 UT.
    expect(Math.abs(peak - Date.parse('2025-09-07T18:11:43Z'))).toBeLessThan(60000)
    const shadow = earthShadow(peak)
    expect(shadow.covered).toBe(1)
    expect(shadow.light).toBeLessThan(.01)
    const v = localShadowOffset(shadow, 28.61, 77.21, 0)
    expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(shadow.distance, 8)
  })

  it('includes only the contacts reached during a partial eclipse', () => {
    const day = localDay('2026-08-28T00:00:00+02:00', 48.85, 2.35)!
    expect(day.kind).toBe('partial')
    expect(day.contacts.map(c => c.id)).toEqual(['p1','u1','peak','u4','p4'])
    const s = earthShadow(day.contacts[2].utcMs)
    expect(s.covered).toBeGreaterThan(.8)
    expect(s.covered).toBeLessThan(1)
    expect(day.contacts.at(-1)!.altitude).toBeLessThan(0)
  })

  it('dims a penumbral Moon without umbral coverage', () => {
    const day = localDay('2024-03-25T00:00:00-04:00', 40.71, -74)!
    expect(day.kind).toBe('penumbral')
    expect(day.contacts.map(c => c.id)).toEqual(['p1','peak','p4'])
    const s = earthShadow(day.contacts[1].utcMs)
    expect(s.covered).toBe(0)
    expect(s.light).toBeLessThan(1)
  })

  it('skips an eclipse below the horizon and leaves ordinary moons alone', () => {
    expect(localDay('2025-09-07T00:00:00-04:00', 40.71, -74)).toBeNull()
    expect(lunarShadowAt(Date.parse('2025-10-07T03:47:00Z'), 1)).toBeNull()
    expect(lunarShadowAt(Date.parse('2026-08-12T18:29:00Z'), 0)).toBeNull()
  })
})
