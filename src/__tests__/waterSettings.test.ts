import { expect, it } from 'vitest'
import { buildShareSearch, parseShareLink, stripShareSearch } from '../shareLink'
import { DEFAULT_WATER, WATER_TYPES, decodeWater, encodeWater, normalizeWater } from '../waterSettings'

it('keeps existing links and saved preferences at the default satellite influence', () => {
  const legacy = '1.auto.3.110.35.40.0.25'
  const water = normalizeWater({reflection:40})
  expect(water.satellite).toBe(100)
  expect(decodeWater(legacy)).toEqual(water)
  expect(decodeWater(legacy+'.100')).toEqual(water)
  expect(decodeWater(legacy+'.74')?.satellite).toBe(74)
  expect(normalizeWater({satellite:60}).satellite).toBe(60)
  expect(encodeWater(water)).toBe(legacy)
  for (const invalid of [-1, 101, 2.5, NaN]) {
    expect(normalizeWater({satellite:invalid})).toEqual(DEFAULT_WATER)
    expect(decodeWater(legacy+'.'+invalid)).toBeUndefined()
  }
})

it.each([0, 37, 100])('shares satellite influence at %i percent', satellite => {
  const water = {...DEFAULT_WATER, satellite}
  expect(parseShareLink(buildShareSearch({lat:45, lon:6, water}, ''))?.water).toEqual(water)
})

it('preserves water settings in shared views, including disabled water', () => {
  for (const type of WATER_TYPES) {
    const water = {...DEFAULT_WATER, type, wet: 94, enabled: type !== 'river'}
    const url = buildShareSearch({lat: 45, lon: 6, water}, '?debug=yes')
    expect(parseShareLink(url)?.water).toEqual(water)
    expect(stripShareSearch(url)).toBe('?debug=yes')
  }
})

it('rejects invalid links without overriding local preferences', () => {
  for (const value of ['', '0', '1.fog.0.0.0.0.0.25', '1.auto.21.1.1.1.1.50']) {
    expect(parseShareLink('?at=45,6&waterView='+value)?.water).toBeUndefined()
  }
  expect(normalizeWater({quality:500, type:'fog', reflection:Infinity, wet:-1})).toEqual(DEFAULT_WATER)
})
