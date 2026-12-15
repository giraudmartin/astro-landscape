import { afterEach, expect, it, vi } from 'vitest'
import { readRecentCelestialIds, rememberCelestialId } from '../celestialObjects/recent'

afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps the five latest distinct targets in selection order', () => {
  const data = new Map<string, string>()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
    },
  })
  expect(readRecentCelestialIds()).toEqual([])
  for (const id of ['a', 'b', 'c', 'd', 'e', 'b', 'f']) rememberCelestialId(id)
  expect(readRecentCelestialIds()).toEqual(['f', 'b', 'e', 'd', 'c'])
})

it('tolerates corrupted history and blocked storage', () => {
  vi.stubGlobal('window', { localStorage: { getItem: () => '{' } })
  expect(readRecentCelestialIds()).toEqual([])
  vi.stubGlobal('window', {
    get localStorage() {
      throw new Error('Storage disabled')
    },
  })
  expect(() => rememberCelestialId('mars')).not.toThrow()
  expect(readRecentCelestialIds()).toEqual([])
})
