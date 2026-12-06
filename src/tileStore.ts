/**
 * Persistent tile bytes for the DEM (Mapterhorn), imagery (Esri) and
 * night-lights (GIBS) sources, shared by the 2D map, the immersive mesh and
 * the DEM worker.
 *
 * Read path: disk (Cache Storage; IndexedDB blobs when Cache Storage is
 * unavailable) → network. Only 200 responses with a body are stored. 404/204
 * "no tile here" answers are remembered apart, for a few days only. Without
 * IndexedDB, or when any storage call throws, every read is a plain fetch.
 *
 * Keys are the upstream tile URLs: the dev Mapterhorn proxy maps onto the same
 * key, and tile bytes do not depend on the terrain quality, so every quality
 * shares one copy. Esri / GIBS tiles stay on this device (no redistribution);
 * attribution is unchanged.
 */

export type TileSource = 'dem' | 'esri' | 'gibs'

export type TileResult =
  | { kind: 'ok'; bytes: ArrayBuffer; from: 'disk' | 'network' }
  | { kind: 'missing' }
  /** status 0: network failure or timeout. */
  | { kind: 'error'; status: number }

export type TileLoadOptions = {
  /** Where to fetch from when it differs from the key (dev proxy). */
  fetchUrl?: string
  signal?: AbortSignal
  timeoutMs?: number
}

const STORE_VERSION = 1
export const TILE_CACHE_NAME = `terrain-tiles-v${STORE_VERSION}`
const CACHE_NAME_RE = /^terrain-tiles-v\d+$/
const DB_NAME = TILE_CACHE_NAME
const STORED_AT_HEADER = 'x-tile-stored-at'
const SIZE_HEADER = 'x-tile-bytes'

const DAY_MS = 86_400_000
const TTL_MS: Record<TileSource, number> = {
  dem: 90 * DAY_MS,
  esri: 7 * DAY_MS,
  gibs: 30 * DAY_MS,
}
const MISS_TTL_MS = 3 * DAY_MS
/** A first read never waits longer than this for IndexedDB to open. */
const STORE_WAIT_MS = 1_500
const WRITE_CONCURRENCY = 4
/** Writes start once no tile fetch has been in flight for this long. */
const WRITE_QUIET_MS = 1_500
const WRITE_HOLD_MAX_MS = 60_000
/**
 * Writes still queued past this (or past the disk budget, if lower) are
 * dropped: the tile is refetched next visit. Blobs, not JS heap.
 */
const MAX_PENDING_WRITE_BYTES = 384 * 1024 * 1024
const META_FLUSH_MS = 2_000
const EVICT_DEBOUNCE_MS = 15_000
const EVICT_LOW_WATER = 0.8
const EVICT_BATCH = 64

export const TILE_STORE_DESKTOP_BUDGET_BYTES = 500 * 1024 * 1024
export const TILE_STORE_PHONE_BUDGET_BYTES = 150 * 1024 * 1024

type MetaRecord = { u: string; b: number; s: number; t: number; k: TileSource }
type MissRecord = { u: string; s: number }
type BlobRecord = { u: string; d: Blob; s: number }

type Backend = {
  kind: 'cache' | 'idb'
  read(url: string): Promise<{ bytes: ArrayBuffer; storedAt: number } | null>
  write(url: string, blob: Blob, storedAt: number): Promise<void>
  /** Every stored URL (maintenance only). */
  list(): Promise<string[]>
  /** Size and age without reading the body. */
  peek(url: string): Promise<{ size: number; storedAt: number } | null>
  remove(urls: string[]): Promise<void>
  clear(): Promise<void>
}

type Store = {
  /** null in workers: read-only store, nothing written or indexed. */
  db: IDBDatabase | null
  backend: Backend
  /** URLs known to be on disk; null = not loaded (workers), probe the backend. */
  keys: Set<string> | null
  /** Last session ended with unindexed writes: probe the backend on index misses. */
  probe: boolean
  misses: Map<string, number>
}

type MainStore = Store & { db: IDBDatabase; keys: Set<string> }

function writable(store: Store | null | undefined): store is MainStore {
  return store?.db != null
}

const MISSING: TileResult = { kind: 'missing' }

const stats = {
  backend: 'none' as 'none' | 'cache' | 'idb',
  openMs: 0,
  openedAtMs: 0,
  diskHits: 0,
  diskBytes: 0,
  staleHits: 0,
  networkFetches: 0,
  networkBytes: 0,
  negativeHits: 0,
  writes: 0,
  writeBytes: 0,
  writeDrops: 0,
  writeErrors: 0,
  evicted: 0,
  evictedBytes: 0,
  adopted: 0,
  /** This session probes the backend on index misses (previous one closed mid-drain). */
  probing: false,
  /** Reads served from a tile still waiting to be written. */
  queuedHits: 0,
  /** performance.now() of the first disk write this session (0 = none yet). */
  firstWriteMs: 0,
}

let storePromise: Promise<Store | null> | null = null
/** undefined until the store finished opening (or failed to). */
let openedStore: Store | null | undefined
let writesDisabled = false
let capBytes = TILE_STORE_DESKTOP_BUDGET_BYTES
let maintenance = false
let persistAsked = false

function idbRequest<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

function idbDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

function openDb(): Promise<IDBDatabase | null> {
  const idb = (globalThis as { indexedDB?: IDBFactory }).indexedDB
  if (!idb) return Promise.resolve(null)
  return new Promise((resolve) => {
    let r: IDBOpenDBRequest
    try {
      r = idb.open(DB_NAME, 1)
    } catch {
      resolve(null)
      return
    }
    r.onupgradeneeded = () => {
      const db = r.result
      db.createObjectStore('meta', { keyPath: 'u' }).createIndex('t', 't')
      db.createObjectStore('miss', { keyPath: 'u' })
      db.createObjectStore('blob', { keyPath: 'u' })
    }
    r.onsuccess = () => {
      const db = r.result
      db.onversionchange = () => db.close()
      resolve(db)
    }
    r.onerror = () => resolve(null)
    r.onblocked = () => resolve(null)
  })
}

async function openCacheBackend(): Promise<Backend | null> {
  const storage = (globalThis as { caches?: CacheStorage }).caches
  if (!storage) return null
  let cache: Cache
  try {
    cache = await storage.open(TILE_CACHE_NAME)
  } catch {
    // Firefox private windows throw SecurityError here.
    return null
  }
  return {
    kind: 'cache',
    async read(url) {
      const res = await cache.match(url)
      if (!res) return null
      const storedAt = Number(res.headers.get(STORED_AT_HEADER)) || 0
      return { bytes: await res.arrayBuffer(), storedAt }
    },
    write: (url, blob, storedAt) =>
      cache.put(
        url,
        new Response(blob, {
          headers: {
            'content-type': blob.type,
            [STORED_AT_HEADER]: String(storedAt),
            [SIZE_HEADER]: String(blob.size),
          },
        }),
      ),
    async list() {
      return (await cache.keys()).map((r) => r.url)
    },
    async peek(url) {
      const res = await cache.match(url)
      if (!res) return null
      const size = Number(res.headers.get(SIZE_HEADER)) || (await res.blob()).size
      return { size, storedAt: Number(res.headers.get(STORED_AT_HEADER)) || 0 }
    },
    async remove(urls) {
      await Promise.all(urls.map((u) => cache.delete(u)))
    },
    async clear() {
      await storage.delete(TILE_CACHE_NAME)
      cache = await storage.open(TILE_CACHE_NAME)
    },
  }
}

function idbBackend(db: IDBDatabase): Backend {
  return {
    kind: 'idb',
    async read(url) {
      const rec = (await idbRequest(db.transaction('blob').objectStore('blob').get(url))) as
        | BlobRecord
        | undefined
      if (!rec) return null
      return { bytes: await rec.d.arrayBuffer(), storedAt: rec.s }
    },
    async write(url, blob, storedAt) {
      const tx = db.transaction('blob', 'readwrite')
      tx.objectStore('blob').put({ u: url, d: blob, s: storedAt } satisfies BlobRecord)
      await idbDone(tx)
    },
    async list() {
      return (await idbRequest(db.transaction('blob').objectStore('blob').getAllKeys())) as string[]
    },
    async peek(url) {
      const rec = (await idbRequest(db.transaction('blob').objectStore('blob').get(url))) as
        | BlobRecord
        | undefined
      return rec ? { size: rec.d.size, storedAt: rec.s } : null
    },
    async remove(urls) {
      const tx = db.transaction('blob', 'readwrite')
      for (const u of urls) tx.objectStore('blob').delete(u)
      await idbDone(tx)
    },
    async clear() {
      const tx = db.transaction('blob', 'readwrite')
      tx.objectStore('blob').clear()
      await idbDone(tx)
    },
  }
}

async function initStore(): Promise<Store | null> {
  const t0 = performance.now()
  // Workers sit on the DEM decode path: Cache Storage reads only, no
  // IndexedDB open, no writes (the main thread stores what it fetches).
  if (typeof document === 'undefined') {
    const backend = await openCacheBackend()
    return backend ? { db: null, backend, keys: null, probe: true, misses: new Map() } : null
  }
  const [db, cacheBackend] = await Promise.all([openDb(), openCacheBackend()])
  if (!db) return null
  const backend = cacheBackend ?? idbBackend(db)
  const tx = db.transaction(['meta', 'miss'])
  const [k, m] = await Promise.all([
    idbRequest(tx.objectStore('meta').getAllKeys()),
    idbRequest(tx.objectStore('miss').getAll()),
  ])
  const misses = new Map<string, number>()
  const now = Date.now()
  for (const r of m as MissRecord[]) if (now - r.s < MISS_TTL_MS) misses.set(r.u, r.s)
  stats.backend = backend.kind
  stats.openMs = Math.round(performance.now() - t0)
  stats.openedAtMs = Math.round(performance.now())
  const probe = readDirty()
  stats.probing = probe
  // Ours to clear once the idle pass re-indexed the orphans.
  dirtyMarked ||= probe
  return { db, backend, keys: new Set(k as string[]), probe, misses }
}

/**
 * Set while writes or their metadata are pending, cleared once all landed:
 * still set at startup → the previous page closed mid-drain.
 */
const DIRTY_KEY = `${TILE_CACHE_NAME}:dirty`
let dirtyMarked = false
/** Metadata transactions not committed yet. */
let metaFlushes = 0

function localStore(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null
  } catch {
    return null
  }
}

function readDirty(): boolean {
  try {
    return localStore()?.getItem(DIRTY_KEY) === '1'
  } catch {
    return false
  }
}

function markDirty() {
  if (dirtyMarked) return
  dirtyMarked = true
  try {
    localStore()?.setItem(DIRTY_KEY, '1')
  } catch {
    /* quota / disabled: probing stays off, the idle pass still re-indexes */
  }
}

function markCleanIfIdle() {
  if (!dirtyMarked || writeQueue.length > 0 || activeWrites.size > 0) return
  if (pendingMeta.size > 0 || metaFlushes > 0) return
  dirtyMarked = false
  try {
    localStore()?.removeItem(DIRTY_KEY)
  } catch {
    /* ignore */
  }
}

function getStore(): Promise<Store | null> {
  storePromise ??= initStore()
    .catch(() => null)
    .then((store) => {
      openedStore = store
      return store
    })
  return storePromise
}

function waitStore(): Promise<Store | null> {
  if (openedStore !== undefined) return Promise.resolve(openedStore)
  return Promise.race([
    getStore(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), STORE_WAIT_MS)),
  ])
}

// ---------------------------------------------------------------- metadata

const pendingMeta = new Map<string, MetaRecord>()
const pendingMiss = new Map<string, MissRecord>()
let metaTimer: ReturnType<typeof setTimeout> | null = null
/** URLs whose last-used time was already bumped this session. */
const touched = new Set<string>()

function scheduleMetaFlush(store: MainStore) {
  if (metaTimer) return
  metaTimer = setTimeout(() => {
    metaTimer = null
    void flushMeta(store)
  }, META_FLUSH_MS)
}

async function flushMeta(store: MainStore): Promise<void> {
  if (pendingMeta.size === 0 && pendingMiss.size === 0) {
    markCleanIfIdle()
    return
  }
  const meta = [...pendingMeta.values()]
  const miss = [...pendingMiss.values()]
  pendingMeta.clear()
  pendingMiss.clear()
  metaFlushes++
  try {
    const tx = store.db.transaction(['meta', 'miss'], 'readwrite')
    const metaStore = tx.objectStore('meta')
    const missStore = tx.objectStore('miss')
    for (const r of meta) metaStore.put(r)
    for (const r of miss) missStore.put(r)
    await idbDone(tx)
  } catch {
    /* metadata is advisory: a lost record only weakens LRU order */
    return
  } finally {
    metaFlushes--
  }
  markCleanIfIdle()
}

function touch(store: MainStore, url: string, source: TileSource, bytes: number, storedAt: number) {
  if (touched.has(url)) return
  touched.add(url)
  pendingMeta.set(url, { u: url, b: bytes, s: storedAt, t: Date.now(), k: source })
  scheduleMetaFlush(store)
}

function rememberMiss(store: MainStore, url: string) {
  const now = Date.now()
  store.misses.set(url, now)
  pendingMiss.set(url, { u: url, s: now })
  scheduleMetaFlush(store)
}

// ---------------------------------------------------------------- writes

type WriteJob = { store: MainStore; url: string; source: TileSource; blob: Blob; at: number }
const writeQueue: WriteJob[] = []
const activeWrites = new Set<Promise<void>>()
let pendingWriteBytes = 0

/** Tiles fetched but not on disk yet (queued or being written): later reads use these. */
const queuedBlobs = new Map<string, Blob>()
/** Tile fetches in flight on this thread; writes wait for the network to go quiet. */
let netInFlight = 0
let lastNetEnd = 0
let pumpTimer: ReturnType<typeof setTimeout> | null = null
/** Writes wait until this time while a terrain build is in progress. */
let holdUntil = 0
/** Tests: drain without waiting for a quiet network. */
let drainNow = false

/**
 * Defer disk writes while a terrain build competes for the CPU. A hold that is
 * never released expires after `WRITE_HOLD_MAX_MS`.
 */
export function holdTileStoreWrites(hold: boolean): void {
  holdUntil = hold ? Date.now() + WRITE_HOLD_MAX_MS : 0
  if (pumpTimer) {
    clearTimeout(pumpTimer)
    pumpTimer = null
  }
  pumpWrites()
}

function canQueue(store: MainStore, url: string, size: number): boolean {
  if (writesDisabled || size === 0 || queuedBlobs.has(url) || store.keys.has(url)) return false
  if (pendingWriteBytes + size > Math.min(MAX_PENDING_WRITE_BYTES, capBytes)) {
    stats.writeDrops++
    return false
  }
  return true
}

function enqueueWrite(store: MainStore, url: string, source: TileSource, blob: Blob) {
  markDirty()
  pendingWriteBytes += blob.size
  queuedBlobs.set(url, blob)
  writeQueue.push({ store, url, source, blob, at: Date.now() })
  pumpWrites()
}

function persist(store: MainStore, url: string, source: TileSource, bytes: ArrayBuffer, type: string) {
  if (!canQueue(store, url, bytes.byteLength)) return
  // Blob copies now: the caller may transfer `bytes` to a worker right after.
  enqueueWrite(store, url, source, new Blob([bytes], { type }))
}

function schedulePump(delayMs: number) {
  if (pumpTimer) return
  pumpTimer = setTimeout(() => {
    pumpTimer = null
    pumpWrites()
  }, delayMs)
}

function pumpWrites() {
  if (writeQueue.length === 0) return
  // Disk writes during a burst of tile downloads slow the first load by ~10 %.
  if (!drainNow) {
    if (netInFlight > 0) return
    const wait = Math.max(lastNetEnd + WRITE_QUIET_MS, holdUntil) - Date.now()
    if (wait > 0) {
      schedulePump(wait)
      return
    }
  }
  while (activeWrites.size < WRITE_CONCURRENCY && writeQueue.length > 0) {
    const job = writeQueue.shift()!
    stats.firstWriteMs ||= Math.round(performance.now())
    const write: Promise<void> = runWrite(job).finally(() => {
      if (!activeWrites.delete(write)) return
      pendingWriteBytes -= job.blob.size
      queuedBlobs.delete(job.url)
      if (writeQueue.length > 0) pumpWrites()
      else if (activeWrites.size === 0) void flushMeta(job.store)
    })
    activeWrites.add(write)
  }
}

type Relay = (source: TileSource, url: string, blob: Blob) => void
let relay: Relay | null = null

/** Workers: hand tiles fetched from the network to the main thread, which owns writes. */
export function setTileStoreRelay(fn: Relay | null): void {
  relay = fn
}

/** Main thread: store a tile a worker fetched from the network. */
export function storeRelayedTile(source: TileSource, url: string, blob: Blob): void {
  const store = openedStore
  if (writable(store) && canQueue(store, url, blob.size)) enqueueWrite(store, url, source, blob)
}

async function runWrite({ store, url, source, blob, at }: WriteJob): Promise<void> {
  if (writesDisabled) return
  const size = blob.size
  try {
    await store.backend.write(url, blob, at)
  } catch (err) {
    stats.writeErrors++
    if ((err as DOMException)?.name === 'QuotaExceededError') {
      // Free space now; stop writing for this session if that is not enough.
      if (stats.writeErrors > 2) writesDisabled = true
      if (maintenance) scheduleEviction(0)
    }
    return
  }
  stats.writes++
  stats.writeBytes += size
  store.keys?.add(url)
  touched.add(url)
  pendingMeta.set(url, { u: url, b: size, s: at, t: at, k: source })
  scheduleMetaFlush(store)
  if (maintenance) {
    scheduleEviction(EVICT_DEBOUNCE_MS)
    askPersistence()
  }
}

// ---------------------------------------------------------------- reads

async function fetchNetwork(url: string, opts: TileLoadOptions): Promise<
  | { kind: 'ok'; bytes: ArrayBuffer; type: string }
  | { kind: 'missing' }
  | { kind: 'error'; status: number }
> {
  const signal = opts.signal
  netInFlight++
  try {
    stats.networkFetches++
    const res = await fetch(opts.fetchUrl ?? url, { signal })
    // 204 = dev proxy's rewrite of an upstream 404.
    if (res.status === 404 || res.status === 204) return { kind: 'missing' }
    if (!res.ok) return { kind: 'error', status: res.status }
    const bytes = await res.arrayBuffer()
    stats.networkBytes += bytes.byteLength
    return { kind: 'ok', bytes, type: res.headers.get('content-type') ?? '' }
  } catch (err) {
    if (signal?.aborted) throw err
    return { kind: 'error', status: 0 }
  } finally {
    lastNetEnd = Date.now()
    if (--netInFlight === 0) pumpWrites()
  }
}

/**
 * Tile bytes for `url` (the upstream URL, used as the storage key).
 * Rejects only when `opts.signal` aborts; a timeout is `{ kind: 'error', status: 0 }`.
 */
export async function loadTile(
  source: TileSource,
  url: string,
  opts: TileLoadOptions = {},
): Promise<TileResult> {
  const outer = opts.signal
  outer?.throwIfAborted()
  const controller = new AbortController()
  const onAbort = () => controller.abort(outer?.reason)
  outer?.addEventListener('abort', onAbort, { once: true })
  const timer =
    opts.timeoutMs != null
      ? setTimeout(
          () => controller.abort(new DOMException('Tile fetch timed out', 'TimeoutError')),
          opts.timeoutMs,
        )
      : null
  try {
    return await loadTileOnce(source, url, { fetchUrl: opts.fetchUrl, signal: controller.signal })
  } catch (err) {
    if (outer?.aborted || !controller.signal.aborted) throw err
    return { kind: 'error', status: 0 }
  } finally {
    if (timer) clearTimeout(timer)
    outer?.removeEventListener('abort', onAbort)
  }
}

async function loadTileOnce(
  source: TileSource,
  url: string,
  opts: TileLoadOptions,
): Promise<TileResult> {
  const store = await waitStore()
  opts.signal?.throwIfAborted()
  const queued = queuedBlobs.get(url)
  if (queued) {
    stats.queuedHits++
    return { kind: 'ok', bytes: await queued.arrayBuffer(), from: 'disk' }
  }
  let stale: ArrayBuffer | null = null
  if (store) {
    const missAt = store.misses.get(url)
    if (missAt != null && Date.now() - missAt < MISS_TTL_MS) {
      stats.negativeHits++
      return MISSING
    }
    if (!store.keys || store.keys.has(url) || store.probe) {
      const hit = await store.backend.read(url).catch(() => null)
      opts.signal?.throwIfAborted()
      if (hit && Date.now() - hit.storedAt < TTL_MS[source]) {
        stats.diskHits++
        stats.diskBytes += hit.bytes.byteLength
        if (writable(store)) {
          store.keys.add(url)
          touch(store, url, source, hit.bytes.byteLength, hit.storedAt)
        }
        return { kind: 'ok', bytes: hit.bytes, from: 'disk' }
      }
      // Expired or gone: the refetch below rewrites it.
      if (hit) stale = hit.bytes
      store.keys?.delete(url)
    }
  }
  const net = await fetchNetwork(url, opts)
  if (net.kind === 'ok') {
    if (writable(store)) persist(store, url, source, net.bytes, net.type)
    else if (relay && net.bytes.byteLength > 0) relay(source, url, new Blob([net.bytes], { type: net.type }))
    return { kind: 'ok', bytes: net.bytes, from: 'network' }
  }
  if (net.kind === 'missing') {
    if (writable(store)) rememberMiss(store, url)
    return MISSING
  }
  // Offline or upstream down: an expired copy beats a hole.
  if (stale) {
    stats.staleHits++
    return { kind: 'ok', bytes: stale, from: 'disk' }
  }
  return net
}

// ---------------------------------------------------------------- maintenance

let evictTimer: ReturnType<typeof setTimeout> | null = null
let startupTimer: ReturnType<typeof setTimeout> | null = null
let evicting = false

function whenIdle(fn: () => void) {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
    .requestIdleCallback
  if (ric) ric(fn, { timeout: 5_000 })
  else setTimeout(fn, 0)
}

function scheduleEviction(delayMs: number) {
  if (evictTimer) clearTimeout(evictTimer)
  evictTimer = setTimeout(() => {
    evictTimer = null
    whenIdle(() => void evictIfNeeded())
  }, delayMs)
}

async function budgetBytes(): Promise<number> {
  let budget = capBytes
  try {
    const est = await navigator.storage?.estimate?.()
    if (est?.quota) budget = Math.min(budget, est.quota * 0.5)
  } catch {
    /* keep the cap */
  }
  return budget
}

async function readAllMeta(store: MainStore): Promise<MetaRecord[]> {
  await flushMeta(store)
  return (await idbRequest(store.db.transaction('meta').objectStore('meta').getAll())) as MetaRecord[]
}

/** LRU trim down to 80 % of the budget, in small batches off the hot path. */
async function evictIfNeeded(): Promise<void> {
  if (evicting) return
  const store = await getStore()
  if (!writable(store)) return
  evicting = true
  try {
    const budget = await budgetBytes()
    const all = await readAllMeta(store)
    let total = all.reduce((a, r) => a + r.b, 0)
    if (total <= budget) return
    all.sort((a, b) => a.t - b.t)
    const victims: MetaRecord[] = []
    for (const r of all) {
      if (total <= budget * EVICT_LOW_WATER) break
      victims.push(r)
      total -= r.b
    }
    for (let i = 0; i < victims.length; i += EVICT_BATCH) {
      const batch = victims.slice(i, i + EVICT_BATCH)
      const urls = batch.map((r) => r.u)
      await store.backend.remove(urls)
      const tx = store.db.transaction('meta', 'readwrite')
      for (const u of urls) tx.objectStore('meta').delete(u)
      await idbDone(tx)
      for (const r of batch) {
        store.keys?.delete(r.u)
        touched.delete(r.u)
        stats.evicted++
        stats.evictedBytes += r.b
      }
      await new Promise((r) => setTimeout(r, 0))
    }
  } catch {
    /* next write retries */
  } finally {
    evicting = false
  }
}

async function dropExpiredMisses(store: MainStore): Promise<void> {
  const now = Date.now()
  const all = (await idbRequest(store.db.transaction('miss').objectStore('miss').getAll())) as MissRecord[]
  const old = all.filter((r) => now - r.s >= MISS_TTL_MS)
  if (old.length === 0) return
  const tx = store.db.transaction('miss', 'readwrite')
  for (const r of old) tx.objectStore('miss').delete(r.u)
  await idbDone(tx)
}

function sourceOf(url: string): TileSource {
  if (url.includes('mapterhorn')) return 'dem'
  if (url.includes('arcgisonline')) return 'esri'
  return 'gibs'
}

/**
 * Index tiles on disk that have no metadata (page closed between a write and
 * its metadata flush): oldest first for LRU, so they go before used tiles.
 */
async function adoptOrphans(store: MainStore): Promise<void> {
  const orphans = (await store.backend.list()).filter(
    (u) => !store.keys.has(u) && !queuedBlobs.has(u),
  )
  for (let i = 0; i < orphans.length; i += EVICT_BATCH) {
    for (const u of orphans.slice(i, i + EVICT_BATCH)) {
      const info = await store.backend.peek(u).catch(() => null)
      if (!info) continue
      store.keys.add(u)
      pendingMeta.set(u, { u, b: info.size, s: info.storedAt, t: info.storedAt, k: sourceOf(u) })
      stats.adopted++
    }
    await flushMeta(store)
    await new Promise((r) => setTimeout(r, 0))
  }
  store.probe = false
  await flushMeta(store)
}

async function dropOldVersions(): Promise<void> {
  const storage = (globalThis as { caches?: CacheStorage }).caches
  if (!storage) return
  for (const name of await storage.keys()) {
    if (CACHE_NAME_RE.test(name) && name !== TILE_CACHE_NAME) await storage.delete(name)
  }
}

function askPersistence() {
  if (persistAsked) return
  persistAsked = true
  const storage = globalThis.navigator?.storage
  if (!storage?.persist) return
  // Firefox answers persist() with a permission prompt on first load.
  if (/Firefox\//.test(globalThis.navigator?.userAgent ?? '')) return
  void storage
    .persisted()
    .then((yes) => (yes ? true : storage.persist()))
    .catch(() => {})
}

/**
 * Main thread only: opens the store early, then runs LRU eviction (after
 * writes and once shortly after start) under `capBytes`.
 */
export function startTileStoreMaintenance(opts: { capBytes: number }): void {
  capBytes = opts.capBytes
  if (maintenance) return
  maintenance = true
  void getStore()
  startupTimer = setTimeout(
    () =>
      whenIdle(() => {
        void getStore().then(async (store) => {
          if (!writable(store)) return
          await dropOldVersions().catch(() => {})
          await dropExpiredMisses(store).catch(() => {})
          await adoptOrphans(store).catch(() => {})
          await evictIfNeeded()
        })
      }),
    30_000,
  )
  const flushOnHide = () => {
    if (writable(openedStore)) void flushMeta(openedStore)
  }
  globalThis.addEventListener?.('pagehide', flushOnHide)
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushOnHide()
  })
  ;(globalThis as { __terrainTileCacheStats?: () => unknown }).__terrainTileCacheStats = () => ({
    ...stats,
    capMb: Math.round(capBytes / 1048576),
    pendingWrites: writeQueue.length + activeWrites.size,
  })
}

/** Bytes and tile count currently on disk; null when no store is available. */
export async function getTileStoreUsage(): Promise<{ bytes: number; tiles: number } | null> {
  const store = await getStore()
  if (!writable(store)) return null
  try {
    const all = await readAllMeta(store)
    return { bytes: all.reduce((a, r) => a + r.b, 0), tiles: all.length }
  } catch {
    return null
  }
}

/** Forget every stored tile and "no tile" answer. */
export async function clearTileStore(): Promise<void> {
  const store = await getStore()
  if (!writable(store)) return
  for (const job of writeQueue) pendingWriteBytes -= job.blob.size
  for (const job of writeQueue) queuedBlobs.delete(job.url)
  writeQueue.length = 0
  pendingMeta.clear()
  pendingMiss.clear()
  touched.clear()
  store.keys?.clear()
  store.misses.clear()
  await store.backend.clear()
  const tx = store.db.transaction(['meta', 'miss', 'blob'], 'readwrite')
  tx.objectStore('meta').clear()
  tx.objectStore('miss').clear()
  tx.objectStore('blob').clear()
  await idbDone(tx)
}

export function getTileStoreStats(): Readonly<typeof stats> {
  return stats
}

/** Test-only: forget the opened store so the next read re-detects globals. */
export function resetTileStoreForTests(): void {
  storePromise = null
  openedStore = undefined
  writesDisabled = false
  maintenance = false
  persistAsked = false
  capBytes = TILE_STORE_DESKTOP_BUDGET_BYTES
  writeQueue.length = 0
  activeWrites.clear()
  queuedBlobs.clear()
  pendingWriteBytes = 0
  netInFlight = 0
  lastNetEnd = 0
  holdUntil = 0
  drainNow = false
  relay = null
  if (pumpTimer) clearTimeout(pumpTimer)
  pumpTimer = null
  pendingMeta.clear()
  pendingMiss.clear()
  touched.clear()
  if (metaTimer) clearTimeout(metaTimer)
  metaTimer = null
  if (evictTimer) clearTimeout(evictTimer)
  evictTimer = null
  if (startupTimer) clearTimeout(startupTimer)
  startupTimer = null
  for (const k of Object.keys(stats) as (keyof typeof stats)[]) {
    if (typeof stats[k] === 'number') (stats[k] as number) = 0
  }
  stats.backend = 'none'
  stats.probing = false
  dirtyMarked = false
  metaFlushes = 0
}

/** Test-only: run the LRU pass now. */
export function evictTileStoreNowForTests(): Promise<void> {
  return evictIfNeeded()
}

/** Test-only: index orphaned tiles now. */
export async function adoptTileStoreOrphansNowForTests(): Promise<void> {
  const store = await getStore()
  if (writable(store)) await adoptOrphans(store)
}

/** Test-only: wait for queued writes and metadata to land. */
export async function settleTileStoreForTests(): Promise<void> {
  drainNow = true
  try {
    pumpWrites()
    while (writeQueue.length > 0 || activeWrites.size > 0) {
      await new Promise((r) => setTimeout(r, 0))
    }
  } finally {
    drainNow = false
  }
  const store = await getStore()
  if (writable(store)) await flushMeta(store)
  while (metaFlushes > 0) await new Promise((r) => setTimeout(r, 0))
}
