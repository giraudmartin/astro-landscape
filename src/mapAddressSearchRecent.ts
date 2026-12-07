import type { AddressSearchResult } from './addressSearch'

export const MAP_ADDRESS_SEARCH_RECENT_STORAGE_KEY =
  'astro-landscape.map-address-search-recent.v1'

export const MAP_ADDRESS_SEARCH_RECENT_MAX = 5

function storage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function parseBbox(value: unknown): AddressSearchResult['bbox'] {
  if (!Array.isArray(value) || value.length !== 4) return null
  const bbox = value.map(Number)
  if (!bbox.every(Number.isFinite)) return null
  return [bbox[0], bbox[1], bbox[2], bbox[3]]
}

function parseEntry(value: unknown): AddressSearchResult | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Partial<AddressSearchResult>
  const label = typeof raw.label === 'string' ? raw.label.trim() : ''
  if (!label || !isFiniteNumber(raw.lat) || !isFiniteNumber(raw.lon)) return null
  const kind =
    typeof raw.kind === 'string' && raw.kind.trim()
      ? raw.kind.trim()
      : undefined
  return {
    label,
    lat: raw.lat,
    lon: raw.lon,
    bbox: parseBbox(raw.bbox),
    ...(kind ? { kind } : {}),
  }
}

function samePlace(a: AddressSearchResult, b: AddressSearchResult): boolean {
  return (
    Math.abs(a.lat - b.lat) < 1e-5 &&
    Math.abs(a.lon - b.lon) < 1e-5 &&
    a.label.toLowerCase() === b.label.toLowerCase()
  )
}

/** Most-recent-first place picks for the map address search. */
export function readRecentAddressSearches(): AddressSearchResult[] {
  const store = storage()
  if (!store) return []
  let raw: string | null = null
  try {
    raw = store.getItem(MAP_ADDRESS_SEARCH_RECENT_STORAGE_KEY)
  } catch {
    return []
  }
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const out: AddressSearchResult[] = []
    for (const entry of parsed) {
      const next = parseEntry(entry)
      if (!next) continue
      if (out.some((item) => samePlace(item, next))) continue
      out.push(next)
      if (out.length >= MAP_ADDRESS_SEARCH_RECENT_MAX) break
    }
    return out
  } catch {
    return []
  }
}

/** Push a selected place to the front; keep at most 5 unique entries. */
export function rememberRecentAddressSearch(
  result: AddressSearchResult,
): AddressSearchResult[] {
  const label = result.label.trim()
  if (!label || !Number.isFinite(result.lat) || !Number.isFinite(result.lon)) {
    return readRecentAddressSearches()
  }
  const entry: AddressSearchResult = {
    label,
    lat: result.lat,
    lon: result.lon,
    bbox: result.bbox ?? null,
    ...(result.kind?.trim() ? { kind: result.kind.trim() } : {}),
  }
  const next = [
    entry,
    ...readRecentAddressSearches().filter((item) => !samePlace(item, entry)),
  ].slice(0, MAP_ADDRESS_SEARCH_RECENT_MAX)

  const store = storage()
  if (!store) return next
  try {
    store.setItem(MAP_ADDRESS_SEARCH_RECENT_STORAGE_KEY, JSON.stringify(next))
  } catch {
    /* private mode / quota */
  }
  return next
}
