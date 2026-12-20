import { expect, test } from 'vitest'
import { projectForecast, sampleForecast, sampleGrid } from './ovation'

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
