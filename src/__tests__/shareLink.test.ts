import { describe, expect, it } from 'vitest'
import {
  buildShareSearch,
  formatShareUtc,
  parseShareLink,
  stripShareSearch,
} from '../shareLink'

describe('parseShareLink', () => {
  it('returns null without a valid `at`', () => {
    expect(parseShareLink('')).toBeNull()
    expect(parseShareLink('?az=120')).toBeNull()
    expect(parseShareLink('?at=abc,2')).toBeNull()
    expect(parseShareLink('?at=91,2')).toBeNull()
    expect(parseShareLink('?at=45,181')).toBeNull()
    expect(parseShareLink('?at=45')).toBeNull()
    expect(parseShareLink('?at=45,2,3')).toBeNull()
    expect(parseShareLink('?at=Infinity,2')).toBeNull()
    expect(parseShareLink('?at=1e3,2')).toBeNull()
  })

  it('round trips the panorama projection separately from the 3D projection', () => {
    const view = { lat: 45, lon: 6, panoMode: true, strip: true,
      projection: 'stereo' as const, stripProjection: 'panini' as const }
    expect(parseShareLink(buildShareSearch(view))).toEqual(view)
    expect(parseShareLink('?at=45,6&panoProj=panini')).toEqual({ lat: 45, lon: 6 })
  })

  it('requires explicit panorama mode to share the strip', () => {
    const site = { lat: 45, lon: 6 }
    expect(parseShareLink('?at=45,6&strip=1')).toEqual(site)
    expect(parseShareLink(buildShareSearch({ ...site, strip: true }))).toEqual(site)
    for (const strip of [true, undefined]) {
      const view = { ...site, panoMode: true, strip }
      expect(parseShareLink(buildShareSearch(view))).toEqual(view)
    }
  })

  it('parses a full link', () => {
    const s = parseShareLink(
      '?at=28.7542,-17.8845&h=2.5&az=270&pitch=-8&fov=120&proj=stereo&t=2026-06-15T21:30Z&lens=20&map=large',
    )
    expect(s).toEqual({
      lat: 28.7542,
      lon: -17.8845,
      eyeHeightM: 2.5,
      azimuthDeg: 270,
      pitchDeg: -8,
      stageVfovDeg: 120,
      projection: 'stereo',
      utcMs: Date.UTC(2026, 5, 15, 21, 30),
      focalMm: 20,
      map: 'large',
    })
  })

  it('drops invalid optional fields instead of clamping them', () => {
    const s = parseShareLink(
      '?at=45,6&h=0.2&az=NaN&pitch=120&fov=500&proj=fisheye&t=2026-06-15&lens=5&map=side',
    )
    expect(s).toEqual({ lat: 45, lon: 6 })
  })

  it('normalizes azimuth into [0, 360)', () => {
    expect(parseShareLink('?at=45,6&az=-90')?.azimuthDeg).toBe(270)
    expect(parseShareLink('?at=45,6&az=720')?.azimuthDeg).toBe(0)
  })

  it('rejects out-of-range dates', () => {
    expect(parseShareLink('?at=45,6&t=1500-01-01T00:00Z')?.utcMs).toBeUndefined()
    expect(parseShareLink('?at=45,6&t=2026-13-40T99:99Z')?.utcMs).toBeUndefined()
  })
})

describe('buildShareSearch', () => {
  it('round-trips through parseShareLink', () => {
    const state = {
      lat: 28.754213,
      lon: -17.884512,
      eyeHeightM: 1.7,
      azimuthDeg: 271.34,
      pitchDeg: -7.96,
      stageVfovDeg: 185,
      projection: 'stereo' as const,
      utcMs: Date.UTC(2026, 5, 15, 21, 30, 42),
      focalMm: 24,
      map: 'mini' as const,
    }
    const parsed = parseShareLink(buildShareSearch(state))
    expect(parsed).toEqual({
      ...state,
      azimuthDeg: 271.3,
      pitchDeg: -8,
      utcMs: Date.UTC(2026, 5, 15, 21, 30),
    })
  })

  it('keeps debug params and replaces stale share fields', () => {
    const out = buildShareSearch(
      { lat: 1, lon: 2, azimuthDeg: 90 },
      '?stereoDebug=1&at=9,9&pitch=5&localHalo=0',
    )
    const params = new URLSearchParams(out)
    expect(params.get('stereoDebug')).toBe('1')
    expect(params.get('localHalo')).toBe('0')
    expect(params.get('at')).toBe('1,2')
    expect(params.get('az')).toBe('90')
    expect(params.has('pitch')).toBe(false)
  })

  it('formats minute-precision UTC', () => {
    expect(formatShareUtc(Date.UTC(2026, 0, 2, 3, 4, 59))).toBe('2026-01-02T03:04Z')
  })
})

describe('stripShareSearch', () => {
  it('removes share fields only', () => {
    expect(stripShareSearch('?at=1,2&az=3&stereoDebug=1')).toBe('?stereoDebug=1')
    expect(stripShareSearch('?at=1,2&map=large')).toBe('')
  })
})
