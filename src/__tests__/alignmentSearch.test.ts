import { describe, expect, it, vi } from 'vitest'
import { Body, Illumination, MoonPhase } from 'astronomy-engine'
import { findAlignments, sampleAlignmentHorizon, searchAlignments, type AlignmentQuery } from '../alignmentSearch'
import { SOLAR_SYSTEM_OBJECTS } from '../celestialObjects/solarSystem'
import { objectHorizontalAt } from '../celestialObjects/position'
import type { CelestialObject } from '../celestialObjects/types'
import { sunAltitudeDegAt } from '../solarPosition'

// Vite injects React Refresh into LocaleContext in development. It needs a
// window, so the worker must never load the UI translation module.
vi.mock('../i18n', () => { throw new Error('Alignment worker imported UI translations') })

const m31: CelestialObject = {
  id: 'dso:NGC0224', name: 'M31', aliases: [], type: 'galaxy', catalogIds: {},
  raHours: 0.7123, decDeg: 41.269, mag: 3.4, constellation: 'Andromeda',
}
const start = Date.UTC(2026, 9, 17)
const day = 86400000
const site = { lat: -39.4, lon: 174.1, elevationM: 100, az: 0, alt: 9, meters: 15000, horizons: [9, 9, 9] }
const query: AlignmentQuery = {
  site, object: m31, start, end: start + day * 3, light: 'night',
  tolerance: 0.05, offset: 0.3, vertical: 0.1,
}

describe('alignment search', () => {
  it('explains a low M31 pass relative to the lower edge and landscape point', () => {
    const result = searchAlignments({ ...query, start: Date.UTC(2026, 10, 16), end: Date.UTC(2026, 10, 19),
      site: { ...site, lat: -39.413, lon: 174.08, az: 354.4, alt: 9.16, meters: 13100 },
      tolerance: 0.5, vertical: 0.5, offset: 0.5 })
    expect(result.hits).toEqual([])
    expect(result.diagnostic?.reason).toBe('low')
    if (result.diagnostic && 'gap' in result.diagnostic) {
      expect(result.diagnostic.above).toBeCloseTo(-0.12, 1)
      expect(result.diagnostic.gap).toBeCloseTo(-result.diagnostic.above)
    }
  })

  it('reports the last filter reached, without changing valid passes', () => {
    expect(searchAlignments(query).diagnostic).toBeUndefined()
    expect(searchAlignments({ ...query, site: { ...site, az: 180 } }).diagnostic?.reason).toBe('azimuth')
    expect(searchAlignments({ ...query, offset: 0 }).diagnostic?.reason).toBe('high')
    expect(searchAlignments({ ...query, site: { ...site, horizons: [12] } }).diagnostic?.reason).toBe('relief')
    expect(searchAlignments({ ...query, light: 'blue' }).diagnostic?.reason).toBe('light')
    expect(searchAlignments({ ...query, maxMoonIlluminationPct: 0 }).diagnostic?.reason).toBe('moon')
  })

  it('resolves narrow north crossings across midnight without duplicates', () => {
    const hits = findAlignments(query)
    expect(hits).toHaveLength(3)
    for (const hit of hits) {
      expect(hit.utc).toBeGreaterThanOrEqual(start)
      expect(hit.utc).toBeLessThan(query.end)
      expect(Math.abs(hit.deltaAz)).toBeLessThan(0.005)
      expect(hit.above).toBeGreaterThan(0.2)
      expect(hit.above).toBeLessThan(0.4)
      expect(hit.sun).toBeLessThanOrEqual(-18)
    }
    expect(hits[1]!.utc - hits[0]!.utc).toBeCloseTo(86164000, -4)
  })

  it('filters passes by lunar illumination, apparent horizon and separation', () => {
    const month = { ...query, end: start + 30 * day }
    const all = findAlignments(month)
    const moon = SOLAR_SYSTEM_OBJECTS.find(o => o.type === 'moon')!
    for (const hit of all) {
      const date = new Date(hit.utc)
      const pos = objectHorizontalAt(moon, site.lat, site.lon, site.elevationM, hit.utc)!
      expect(hit.moonBelow).toBe(pos.altitudeDeg < 0)
      expect(hit.illuminationFraction).toBeCloseTo(Illumination(Body.Moon, date).phase_fraction, 8)
      expect(hit.waxing).toBe(MoonPhase(date) < 180)
      expect(hit.moonSeparationDeg).toBeGreaterThan(0)
      expect(hit.moonSeparationDeg).toBeLessThan(180)
    }
    for (const filter of [
      { minMoonIlluminationPct: 90 },
      { maxMoonIlluminationPct: 50 },
      { minMoonIlluminationPct: 25, maxMoonIlluminationPct: 75 },
      { minMoonSeparationDeg: 90 }, { moonBelowOnly: true },
    ]) {
      const hits = findAlignments({ ...month, ...filter })
      expect(hits.length).toBeGreaterThan(0)
      expect(hits.length).toBeLessThan(all.length)
      expect(hits).toEqual(all.filter(hit =>
        hit.illuminationFraction * 100 >= (filter.minMoonIlluminationPct ?? 0) &&
        hit.illuminationFraction * 100 <= (filter.maxMoonIlluminationPct ?? 100) &&
        hit.moonSeparationDeg! >= (filter.minMoonSeparationDeg ?? 0) &&
        (!filter.moonBelowOnly || hit.moonBelow)))
    }
  })

  it('rejects terrain occultation, incorrect heights and incompatible lighting', () => {
    expect(findAlignments({ ...query, site: { ...site, foregroundBlocked: true } })).toEqual([])
    expect(findAlignments({ ...query, site: { ...site, horizons: [12, 12, 12] } })).toEqual([])
    expect(findAlignments({ ...query, offset: 1 })).toEqual([])
    expect(findAlignments({ ...query, light: 'blue' })).toEqual([])
  })

  it.each(['sun', 'moon'])('recovers a known %s pass within a second', body => {
    const object = SOLAR_SYSTEM_OBJECTS.find(o => o.type === body)!
    const utc = start + 3_437_000
    const p = objectHorizontalAt(object, site.lat, site.lon, site.elevationM, utc)!
    const hits = findAlignments({ ...query, object, light: 'any', end: start + 7200000,
      site: { ...site, az: p.azimuthDeg, alt: p.altitudeDeg - 0.3, horizons: [-90, -90] } })
    expect(hits).toHaveLength(1)
    expect(hits[0]!.utc).toBe(utc)
    expect(hits[0]!.moonSeparationDeg === null).toBe(body === 'moon')
    expect(hits[0]!.sun).toBeCloseTo(sunAltitudeDegAt(site.lat, site.lon, site.elevationM, utc))
  })

  it('accounts for a foreground ridge and the exact summit distance', () => {
    const eye = { x: 0, y: 1, z: 0 }
    const ridge = (_: number, north: number) => north > 995 && north < 1005 ? 101 : 1
    expect(sampleAlignmentHorizon(ridge, eye, 0, 5000, 10000)).toBeGreaterThan(5.6)
    expect(sampleAlignmentHorizon(ridge, eye, 90, 5000, 10000)).toBe(0)
    const peak = (_: number, north: number) => north === 4321 ? 433.1 : 1
    expect(sampleAlignmentHorizon(peak, eye, 0, 4321, 10000)).toBeCloseTo(5.71)
  })
})
