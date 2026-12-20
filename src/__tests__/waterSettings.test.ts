import { expect, it } from 'vitest'
import { buildShareSearch, parseShareLink, stripShareSearch } from '../shareLink'
import { DEFAULT_WATER, WATER_TYPES, normalizeWater } from '../waterSettings'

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
