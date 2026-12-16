import { beforeAll, describe, expect, it } from 'vitest'
import {
  flatCrossings,
  reliefCrossingUtcMs,
  skyPositionAt,
  type FlatCrossing,
} from '../immersiveMapEphemeris'
import { ensureTimeZoneEngine } from '../timeZone'

const SITE = { lat: 45.2, lon: 6.1, elevationM: 1500 }
const DATE = '2026-06-21'
const MIN = 60_000

function crossing(body: 'sun' | 'moon', kind: 'rise' | 'set'): FlatCrossing {
  const found = flatCrossings(DATE, SITE).find((c) => c.body === body && c.kind === kind)
  if (!found) throw new Error(`no ${body} ${kind}`)
  return found
}

describe('flatCrossings', () => {
  beforeAll(async () => {
    await ensureTimeZoneEngine()
  })
  it('finds sun and moon rise / set on the civil day', () => {
    const list = flatCrossings(DATE, SITE)
    const sunRise = list.find((c) => c.body === 'sun' && c.kind === 'rise')!
    const sunSet = list.find((c) => c.body === 'sun' && c.kind === 'set')!
    expect(sunRise.azimuthDeg).toBeGreaterThan(45)
    expect(sunRise.azimuthDeg).toBeLessThan(65)
    expect(sunSet.azimuthDeg).toBeGreaterThan(295)
    expect(sunSet.azimuthDeg).toBeLessThan(315)
    expect(sunSet.utcMs - sunRise.utcMs).toBeGreaterThan(15 * 3600_000)
  })

  it('puts the sun on the horizon at the flat time', () => {
    const c = crossing('sun', 'rise')
    const pos = skyPositionAt('sun', SITE, c.utcMs)
    expect(Math.abs(pos.altitudeDeg + 0.267)).toBeLessThan(0.15)
  })
})

describe('reliefCrossingUtcMs', () => {
  for (const kind of ['rise', 'set'] as const) {
    it(`matches the flat ${kind} on a flat profile`, () => {
      const c = crossing('sun', kind)
      const at = reliefCrossingUtcMs(c, SITE, () => 0)
      expect(at).not.toBeNull()
      expect(Math.abs(at! - c.utcMs)).toBeLessThan(2 * MIN)
    })
  }

  it('delays the rise and advances the set behind raised terrain', () => {
    const rise = crossing('sun', 'rise')
    const set = crossing('sun', 'set')
    const ridge = () => 5
    expect(reliefCrossingUtcMs(rise, SITE, ridge)! - rise.utcMs).toBeGreaterThan(20 * MIN)
    expect(set.utcMs - reliefCrossingUtcMs(set, SITE, ridge)!).toBeGreaterThan(20 * MIN)
  })

  it('only raises the horizon where the ridge is', () => {
    const rise = crossing('sun', 'rise')
    const ridgeOppositeSide = (az: number) => (az > 200 && az < 340 ? 10 : 0)
    const at = reliefCrossingUtcMs(rise, SITE, ridgeOppositeSide)!
    expect(Math.abs(at - rise.utcMs)).toBeLessThan(2 * MIN)
  })

  it('returns null when the terrain hides the body for the whole window', () => {
    expect(reliefCrossingUtcMs(crossing('sun', 'rise'), SITE, () => 80)).toBeNull()
    expect(reliefCrossingUtcMs(crossing('moon', 'set'), SITE, () => 80)).toBeNull()
  })

  it('stays cheap enough for one idle slice per event', () => {
    const c = crossing('moon', 'rise')
    reliefCrossingUtcMs(c, SITE, () => 2)
    const t0 = performance.now()
    reliefCrossingUtcMs(c, SITE, () => 2)
    expect(performance.now() - t0).toBeLessThan(60)
  })
})
