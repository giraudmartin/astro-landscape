import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adoptTileStoreOrphansNowForTests,
  clearTileStore,
  evictTileStoreNowForTests,
  getTileStoreStats,
  getTileStoreUsage,
  holdTileStoreWrites,
  loadTile,
  resetTileStoreForTests,
  setTileStoreRelay,
  settleTileStoreForTests,
  startTileStoreMaintenance,
  storeRelayedTile,
} from '../tileStore'
import { createFakeCacheStorage, createFakeIndexedDb } from './helpers/fakeBrowserStorage'

const URL_A = 'https://tiles.mapterhorn.com/12/2030/1450.webp'
const URL_B = 'https://tiles.mapterhorn.com/12/2031/1450.webp'
const DAY = 86_400_000

const bytes = (...v: number[]) => new Uint8Array(v)
const okFetch = (...v: number[]) =>
  vi.fn(async () => new Response(bytes(...v), { headers: { 'content-type': 'image/webp' } }))

function asArray(result: Awaited<ReturnType<typeof loadTile>>) {
  expect(result.kind).toBe('ok')
  return result.kind === 'ok' ? [...new Uint8Array(result.bytes)] : []
}

/** New page load on the same profile: module state gone, disk kept. */
function reload() {
  resetTileStoreForTests()
}

let idb: ReturnType<typeof createFakeIndexedDb>
let cacheStorage: ReturnType<typeof createFakeCacheStorage>
let local: Storage

function createFakeLocalStorage(): Storage {
  const m = new Map<string, string>()
  return {
    get length() {
      return m.size
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  }
}

beforeEach(() => {
  resetTileStoreForTests()
  idb = createFakeIndexedDb()
  cacheStorage = createFakeCacheStorage()
  local = createFakeLocalStorage()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  resetTileStoreForTests()
})

describe('without browser storage', () => {
  it('is a plain fetch: same results, nothing remembered', async () => {
    const fetchTile = okFetch(1, 2, 3)
    vi.stubGlobal('fetch', fetchTile)
    expect(asArray(await loadTile('dem', URL_A))).toEqual([1, 2, 3])
    expect(asArray(await loadTile('dem', URL_A))).toEqual([1, 2, 3])
    expect(fetchTile).toHaveBeenCalledTimes(2)
  })

  it('maps 404 / 204 to missing and other failures to errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    expect(await loadTile('dem', URL_A)).toEqual({ kind: 'missing' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    expect(await loadTile('dem', URL_A)).toEqual({ kind: 'missing' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 503 })))
    expect(await loadTile('dem', URL_A)).toEqual({ kind: 'error', status: 503 })
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    expect(await loadTile('dem', URL_A)).toEqual({ kind: 'error', status: 0 })
  })

  it('fetches the dev proxy URL while keying on the upstream URL', async () => {
    const fetchTile = okFetch(7)
    vi.stubGlobal('fetch', fetchTile)
    await loadTile('dem', URL_A, { fetchUrl: '/__mapterhorn/12/2030/1450.webp' })
    expect((fetchTile.mock.calls[0] as unknown[])[0]).toBe('/__mapterhorn/12/2030/1450.webp')
  })

  it('rejects when the caller aborts, and times out to an error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_, reject) =>
            init.signal!.addEventListener('abort', () => reject(init.signal!.reason)),
          ),
      ),
    )
    const controller = new AbortController()
    const pending = loadTile('dem', URL_A, { signal: controller.signal })
    await new Promise((r) => setTimeout(r, 5))
    controller.abort()
    await expect(pending).rejects.toBeDefined()
    expect(await loadTile('dem', URL_A, { timeoutMs: 10 })).toEqual({ kind: 'error', status: 0 })
  })

})

describe.each([
  ['Cache Storage', true],
  ['IndexedDB blobs (no Cache Storage)', false],
])('persistent store: %s', (_name, withCaches) => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', idb)
    if (withCaches) vi.stubGlobal('caches', cacheStorage.storage)
    vi.stubGlobal('document', {})
    vi.stubGlobal('localStorage', local)
  })

  it('serves a reload from disk without touching the network', async () => {
    const fetchTile = okFetch(1, 2, 3)
    vi.stubGlobal('fetch', fetchTile)
    const first = await loadTile('dem', URL_A)
    expect(first).toMatchObject({ kind: 'ok', from: 'network' })
    await settleTileStoreForTests()
    reload()
    const second = await loadTile('dem', URL_A)
    expect(second).toMatchObject({ kind: 'ok', from: 'disk' })
    expect(asArray(second)).toEqual([1, 2, 3])
    expect(fetchTile).toHaveBeenCalledTimes(1)
    expect(getTileStoreStats().backend).toBe(withCaches ? 'cache' : 'idb')
  })

  it('stores a copy: bytes handed to the caller can be transferred or mutated', async () => {
    vi.stubGlobal('fetch', okFetch(5, 6))
    const first = await loadTile('esri', URL_A)
    if (first.kind === 'ok') new Uint8Array(first.bytes).fill(0)
    await settleTileStoreForTests()
    reload()
    vi.stubGlobal('fetch', okFetch(0, 0))
    const again = await loadTile('esri', URL_A)
    expect(again).toMatchObject({ from: 'disk' })
    expect(asArray(again)).toEqual([5, 6])
  })

  it('never stores errors or empty bodies', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 503 })))
    await loadTile('dem', URL_A)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(0))))
    await loadTile('dem', URL_B)
    await settleTileStoreForTests()
    reload()
    const fetchTile = okFetch(9)
    vi.stubGlobal('fetch', fetchTile)
    expect(asArray(await loadTile('dem', URL_A))).toEqual([9])
    expect(asArray(await loadTile('dem', URL_B))).toEqual([9])
    expect(fetchTile).toHaveBeenCalledTimes(2)
  })

  it('remembers "no tile" answers for a short while only', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    const fetch404 = vi.fn(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetch404)
    expect(await loadTile('dem', URL_A)).toEqual({ kind: 'missing' })
    await settleTileStoreForTests()
    reload()
    expect(await loadTile('dem', URL_A)).toEqual({ kind: 'missing' })
    expect(fetch404).toHaveBeenCalledTimes(1)
    vi.spyOn(Date, 'now').mockReturnValue(now + 4 * DAY)
    reload()
    const fetchTile = okFetch(3)
    vi.stubGlobal('fetch', fetchTile)
    expect(asArray(await loadTile('dem', URL_A))).toEqual([3])
  })

  it('refreshes expired tiles, and falls back to them offline', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    vi.stubGlobal('fetch', okFetch(1))
    await loadTile('esri', URL_A)
    await settleTileStoreForTests()
    // Imagery lives 30 days: day 20 is still a disk hit.
    vi.spyOn(Date, 'now').mockReturnValue(now + 20 * DAY)
    reload()
    const unused = okFetch(2)
    vi.stubGlobal('fetch', unused)
    expect(await loadTile('esri', URL_A)).toMatchObject({ kind: 'ok', from: 'disk' })
    expect(unused).not.toHaveBeenCalled()
    // Day 31: expired, offline → the old copy.
    vi.spyOn(Date, 'now').mockReturnValue(now + 31 * DAY)
    reload()
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    expect(asArray(await loadTile('esri', URL_A))).toEqual([1])
    // Back online: refetched and rewritten.
    vi.stubGlobal('fetch', okFetch(2))
    expect(await loadTile('esri', URL_A)).toMatchObject({ kind: 'ok', from: 'network' })
    await settleTileStoreForTests()
    reload()
    const after = okFetch(9)
    vi.stubGlobal('fetch', after)
    expect(asArray(await loadTile('esri', URL_A))).toEqual([2])
    expect(after).not.toHaveBeenCalled()
  })

  it('keeps DEM tiles 90 days', async () => {
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now)
    vi.stubGlobal('fetch', okFetch(1))
    await loadTile('dem', URL_A)
    await settleTileStoreForTests()
    vi.spyOn(Date, 'now').mockReturnValue(now + 89 * DAY)
    reload()
    expect(await loadTile('dem', URL_A)).toMatchObject({ kind: 'ok', from: 'disk' })
    vi.spyOn(Date, 'now').mockReturnValue(now + 91 * DAY)
    reload()
    vi.stubGlobal('fetch', okFetch(2))
    expect(await loadTile('dem', URL_A)).toMatchObject({ kind: 'ok', from: 'network' })
  })

  it('evicts least recently used tiles past the budget', async () => {
    const now = Date.now()
    const tile = new Uint8Array(1000)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(tile)))
    const urls = Array.from({ length: 10 }, (_, i) => `https://tiles.mapterhorn.com/14/${i}/0.webp`)
    for (const [i, u] of urls.entries()) {
      vi.spyOn(Date, 'now').mockReturnValue(now + i * 1000)
      await loadTile('dem', u)
    }
    await settleTileStoreForTests()
    // Next visit reads tile 0 again: it becomes the most recent.
    reload()
    vi.spyOn(Date, 'now').mockReturnValue(now + 60_000)
    await loadTile('dem', urls[0]!)
    await settleTileStoreForTests()
    startTileStoreMaintenance({ capBytes: 5_000 })
    await evictTileStoreNowForTests()
    const usage = await getTileStoreUsage()
    expect(usage!.bytes).toBeLessThanOrEqual(4_000)
    reload()
    const fetchTile = vi.fn(async () => new Response(tile))
    vi.stubGlobal('fetch', fetchTile)
    expect(await loadTile('dem', urls[0]!)).toMatchObject({ from: 'disk' })
    expect(await loadTile('dem', urls[9]!)).toMatchObject({ from: 'disk' })
    expect(await loadTile('dem', urls[1]!)).toMatchObject({ from: 'network' })
  })

  it('clears every stored tile and "no tile" answer', async () => {
    vi.stubGlobal('fetch', okFetch(1))
    await loadTile('dem', URL_A)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })))
    await loadTile('dem', URL_B)
    await settleTileStoreForTests()
    await clearTileStore()
    expect(await getTileStoreUsage()).toEqual({ bytes: 0, tiles: 0 })
    reload()
    const fetchTile = okFetch(4)
    vi.stubGlobal('fetch', fetchTile)
    expect(await loadTile('dem', URL_A)).toMatchObject({ from: 'network' })
    expect(await loadTile('dem', URL_B)).toMatchObject({ from: 'network' })
  })

  it('workers read Cache Storage directly and relay their downloads to the main thread', async () => {
    vi.stubGlobal('fetch', okFetch(8))
    await loadTile('dem', URL_A)
    await settleTileStoreForTests()
    reload()
    vi.stubGlobal('document', undefined)
    const relayed: [string, string, Blob][] = []
    setTileStoreRelay((source, url, blob) => relayed.push([source, url, blob]))
    const fetchTile = okFetch(4, 2)
    vi.stubGlobal('fetch', fetchTile)
    expect(asArray(await loadTile('dem', URL_A))).toEqual(withCaches ? [8] : [4, 2])
    expect(fetchTile).toHaveBeenCalledTimes(withCaches ? 0 : 1)
    relayed.length = 0
    await loadTile('dem', URL_B)
    await settleTileStoreForTests()
    expect(relayed.map(([s, u]) => [s, u])).toEqual([['dem', URL_B]])
    // The worker itself wrote nothing; the main thread stores what it relays.
    reload()
    vi.stubGlobal('document', {})
    await getTileStoreUsage()
    storeRelayedTile('dem', URL_B, relayed[0]![2])
    await settleTileStoreForTests()
    reload()
    vi.stubGlobal('fetch', okFetch(0))
    const again = await loadTile('dem', URL_B)
    expect(again).toMatchObject({ from: 'disk' })
    expect(asArray(again)).toEqual([4, 2])
  })

  it('serves a tile still waiting to be written without refetching it', async () => {
    const fetchTile = okFetch(3, 1)
    vi.stubGlobal('fetch', fetchTile)
    await loadTile('gibs', URL_A)
    expect(getTileStoreStats().writes).toBe(0)
    const again = await loadTile('gibs', URL_A)
    expect(again).toMatchObject({ kind: 'ok', from: 'disk' })
    expect(asArray(again)).toEqual([3, 1])
    expect(fetchTile).toHaveBeenCalledTimes(1)
    expect(getTileStoreStats().queuedHits).toBe(1)
  })

  it('waits for the network to go quiet before writing', async () => {
    vi.stubGlobal('fetch', okFetch(1))
    await loadTile('dem', URL_A)
    await new Promise((r) => setTimeout(r, 50))
    expect(getTileStoreStats().writes).toBe(0)
    await settleTileStoreForTests()
    expect(getTileStoreStats().writes).toBe(1)
  })

  it('holds writes during a terrain build and writes once released', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.stubGlobal('fetch', okFetch(1))
      holdTileStoreWrites(true)
      await loadTile('dem', URL_A)
      vi.setSystemTime(Date.now() + 5_000)
      holdTileStoreWrites(true)
      await new Promise((r) => setTimeout(r, 50))
      expect(getTileStoreStats().writes).toBe(0)
      holdTileStoreWrites(false)
      await vi.waitFor(() => expect(getTileStoreStats().writes).toBe(1))
      await settleTileStoreForTests()
    } finally {
      vi.useRealTimers()
    }
  })

  it('clears the dirty mark once every write and its metadata landed', async () => {
    vi.stubGlobal('fetch', okFetch(1))
    await loadTile('dem', URL_A)
    expect(local.getItem('terrain-tiles-v1:dirty')).toBe('1')
    await settleTileStoreForTests()
    expect(local.getItem('terrain-tiles-v1:dirty')).toBeNull()
  })

  it('after a page closed mid-drain, finds unindexed tiles by probing the disk', async () => {
    vi.stubGlobal('fetch', okFetch(7))
    await loadTile('dem', URL_A)
    await settleTileStoreForTests()
    await clearMetaRecords()
    local.setItem('terrain-tiles-v1:dirty', '1')
    reload()
    const fetchTile = okFetch(0)
    vi.stubGlobal('fetch', fetchTile)
    expect(asArray(await loadTile('dem', URL_A))).toEqual([7])
    expect(fetchTile).not.toHaveBeenCalled()
    expect(getTileStoreStats().probing).toBe(true)
    // The idle pass indexes the rest and ends probing for later visits.
    await adoptTileStoreOrphansNowForTests()
    expect(local.getItem('terrain-tiles-v1:dirty')).toBeNull()
    reload()
    expect(asArray(await loadTile('dem', URL_A))).toEqual([7])
    expect(getTileStoreStats().probing).toBe(false)
  })

  it('re-indexes tiles whose metadata never landed', async () => {
    vi.stubGlobal('fetch', okFetch(6))
    await loadTile('dem', URL_A)
    await settleTileStoreForTests()
    await clearMetaRecords()
    reload()
    const fetchTile = okFetch(0)
    vi.stubGlobal('fetch', fetchTile)
    await adoptTileStoreOrphansNowForTests()
    expect(getTileStoreStats().adopted).toBe(1)
    expect((await getTileStoreUsage())?.tiles).toBe(1)
    reload()
    expect(asArray(await loadTile('dem', URL_A))).toEqual([6])
    expect(fetchTile).not.toHaveBeenCalled()
  })
})

/** Simulates a page closed after a tile write but before its metadata flush. */
async function clearMetaRecords() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const r = (idb as unknown as IDBFactory).open('terrain-tiles-v1', 1)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  const tx = db.transaction('meta', 'readwrite')
  tx.objectStore('meta').clear()
  await new Promise<void>((resolve) => {
    tx.oncomplete = () => resolve()
  })
}

it('works as a plain fetch when storage refuses to open (private window)', async () => {
  vi.stubGlobal('document', {})
  vi.stubGlobal('indexedDB', {
    open() {
      const req: { onerror?: () => void } = {}
      setTimeout(() => req.onerror?.(), 0)
      return req
    },
  })
  vi.stubGlobal('caches', {
    open: async () => {
      throw new DOMException('denied', 'SecurityError')
    },
  })
  const fetchTile = okFetch(1)
  vi.stubGlobal('fetch', fetchTile)
  expect(asArray(await loadTile('dem', URL_A))).toEqual([1])
  expect(asArray(await loadTile('dem', URL_A))).toEqual([1])
  expect(fetchTile).toHaveBeenCalledTimes(2)
})
