import { expect, it } from 'vitest'
import { scopePhotometry } from '../polarField'

it('preserves the brightness hierarchy from Polaris to the faint Gaia background', () => {
  const stars = [1.97, 5.45, 6, 7, 8, 9, 10, 11, 12].map(scopePhotometry)
  for (let i=1; i<stars.length; i++) {
    expect(stars[i].opacity).toBeLessThan(stars[i-1].opacity)
    expect(stars[i].radius).toBeLessThan(stars[i-1].radius)
  }
  expect(stars[1].opacity).toBeGreaterThan(0.8)
  expect(stars[5].opacity).toBeLessThan(0.4)
  expect(stars[8].opacity).toBeGreaterThan(0)
  expect(stars[8].opacity).toBeLessThan(0.15)
})
