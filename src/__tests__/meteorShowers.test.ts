import { describe, expect, it } from 'vitest'
import { annualPeak, bestNight, peakFor, season, showerAt, showers } from '../meteorShowers'
import { direction, drawTrack, makeTracks, trackDuration } from '../meteorTracks'
import type { Vector3 } from 'three'

describe('meteor showers', () => {
  const utc = Date.UTC(2026, 6, 1)
  const perseids = showers[2]
  it('keeps brief tracks legible and preserves speed differences between showers', () => {
    const track = makeTracks(1,427)[0]
    const short = {...track,length:.08}
    const long = {...track,length:.5}
    expect(trackDuration(short,perseids.speed)).toBeGreaterThan(.45)
    expect(trackDuration(long,perseids.speed)).toBeLessThan(1.1)
    expect(trackDuration(long,35)).toBeGreaterThan(trackDuration(long,perseids.speed))
  })
  it('uses the 2027 working list and projects later returns independently', () => {
    const peak = annualPeak(perseids,2027)
    const period = season(perseids,peak)
    expect(period.zhr).toBe(110)
    expect(period.enhanced).toBe(true)
    expect(period.start).toBe(Date.UTC(2027,6,17))
    expect(period.end).toBe(Date.UTC(2027,7,25))
    expect(new Date(peak).toISOString().slice(0,10)).toBe('2027-08-13')
    const future = annualPeak(perseids,2032)
    expect(new Date(future).getUTCFullYear()).toBe(2032)
    expect(season(perseids,future).zhr).toBe(100)
    expect(peakFor(showers[0],Date.UTC(2026,11,30))).toBe(annualPeak(showers[0],2027))
  })
  it('matches the 2026 IMO calendar within a day', () => {
    const dates = ['01-03','04-22','08-13','10-21','11-17','12-14','12-22']
    showers.forEach((s,i) => {
      expect(Math.abs(peakFor(s,utc)-Date.parse('2026-'+dates[i]+'T12:00Z'))).toBeLessThan(86400000)
    })
  })
  it('keeps the Quadrantids active across New Year', () => {
    expect(showerAt(showers[0],Date.UTC(2026,11,31),45,6).active).toBe(true)
  })
  it('limits rates to the active season, night and a risen radiant', () => {
    const time = bestNight(perseids,utc,45,6)
    const night = showerAt(perseids,time,45,6)
    expect(night.rate).toBeGreaterThan(1)
    expect(night.rate).toBeLessThanOrEqual(perseids.zhr/60)
    expect(showerAt(perseids,utc,45,6).rate).toBe(0)
    expect(showerAt(perseids,time,-80,6).rate).toBe(0)
    expect(showerAt(perseids,Date.UTC(2026,7,13,12),45,6).rate).toBe(0)
  })
  it('moves away from the radiant along a great circle', () => {
    const radiant = direction(50,45)
    const track = makeTracks(1,427)[0]
    const points:Vector3[] = []
    drawTrack({} as CanvasRenderingContext2D, dir => { points.push(dir); return null }, radiant,track,59)
    const plane = radiant.clone().cross(track.start)
    for (const point of points) expect(point.dot(plane)).toBeCloseTo(0,8)
    expect(points[0].angleTo(radiant)).toBeGreaterThan(track.start.angleTo(radiant))
  })
})
