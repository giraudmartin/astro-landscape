import notes from './notes.json'

export type Release = (typeof notes)[number]
export const history: Release[] = notes
export const versionKey = 'astro-landscape.lastSeenVersion'
const valid = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

export function compareVersions(a: string, b: string) {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

// Entries are validated in newest-first order before publication.
export function unseen(releases: Release[], last: string | null) {
  const announced = releases.filter(r => r.announce)
  if (!last || !valid.test(last)) return announced.slice(0, 1)
  return announced.filter(r => compareVersions(r.version, last) > 0)
}

let sessionVersion: string | null = null

export function lastSeen() {
  try {
    const stored = localStorage.getItem(versionKey)
    if (stored && valid.test(stored) &&
      (!sessionVersion || compareVersions(stored, sessionVersion) > 0)) return stored
  } catch { /* Storage may be disabled. */ }
  return sessionVersion
}

export function acknowledge(version: string) {
  const previous = lastSeen()
  if (previous && compareVersions(previous, version) >= 0) return
  sessionVersion = version
  try { localStorage.setItem(versionKey, version) } catch { /* Keep in memory. */ }
}
