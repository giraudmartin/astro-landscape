const STORAGE_KEY = 'astro-landscape.celestial-search-recent.v1'
const MAX_RECENT = 5

export function readRecentCelestialIds(): string[] {
  try {
    const ids: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(ids)) return []
    const valid = ids.filter((id): id is string => typeof id === 'string' && !!id.trim())
    return [...new Set(valid)].slice(0, MAX_RECENT)
  } catch {
    return []
  }
}

export function rememberCelestialId(id: string): void {
  const ids = [id, ...readRecentCelestialIds().filter((other) => other !== id)]
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids.slice(0, MAX_RECENT)))
  } catch {
    // Selecting a target must still work when storage is disabled or full.
  }
}
