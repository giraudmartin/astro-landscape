import { expect, test } from 'vitest'
import { distantOval, ovalBoundary, projectForecast, sampleForecast, sampleGrid } from './ovation'

test('rejects incomplete grids', () => {
  expect(() => projectForecast({ 'Forecast Time': '2026-03-20T12:00:00Z', coordinates: [] })).toThrow()
})

test('polar projection preserves the dipole pole and places midnight opposite the Sun', () => {
  // At noon UTC, the geographic hemisphere around Greenwich faces the Sun.
  const coordinates = Array.from({length:360*181}, (_,i) => {
    const lon = Math.floor(i/181), lat = i%181-90
    return [lon,lat,lat>79 ? 50 : lon<90 || lon>270 ? 100 : 0]
  })
  const { pixels } = projectForecast({ 'Forecast Time':'2026-03-20T12:00:00Z',coordinates })
  expect(sampleForecast(pixels,0,0)).toBeCloseTo(.5,2)
  expect(sampleForecast(pixels,0,-40)).toBe(1)
  expect(sampleForecast(pixels,0,40)).toBe(0)
})

test('globe interpolation wraps at Greenwich and keeps hemispheres separate', () => {
  const grid = new Float32Array(360*181)
  grid[160*360+359] = 10
  grid[160*360] = 20
  expect(sampleGrid(grid,-.5,70)).toBe(15)
  expect(sampleGrid(grid,359.5,70)).toBe(15)
  expect(sampleGrid(grid,-.5,-70)).toBe(0)
})

test('Calais faces a distant oval at Kp 5–6 while observers under the oval keep the full palette', () => {
  for (const kp of [5,6]) {
    const shift = 2.5+.25*kp
    const radius = 24+2*kp-shift
    const midnight = ovalBoundary(0,radius,.12,shift)
    const edge = ovalBoundary(1.233*Math.PI/12,radius,.12,shift)
    expect(midnight).toBeCloseTo(66-2*kp)
    expect(distantOval(52.53,edge,kp)).toBe(1)
    expect(distantOval(60,edge,kp)).toBe(0)
    expect(distantOval(edge-.9,edge,kp)).toBeCloseTo(.5)
  }
})

test('Calais retains green at Kp 9 even four hours from magnetic midnight', () => {
  for (const hour of [-4,0,4]) {
    const edge = ovalBoundary(hour*Math.PI/12,37.25,.12,4.75)
    expect(distantOval(52.53,edge,9)).toBe(0)
    expect(distantOval(38,edge,9)).toBe(1)
  }
})
