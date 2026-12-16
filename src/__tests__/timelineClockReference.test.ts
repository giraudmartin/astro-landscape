import { describe, expect, it } from 'vitest'
import {
  civilClockFromUtc,
  civilDateFromUtc,
  civilDayStartUtcMs,
  utcMsFromCivil,
} from '../celestial'
import { formatCivilLocalTimestamp } from '../personalFramings'
import {
  civilClockAuthoritative,
  ensureTimeZoneEngine,
  failTimeZoneEngineForTests,
  timeZoneAt,
  timeZoneEngineStatus,
} from '../timeZone'

const eltham = { lat: -39.4297, lon: 174.3014 }
const paris = { lat: 48.8566, lon: 2.3522 }
const kolkata = { lat: 22.5726, lon: 88.3639 }

describe('timeline clock reference (UTC sans spot / heure légale au spot)', () => {
  it('does not invent a local hour while the dataset is still loading', () => {
    expect(timeZoneEngineStatus()).toBe('loading')
    expect(civilClockAuthoritative(eltham)).toBe(false)
    const utcMs = Date.UTC(2026, 9, 15, 8, 5, 0)
    expect(civilClockFromUtc(utcMs, eltham)).toBe('08:05:00')
    expect(civilDateFromUtc(utcMs, eltham)).toBe('2026-10-15')
    expect(timeZoneAt(eltham.lat, eltham.lon)).toBeNull()
  })

  it('no spot is a true UTC clock and day', () => {
    const utcMs = Date.UTC(2026, 10, 12, 18, 30, 0)
    expect(civilClockFromUtc(utcMs, null)).toBe('18:30:00')
    expect(civilDateFromUtc(utcMs, null)).toBe('2026-11-12')
    expect(civilDayStartUtcMs('2026-11-12', null)).toBe(Date.UTC(2026, 10, 12, 0, 0, 0))
  })

  it('Eltham in October is NZDT (UTC+13), the same hour as Planit', async () => {
    await ensureTimeZoneEngine()
    expect(timeZoneAt(eltham.lat, eltham.lon)).toBe('Pacific/Auckland')
    const utc = utcMsFromCivil('2026-10-15', 21, 5, 0, eltham)
    expect(new Date(utc).toISOString()).toBe('2026-10-15T08:05:00.000Z')
    expect(civilClockFromUtc(utc, eltham)).toBe('21:05:00')
    expect(civilDateFromUtc(utc, eltham)).toBe('2026-10-15')
  })

  it('Eltham in June is NZST (UTC+12), so the summer hour is gone', async () => {
    await ensureTimeZoneEngine()
    const utc = utcMsFromCivil('2026-06-15', 21, 5, 0, eltham)
    expect(new Date(utc).toISOString()).toBe('2026-06-15T09:05:00.000Z')
    expect(civilClockFromUtc(utc, eltham)).toBe('21:05:00')
  })

  it('keeps the UTC instant and only relabels it in the spot zone', async () => {
    await ensureTimeZoneEngine()
    const utcMs = Date.UTC(2026, 9, 15, 8, 5, 0)
    expect(civilClockFromUtc(utcMs, null)).toBe('08:05:00')
    expect(civilClockFromUtc(utcMs, eltham)).toBe('21:05:00')
    expect(civilDateFromUtc(utcMs, eltham)).toBe('2026-10-15')
  })

  it('Paris follows CET in winter and CEST in summer', async () => {
    await ensureTimeZoneEngine()
    expect(timeZoneAt(paris.lat, paris.lon)).toBe('Europe/Paris')
    expect(new Date(utcMsFromCivil('2026-01-15', 21, 5, 0, paris)).toISOString())
      .toBe('2026-01-15T20:05:00.000Z')
    expect(new Date(utcMsFromCivil('2026-10-15', 21, 5, 0, paris)).toISOString())
      .toBe('2026-10-15T19:05:00.000Z')
  })

  it('Kolkata keeps the half-hour offset', async () => {
    await ensureTimeZoneEngine()
    expect(timeZoneAt(kolkata.lat, kolkata.lon)).toBe('Asia/Kolkata')
    const utc = utcMsFromCivil('2026-10-15', 21, 5, 0, kolkata)
    expect(new Date(utc).toISOString()).toBe('2026-10-15T15:35:00.000Z')
    expect(civilClockFromUtc(utc, kolkata)).toBe('21:05:00')
  })

  it('scrubbing past civil midnight advances the civil date', async () => {
    await ensureTimeZoneEngine()
    const start = civilDayStartUtcMs('2026-10-15', eltham)
    const justBefore = start - 60_000
    const justAfter = start + 60_000
    expect(civilDateFromUtc(justBefore, eltham)).toBe('2026-10-14')
    expect(civilDateFromUtc(justAfter, eltham)).toBe('2026-10-15')
    expect(civilClockFromUtc(justAfter, eltham)).toBe('00:01:00')
    expect(new Date(start).toISOString()).toBe('2026-10-14T11:00:00.000Z')
  })

  it('a failed dataset load stays on UTC and does not guess a longitude hour', async () => {
    await ensureTimeZoneEngine()
    failTimeZoneEngineForTests()
    expect(timeZoneEngineStatus()).toBe('failed')
    const utcMs = Date.UTC(2026, 9, 15, 8, 5, 0)
    expect(civilClockAuthoritative(eltham)).toBe(false)
    expect(civilClockFromUtc(utcMs, eltham)).toBe('08:05:00')
    expect(timeZoneAt(eltham.lat, eltham.lon)).toBeNull()
    const peakLocal = formatCivilLocalTimestamp(utcMs, eltham.lat, eltham.lon)
    expect(peakLocal).toBe('2026-10-15T08:05:00')
    expect(new Date(utcMsFromCivil('2026-10-15', 8, 5, 0, null)).toISOString())
      .toBe('2026-10-15T08:05:00.000Z')
  })
})
