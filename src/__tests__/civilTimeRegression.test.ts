import { beforeAll, describe, expect, it } from 'vitest'
import { buildDayInfo } from '../celestial'
import {
  flatCrossings,
  reliefCrossingUtcMs,
} from '../immersiveMapEphemeris'
import {
  createPersonalFraming,
  framingCaptureTime,
  framingForDisplay,
  groupFramingsByNight,
  formatCivilLocalTimestamp,
  peakUtcFromCivilLocal,
} from '../personalFramings'
import { buildShareSearch, parseShareLink } from '../shareLink'
import { timelapseShotUtcMs } from '../timelapse'
import { tzfWasmCacheKey } from '../tzfWasmCache'
import {
  civilClockFromUtc,
  civilDateFromUtc,
  civilOffsetHoursAt,
  ensureTimeZoneEngine,
  timeZoneAt,
  utcMsFromCivil,
} from '../timeZone'

const eltham = { lat: -39.4297, lon: 174.3014 }
const paris = { lat: 48.8566, lon: 2.3522 }
const chatham = { lat: -43.95, lon: -176.55 }
const apia = { lat: -13.833, lon: -171.766 }
const pagoPago = { lat: -14.276, lon: -170.702 }
const atlantic = { lat: 0, lon: -30 }

const view = {
  frameMode: 'dslr' as const,
  focalMm: 35,
  orientation: 'landscape' as const,
  sensorFormat: 'ff' as const,
  frameRollDeg: 0,
  bearingDeg: 180,
  pitchDeg: 10,
  eyeHeightM: 1.7,
  panorama: null,
  timelapse: null,
}

beforeAll(async () => {
  await ensureTimeZoneEngine()
})

describe('timezone dataset', () => {
  it('keeps neighbouring rural points on their own side of the border', () => {
    const west = { lat: -31, lon: 129.0017 }
    const east = { lat: -31, lon: 129.0021 }
    expect(timeZoneAt(west.lat, west.lon)).toBe('Australia/Perth')
    expect(timeZoneAt(east.lat, east.lon)).toBe('Australia/Adelaide')
    expect(west.lon.toFixed(2)).toBe(east.lon.toFixed(2))
  })

  it('names the open ocean and keeps a fixed offset', () => {
    expect(timeZoneAt(atlantic.lat, atlantic.lon)).toBe('Etc/GMT+2')
    expect(timeZoneAt(0, 0)).toBe('Etc/GMT')
    expect(timeZoneAt(0, 180)).toBe('Etc/GMT-12')
    expect(timeZoneAt(0, -180)).toBe('Etc/GMT+12')
    const june = Date.UTC(2026, 5, 15, 12)
    const december = Date.UTC(2026, 11, 15, 12)
    expect(civilOffsetHoursAt(june, atlantic)).toBe(-2)
    expect(civilOffsetHoursAt(december, atlantic)).toBe(-2)
    expect(civilClockFromUtc(june, atlantic)).toBe('10:00:00')
  })

  it('invalidates the stored dataset when the package version changes', () => {
    expect(tzfWasmCacheKey('2.0.3')).not.toBe(tzfWasmCacheKey('2.0.4'))
    expect(tzfWasmCacheKey(__TZF_WASM_VERSION__)).toBe(
      `/__sphere_tzf_wasm__/${__TZF_WASM_VERSION__}`,
    )
  })
})

describe('daylight saving and odd offsets', () => {
  it('uses the 45-minute Chatham offset in summer and winter', () => {
    expect(timeZoneAt(chatham.lat, chatham.lon)).toBe('Pacific/Chatham')
    expect(new Date(utcMsFromCivil('2026-10-15', 21, 5, 0, chatham)).toISOString())
      .toBe('2026-10-15T07:20:00.000Z')
    expect(new Date(utcMsFromCivil('2026-06-15', 21, 5, 0, chatham)).toISOString())
      .toBe('2026-06-15T08:20:00.000Z')
  })

  it('maps a missing spring-forward hour and a repeated fall-back hour in Paris', () => {
    // 02:30 does not exist on the spring-forward morning. The offset loop does not
    // converge, so the three passes land on 00:30Z. The fall-back 02:30 lands on
    // the second occurrence. The civil day itself is 23 h or 25 h.
    expect(new Date(utcMsFromCivil('2026-03-29', 2, 30, 0, paris)).toISOString())
      .toBe('2026-03-29T00:30:00.000Z')
    expect(new Date(utcMsFromCivil('2026-10-25', 2, 30, 0, paris)).toISOString())
      .toBe('2026-10-25T01:30:00.000Z')
    const start = utcMsFromCivil('2026-03-29', 0, 0, 0, paris)
    const end = utcMsFromCivil('2026-03-30', 0, 0, 0, paris)
    expect(end - start).toBe(23 * 3_600_000)
    const backStart = utcMsFromCivil('2026-10-25', 0, 0, 0, paris)
    const backEnd = utcMsFromCivil('2026-10-26', 0, 0, 0, paris)
    expect(backEnd - backStart).toBe(25 * 3_600_000)
  })

  it('crosses the date line by relabelling the same UTC instant', () => {
    const utcMs = Date.UTC(2026, 9, 15, 12, 0, 0)
    expect(timeZoneAt(apia.lat, apia.lon)).toBe('Pacific/Apia')
    expect(timeZoneAt(pagoPago.lat, pagoPago.lon)).toBe('Pacific/Pago_Pago')
    expect(civilDateFromUtc(utcMs, apia)).toBe('2026-10-16')
    expect(civilClockFromUtc(utcMs, apia)).toBe('01:00:00')
    expect(civilDateFromUtc(utcMs, pagoPago)).toBe('2026-10-15')
    expect(civilClockFromUtc(utcMs, pagoPago)).toBe('01:00:00')
    expect(utcMs).toBe(Date.UTC(2026, 9, 15, 12, 0, 0))
  })
})

describe('framings, share links and timelapse stay on UTC', () => {
  const mirador = createPersonalFraming({
    name: 'Mirador', spotName: 'La Palma', spotId: 'mirador',
    lat: 28.7611, lon: -17.8673, view,
    peakUtc: '2027-05-08T02:00:00.000Z',
    peakLocal: '2027-05-08T01:00:00', localDate: '2027-05-08',
  })

  it('displays the old Mirador example at 03:00 without modifying the saved framing', () => {
    const stored = structuredClone(mirador)
    const row = framingForDisplay(mirador, 'ready')
    expect(row).toMatchObject({
      peakLocal: '2027-05-08T03:00:00', peakUtc: stored.peakUtc, utcFallback: false,
    })
    expect(groupFramingsByNight([row])[0]?.day).toBe('2027-05-07')
    expect(mirador).toEqual(stored)
  })

  it('updates the calendar month and night when local time crosses midnight and 06:00', () => {
    const old = { ...mirador, ...eltham, peakUtc: '2027-05-31T19:00:00.000Z' }
    const row = framingForDisplay(old, 'ready')
    expect(row.peakLocal).toBe('2027-06-01T07:00:00')
    expect(row.localDate).toBe('2027-06-01')
    expect(groupFramingsByNight([row])[0]?.day).toBe('2027-06-01')
  })

  it.each(['loading', 'failed'] as const)('labels UTC while zone data is %s', status => {
    const row = framingForDisplay(mirador, status)
    expect(row.peakLocal).toBe('2027-05-08T02:00:00')
    expect(groupFramingsByNight([row])[0]?.items[0]?.utcFallback).toBe(true)
  })

  it('retains both instants of the repeated Paris hour including seconds', () => {
    for (const iso of ['2026-10-25T00:30:47.123Z', '2026-10-25T01:30:47.123Z']) {
      expect(framingCaptureTime(Date.parse(iso), paris.lat, paris.lon)).toEqual({
        peakUtc: iso, peakLocal: '2026-10-25T02:30:47', localDate: '2026-10-25',
      })
    }
  })

  it('stores the framing instant in UTC and only labels it in local time', () => {
    const utcMs = utcMsFromCivil('2026-10-15', 21, 5, 0, eltham)
    const peakUtc = new Date(utcMs).toISOString()
    const peakLocal = formatCivilLocalTimestamp(utcMs, eltham.lat, eltham.lon)
    expect(peakUtc).toBe('2026-10-15T08:05:00.000Z')
    expect(peakLocal).toBe('2026-10-15T21:05:00')
    expect(peakUtcFromCivilLocal(peakLocal, eltham.lat, eltham.lon)).toBe(peakUtc)
    const stored = createPersonalFraming({
      name: 'Eltham',
      lat: eltham.lat,
      lon: eltham.lon,
      peakUtc,
      peakLocal,
      localDate: '2026-10-15',
      spotId: 'eltham',
      spotName: 'Eltham',
      view,
    })
    expect(stored.peakUtc).toBe(peakUtc)
  })

  it('writes the share link in UTC, not in the spot wall clock', () => {
    const utcMs = utcMsFromCivil('2026-10-15', 21, 5, 0, eltham)
    const url = buildShareSearch({ lat: eltham.lat, lon: eltham.lon, utcMs })
    expect(url).toContain('t=2026-10-15T08:05Z')
    expect(url).not.toContain('21:05')
    expect(parseShareLink(url)?.utcMs).toBe(utcMs)
  })

  it('steps a timelapse on the UTC grid while the local clock follows', () => {
    const start = utcMsFromCivil('2026-10-15', 21, 5, 0, eltham)
    expect(timelapseShotUtcMs(start, 30, 0)).toBe(start)
    expect(timelapseShotUtcMs(start, 30, 2)).toBe(start + 60_000)
    expect([0, 1, 2].map((index) => civilClockFromUtc(timelapseShotUtcMs(start, 30, index), eltham)))
      .toEqual(['21:05:00', '21:05:30', '21:06:00'])
  })
})

describe('sun and moon, flat and with relief', () => {
  it('labels Eltham rise and set in legal time and moves them with elevation', () => {
    const flat = buildDayInfo('2026-10-15', eltham.lat, eltham.lon, 0)
    const high = buildDayInfo('2026-10-15', eltham.lat, eltham.lon, 2500)
    for (const kind of ['sunrise', 'sunset', 'moonrise', 'moonset'] as const) {
      const event = flat[kind]
      expect(event).not.toBeNull()
      const utcMs = Date.parse(event!.datetimeUtc)
      expect(event!.datetimeLocal).toBe(civilClockFromUtc(utcMs, eltham).slice(0, 5))
    }
    expect(flat.sunrise!.datetimeUtc).toBe('2026-10-14T17:36:39.515Z')
    expect(flat.sunset!.datetimeUtc).toBe('2026-10-15T06:41:24.191Z')
    expect(flat.moonrise!.datetimeUtc).toBe('2026-10-14T19:39:26.004Z')
    expect(flat.moonset!.datetimeUtc).toBe('2026-10-14T10:32:40.756Z')
    expect(high.sunrise!.datetimeUtc).toBe('2026-10-14T17:36:39.558Z')
    expect(high.sunset!.datetimeUtc).toBe('2026-10-15T06:41:24.147Z')
  })

  it('keeps the flat sun and moon and delays the rise behind a ridge', () => {
    const site = { lat: eltham.lat, lon: eltham.lon, elevationM: 0 }
    const list = flatCrossings('2026-10-15', site)
    const sunRise = list.find((row) => row.body === 'sun' && row.kind === 'rise')!
    const sunSet = list.find((row) => row.body === 'sun' && row.kind === 'set')!
    const moonRise = list.find((row) => row.body === 'moon' && row.kind === 'rise')!
    const moonSet = list.find((row) => row.body === 'moon' && row.kind === 'set')!
    expect(sunRise.utcMs).toBeLessThan(sunSet.utcMs)
    expect(moonRise.utcMs).not.toBe(moonSet.utcMs)
    const raised = reliefCrossingUtcMs(sunRise, site, () => 5)
    expect(raised).not.toBeNull()
    expect(raised! - sunRise.utcMs).toBeGreaterThan(10 * 60_000)
    const flatAgain = reliefCrossingUtcMs(sunRise, site, () => 0)
    expect(Math.abs(flatAgain! - sunRise.utcMs)).toBeLessThan(2 * 60_000)
  })
})
