/**
 * Minimal in-memory Cache Storage + IndexedDB for tile store tests (Node has
 * neither). Only the calls `tileStore.ts` makes are implemented.
 */

type Row = Record<string, unknown>

class FakeRequest<T> {
  result!: T
  error: unknown = null
  onsuccess: (() => void) | null = null
  onerror: (() => void) | null = null
}

class FakeObjectStore {
  private rows: Map<string, Row>
  private keyPath: string
  private tx: FakeTransaction
  constructor(rows: Map<string, Row>, keyPath: string, tx: FakeTransaction) {
    this.rows = rows
    this.keyPath = keyPath
    this.tx = tx
  }
  createIndex() {
    return {}
  }
  private request<T>(fn: () => T): FakeRequest<T> {
    const req = new FakeRequest<T>()
    this.tx.pending++
    setTimeout(() => {
      req.result = fn()
      req.onsuccess?.()
      this.tx.settle()
    }, 0)
    return req
  }
  put(value: Row) {
    return this.request(() => {
      this.rows.set(value[this.keyPath] as string, { ...value })
      return value[this.keyPath]
    })
  }
  get(key: string) {
    return this.request(() => this.rows.get(key))
  }
  delete(key: string) {
    return this.request(() => {
      this.rows.delete(key)
    })
  }
  clear() {
    return this.request(() => this.rows.clear())
  }
  getAll() {
    return this.request(() => [...this.rows.values()])
  }
  getAllKeys() {
    return this.request(() => [...this.rows.keys()])
  }
}

class FakeTransaction {
  pending = 0
  oncomplete: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  error = null
  private db: FakeDatabase
  constructor(db: FakeDatabase) {
    this.db = db
    // Requests are queued synchronously after creation; none queued → completes.
    setTimeout(() => {
      if (this.pending === 0) this.oncomplete?.()
    }, 0)
  }
  objectStore(name: string) {
    const store = this.db.stores.get(name)!
    return new FakeObjectStore(store.rows, store.keyPath, this)
  }
  settle() {
    this.pending--
    if (this.pending === 0) setTimeout(() => this.oncomplete?.(), 0)
  }
}

class FakeDatabase {
  stores = new Map<string, { rows: Map<string, Row>; keyPath: string }>()
  onversionchange: (() => void) | null = null
  createObjectStore(name: string, opts: { keyPath: string }) {
    this.stores.set(name, { rows: new Map(), keyPath: opts.keyPath })
    return new FakeObjectStore(this.stores.get(name)!.rows, opts.keyPath, new FakeTransaction(this))
  }
  transaction() {
    return new FakeTransaction(this)
  }
  close() {}
}

export function createFakeIndexedDb() {
  const dbs = new Map<string, FakeDatabase>()
  return {
    dbs,
    open(name: string) {
      const req = new FakeRequest<FakeDatabase>() as FakeRequest<FakeDatabase> & {
        onupgradeneeded: (() => void) | null
        onblocked: (() => void) | null
      }
      req.onupgradeneeded = null
      req.onblocked = null
      setTimeout(() => {
        let db = dbs.get(name)
        if (!db) {
          db = new FakeDatabase()
          dbs.set(name, db)
          req.result = db
          req.onupgradeneeded?.()
        }
        req.result = db
        req.onsuccess?.()
      }, 0)
      return req
    },
  }
}

type Stored = { body: ArrayBuffer; headers: [string, string][] }

export function createFakeCacheStorage() {
  const caches = new Map<string, Map<string, Stored>>()
  const open = async (name: string) => {
    let entries = caches.get(name)
    if (!entries) {
      entries = new Map()
      caches.set(name, entries)
    }
    const map = entries
    return {
      async match(url: string) {
        const hit = map.get(url)
        return hit ? new Response(hit.body.slice(0), { headers: hit.headers }) : undefined
      },
      async put(url: string, res: Response) {
        map.set(url, { body: await res.arrayBuffer(), headers: [...res.headers.entries()] })
      },
      async delete(url: string) {
        return map.delete(url)
      },
      async keys() {
        return [...map.keys()].map((url) => ({ url }))
      },
    }
  }
  return {
    caches,
    storage: {
      open,
      async delete(name: string) {
        return caches.delete(name)
      },
      async keys() {
        return [...caches.keys()]
      },
    },
  }
}
