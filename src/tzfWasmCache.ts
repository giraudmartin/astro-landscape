/** Cache Storage name and key for the timezone polygon file. */
export const TZF_WASM_CACHE_NAME = 'sphere-tzf-wasm'

export function tzfWasmCacheKey(version: string): string {
  return `/__sphere_tzf_wasm__/${version}`
}
