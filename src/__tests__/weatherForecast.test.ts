import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  fetchWeatherForecast, OPEN_METEO_ARCHIVE_URL, OPEN_METEO_FORECAST_URL,
  selectWeatherHour, viewfinderCloudBandsFromHour, weatherHourToUtcMs,
} from '../weatherForecast'

const query = { latitude: 46.5, longitude: 6.7, startDate: '2026-06-01', endDate: '2026-06-02' }
const hourly = {
  time: ['2026-06-01T00:00', '2026-06-01T01:00'],
  temperature_2m: [0, -5], cloud_cover: [0, 77], cloud_cover_low: [0, 10],
  cloud_cover_mid: [0, 20], cloud_cover_high: [0, 30], precipitation: [0, 0],
  visibility: [10000, 300], wind_speed_10m: [0, 4], weather_code: [0, 1],
}
const response = () => Response.json({ hourly, timezone: 'Europe/Paris', utc_offset_seconds: 7200 })
const network = vi.fn<typeof fetch>()

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-06-10T12:00Z') })
  network.mockReset()
  vi.stubGlobal('fetch', network)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('planner to Open-Meteo', () => {
  it('coalesces nearby concurrent requests and preserves valid zero values', async () => {
    network.mockResolvedValueOnce(response())
    const first = fetchWeatherForecast(query)
    expect(fetchWeatherForecast({ ...query, latitude: 46.50001 })).toBe(first)
    const result = await first
    expect(network).toHaveBeenCalledTimes(1)
    const url = new URL(String(network.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe(OPEN_METEO_FORECAST_URL)
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      timezone: 'auto', latitude: '46.5', longitude: '6.7', start_date: query.startDate, end_date: query.endDate,
    })
    expect(result.hours).toHaveLength(2)
    expect(result.hours[0]).toMatchObject({ temperatureC: 0, weatherCode: 0, precipitationMm: 0 })
    expect(result.hours[0].humidity).toBeNaN()
    expect(viewfinderCloudBandsFromHour(result.hours[1])).toEqual({
      lowClouds: 10, midClouds: 20, highClouds: 30, totalClouds: 77,
    })
  })

  it.each([
    [1, () => new Response(null, { status: 429 })],
    [2, () => Response.json({ hourly: { time: [] } })],
    [3, () => Response.json({ hourly: { ...hourly, temperature_2m: [null, null] } })],
    [4, () => new Response('invalid json')],
  ] as const)('falls back to the archive on unusable response %i', async (longitude, invalid) => {
    network.mockResolvedValueOnce(invalid()).mockResolvedValueOnce(response())
    const result = await fetchWeatherForecast({ ...query, longitude })
    expect(result.timezone).toBe('Europe/Paris')
    const [live, archive] = network.mock.calls.map(([url]) => new URL(String(url)))
    expect(archive.origin + archive.pathname).toBe(OPEN_METEO_ARCHIVE_URL)
    expect(archive.searchParams.get('start_date')).toBe(live.searchParams.get('start_date'))
    expect(archive.searchParams.get('hourly')).not.toMatch(/visibility|precipitation_probability/)
  })

  it('uses the archive directly for old dates without visibility', async () => {
    vi.setSystemTime(new Date('2026-12-01T12:00Z'))
    network.mockResolvedValueOnce(Response.json({ hourly: { ...hourly, visibility: undefined } }))
    const result = await fetchWeatherForecast({ ...query, longitude: 14 })
    expect(String(network.mock.calls[0][0])).toContain(OPEN_METEO_ARCHIVE_URL)
    expect(result.hours[0].visibilityMeters).toBeNaN()
  })

  it('skips distant future dates and never falls back to archives for today', async () => {
    vi.setSystemTime(new Date('2026-01-01T12:00Z'))
    await expect(fetchWeatherForecast({ ...query, longitude: 15 })).rejects.toThrow('coverage')
    expect(network).not.toHaveBeenCalled()
    vi.setSystemTime(new Date('2026-06-01T12:00Z'))
    network.mockRejectedValueOnce(new Error('offline'))
    await expect(fetchWeatherForecast({ ...query, longitude: 15 })).rejects.toThrow('offline')
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('evicts a rejected request so a later retry can succeed', async () => {
    const place = { ...query, longitude: -5 }
    network.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(response())
    await expect(fetchWeatherForecast(place)).rejects.toThrow('503')
    expect((await fetchWeatherForecast(place)).hours).toHaveLength(2)
    expect(network).toHaveBeenCalledTimes(3)
  })

  it('drops incomplete hours without shifting the remaining measurements', async () => {
    network.mockResolvedValueOnce(Response.json({ hourly: { ...hourly, visibility: [null, 300] } }))
    const result = await fetchWeatherForecast({ ...query, longitude: 12 })
    expect(result.hours).toMatchObject([{ time: hourly.time[1], visibilityMeters: 300, temperatureC: -5 }])
    expect(network).toHaveBeenCalledTimes(1)
  })

  it('matches the nearest hour across UTC midnight, including a half-hour tie', async () => {
    network.mockResolvedValueOnce(response())
    const forecast = await fetchWeatherForecast({ ...query, longitude: 7 })
    const [early, late] = forecast.hours
    const utc = Date.UTC(2026, 4, 31, 22)
    expect(weatherHourToUtcMs(early, forecast.utcOffsetSeconds)).toBe(utc)
    expect(selectWeatherHour(forecast, utc + 1800000)).toBe(early)
    expect(selectWeatherHour(forecast, utc + 1800001)).toBe(late)
    expect(selectWeatherHour(forecast, null)).toBe(early)
    expect(selectWeatherHour({ ...forecast, hours: [] }, utc)).toBeNull()
  })
})
