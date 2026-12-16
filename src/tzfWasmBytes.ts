import wasmUrl from 'tzf-wasm/tzf_wasm_bg.wasm?url'
import { TZF_WASM_CACHE_NAME, tzfWasmCacheKey } from './tzfWasmCache'

export { TZF_WASM_CACHE_NAME, tzfWasmCacheKey } from './tzfWasmCache'

async function fetchWasm(): Promise<ArrayBuffer> {
  const res = await fetch(wasmUrl)
  if (!res.ok) throw new Error(`tzf wasm HTTP ${res.status}`)
  const bytes = await res.arrayBuffer()
  if (bytes.byteLength < 8) throw new Error('tzf wasm response was empty')
  return bytes
}

/** Browser loader. Falls back to a plain fetch when Cache Storage is blocked. */
export async function loadTzfWasmBytes(version: string): Promise<ArrayBuffer> {
  if (typeof caches === 'undefined') return fetchWasm()
  const cacheKey = tzfWasmCacheKey(version)
  try {
    const cache = await caches.open(TZF_WASM_CACHE_NAME)
    const hit = await cache.match(cacheKey)
    if (hit) {
      const cached = await hit.arrayBuffer()
      if (cached.byteLength > 8) return cached
      await cache.delete(cacheKey)
    }
    const bytes = await fetchWasm()
    const stale = await cache.keys()
    await Promise.all(stale.map((request) => cache.delete(request)))
    await cache.put(
      cacheKey,
      new Response(bytes.slice(0), {
        headers: { 'content-type': 'application/wasm' },
      }),
    )
    return bytes
  } catch {
    return fetchWasm()
  }
}
