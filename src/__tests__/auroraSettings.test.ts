import { expect, it } from 'vitest'
import { buildShareSearch, parseShareLink, stripShareSearch } from '../shareLink'
import { defaultAurora, decodeAurora, effectiveAurora, matchesForecast } from '../auroraSettings'
import { DEFAULT_WATER } from '../waterSettings'
import { magneticSite } from '../ovation'

it('preserves the aurora and water in the same link', () => {
  for (const forecast of [false,true]) {
    const aurora = {...defaultAurora, enabled:true, forecast,
      gain:53}
    const url = buildShareSearch({lat:64,lon:-15,water:DEFAULT_WATER,aurora},'?test=1')
    expect(parseShareLink(url)).toMatchObject({aurora,water:DEFAULT_WATER})
    expect(stripShareSearch(url)).toBe('?test=1')
  }
})

it('uses the actual site even with legacy coordinate and color overrides', () => {
  const values = '5,53,0,115,0,1'
  expect(decodeAurora(values)).toEqual({...defaultAurora,enabled:true,kp:5,gain:100})
  expect(decodeAurora(values+',ff58ad,26ff91,bd488c')).toEqual(decodeAurora(values))
})

it('rejects invalid overrides and omits disabled settings', () => {
  for (const raw of ['10','4,101','4,-1','5,70,25','5,-1,0','5,40,0,500,0,1,000000,000000,000000']) {
    expect(decodeAurora(raw)).toBeUndefined()
  }
  expect(buildShareSearch({lat:1,lon:2,aurora:defaultAurora})).not.toContain('aurora')
})

it('orients the two hemispheres using the same dipole', () => {
  const utc = Date.UTC(2026,11,9)
  const north = magneticSite(60,-72.76,utc)
  const south = magneticSite(-60,107.24,utc)
  expect(north.latitude).toBeCloseTo(69.21)
  expect(north.bearing).toBeCloseTo(0)
  expect(south.latitude).toBeCloseTo(-north.latitude)
  expect(Math.abs(north.hour-south.hour)).toBeCloseTo(12)
})

it('isolates NOAA rendering from manual overrides without erasing them', () => {
  const simulated = {...defaultAurora, enabled:true, kp:7,
    gain:0}
  const forecast = {...simulated,forecast:true}
  expect(effectiveAurora(forecast)).toEqual({...defaultAurora,enabled:true,forecast:true})
  expect(effectiveAurora({...forecast,forecast:false})).toEqual(simulated)
})

it('only displays a grid during its UTC forecast minute', () => {
  const utc = Date.UTC(2026,11,20,23,59)
  expect(matchesForecast(utc-1,utc)).toBe(false)
  expect(matchesForecast(utc+59999,utc)).toBe(true)
  expect(matchesForecast(utc+60000,utc)).toBe(false)
})

it('defaults to activity peaks and shares steady mode at both Kp limits', () => {
  expect(defaultAurora.peaks).toBe(true)
  for (const kp of [0,9]) {
    const aurora = {...defaultAurora, enabled:true, peaks:false, kp, gain:81}
    expect(parseShareLink(buildShareSearch({lat:69,lon:19,aurora}))).toMatchObject({aurora})
  }
})
