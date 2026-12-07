import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AddressSearchResult } from '../addressSearch'
import {
  MAP_ADDRESS_SEARCH_RECENT_MAX,
  MAP_ADDRESS_SEARCH_RECENT_STORAGE_KEY,
  readRecentAddressSearches,
  rememberRecentAddressSearch,
} from '../mapAddressSearchRecent'

function makeStore() {
  const data = new Map<string, string>()
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size
    },
  }
}

function place(
  label: string,
  lat: number,
  lon: number,
): AddressSearchResult {
  return { label, lat, lon, bbox: null }
}

describe('mapAddressSearchRecent', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns [] when storage is empty or invalid', () => {
    const store = makeStore()
    vi.stubGlobal('window', { localStorage: store })
    expect(readRecentAddressSearches()).toEqual([])

    store.setItem(MAP_ADDRESS_SEARCH_RECENT_STORAGE_KEY, '{not json')
    expect(readRecentAddressSearches()).toEqual([])

    store.setItem(MAP_ADDRESS_SEARCH_RECENT_STORAGE_KEY, JSON.stringify([{ label: 'x' }]))
    expect(readRecentAddressSearches()).toEqual([])
  })

  it('remembers selections most-recent-first and caps at 5', () => {
    const store = makeStore()
    vi.stubGlobal('window', { localStorage: store })

    for (let i = 1; i <= MAP_ADDRESS_SEARCH_RECENT_MAX + 2; i += 1) {
      rememberRecentAddressSearch(place(`Place ${i}`, i, i))
    }

    const recent = readRecentAddressSearches()
    expect(recent).toHaveLength(MAP_ADDRESS_SEARCH_RECENT_MAX)
    expect(recent.map((item) => item.label)).toEqual([
      'Place 7',
      'Place 6',
      'Place 5',
      'Place 4',
      'Place 3',
    ])
  })

  it('dedupes the same place and moves it to the front', () => {
    const store = makeStore()
    vi.stubGlobal('window', { localStorage: store })

    rememberRecentAddressSearch(place('Chamonix', 45.92, 6.87))
    rememberRecentAddressSearch(place('Annecy', 45.9, 6.13))
    rememberRecentAddressSearch(place('Chamonix', 45.92, 6.87))

    expect(readRecentAddressSearches().map((item) => item.label)).toEqual([
      'Chamonix',
      'Annecy',
    ])
  })
})
