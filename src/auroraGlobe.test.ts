import { expect, it } from 'vitest'
import { globeField } from './auroraGlobe'

it('removes the isolated equatorial stripe without changing the site forecast', () => {
  const grid = new Float32Array(181*360)
  grid.fill(2,88*360,92*360)
  expect(globeField(grid).some(Boolean)).toBe(false)
  expect(grid[90*360]).toBe(2)
})

it('smooths across Greenwich and keeps both polar ovals separate', () => {
  const grid = new Float32Array(181*360)
  for (const y of [20,160]) grid[y*360] = 100
  const field = globeField(grid)
  for (const y of [20,160]) {
    const row = y*360
    expect(field[row+359]).toBeCloseTo(field[row+1])
    expect(field[row+359]).toBeGreaterThan(0)
    expect(field[row]).toBeGreaterThan(field[row+1])
    expect(field[row]).toBeLessThan(100)
  }
  expect(field[90*360]).toBe(0)
})
