/**
 * Deterministic QA hooks for threejs-qa-release canvas inspection.
 * Fixed Mirador scene — do not rely on live map clicks.
 */

import { civilDateFromUtc, utcMsFromCivil } from './celestial'
import type { RenderDiagSettings, RenderDiagStats } from './renderDiagnostic'
import type { StageProjection } from './stelProjector'

/**
 * Dev server, or a production bundle built with `VITE_QA_HOOKS=1`
 * (scripts/perf-measure.mjs). Plain `npm run build` strips every hook.
 */
export const QA_HOOKS_ENABLED =
  import.meta.env.DEV || import.meta.env.VITE_QA_HOOKS === '1'

export type QaPerfSnapshot = {
  /** Frames actually rendered since the scene mounted. */
  renders: number
  /** Ticks skipped by the volume-pass fence guard. */
  fenceSkips: number
  /** Why the last frame scheduled another one ('' once the loop slept). */
  keepAwake: string
  /** Background walking-region build: '' | 'building' | 'held' | 'warm'. */
  regionPreload: string
  stats: RenderDiagStats
  memory: { geometries: number; textures: number; programs: number }
  pixelRatio: number
  drawingBuffer: { width: number; height: number }
  eye: { east: number; north: number; y: number }
  origin: { lat: number; lon: number }
  ui: {
    terrainPhase: string
    terrainProgress: number
    terrainReady: boolean
    terrainUnlocked: boolean
    loaderVisible: boolean
    reloadingRegion: boolean
  }
}

export type QaPerfSamples = {
  /** performance.now() at the start of each rendered tick. */
  renderAt: number[]
  /** Main-thread ms spent inside each rendered tick. */
  cpuMs: number[]
  /** GPU ms per rendered frame (EXT_disjoint_timer_query_webgl2). */
  gpuMs: number[]
}

export type QaPerfApi = {
  snapshot: () => QaPerfSnapshot
  drainSamples: () => QaPerfSamples
  /** Returns false when the timer-query extension is unavailable. */
  setGpuTiming: (on: boolean) => boolean
  setDiag: (patch: Partial<RenderDiagSettings>) => void
  /** Pause the adaptive near-terrain refine (ablation only). */
  setAdaptTerrain: (on: boolean) => void
  setPixelRatio: (ratio: number) => void
  /** Move the eye in scene ENU metres (walking-region tests). */
  teleport: (east: number, north: number) => void
  setMoveStepMult: (mult: 1 | 2 | 4 | 10) => void
  gpuInfo: () => { vendor: string; renderer: string }
  /** Visible draw objects grouped by top-level scene child. */
  sceneInventory: () => Record<string, { meshes: number; points: number; lines: number; triangles: number }>
  /** Geometry + texture bytes reachable from the scene graph (render targets excluded). */
  estimateGpuBytes: () => { geometryBytes: number; textureBytes: number; geometries: number; textures: number }
}

/** Mirador del Río (La Palma) — cliff + sea, prior accepted baseline site. */
export const QA_SITE = {
  lat: 28.7542,
  lon: -17.8845,
  heightM: 740,
  bearingDeg: 270,
  pitchDeg: -8,
} as const

/** Local civil afternoon light (~17:00). */
export const QA_LOCAL_HOUR = 17
export const QA_DATE = '2025-06-15'

export type QaImmersiveApi = {
  getMapView: () => import('./immersiveViewBridge').ImmersiveViewSnapshot | null
  setMapYaw: (yaw: number) => void
  getStripView: () => import('./panoStripView').PanoStripView | null
  setLook: (yaw: number, pitch: number, rollDeg?: number) => void
  setStageFov: (vfovDeg: number) => void
  setProjection?: (mode: StageProjection) => void
  isTerrainReady: () => boolean
  /** Preview mesh + ortho enough to judge stretch — full ready can take minutes. */
  isCaptureReady: () => boolean
  getStageVfovDeg: () => number
  getProjection: () => StageProjection
  /** Live camera look (yaw / pitch / roll). */
  getLook?: () => { yaw: number; pitch: number; roll: number }
  /** Start timelapse preview (defaults: EQ, short window for QA). */
  startTimelapsePreview?: (plan?: {
    support?: 'fixed' | 'equatorial'
    durationMin?: number
    intervalS?: number
    poseS?: number
    playbackFps?: number
  }) => void
  seekTimelapse?: (shotIndex: number) => void
  pauseTimelapse?: () => void
  getTimelapseStatus?: () => {
    phase: string
    active: boolean
    shotIndex: number
    shotCount: number
    support: string
  }
  exitTimelapsePreview?: () => void
  /** Local VIIRS halo: load state, source count, volume bounds. */
  getLocalHaloDebug?: () => Record<string, unknown>
  /** Patch halo controls (same keys as the sky menu). */
  setLocalHalo?: (patch: Record<string, number | boolean>) => void
  /** 'reference' = Chamonix prototype data, 'app' = our VIIRS + relief. */
  setLocalHaloSource?: (source: 'app' | 'reference') => void
  setSkyLpAmount?: (amount01: number) => void
  /** Hover readout of the VIIRS diagnostic at screen uv (0…1, v up). */
  probeLocalHalo?: (u: number, v: number) => string | null
  /** Perf probe for the live scene (null before the renderer mounts). */
  getPerf?: () => QaPerfApi | null
}

export type QaAppApi = {
  enterImmersive: (opts: {
    lat: number
    lon: number
    heightM: number
    bearingDeg: number
    pitchDeg: number
    date: string
    localHour: number
    /** DEM-free flat disc — sky / EQ testing. */
    flatTerrain?: boolean
  }) => void
  setPlayheadUtcMs: (utcMs: number) => void
  setDate: (date: string) => void
  exitImmersive: () => void
  isImmersive: () => boolean
}

declare global {
  interface Window {
    __astroQaApp?: QaAppApi
    __astroQaImmersive?: QaImmersiveApi
    __THREE_GAME_TEST_HOOKS__?: {
      seed: (n: number) => void | Promise<void>
      setState: (
        name: string,
      ) => Promise<{ state: string }> | { state: string }
      setPausedForScreenshot: (paused: boolean) => void | Promise<void>
      setReducedMotion?: (on: boolean) => void
      hideDebugUi?: () => void
    }
  }
}

const SUPPORTED = new Set([
  'mirador-fov72',
  'mirador-fov120',
  'mirador-fov185',
  'mirador-fov270',
  'mirador-pan-south',
])

function qaUtcMs(date: string, lat: number, lon: number, localHour: number): number {
  return utcMsFromCivil(date, localHour, 0, 0, { lat, lon })
}

function waitFor(
  pred: () => boolean,
  timeoutMs: number,
  label: string,
): Promise<void> {
  const start = performance.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (pred()) {
        resolve()
        return
      }
      if (performance.now() - start > timeoutMs) {
        reject(new Error(`QA timeout waiting for ${label}`))
        return
      }
      window.requestAnimationFrame(tick)
    }
    tick()
  })
}

async function ensureMiradorBase(): Promise<void> {
  const app = window.__astroQaApp
  if (!app) throw new Error('__astroQaApp missing')

  if (!app.isImmersive()) {
    app.enterImmersive({
      lat: QA_SITE.lat,
      lon: QA_SITE.lon,
      heightM: QA_SITE.heightM,
      bearingDeg: QA_SITE.bearingDeg,
      pitchDeg: QA_SITE.pitchDeg,
      date: QA_DATE,
      localHour: QA_LOCAL_HOUR,
    })
  } else {
    app.setDate(QA_DATE)
    app.setPlayheadUtcMs(qaUtcMs(QA_DATE, QA_SITE.lat, QA_SITE.lon, QA_LOCAL_HOUR))
  }

  await waitFor(() => !!window.__astroQaImmersive, 15_000, 'immersive api')
  const imm = window.__astroQaImmersive!
  await waitFor(
    () => imm.isCaptureReady() || imm.isTerrainReady(),
    120_000,
    'terrain capture-ready',
  )
  imm.setLook(QA_SITE.bearingDeg, QA_SITE.pitchDeg)
  imm.setProjection?.('stereographic')
  // Let React apply projection before FOV (effect can otherwise overwrite).
  await new Promise<void>((r) => {
    window.setTimeout(r, 50)
  })
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => {
    window.setTimeout(r, ms)
  })
}

async function applyNamedState(name: string): Promise<{ state: string }> {
  if (!SUPPORTED.has(name)) throw new Error(`Unknown test state: ${name}`)
  await ensureMiradorBase()
  const imm = window.__astroQaImmersive!
  if (name === 'mirador-fov72') imm.setStageFov(72)
  else if (name === 'mirador-fov120') imm.setStageFov(120)
  else if (name === 'mirador-fov185') imm.setStageFov(185)
  else if (name === 'mirador-fov270') imm.setStageFov(270)
  else if (name === 'mirador-pan-south') {
    imm.setStageFov(185)
    imm.setLook(180, QA_SITE.pitchDeg)
  }
  // Re-apply FOV after React effects from projection/look settle.
  await sleep(80)
  if (name === 'mirador-fov72') imm.setStageFov(72)
  else if (name === 'mirador-fov120') imm.setStageFov(120)
  else if (name === 'mirador-fov185') imm.setStageFov(185)
  else if (name === 'mirador-fov270') imm.setStageFov(270)
  else if (name === 'mirador-pan-south') {
    imm.setStageFov(185)
    imm.setLook(180, QA_SITE.pitchDeg)
  }
  await new Promise<void>((r) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => r()))
  })
  return { state: name }
}

let openedWater = false

/** Call once from App mount. */
export function installThreeGameTestHooks(): void {
  const query = new URLSearchParams(location.search)
  const spot = query.get('spot')
  if (!openedWater && query.get('water') === '1' && !query.has('at') &&
      (spot === 'annecy' || spot === 'loire' || spot === 'raz' ||
        spot === 'vestrahorn' || spot === 'stokksnes')) {
    openedWater = true
    const position = spot === 'vestrahorn' || spot === 'stokksnes'
      ? {lat:64.246275,lon:spot==='stokksnes'?-14.9705:-14.965782,heightM:2,bearingDeg:0}
      : spot === 'raz'
      ? {lat:48.04,lon:-4.744,heightM:0,bearingDeg:255}
      : spot === 'loire'
        ? {lat:47.398,lon:0.683,heightM:44,bearingDeg:260}
        : {lat:45.893,lon:6.158,heightM:447,bearingDeg:157}
    queueMicrotask(() => window.__astroQaApp?.enterImmersive({
      ...position, pitchDeg: -6,
      date: '2026-06-15', localHour: 15,
    }))
  }
  let paused = false
  window.__THREE_GAME_TEST_HOOKS__ = {
    seed: () => {
      // Scene is fully deterministic via fixed site/date; seed acknowledged.
    },
    setState: (name) => applyNamedState(name),
    setPausedForScreenshot: (next) => {
      paused = next
      document.documentElement.dataset.qaPaused = paused ? '1' : '0'
    },
    setReducedMotion: () => {},
    hideDebugUi: () => {
      document.documentElement.dataset.qaHideChrome = '1'
    },
  }
}

export function qaUtcForSite(
  date: string = QA_DATE,
  lon: number = QA_SITE.lon,
  localHour: number = QA_LOCAL_HOUR,
  lat: number = QA_SITE.lat,
): number {
  return qaUtcMs(date, lat, lon, localHour)
}

export function qaCivilDateLabel(
  utcMs: number,
  lon: number = QA_SITE.lon,
  lat: number = QA_SITE.lat,
): string {
  return civilDateFromUtc(utcMs, { lat, lon })
}
