import { loadTzfWasmBytes } from '#tzf-wasm-bytes'

/**
 * Legal timezone polygons come from the npm package `tzf-wasm`.
 * The code is MIT. The boundaries are OpenStreetMap data via
 * timezone-boundary-builder, licensed ODbL: commercial use of Sphere is
 * allowed, and the polygon data stays under ODbL.
 *
 * Refresh both the shapes and the finder with:
 *   npm install tzf-wasm@latest
 * then rebuild. The Cache Storage key is that package version, so the
 * previous download is discarded.
 */

/** Pin whose legal timezone drives the civil clock. Null means UTC. */
export type CivilPlace = { lat: number; lon: number }

export type TimeZoneEngineStatus = 'loading' | 'ready' | 'failed'

type ZoneHit = { name: string; authoritative: boolean }

type WallParts = {
  year: string
  month: string
  day: string
  hour: string
  minute: string
  second: string
}

type TzfModule = typeof import('tzf-wasm')
type TzfFinder = InstanceType<TzfModule['WasmFinder']>

const zoneCache = new Map<string, ZoneHit>()
const formatters = new Map<string, Intl.DateTimeFormat>()
const listeners = new Set<() => void>()

let status: TimeZoneEngineStatus = 'loading'
let epoch = 0
let pending: Promise<void> | null = null
let finder: TzfFinder | null = null

const UTC_HIT: ZoneHit = { name: 'UTC', authoritative: true }
const UNAVAILABLE: ZoneHit = { name: 'UTC', authoritative: false }

function publish(next: TimeZoneEngineStatus): void {
  status = next
  epoch += 1
  zoneCache.clear()
  for (const listener of listeners) listener()
}

export function timeZoneEngineStatus(): TimeZoneEngineStatus {
  return status
}

/** Bumps when the dataset becomes ready or fails, so cached civil windows rebuild. */
export function timeZoneEngineEpoch(): number {
  return epoch
}

export function subscribeTimeZoneEngine(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Load the polygon dataset off the startup path. Safe to call more than once.
 * A failed attempt can be retried by calling again.
 */
export function ensureTimeZoneEngine(): Promise<void> {
  if (status === 'ready') return Promise.resolve()
  if (pending && status === 'loading') return pending
  pending = (async () => {
    try {
      const mod = await import('tzf-wasm')
      const bytes = await loadTzfWasmBytes(__TZF_WASM_VERSION__)
      await mod.default({ module_or_path: bytes })
      finder = new mod.WasmFinder()
      publish('ready')
    } catch {
      finder = null
      pending = null
      publish('failed')
    }
  })()
  return pending
}

/** Test seam: the clock must stay on UTC instead of inventing a meridian hour. */
export function failTimeZoneEngineForTests(): void {
  finder = null
  pending = Promise.resolve()
  publish('failed')
}

function formatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = formatters.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      calendar: 'gregory',
      numberingSystem: 'latn',
    })
    formatters.set(timeZone, fmt)
  }
  return fmt
}

function zoneOffsetMs(timeZone: string, utcMs: number): number {
  const parts = wallParts(timeZone, utcMs)
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  )
  return asUtc - utcMs
}

function wallParts(timeZone: string, utcMs: number): WallParts {
  const bag: Record<string, string> = {}
  for (const part of formatter(timeZone).formatToParts(new Date(utcMs))) {
    if (part.type !== 'literal') bag[part.type] = part.value
  }
  let hour = Number(bag.hour)
  let day = Number(bag.day)
  let month = Number(bag.month)
  let year = Number(bag.year)
  // Some engines report midnight as 24:00 on the previous civil date.
  if (hour === 24) {
    hour = 0
    const rolled = new Date(Date.UTC(year, month - 1, day + 1))
    year = rolled.getUTCFullYear()
    month = rolled.getUTCMonth() + 1
    day = rolled.getUTCDate()
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    year: String(year),
    month: pad(month),
    day: pad(day),
    hour: pad(hour),
    minute: pad(Number(bag.minute)),
    second: pad(Number(bag.second ?? 0)),
  }
}

/** ~1 m. Finer than tzf's ~111 m border tolerance, so the cache cannot move a pin across it. */
function cacheKey(place: CivilPlace): string {
  return `${place.lat.toFixed(5)},${place.lon.toFixed(5)}`
}

function lookupZone(place: CivilPlace): ZoneHit {
  const engine = finder
  if (!engine || status !== 'ready') return UNAVAILABLE
  const key = cacheKey(place)
  const cached = zoneCache.get(key)
  if (cached) return cached
  let hit = UNAVAILABLE
  try {
    const name = engine.get_tz_name(place.lon, place.lat)
    if (name) {
      formatter(name)
      hit = { name, authoritative: true }
    }
  } catch {
    hit = UNAVAILABLE
  }
  zoneCache.set(key, hit)
  return hit
}

function resolveZone(place: CivilPlace | null): ZoneHit {
  if (!place) return UTC_HIT
  return lookupZone(place)
}

/**
 * True when the civil clock for this place is the one we mean to show.
 * Null (no spot) is UTC on purpose. A spot is authoritative only after the
 * polygon dataset has named its zone.
 */
export function civilClockAuthoritative(place: CivilPlace | null): boolean {
  return resolveZone(place).authoritative
}

function partsAt(utcMs: number, place: CivilPlace | null): WallParts {
  return wallParts(resolveZone(place).name, utcMs)
}

function nextIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const next = new Date(Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]) + 1,
  ))
  return next.toISOString().slice(0, 10)
}

/** IANA zone at this pin, or null when the dataset cannot name it. */
export function timeZoneAt(lat: number, lon: number): string | null {
  const zone = resolveZone({ lat, lon })
  return zone.authoritative ? zone.name : null
}

export function civilDateFromUtc(utcMs: number, place: CivilPlace | null): string {
  const parts = partsAt(utcMs, place)
  return `${parts.year}-${parts.month}-${parts.day}`
}

export function civilClockFromUtc(utcMs: number, place: CivilPlace | null): string {
  const parts = partsAt(utcMs, place)
  return `${parts.hour}:${parts.minute}:${parts.second}`
}

/** UTC ms of a civil wall time. Invalid dates return NaN. */
export function utcMsFromCivil(
  date: string,
  hour: number,
  minute: number,
  second: number,
  place: CivilPlace | null,
): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match || ![hour, minute, second].every(Number.isFinite)) return NaN
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second)
  const zone = resolveZone(place)
  let utc = wallAsUtc
  for (let i = 0; i < 3; i += 1) {
    const next = wallAsUtc - zoneOffsetMs(zone.name, utc)
    if (next === utc) break
    utc = next
  }
  return utc
}

export function civilDayStartUtcMs(date: string, place: CivilPlace | null): number {
  return utcMsFromCivil(date, 0, 0, 0, place)
}

/** Start of the next civil date (23 h, 24 h, or 25 h later across a DST change). */
export function civilDayEndUtcMs(date: string, place: CivilPlace | null): number {
  return civilDayStartUtcMs(nextIsoDate(date), place)
}

export function civilFractionFromUtc(utcMs: number, place: CivilPlace | null): number {
  const date = civilDateFromUtc(utcMs, place)
  const start = civilDayStartUtcMs(date, place)
  const end = civilDayEndUtcMs(date, place)
  const span = end - start
  if (!Number.isFinite(span) || span <= 0) return 0
  return (utcMs - start) / span
}

/** Legal offset in hours at this instant (13, 5.5, 12.75, …). */
export function civilOffsetHoursAt(utcMs: number, place: CivilPlace | null): number {
  const zone = resolveZone(place)
  return zoneOffsetMs(zone.name, utcMs) / 3_600_000
}
