import { encodeAurora, decodeAurora, type AuroraSettings } from './auroraSettings'
import { encodeWater, decodeWater, type WaterSettings } from './waterSettings'
import { isStripProjection, type StripProjection } from './panoProjection'
import {
  FOCAL_LENGTH_MAX_MM,
  FOCAL_LENGTH_MIN_MM,
  STAGE_VFOV_MAX_DEG,
  STAGE_VFOV_MIN_DEG,
} from './lensFov'
import { EYE_HEIGHT_MIN_M } from './presets'

/**
 * Shareable immersive view in the query string.
 * Compact form omits redundant defaults (`proj=stereo`, `panoProj=mercator`,
 * `map=hidden`) and folds strip into `mode=strip`, e.g.
 * `?at=lat,lon&h=2&az=270&pitch=-8&fov=72&mode=strip&t=…&lens=35`.
 * Only `at` is required to open the view; every other field is optional and
 * dropped (not clamped) when out of range. Legacy `mode=pano&strip=1` still parses.
 */

export type ShareProjection = 'rect' | 'stereo'
export type ShareMapMode = 'hidden' | 'mini' | 'large'

export type ShareLinkState = {
  lat: number
  lon: number
  eyeHeightM?: number
  aurora?: AuroraSettings
  water?: WaterSettings
  nakedEye?: boolean
  azimuthDeg?: number
  pitchDeg?: number
  stageVfovDeg?: number
  panoMode?: boolean
  stripProjection?: StripProjection
  strip?: boolean
  projection?: ShareProjection
  utcMs?: number
  focalMm?: number
  map?: ShareMapMode
  targetId?: string
  landmark?: { lat: number; lon: number }
}

export const SHARE_LINK_PARAMS = [
  'at',
  'h',
  'aurora',
  'waterView',
  'nakedEye',
  'az',
  'pitch',
  'fov',
  'proj',
  'mode',
  'strip',
  'panoProj',
  't',
  'lens',
  'map',
  'target',
  'landmark',
] as const

export const SHARE_EYE_HEIGHT_MAX_M = 500
export const SHARE_PITCH_LIMIT_DEG = 85
/** ~1.1 m at the equator; enough for a shared lookout without noisy coords. */
const SHARE_COORD_DECIMALS = 5
/** Product defaults omitted from the written URL (still accepted on parse). */
const SHARE_DEFAULT_PROJECTION: ShareProjection = 'stereo'
const SHARE_DEFAULT_STRIP_PROJECTION: StripProjection = 'mercator'
const SHARE_DEFAULT_MAP: ShareMapMode = 'hidden'
/** Playhead must stay inside the ephemeris range the app actually uses. */
const SHARE_UTC_MIN_MS = Date.UTC(1900, 0, 1)
const SHARE_UTC_MAX_MS = Date.UTC(2200, 0, 1)

function finiteNumber(raw: string | null): number | null {
  if (raw == null) return null
  const text = raw.trim()
  if (text === '' || !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text)) return null
  const n = Number(text)
  return Number.isFinite(n) ? n : null
}

function inRange(n: number | null, min: number, max: number): number | undefined {
  return n != null && n >= min && n <= max ? n : undefined
}

function parseAt(raw: string | null): { lat: number; lon: number } | null {
  if (raw == null) return null
  const parts = raw.split(',')
  if (parts.length !== 2) return null
  const lat = inRange(finiteNumber(parts[0]!), -85, 85)
  const lon = inRange(finiteNumber(parts[1]!), -180, 180)
  if (lat == null || lon == null) return null
  return { lat, lon }
}

function parseUtc(raw: string | null): number | undefined {
  if (raw == null || raw.trim() === '') return undefined
  // Date-only strings would parse as UTC midnight: require a time component.
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw.trim())) return undefined
  const ms = Date.parse(raw.trim())
  return inRange(Number.isFinite(ms) ? ms : null, SHARE_UTC_MIN_MS, SHARE_UTC_MAX_MS)
}

/** Parse a query string. Null when there is no valid `at` (not a share link). */
export function parseShareLink(search: string): ShareLinkState | null {
  const params = new URLSearchParams(search)
  const at = parseAt(params.get('at'))
  if (!at) return null
  const state: ShareLinkState = { ...at }

  const aurora = decodeAurora(params.get('aurora'))
  if (aurora) state.aurora = aurora
  const water = decodeWater(params.get('waterView'))
  if (water) state.water = water
  const h = inRange(finiteNumber(params.get('h')), EYE_HEIGHT_MIN_M, SHARE_EYE_HEIGHT_MAX_M)
  if (h != null) state.eyeHeightM = h
  if (params.get('nakedEye') === '1') state.nakedEye = true

  const az = finiteNumber(params.get('az'))
  if (az != null && Math.abs(az) <= 3600) {
    state.azimuthDeg = az >= 0 && az < 360 ? az : ((az % 360) + 360) % 360
  }

  const pitch = inRange(
    finiteNumber(params.get('pitch')),
    -SHARE_PITCH_LIMIT_DEG,
    SHARE_PITCH_LIMIT_DEG,
  )
  if (pitch != null) state.pitchDeg = pitch

  const fov = inRange(finiteNumber(params.get('fov')), STAGE_VFOV_MIN_DEG, STAGE_VFOV_MAX_DEG)
  if (fov != null) state.stageVfovDeg = fov

  const mode = params.get('mode')
  if (mode === 'strip' || mode === 'pano') {
    state.panoMode = true
    if (mode === 'strip' || params.get('strip') === '1') state.strip = true
    const p = params.get('panoProj')
    if (isStripProjection(p)) state.stripProjection = p
  }
  const proj = params.get('proj')
  if (proj === 'rect' || proj === 'stereo') state.projection = proj

  const utcMs = parseUtc(params.get('t'))
  if (utcMs != null) state.utcMs = utcMs

  const lens = inRange(finiteNumber(params.get('lens')), FOCAL_LENGTH_MIN_MM, FOCAL_LENGTH_MAX_MM)
  if (lens != null) state.focalMm = lens

  const map = params.get('map')
  if (map === 'hidden' || map === 'mini' || map === 'large') state.map = map
  const target = params.get('target')
  const landmark = parseAt(params.get('landmark'))
  if (landmark) state.landmark = landmark
  if (target && /^(body|sky|gc|const|dso|hip|hyg):[A-Za-z0-9. :+-]{1,96}$/.test(target)) {
    state.targetId = target
  }

  return state
}

function trimNumber(n: number, digits: number): string {
  return String(Number(n.toFixed(digits)))
}

/** Minute-precision UTC ISO (`2025-06-15T16:05Z`) — short and stable. */
export function formatShareUtc(utcMs: number): string {
  return `${new Date(Math.floor(utcMs / 60_000) * 60_000).toISOString().slice(0, 16)}Z`
}

/**
 * Write the share fields into `baseSearch`, keeping every unrelated param
 * (`stereoDebug`, `localHalo`, …) untouched and in place.
 * Product defaults are omitted so copied URLs stay short.
 */
export function buildShareSearch(
  state: ShareLinkState,
  baseSearch = '',
): string {
  const params = new URLSearchParams(baseSearch)
  for (const key of SHARE_LINK_PARAMS) params.delete(key)
  params.set(
    'at',
    `${trimNumber(state.lat, SHARE_COORD_DECIMALS)},${trimNumber(state.lon, SHARE_COORD_DECIMALS)}`,
  )
  // Always write h/lens when set: open path falls back to the recipient's
  // saved prefs, not product defaults, so omitting would lose the sharer's value.
  if (state.eyeHeightM != null) params.set('h', trimNumber(state.eyeHeightM, 2))
  if (state.nakedEye) params.set('nakedEye', '1')
  if (state.azimuthDeg != null) {
    params.set('az', trimNumber(((state.azimuthDeg % 360) + 360) % 360, 1).replace(/^360$/, '0'))
  }
  if (state.pitchDeg != null) params.set('pitch', trimNumber(state.pitchDeg, 1))
  if (state.stageVfovDeg != null) params.set('fov', trimNumber(state.stageVfovDeg, 1))
  if (state.panoMode) {
    if (state.strip) {
      params.set('mode', 'strip')
    } else {
      params.set('mode', 'pano')
    }
    if (
      state.stripProjection != null &&
      state.stripProjection !== SHARE_DEFAULT_STRIP_PROJECTION
    ) {
      params.set('panoProj', state.stripProjection)
    }
  }
  if (state.projection != null && state.projection !== SHARE_DEFAULT_PROJECTION) {
    params.set('proj', state.projection)
  }
  if (state.utcMs != null) {
    // A sub-minute shift can put the object outside the alignment tolerance.
    const time = state.landmark && state.targetId && state.utcMs % 60_000
      ? new Date(state.utcMs).toISOString().slice(0, 19) + 'Z'
      : formatShareUtc(state.utcMs)
    params.set('t', time)
  }
  if (state.targetId) params.set('target', state.targetId)
  if (state.landmark) {
    params.set('landmark', [state.landmark.lat, state.landmark.lon].map(n => trimNumber(n, 6)).join(','))
  }
  if (state.aurora?.enabled) params.set('aurora', encodeAurora(state.aurora))
  if (state.water) params.set('waterView', encodeWater(state.water))
  if (state.focalMm != null) params.set('lens', trimNumber(state.focalMm, 0))
  if (state.map != null && state.map !== SHARE_DEFAULT_MAP) {
    params.set('map', state.map)
  }
  const out = params.toString().replace(/%2C/gi, ',').replace(/%3A/gi, ':')
  return out ? `?${out}` : ''
}

/** Drop the share fields only (leaving the map view); keeps debug params. */
export function stripShareSearch(baseSearch: string): string {
  const params = new URLSearchParams(baseSearch)
  for (const key of SHARE_LINK_PARAMS) params.delete(key)
  const out = params.toString()
  return out ? `?${out}` : ''
}
