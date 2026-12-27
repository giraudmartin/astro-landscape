import { describe, expect, it } from 'vitest'
import { solarEclipse, visibleSolarFraction } from '../solarEclipse'
import { sampleMoonSkyAt } from '../skySamples'
import { eclipseForDay, eclipsePhase, eclipseStopTimes } from '../eclipseTimeline'
import { eclipseTimelineColor } from '../dayLight'

function at(latitude: number, longitude: number, utc: string) {
  return solarEclipse(sampleMoonSkyAt({
    latitude, longitude, elevationMeters: 0, utcMs: Date.parse(utc),
  }))
}

describe('solar eclipse lighting', () => {
  it('moves the umbra from southwest to northeast across Dallas', () => {
    const cone = (time: string) => sampleMoonSkyAt({
      latitude: 32.78, longitude: -96.8, elevationMeters: 0,
      utcMs: Date.parse('2024-04-08T' + time + 'Z'),
    }).umbra!
    const before = cone('18:39:50')
    const middle = cone('18:42:37')
    const after = cone('18:45:20')
    expect(before.offsetKm.x).toBeLessThan(0)
    expect(before.offsetKm.z).toBeGreaterThan(0)
    expect(after.offsetKm.x).toBeGreaterThan(0)
    expect(after.offsetKm.z).toBeLessThan(0)
    expect(middle.offsetKm.length()).toBeLessThan(middle.radiusKm)
    for (const c of [before, after]) {
      expect(c.offsetKm.length()).toBeGreaterThan(c.radiusKm)
      expect(c.offsetKm.dot(c.axis)).toBeCloseTo(0)
    }
    expect(cone('22:00:00')).toBeUndefined()
    expect(sampleMoonSkyAt({
      latitude: 35.08, longitude: -106.65, elevationMeters: 0,
      utcMs: Date.parse('2023-10-14T16:36:54Z'),
    }).umbra).toBeUndefined()
  })

  it('handles contact, concentric discs and a partial overlap', () => {
    expect(visibleSolarFraction(2, 1)).toBe(1)
    expect(visibleSolarFraction(0, 1)).toBe(0)
    expect(visibleSolarFraction(0, 0.9)).toBeCloseTo(0.19)
    expect(visibleSolarFraction(1, 1)).toBeCloseTo(0.609, 3)
  })

  it('reaches totality in Dallas and restores daylight afterwards', () => {
    expect(at(32.78, -96.8, '2024-04-08T18:42:37Z')).toEqual({ light: 0, proximity: 1 })
    expect(at(32.78, -96.8, '2024-04-09T18:42:37Z')).toEqual({ light: 1, proximity: 0 })
  })

  it('keeps sunlight during annular and partial eclipses', () => {
    const ring = at(35.08, -106.65, '2023-10-14T16:36:54Z')
    const partial = at(40.71, -74, '2024-04-08T19:25:34Z')
    expect(ring.light).toBeCloseTo(0.103, 2)
    expect(partial.light).toBeCloseTo(0.101, 2)
  })
})

describe('local eclipse timeline', () => {
  it('keeps the normal gradient outside the eclipse and darkens it with coverage', () => {
    const base = '#afcfe0'
    expect(eclipseTimelineColor(base, 1)).toBe(base)
    const brightness = (light: number) => {
      const color = eclipseTimelineColor(base, light)
      return [1, 3, 5].reduce((sum, i) => sum + parseInt(color.slice(i, i + 2), 16), 0)
    }
    expect(brightness(1)).toBeGreaterThan(brightness(0.5))
    expect(brightness(0.5)).toBeGreaterThan(brightness(0.1))
    expect(brightness(0.1)).toBeGreaterThan(brightness(0))
  })

  it('samples the short Burgos totality even on a 16-hour timeline', () => {
    const start = Date.parse('2026-08-12T08:00:00Z')
    const end = start + 16 * 3600000
    const day = eclipseForDay(start, end, 42.343, -3.697, 860)!
    const times = eclipseStopTimes(day, start, end)
    for (const contact of day.contacts) expect(times).toContain(contact.utcMs)
    const peak = day.contacts[2].utcMs
    expect(eclipseStopTimes(day, peak - 1000, peak + 1000)).toEqual([peak])
  })

  it.each([
    ['2026-08-12', 42.343, -3.697, 860, 'total'],
    ['2024-04-08', 32.78, -96.8, 0, 'total'],
    ['2023-10-14', 35.08, -106.65, 0, 'annular'],
    ['2024-04-08', 40.71, -74, 0, 'partial'],
  ] as const)('matches the rendered contacts at %s, latitude %s', (date, latitude, longitude, elevationMeters, kind) => {
    const start = Date.parse(date)
    const day = eclipseForDay(start, start + 86400000, latitude, longitude, elevationMeters)!
    expect(day.kind).toBe(kind)
    expect(day.contacts.map(c => c.id)).toEqual(kind === 'partial'
      ? ['c1', 'peak', 'c4'] : ['c1', 'c2', 'peak', 'c3', 'c4'])
    for (const contact of day.contacts) {
      for (const offset of [-1000, 1000]) {
        const utcMs = contact.utcMs + offset
        const s = sampleMoonSkyAt({ latitude, longitude, elevationMeters, utcMs })
        const { light } = solarEclipse(s)
        const rendered = light === 1 ? null : light === 0 ? 'total' :
          s.separationDeg + s.angularDiameterDeg / 2 < s.sunRadiusDeg ? 'annular' : 'partial'
        expect(rendered, contact.id + ' at ' + s.datetimeUtc).toBe(eclipsePhase(day, utcMs))
      }
    }
  })

  it('omits the legend on ordinary days, including new moons', () => {
    for (const date of ['2026-08-20', '2026-09-11']) {
      const start = Date.parse(date)
      expect(eclipseForDay(start, start + 86400000, 42.343, -3.697, 860)).toBeNull()
    }
  })
})
