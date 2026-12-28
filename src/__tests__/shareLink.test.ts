import { describe, expect, it } from 'vitest'
import { shareStateFromView } from '../shareLinkSync'
import {
  buildShareSearch,
  formatShareUtc,
  parseShareLink,
  stripShareSearch,
} from '../shareLink'

describe('parseShareLink', () => {
  it('only shares active naked-eye mode and clears stale flags', () => {
    const site = { lat: 45, lon: 6 }
    const url = buildShareSearch({ ...site, nakedEye: true }, '?debug=1')
    expect(new URLSearchParams(url).get('nakedEye')).toBe('1')
    expect(parseShareLink(url)).toEqual({ ...site, nakedEye: true })
    expect(buildShareSearch({ ...site, nakedEye: false }, url)).not.toContain('nakedEye')
    expect(parseShareLink('?at=45,6&nakedEye=0')).toEqual(site)
    expect(stripShareSearch(url)).toBe('?debug=1')
  })

  it('keeps a landmark and celestial target independently', () => {
    const site = { lat: -39.4, lon: 174.1, targetId: 'dso:NGC0224' }
    const landmark = { lat: -39.296123, lon: 174.06412 }
    const url = buildShareSearch({ ...site, landmark })
    expect(parseShareLink(url)).toEqual({ ...site, landmark })
    const utcMs = Date.UTC(2026, 9, 17, 11, 23, 53)
    expect(parseShareLink(buildShareSearch({ ...site, landmark, utcMs }))?.utcMs).toBe(utcMs)
    expect(parseShareLink(buildShareSearch(site, url))).toEqual(site)
    expect(parseShareLink('?at=45,6&landmark=91,20')?.landmark).toBeUndefined()
    expect(stripShareSearch(url)).toBe('')
  })

  it('shares the catalogue ID and drops it when the target is cleared', () => {
    const site = { lat: 45, lon: 6 }
    for (const targetId of ['dso:NGC0224', 'body:moon', 'gc:sgr-a', 'hyg:1.123456:-2.345678']) {
      const url = buildShareSearch({ ...site, targetId }, '?debug=1&target=hip:1')
      expect(parseShareLink(url)?.targetId).toBe(targetId)
      expect(buildShareSearch(site, url)).not.toContain('target=')
      expect(stripShareSearch(url)).toBe('?debug=1')
    }
    expect(parseShareLink('?at=45,6&target=invalid')).toEqual(site)
  })

  it('keeps the requested projection in the URL while loading in free view', () => {
    const state = shareStateFromView({
      lat: 45, lon: 6, regionLat: 45, regionLon: 6, nearRadiusM: 5000,
      groundElevM: 1000, eyeHeightM: 1.7, teleportPending: false,
      canMoveTripod: true,
      yawDeg: 210, pitchDeg: 0, stageVfovDeg: 72, hfovDeg: 100, focalMm: 35,
      projection: 'stereographic', panoMode: true, stripProjection: 'panini',
      stripRequested: true, cylindrical: false,
    }, Date.UTC(2026, 4, 7), 'hidden')
    expect(parseShareLink(buildShareSearch(state))).toMatchObject({
      panoMode: true, strip: true, stripProjection: 'panini',
    })
  })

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
    const view = {
      lat: 45,
      lon: 6,
      panoMode: true,
      strip: true,
      projection: 'rect' as const,
      stripProjection: 'panini' as const,
    }
    expect(parseShareLink(buildShareSearch(view))).toEqual(view)
    expect(parseShareLink('?at=45,6&panoProj=panini')).toEqual({ lat: 45, lon: 6 })
  })

  it('requires explicit panorama mode to share the strip', () => {
    const site = { lat: 45, lon: 6 }
    expect(parseShareLink('?at=45,6&strip=1')).toEqual(site)
    expect(parseShareLink(buildShareSearch({ ...site, strip: true }))).toEqual(site)
    expect(parseShareLink(buildShareSearch({ ...site, panoMode: true, strip: true }))).toEqual({
      ...site,
      panoMode: true,
      strip: true,
    })
    expect(parseShareLink(buildShareSearch({ ...site, panoMode: true }))).toEqual({
      ...site,
      panoMode: true,
    })
  })

  it('accepts compact mode=strip and legacy mode=pano&strip=1', () => {
    expect(parseShareLink('?at=45,6&mode=strip')).toEqual({
      lat: 45,
      lon: 6,
      panoMode: true,
      strip: true,
    })
    expect(parseShareLink('?at=45,6&mode=pano&strip=1')).toEqual({
      lat: 45,
      lon: 6,
      panoMode: true,
      strip: true,
    })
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
      '?at=45,6&h=0.02&az=NaN&pitch=120&fov=500&proj=fisheye&t=2026-06-15&lens=5&map=side',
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
  it('round-trips non-default fields through parseShareLink', () => {
    const state = {
      lat: 28.754213,
      lon: -17.884512,
      eyeHeightM: 2.5,
      azimuthDeg: 271.34,
      pitchDeg: -7.96,
      stageVfovDeg: 185,
      projection: 'rect' as const,
      utcMs: Date.UTC(2026, 5, 15, 21, 30, 42),
      focalMm: 24,
      map: 'mini' as const,
    }
    const parsed = parseShareLink(buildShareSearch(state))
    expect(parsed).toEqual({
      ...state,
      lat: 28.75421,
      lon: -17.88451,
      azimuthDeg: 271.3,
      pitchDeg: -8,
    })
  })

  it('omits product defaults from the written URL', () => {
    const out = buildShareSearch({
      lat: -43.691088,
      lon: 170.003862,
      eyeHeightM: 2,
      azimuthDeg: 181.1,
      pitchDeg: 29,
      stageVfovDeg: 60.9,
      panoMode: true,
      strip: true,
      stripProjection: 'mercator',
      projection: 'stereo',
      utcMs: Date.UTC(2026, 11, 8, 12, 7),
      focalMm: 35,
      map: 'hidden',
    })
    expect(out).toBe(
      '?at=-43.69109,170.00386&h=2&az=181.1&pitch=29&fov=60.9&mode=strip&t=2026-12-08T12:07Z&lens=35',
    )
  })

  it('writes non-default proj, panoProj and map', () => {
    const out = buildShareSearch({
      lat: 45,
      lon: 6,
      panoMode: true,
      strip: true,
      stripProjection: 'panini',
      projection: 'rect',
      map: 'large',
    })
    expect(out).toBe('?at=45,6&mode=strip&panoProj=panini&proj=rect&map=large')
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

  it('preserves eclipse contact seconds without a target or landmark', () => {
    const utcMs = Date.parse('2026-08-12T18:28:15.752Z')
    const search = buildShareSearch({ lat: 42.343, lon: -3.697, utcMs })
    expect(parseShareLink(search)?.utcMs).toBe(Date.parse('2026-08-12T18:28:15Z'))
    expect(formatShareUtc(Date.UTC(2026, 0, 2, 3, 4, 59))).toBe('2026-01-02T03:04:59Z')
  })

  it('opens legacy minute links at second zero and keeps their short format', () => {
    const search = '?at=45,6&t=2026-01-02T03:04Z'
    const state = parseShareLink(search)!
    expect(state.utcMs).toBe(Date.UTC(2026, 0, 2, 3, 4, 0))
    expect(buildShareSearch(state)).toBe(search)
  })
})

describe('stripShareSearch', () => {
  it('removes share fields only', () => {
    expect(stripShareSearch('?at=1,2&az=3&stereoDebug=1')).toBe('?stereoDebug=1')
    expect(stripShareSearch('?at=1,2&map=large')).toBe('')
  })
})
