/**
 * Automatic ceiling under the user's terrain quality. The four qualities in
 * `terrainQuality.ts` stay the only user choice; this only caps a session
 * (software renderer, memory, lost context, page killed under the scene) and
 * never rewrites the stored choice.
 */

import {
  DEFAULT_PHONE_TERRAIN_QUALITY,
  TERRAIN_QUALITY_CHANGE_EVENT,
  TERRAIN_QUALITY_IDS,
  type TerrainQuality,
} from './terrainQuality'

export type QualityCapReason = 'software' | 'memory' | 'contextLost' | 'crash'

export type GpuProbe = {
  software: boolean
  maxTextureSize: number
  renderer: string
}

export type QualityCaps = {
  /** Page killed under the scene: one level lower until `until`. */
  crash?: { quality: TerrainQuality; until: number }
  /** A real WebGL context loss: stays until the user picks a quality. */
  contextLost?: TerrainQuality
}

export type SessionQuality = {
  requested: TerrainQuality
  quality: TerrainQuality
  /** Why `quality` is below `requested` (null when it is not). */
  reason: QualityCapReason | null
  /** Software rasterizers render at DPR 1 whatever the quality. */
  maxPixelRatio: number | null
}

export const CRASH_CAP_MS = 2 * 60 * 60 * 1000
export const SCENE_MARK_INTERVAL_MS = 60_000

const SCENE_ACTIVE_KEY = 'astro-landscape.scene-active-v1'
const QUALITY_CAPS_KEY = 'astro-landscape.quality-caps-v1'
/** '1' keeps the guard on under automation (QA of the guard itself). */
export const DEVICE_GUARD_FORCE_KEY = 'astro-landscape.device-guard-force'

/**
 * Peak JS heap + estimated GPU footprint of a full scene, MB. Heap from
 * scripts/perf-baseline.json (worst site), GPU from atlases + meshes.
 */
export const SCENE_FOOTPRINT_MB: Record<TerrainQuality, number> = {
  high: 2700,
  standard: 2400,
  medium: 1400,
  low: 1000,
}
/** Share of `navigator.deviceMemory` one tab can realistically hold. */
const DEVICE_MEMORY_SHARE = 0.5

const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|basic render|software (rasterizer|renderer)|microsoft basic/i

export function isSoftwareRendererName(name: string): boolean {
  return SOFTWARE_RENDERER_RE.test(name)
}

function rank(quality: TerrainQuality): number {
  return TERRAIN_QUALITY_IDS.indexOf(quality)
}

/** One level down, never below `low`. */
export function lowerTerrainQuality(quality: TerrainQuality): TerrainQuality {
  return TERRAIN_QUALITY_IDS[Math.min(TERRAIN_QUALITY_IDS.length - 1, rank(quality) + 1)]!
}

export function minTerrainQuality(a: TerrainQuality, b: TerrainQuality): TerrainQuality {
  return rank(a) >= rank(b) ? a : b
}

/** Highest quality whose footprint fits the device, or null when all fit. */
export function memoryCapQuality(
  deviceMemoryGb: number | undefined,
  maxTextureSize: number | undefined,
): TerrainQuality | null {
  let cap: TerrainQuality | null = null
  if (deviceMemoryGb != null && Number.isFinite(deviceMemoryGb) && deviceMemoryGb > 0) {
    const budgetMb = deviceMemoryGb * 1024 * DEVICE_MEMORY_SHARE
    const fit = TERRAIN_QUALITY_IDS.find((q) => SCENE_FOOTPRINT_MB[q] <= budgetMb) ?? 'low'
    if (fit !== 'high') cap = fit
  }
  // High bakes 4096² atlases; standard / medium stay at 2048².
  if (maxTextureSize != null && maxTextureSize > 0 && maxTextureSize < 4096) {
    const texCap: TerrainQuality = maxTextureSize < 2048 ? 'low' : 'standard'
    cap = cap ? minTerrainQuality(cap, texCap) : texCap
  }
  return cap
}

export function resolveSessionQuality(
  requested: TerrainQuality,
  input: {
    gpu: GpuProbe | null
    deviceMemoryGb?: number
    caps: QualityCaps
    now: number
  },
): SessionQuality {
  const candidates: Array<[QualityCapReason, TerrainQuality | null]> = [
    ['contextLost', input.caps.contextLost ?? null],
    ['crash', input.caps.crash && input.caps.crash.until > input.now ? input.caps.crash.quality : null],
    ['software', input.gpu?.software ? 'low' : null],
    ['memory', memoryCapQuality(input.deviceMemoryGb, input.gpu?.maxTextureSize)],
  ]
  let quality = requested
  let reason: QualityCapReason | null = null
  for (const [why, cap] of candidates) {
    if (cap && rank(cap) > rank(quality)) {
      quality = cap
      reason = why
    }
  }
  return {
    requested,
    quality,
    reason,
    maxPixelRatio: input.gpu?.software ? 1 : null,
  }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function isQuality(value: unknown): value is TerrainQuality {
  return typeof value === 'string' && (TERRAIN_QUALITY_IDS as readonly string[]).includes(value)
}

export function readQualityCaps(storage: StorageLike | null = defaultStorage()): QualityCaps {
  try {
    const raw = storage?.getItem(QUALITY_CAPS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const caps: QualityCaps = {}
    const crash = parsed.crash as { quality?: unknown; until?: unknown } | undefined
    if (crash && isQuality(crash.quality) && typeof crash.until === 'number') {
      caps.crash = { quality: crash.quality, until: crash.until }
    }
    if (isQuality(parsed.contextLost)) caps.contextLost = parsed.contextLost
    return caps
  } catch {
    return {}
  }
}

function writeQualityCaps(caps: QualityCaps, storage: StorageLike | null): void {
  try {
    if (!caps.crash && !caps.contextLost) storage?.removeItem(QUALITY_CAPS_KEY)
    else storage?.setItem(QUALITY_CAPS_KEY, JSON.stringify(caps))
  } catch {
    /* private mode: the cap only lives for this page */
  }
}

/** A real context loss: drop one level until the user picks a quality. */
export function recordContextLost(
  quality: TerrainQuality,
  storage: StorageLike | null = defaultStorage(),
): void {
  const caps = readQualityCaps(storage)
  const next = lowerTerrainQuality(quality)
  caps.contextLost = caps.contextLost ? minTerrainQuality(caps.contextLost, next) : next
  writeQualityCaps(caps, storage)
}

/** An explicit quality choice lifts every automatic cap. */
export function clearQualityCaps(storage: StorageLike | null = defaultStorage()): void {
  writeQualityCaps({}, storage)
}

/** Refreshed every minute while a DEM scene is on screen. */
export function markSceneActive(
  quality: TerrainQuality,
  now: number,
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.setItem(SCENE_ACTIVE_KEY, JSON.stringify({ quality, at: now }))
  } catch {
    /* ignore */
  }
}

export function clearSceneActive(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(SCENE_ACTIVE_KEY)
  } catch {
    /* ignore */
  }
}

/**
 * A mark left from a previous page means it was killed under the scene
 * (pagehide / hidden clear it): restart one level lower for two hours.
 */
export function consumeCrashMarker(
  now: number,
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    const raw = storage?.getItem(SCENE_ACTIVE_KEY)
    if (!raw) return
    storage?.removeItem(SCENE_ACTIVE_KEY)
    const mark = JSON.parse(raw) as { quality?: unknown; at?: unknown }
    if (!isQuality(mark.quality) || typeof mark.at !== 'number') return
    if (now - mark.at > CRASH_CAP_MS) return
    const caps = readQualityCaps(storage)
    const quality = lowerTerrainQuality(mark.quality)
    const active = caps.crash && caps.crash.until > now ? caps.crash.quality : null
    caps.crash = {
      quality: active ? minTerrainQuality(active, quality) : quality,
      until: now + CRASH_CAP_MS,
    }
    writeQualityCaps(caps, storage)
  } catch {
    /* ignore */
  }
}

let gpuProbe: GpuProbe | null | undefined

/** One throwaway context per page: renderer string, caveat, texture limit. */
export function probeGpu(): GpuProbe | null {
  if (gpuProbe !== undefined) return gpuProbe
  gpuProbe = null
  if (typeof document === 'undefined') return null
  try {
    let gl = document
      .createElement('canvas')
      .getContext('webgl2', { failIfMajorPerformanceCaveat: true })
    let caveat = false
    if (!gl) {
      gl = document.createElement('canvas').getContext('webgl2')
      caveat = gl != null
    }
    if (!gl) return null
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '')
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    gpuProbe = { software: caveat || isSoftwareRendererName(renderer), maxTextureSize, renderer }
  } catch {
    gpuProbe = null
  }
  return gpuProbe
}

function deviceMemoryGb(): number | undefined {
  return typeof navigator === 'undefined'
    ? undefined
    : (navigator as Navigator & { deviceMemory?: number }).deviceMemory
}

/** Phones opt in to full terrain only with a confirmed hardware budget. */
export function supportsHighTerrain(gpu: GpuProbe | null, memoryGb: number | undefined): boolean {
  return gpu !== null && !gpu.software && gpu.maxTextureSize >= 4096 &&
    memoryGb != null && Number.isFinite(memoryGb) && memoryGb > 0 &&
    memoryCapQuality(memoryGb, gpu.maxTextureSize) === null
}

export function phoneSupportsHighTerrain(): boolean {
  return supportsHighTerrain(probeGpu(), deviceMemoryGb())
}

export function availableTerrainQualities(isPhone: boolean): readonly TerrainQuality[] {
  return !isPhone || phoneSupportsHighTerrain() ? TERRAIN_QUALITY_IDS : TERRAIN_QUALITY_IDS.slice(1)
}

export function resolveEffectiveTerrainQuality(opts: {
  quality: TerrainQuality
  chosen: boolean
  isPhone: boolean
}): TerrainQuality {
  if (opts.isPhone && (!opts.chosen || !availableTerrainQualities(true).includes(opts.quality))) {
    return DEFAULT_PHONE_TERRAIN_QUALITY
  }
  return opts.quality
}

/** Off under automation (QA / perf baselines) unless forced for guard QA. */
export function deviceGuardEnabled(storage: StorageLike | null = defaultStorage()): boolean {
  if (typeof navigator === 'undefined' || !navigator.webdriver) return true
  try {
    return storage?.getItem(DEVICE_GUARD_FORCE_KEY) === '1'
  } catch {
    return false
  }
}

let pageInit = false

if (typeof window !== 'undefined') {
  // Every Settings / scene / prompt pick emits this with the chosen level.
  window.addEventListener(TERRAIN_QUALITY_CHANGE_EVENT, (event) => {
    if ((event as CustomEvent<unknown>).detail != null) clearQualityCaps()
  })
}

/** Session quality for a DEM scene about to start. */
export function sessionTerrainQuality(requested: TerrainQuality): SessionQuality {
  if (!deviceGuardEnabled()) {
    return { requested, quality: requested, reason: null, maxPixelRatio: null }
  }
  const now = Date.now()
  if (!pageInit) {
    pageInit = true
    consumeCrashMarker(now)
  }
  return resolveSessionQuality(requested, {
    gpu: probeGpu(),
    deviceMemoryGb: deviceMemoryGb(),
    caps: readQualityCaps(),
    now,
  })
}

/**
 * Pixel-ratio steps under sustained slow frames: p95 > 25 ms over 2 s drops a
 * step (min 1); a steady 5 s at vsync climbs back, unless that just failed.
 */
export function createAdaptivePixelRatio(maxRatio: number, initialRatio = maxRatio) {
  const steps: number[] = []
  for (let r = maxRatio; r > 1 + 1e-6; r -= 0.25) steps.push(Math.round(r * 100) / 100)
  steps.push(1)
  let index = initialRatio >= maxRatio
    ? 0
    : steps.findIndex((ratio) => ratio <= Math.max(1, initialRatio))
  let samples: Array<{ at: number; dt: number }> = []
  let lastChangeAt = -Infinity
  let lastRaiseAt = -Infinity
  let raiseBlockedUntil = -Infinity

  // The value at zero-based rank floor(0.95 * n) exceeds the limit
  // exactly when at most that many samples are at or below it.
  const p95Above = (from: number, limit: number) => {
    let count = 0
    let within = 0
    for (let i = samples.length - 1; i >= 0; i--) {
      const sample = samples[i]!
      if (sample.at < from) break
      count++
      if (sample.dt <= limit) within++
    }
    return count > 0 && within <= Math.floor(count * 0.95)
  }

  return {
    get ratio() {
      return steps[index]!
    },
    /** Forget the window (sleep, load, capture): the next 2 s start fresh. */
    reset() {
      samples = []
    },
    /** Back to full resolution (captures); the next drop needs a fresh 2 s. */
    restoreMax() {
      index = 0
      samples = []
    },
    /** One rendered frame `dt` ms after the previous; returns a new ratio or null. */
    frame(dt: number, now: number): number | null {
      samples.push({ at: now, dt })
      while (samples.length && samples[0]!.at < now - 5_000) samples.shift()
      const span = samples.length > 1 ? now - samples[0]!.at : 0
      if (now - lastChangeAt < 2_000 || span < 2_000) return null
      if (index < steps.length - 1 && p95Above(now - 2_000, 25)) {
        if (now - lastRaiseAt < 10_000) raiseBlockedUntil = now + 120_000
        index++
        lastChangeAt = now
        samples = []
        return steps[index]!
      }
      if (index > 0 && span >= 4_900 && now >= raiseBlockedUntil && !p95Above(now - 5_000, 18)) {
        index--
        lastChangeAt = now
        lastRaiseAt = now
        samples = []
        return steps[index]!
      }
      return null
    },
  }
}

/** One trailing wake, even when the last gesture frame put the renderer to sleep. */
export function createViewMotion(wake: () => void) {
  let until = -Infinity
  let timer: ReturnType<typeof setTimeout> | undefined
  const settle = () => {
    const remaining = until - performance.now()
    if (remaining > 0) {
      timer = setTimeout(settle, Math.ceil(remaining))
      return
    }
    timer = undefined
    wake()
  }
  return {
    active: () => performance.now() < until,
    mark() {
      until = performance.now() + 150
      timer ??= setTimeout(settle, 150)
    },
    dispose() {
      clearTimeout(timer)
      timer = undefined
      until = -Infinity
    },
  }
}
