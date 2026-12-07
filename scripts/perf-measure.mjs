/**
 * Immersive render perf baseline: load times, pan / idle / walk frame times,
 * region crossing, memory, plus ablations that isolate the bottleneck.
 *
 * Builds a production bundle with QA hooks (VITE_QA_HOOKS=1 → dist-perf),
 * serves it with `vite preview`, and drives a HEADED Chromium (a hidden tab
 * throttles rAF to ~1 Hz, which would make every number meaningless).
 *
 * Usage:
 *   node scripts/perf-measure.mjs
 *     [--skip-build] [--url http://127.0.0.1:4180]
 *     [--out scripts/perf-baseline.json]
 *     [--sites mirador,lacblanc] [--qualities high,standard,medium,low]
 *     [--viewport 1600x900] [--dpr 2] [--uncapped] [--no-ablate]
 *     [--map-dock hidden|mini|large|half]   (half = phone top-half map)
 *   node scripts/perf-measure.mjs --summarize-only scripts/perf-baseline.json
 */
import { execSync, spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
/** Checkout to build and serve (`--root`, e.g. a worktree of another commit). */
let appRoot = ROOT

const SITES = {
  mirador: {
    name: 'Mirador del Rio',
    lat: 28.7542,
    lon: -17.8845,
    heightM: 740,
    bearingDeg: 270,
    pitchDeg: -8,
  },
  lacblanc: {
    name: 'Lac Blanc (Chamonix)',
    lat: 45.9813,
    lon: 6.8878,
    heightM: 2352,
    bearingDeg: 150,
    pitchDeg: 2,
  },
}
const QA_DATE = '2025-06-15'
const DAY_HOUR = 17
const NIGHT_HOUR = 23.5
const PAN_DEG_PER_S = 45
const LOAD_TIMEOUT_MS = 300_000

function parseArgs(argv) {
  const args = {
    url: 'http://127.0.0.1:4180',
    out: path.join(ROOT, 'scripts', 'perf-baseline.json'),
    sites: ['mirador', 'lacblanc'],
    qualities: ['high', 'standard', 'medium', 'low'],
    viewport: { width: 1600, height: 900 },
    dpr: 2,
    uncapped: false,
    ablate: true,
    skipBuild: false,
    /** Immersive 2D map dock on desktop: hidden | mini | large. */
    mapDock: 'hidden',
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--url') args.url = next()
    else if (a === '--out') args.out = path.resolve(next())
    else if (a === '--sites') args.sites = next().split(',')
    else if (a === '--qualities') args.qualities = next().split(',')
    else if (a === '--viewport') {
      const [w, h] = next().split('x').map(Number)
      args.viewport = { width: w, height: h }
    } else if (a === '--dpr') args.dpr = Number(next())
    else if (a === '--uncapped') args.uncapped = true
    else if (a === '--no-ablate') args.ablate = false
    else if (a === '--skip-build') args.skipBuild = true
    else if (a === '--root') appRoot = path.resolve(next())
    else if (a === '--quick') args.quick = true
    else if (a === '--idle-watch') args.idleWatchS = Number(next())
    else if (a === '--loads-only') args.loadsOnly = true
    else if (a === '--profile-load') args.profileLoad = true
    else if (a === '--crossing-only') args.crossingOnly = true
    else if (a === '--summarize-only') args.summarizeOnly = path.resolve(next())
    else if (a === '--map-dock') args.mapDock = next()
  }
  return args
}

let runUserDataDir = ''

/**
 * Private / working-set MB of this run's Chromium GPU process (Windows only):
 * covers every WebGL context on the page (three.js scene and MapLibre).
 */
function gpuProcessMemoryMb() {
  if (process.platform !== 'win32' || !runUserDataDir) return null
  try {
    const dir = path.basename(runUserDataDir).replace(/'/g, "''")
    const ps =
      "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' OR Name='chromium.exe'\" | " +
      `Where-Object { $_.CommandLine -like '*${dir}*' -and $_.CommandLine -like '*--type=gpu-process*' } | ` +
      'Select-Object -First 1 PrivatePageCount, WorkingSetSize | ConvertTo-Json -Compress'
    const encoded = Buffer.from(ps, 'utf16le').toString('base64')
    const raw = execSync(`powershell -NoProfile -EncodedCommand ${encoded}`, {
      encoding: 'utf8',
    }).trim()
    if (!raw) return null
    const row = JSON.parse(raw)
    return {
      privateMb: Math.round(Number(row.PrivatePageCount) / 1048576),
      workingSetMb: Math.round(Number(row.WorkingSetSize) / 1048576),
    }
  } catch {
    return null
  }
}

function run(cmd, cmdArgs, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, {
      cwd: appRoot,
      env: { ...process.env, ...env },
      stdio: 'inherit',
      shell: true,
    })
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`)),
    )
  })
}

async function startPreview(url) {
  const port = new URL(url).port || '4180'
  const child = spawn(
    'npx',
    ['vite', 'preview', '--outDir', 'dist-perf', '--port', port, '--strictPort', '--host', '127.0.0.1'],
    { cwd: appRoot, stdio: 'pipe', shell: true },
  )
  child.stdout.on('data', () => {})
  child.stderr.on('data', (d) => process.stderr.write(d))
  const start = Date.now()
  while (Date.now() - start < 30_000) {
    try {
      const res = await fetch(url)
      if (res.ok) return child
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  child.kill()
  throw new Error('vite preview did not start')
}

function stopPreview(child) {
  if (!child) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else child.kill('SIGTERM')
}

/** Mirrors celestial.ts civilDayStartUtcMs closely enough for day / night picks. */
function siteUtcMs(date, lon, hour) {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y, m - 1, d) - Math.round(lon / 15) * 3_600_000 + hour * 3_600_000
}

function pct(values, p) {
  if (values.length === 0) return null
  const s = [...values].sort((a, b) => a - b)
  const i = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))
  return round(s[i])
}
function round(v, d = 2) {
  if (v == null || !Number.isFinite(v)) return null
  const k = 10 ** d
  return Math.round(v * k) / k
}
function mean(values) {
  if (values.length === 0) return null
  return round(values.reduce((a, b) => a + b, 0) / values.length)
}
function dist(values) {
  return {
    n: values.length,
    mean: mean(values),
    p50: pct(values, 50),
    p95: pct(values, 95),
    p99: pct(values, 99),
    max: values.length ? round(Math.max(...values)) : null,
  }
}

function summarizeSamples(samples, durationMs) {
  const intervals = []
  for (let i = 1; i < samples.renderAt.length; i += 1) {
    intervals.push(samples.renderAt[i] - samples.renderAt[i - 1])
  }
  return {
    durationMs: round(durationMs, 0),
    renders: samples.renderAt.length,
    rendersPerSec: round((samples.renderAt.length * 1000) / durationMs, 1),
    frameMs: dist(intervals),
    over50ms: intervals.filter((v) => v > 50).length,
    over100ms: intervals.filter((v) => v > 100).length,
    tickCpuMs: dist(samples.cpuMs),
    gpuMs: dist(samples.gpuMs),
  }
}

/** Self time per function over the first `windowMs` of a CPU profile. */
function summarizeProfile(profile, windowMs) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const self = new Map()
  let t = 0
  let total = 0
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = profile.timeDeltas[i] / 1000
    t += dt
    if (t > windowMs) break
    const node = byId.get(profile.samples[i])
    const cf = node.callFrame
    const file = cf.url ? cf.url.split('/').pop() : ''
    const key = `${cf.functionName || '(anon)'} ${file}:${cf.lineNumber + 1}:${cf.columnNumber + 1}`
    self.set(key, (self.get(key) ?? 0) + dt)
    total += dt
  }
  const top = [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)
  return { windowMs, sampledMs: round(total, 0), top: top.map(([k, ms]) => `${round(ms, 0)} ms  ${k}`) }
}

// ---------------------------------------------------------------- in-page helpers

/** Install once per document: long-task log + onboarding suppression. */
function initScript() {
  try {
    localStorage.setItem('astro-landscape.onboarding-intro-seen-v1', '1')
    localStorage.setItem('astro-landscape.onboarding-tour-seen-v1', '1')
    localStorage.setItem('astro-landscape.onboarding-immersive-tour-seen-v2', '1')
    localStorage.setItem('astro-landscape.onboarding-seeded-v1', '1')
    localStorage.setItem('astro-landscape.phone-terrain-low-v1', '1')
  } catch {
    /* ignore */
  }
  window.__perfLongTasks = []
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__perfLongTasks.push({ start: e.startTime, dur: e.duration })
      }
    }).observe({ type: 'longtask', buffered: true })
  } catch {
    /* unsupported */
  }
}

async function waitHooks(page) {
  await page.waitForFunction(() => !!window.__astroQaApp, null, { timeout: 60_000 })
}

async function measureRefreshHz(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        let n = 0
        const t0 = performance.now()
        const step = (now) => {
          n += 1
          if (now - t0 < 1000) requestAnimationFrame(step)
          else resolve(Math.round((n * 1000) / (now - t0)))
        }
        requestAnimationFrame(step)
      }),
  )
}

/** Enter immersive and log the load timeline until fully ready (or timeout). */
async function enterAndTimeLoad(page, cdp, site) {
  let bytes = 0
  let requests = 0
  const onFinished = (e) => {
    bytes += e.encodedDataLength || 0
    requests += 1
  }
  cdp.on('Network.loadingFinished', onFinished)
  const timeline = await page.evaluate(
    async ({ site, date, hour, timeoutMs }) => {
      const app = window.__astroQaApp
      const t0 = performance.now()
      app.enterImmersive({
        lat: site.lat,
        lon: site.lon,
        heightM: site.heightM,
        bearingDeg: site.bearingDeg,
        pitchDeg: site.pitchDeg,
        date,
        localHour: hour,
      })
      const out = {
        t0: Math.round(t0),
        phases: {},
        firstTerrainMeshMs: null,
        captureReadyMs: null,
        terrainReadyMs: null,
        terrainUnlockedMs: null,
        loaderHiddenMs: null,
        timedOut: false,
      }
      let gpuOn = false
      let loaderSeen = false
      // Main-thread stalls while the user can already look around.
      const frames = []
      let lastFrame = performance.now()
      let watching = true
      const onFrame = (now) => {
        frames.push([now - t0, now - lastFrame])
        lastFrame = now
        if (watching) requestAnimationFrame(onFrame)
      }
      requestAnimationFrame(onFrame)
      const stalls = () => {
        watching = false
        const from = out.terrainUnlockedMs ?? Infinity
        const to = out.terrainReadyMs ?? Infinity
        const gaps = frames.filter(([at]) => at > from && at <= to).map(([, dt]) => dt)
        // Frames right after the sharp DEM lands in the visible grid.
        const sharpAt = marks()['dem-sharp']
        const sharp = sharpAt == null ? [] : frames
          .filter(([at]) => at > sharpAt && at <= sharpAt + 500)
          .map(([, dt]) => dt)
        return {
          frames: gaps.length,
          maxMs: Math.round(Math.max(0, ...gaps)),
          over50: gaps.filter((v) => v > 50).length,
          over100: gaps.filter((v) => v > 100).length,
          over250: gaps.filter((v) => v > 250).length,
          sharpMaxMs: Math.round(Math.max(0, ...sharp)),
        }
      }
      const marks = () => {
        const firstAt = {}
        for (const m of performance.getEntriesByType('mark')) {
          if (!m.name.startsWith('terrain:') || m.startTime < t0) continue
          firstAt[m.name.slice(8)] ??= Math.round(m.startTime - t0)
        }
        return firstAt
      }
      return await new Promise((resolve) => {
        const poll = () => {
          const ms = Math.round(performance.now() - t0)
          const imm = window.__astroQaImmersive
          const perf = imm?.getPerf?.()
          if (perf) {
            if (!gpuOn) gpuOn = perf.setGpuTiming(true)
            const ui = perf.snapshot().ui
            if (out.phases[ui.terrainPhase] == null) out.phases[ui.terrainPhase] = ms
            if (out.firstTerrainMeshMs == null) {
              const inv = perf.sceneInventory()
              const n = (inv.terrainNear?.meshes ?? 0) + (inv.terrainFar?.meshes ?? 0)
              if (n > 0) out.firstTerrainMeshMs = ms
            }
            if (out.captureReadyMs == null && imm.isCaptureReady()) out.captureReadyMs = ms
            if (out.terrainUnlockedMs == null && ui.terrainUnlocked) out.terrainUnlockedMs = ms
            if (out.terrainReadyMs == null && imm.isTerrainReady()) out.terrainReadyMs = ms
            if (ui.loaderVisible) loaderSeen = true
            if (loaderSeen && out.loaderHiddenMs == null && !ui.loaderVisible) {
              out.loaderHiddenMs = ms
            }
            if (out.terrainReadyMs != null && out.loaderHiddenMs != null) {
              out.gpuTiming = gpuOn
              out.marks = marks()
              out.refineStalls = stalls()
              resolve(out)
              return
            }
          }
          if (ms > timeoutMs) {
            out.timedOut = true
            out.gpuTiming = gpuOn
            out.marks = marks()
            out.refineStalls = stalls()
            resolve(out)
            return
          }
          setTimeout(poll, 50)
        }
        poll()
      })
    },
    { site, date: QA_DATE, hour: DAY_HOUR, timeoutMs: LOAD_TIMEOUT_MS },
  )
  cdp.off('Network.loadingFinished', onFinished)
  return { ...timeline, netMb: round(bytes / (1024 * 1024), 1), requests }
}

/**
 * Run one in-page scenario and return its samples plus end-of-window state.
 * kind: 'idle' | 'pan' | 'walk'
 */
async function scenario(page, kind, opts) {
  const res = await page.evaluate(
    async ({ kind, opts }) => {
      const imm = window.__astroQaImmersive
      const perf = imm.getPerf()
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      if (opts.settleMs) await sleep(opts.settleMs)
      perf.drainSamples()
      const ltStart = window.__perfLongTasks.length
      const t0 = performance.now()
      let windowStart = t0
      if (kind === 'idle') {
        await sleep(opts.durationMs)
      } else if (kind === 'pan') {
        // Real pointer drag (same path as a user: dragLookPending → tick),
        // not setLook, which would also re-run adaptTerrain every frame.
        const target = document.querySelector('.immersive__canvas canvas')
        const rect = target.getBoundingClientRect()
        let x = rect.left + rect.width / 2
        const y = rect.top + rect.height / 2
        const ev = (type) =>
          target.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 7,
              pointerType: 'mouse',
              isPrimary: true,
              clientX: x,
              clientY: y,
              buttons: type === 'pointerup' ? 0 : 1,
              bubbles: true,
            }),
          )
        const raf2 = () =>
          new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        if (opts.pitch != null) {
          imm.setLook(imm.getLook().yaw, opts.pitch)
          await raf2()
        }
        ev('pointerdown')
        const yaw0 = imm.getLook().yaw
        x -= 20
        ev('pointermove')
        await raf2()
        const dYaw = ((imm.getLook().yaw - yaw0 + 540) % 360) - 180
        const degPerPx = Math.max(0.005, Math.abs(dYaw) / 20)
        perf.drainSamples()
        const tPan = performance.now()
        windowStart = tPan
        let last = tPan
        await new Promise((resolve) => {
          const step = (now) => {
            x -= (opts.degPerS * (now - last)) / 1000 / degPerPx
            last = now
            ev('pointermove')
            if (now - tPan < opts.durationMs) requestAnimationFrame(step)
            else resolve()
          }
          requestAnimationFrame(step)
        })
        ev('pointerup')
      } else if (kind === 'walk') {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
        await sleep(opts.durationMs)
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }))
      }
      const durationMs = performance.now() - windowStart
      const samples = perf.drainSamples()
      // GPU timer results land a few frames late.
      await sleep(120)
      samples.gpuMs.push(...perf.drainSamples().gpuMs.slice(0, 8))
      const longTasks = window.__perfLongTasks.slice(ltStart)
      const snap = perf.snapshot()
      return {
        durationMs,
        samples,
        longTasks: {
          count: longTasks.length,
          totalMs: Math.round(longTasks.reduce((a, b) => a + b.dur, 0)),
          maxMs: Math.round(longTasks.reduce((a, b) => Math.max(a, b.dur), 0)),
        },
        stats: snap.stats,
        memory: snap.memory,
        eye: snap.eye,
        keepAwake: snap.keepAwake,
      }
    },
    { kind, opts },
  )
  return {
    ...summarizeSamples(res.samples, res.durationMs),
    longTasks: res.longTasks,
    drawCalls: res.stats.drawCalls,
    triangles: res.stats.triangles,
    passes: res.stats.passes,
    path: res.stats.path,
    fpsHud: round(res.stats.fps, 1),
    memory: res.memory,
    keepAwake: res.keepAwake ?? null,
  }
}

async function setView(page, projection, fov, site) {
  await page.evaluate(
    async ({ projection, fov, site }) => {
      const imm = window.__astroQaImmersive
      imm.setProjection(projection)
      await new Promise((r) => setTimeout(r, 80))
      imm.setStageFov(fov)
      imm.setLook(site.bearingDeg, site.pitchDeg)
      await new Promise((r) => setTimeout(r, 80))
      imm.setStageFov(fov)
    },
    { projection, fov, site },
  )
}

async function sceneState(page) {
  return page.evaluate(() => {
    const perf = window.__astroQaImmersive.getPerf()
    const heap = performance.memory
      ? {
          usedMb: Math.round(performance.memory.usedJSHeapSize / 1048576),
          totalMb: Math.round(performance.memory.totalJSHeapSize / 1048576),
        }
      : null
    const gpu = perf.estimateGpuBytes()
    return {
      snapshot: perf.snapshot(),
      inventory: perf.sceneInventory(),
      gpuEstimateMb: {
        geometry: Math.round(gpu.geometryBytes / 1048576),
        texture: Math.round(gpu.textureBytes / 1048576),
        geometries: gpu.geometries,
        textures: gpu.textures,
      },
      jsHeap: heap,
    }
  })
}

async function ablations(page, cdp, site) {
  const out = {}
  const views = [
    ['stereographic', 120],
    ['rectilinear', 72],
  ]
  const variants = [
    ['base', {}],
    ['adaptOff', { adapt: false }],
    ['terrainOff', { diag: { showTerrainNear: false, showTerrainFar: false } }],
    ['skyOff', { diag: { showSky: false, showNightSky: false } }],
    ['frustumCullOn', { diag: { frustumCulling: true } }],
    ['cubemapPass', { diag: { useCubemapPass: true } }],
    ['dpr1', { dpr: 1 }],
    ['dpr0.5', { dpr: 0.5 }],
  ]
  const baseDiag = {
    showTerrainNear: true,
    showTerrainFar: true,
    showSky: true,
    showNightSky: true,
    frustumCulling: false,
    useCubemapPass: false,
  }
  for (const [projection, fov] of views) {
    await setView(page, projection, fov, site)
    const row = {}
    for (const [name, v] of variants) {
      await page.evaluate(
        ({ v, baseDpr }) => {
          const perf = window.__astroQaImmersive.getPerf()
          if (v.diag) perf.setDiag(v.diag)
          if (v.dpr) perf.setPixelRatio(v.dpr)
          else perf.setPixelRatio(baseDpr)
          perf.setAdaptTerrain(v.adapt !== false)
        },
        { v, baseDpr: await page.evaluate(() => window.devicePixelRatio) },
      )
      const idle = await scenario(page, 'idle', { durationMs: 2000, settleMs: 600 })
      row[name] = {
        gpuMsP50: idle.gpuMs.p50,
        gpuMsP95: idle.gpuMs.p95,
        tickCpuMsP50: idle.tickCpuMs.p50,
        frameMsP50: idle.frameMs.p50,
        drawCalls: idle.drawCalls,
        triangles: idle.triangles,
        passes: idle.passes,
        path: idle.path,
      }
      await page.evaluate((d) => {
        const perf = window.__astroQaImmersive.getPerf()
        perf.setDiag(d)
        perf.setAdaptTerrain(true)
      }, baseDiag)
    }
    await page.evaluate(() =>
      window.__astroQaImmersive.getPerf().setPixelRatio(window.devicePixelRatio),
    )
    // CPU-bound check: same pan with the main thread slowed 4x (laptop/phone CPU).
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const panCpu4 = await scenario(page, 'pan', {
      durationMs: 5000,
      degPerS: PAN_DEG_PER_S,
      pitch: site.pitchDeg,
      settleMs: 500,
    })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    row.panCpuThrottle4x = {
      frameMs: panCpu4.frameMs,
      tickCpuMs: panCpu4.tickCpuMs,
      gpuMs: panCpu4.gpuMs,
      longTasks: panCpu4.longTasks,
    }
    out[`${projection}@${fov}`] = row
  }
  return out
}

async function crossing(page, site) {
  return page.evaluate(
    async ({ site, glProbe }) => {
      const imm = window.__astroQaImmersive
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
      const perfNow = () => imm.getPerf()
      perfNow().setMoveStepMult(1)
      imm.setLook(90, 0)
      // Walk out past the preload radius at ×1 (frames rendered, as a user
      // would see them) until the next region is held in the background.
      perfNow().teleport(1_300, 0)
      await sleep(500)
      perfNow().drainSamples()
      const preload = { heldMs: null, started: false, samples: { renderAt: [], cpuMs: [], gpuMs: [] } }
      const p0 = performance.now()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
      while (performance.now() - p0 < 120_000) {
        await sleep(100)
        const s = perfNow().drainSamples()
        preload.samples.renderAt.push(...s.renderAt)
        preload.samples.cpuMs.push(...s.cpuMs)
        preload.samples.gpuMs.push(...s.gpuMs)
        const state = perfNow().snapshot().regionPreload
        if (state) preload.started = true
        if (state === 'warm') {
          preload.heldMs = Math.round(performance.now() - p0)
          break
        }
        if (!preload.started && performance.now() - p0 > 5_000) break
      }
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }))
      preload.durationMs = Math.round(performance.now() - p0)
      perfNow().teleport(1_950, 0)
      await sleep(300)
      perfNow().drainSamples()
      const origin0 = perfNow().snapshot().origin
      const glSlow = []
      const glRestore = []
      if (glProbe) {
        const proto = WebGL2RenderingContext.prototype
        for (const name of ['bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D', 'texStorage2D', 'compressedTexImage2D', 'linkProgram', 'getProgramParameter', 'getProgramInfoLog', 'getShaderInfoLog', 'compileShader', 'drawElements', 'drawArrays', 'generateMipmap', 'useProgram']) {
          const orig = proto[name]
          proto[name] = function (...a) {
            const s = performance.now()
            const r = orig.apply(this, a)
            const d = performance.now() - s
            if (d > 1) glSlow.push({ name, ms: Math.round(d * 10) / 10, at: Math.round(s - t0) })
            return r
          }
          glRestore.push(() => { proto[name] = orig })
        }
      }
      const t0 = performance.now()
      perfNow().setMoveStepMult(10)
      await sleep(50)
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
      const log = { crossedMs: null, loaderShownMs: null, loaderHiddenMs: null, readyMs: null, timedOut: false }
      const samples = { renderAt: [], cpuMs: [], gpuMs: [] }
      const keep = (s) => {
        samples.renderAt.push(...s.renderAt)
        samples.cpuMs.push(...s.cpuMs)
        samples.gpuMs.push(...s.gpuMs)
      }
      let released = false
      while (true) {
        await sleep(50)
        const p = perfNow()
        if (!p) continue
        keep(p.drainSamples())
        const snap = p.snapshot()
        const ms = Math.round(performance.now() - t0)
        if (log.crossedMs == null && (snap.origin.lat !== origin0.lat || snap.origin.lon !== origin0.lon)) {
          log.crossedMs = ms
        }
        if (log.crossedMs != null && !released) {
          window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }))
          released = true
        }
        if (log.loaderShownMs == null && snap.ui.loaderVisible) log.loaderShownMs = ms
        if (log.loaderShownMs != null && log.loaderHiddenMs == null && !snap.ui.loaderVisible) {
          log.loaderHiddenMs = ms
        }
        if (
          log.crossedMs != null &&
          log.readyMs == null &&
          ms > log.crossedMs + 500 &&
          snap.ui.terrainReady
        ) {
          log.readyMs = ms
        }
        if (log.crossedMs != null && log.readyMs != null && (log.loaderShownMs == null || log.loaderHiddenMs != null)) break
        if (ms > 240_000) {
          log.timedOut = true
          break
        }
      }
      if (!released) {
        window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }))
      }
      perfNow()?.setMoveStepMult(1)
      const crossAt = log.crossedMs != null ? t0 + log.crossedMs : null
      glRestore.forEach((f) => f())
      if (glProbe) log.glSlow = glSlow.slice(0, 200)
      return { log, samples, crossAt, t0, preload }
    },
    { site, glProbe: process.argv.includes('--gl-probe') },
  ).then(({ log, samples, crossAt, t0, preload }) => {
    const around = { renderAt: [], cpuMs: [], gpuMs: [] }
    if (crossAt != null) {
      samples.renderAt.forEach((t, i) => {
        if (t >= crossAt - 1000 && t <= crossAt + 5000) {
          around.renderAt.push(t)
          around.cpuMs.push(samples.cpuMs[i])
        }
      })
    }
    const total = samples.renderAt.length
      ? samples.renderAt[samples.renderAt.length - 1] - t0
      : 0
    return {
      ...log,
      preload: {
        started: preload.started,
        heldMs: preload.heldMs,
        walk: summarizeSamples(preload.samples, Math.max(1, preload.durationMs)),
      },
      loaderVisibleMs:
        log.loaderShownMs != null && log.loaderHiddenMs != null
          ? log.loaderHiddenMs - log.loaderShownMs
          : null,
      wholeReload: summarizeSamples(samples, Math.max(1, total)),
      crossingWindow: summarizeSamples(around, 6000),
      slowFrames: samples.renderAt
        .map((t, i) => ({ at: Math.round(t - t0), ms: i ? Math.round(t - samples.renderAt[i - 1]) : 0, cpu: samples.cpuMs[i] }))
        .filter((f) => f.ms > 80),
    }
  })
}

async function setNight(page, site, night) {
  const utc = siteUtcMs(QA_DATE, site.lon, night ? NIGHT_HOUR : DAY_HOUR)
  await page.evaluate((utc) => window.__astroQaApp.setPlayheadUtcMs(utc), utc)
}

async function measureSite(page, cdp, siteKey, quality, args) {
  const site = SITES[siteKey]
  const out = { site: siteKey, siteName: site.name, quality }
  console.log(`\n=== ${site.name} · ${quality} ===`)

  // Cold load: fresh document + empty HTTP cache.
  await cdp.send('Network.clearBrowserCache')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitHooks(page)
  if (args.profileLoad) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 250 })
    await cdp.send('Profiler.start')
  }
  out.coldLoad = await enterAndTimeLoad(page, cdp, site)
  console.log('cold load', JSON.stringify(out.coldLoad))
  if (args.profileLoad) {
    const { profile } = await cdp.send('Profiler.stop')
    out.loadProfile = summarizeProfile(profile, out.coldLoad.terrainUnlockedMs ?? 10_000)
    console.log('profile until unlock', JSON.stringify(out.loadProfile, null, 1))
    const demMs = out.coldLoad.marks?.['dem-fetched']
    if (demMs) {
      out.demProfile = summarizeProfile(profile, demMs)
      console.log('profile until dem-fetched', JSON.stringify(out.demProfile, null, 1))
    }
    return out
  }
  if (out.coldLoad.timedOut && out.coldLoad.terrainUnlockedMs == null) {
    out.error = 'cold load timed out before terrain unlocked'
    return out
  }
  await page.waitForTimeout(2000)
  out.sceneAfterLoad = await sceneState(page)
  out.mapHostClass = await page.evaluate(
    () => document.querySelector('.map-host')?.className ?? null,
  )
  out.gpuProcessMb = gpuProcessMemoryMb()
  if (args.crossingOnly) {
    out.crossing = await crossing(page, site)
    console.log('crossing', JSON.stringify({ ...out.crossing, wholeReload: undefined }))
    return out
  }
  if (args.loadsOnly) {
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitHooks(page)
    out.warmLoad = await enterAndTimeLoad(page, cdp, site)
    console.log('warm load', JSON.stringify(out.warmLoad))
    return out
  }
  if (args.idleWatchS > 0) {
    out.idleWatch = await page.evaluate(async (seconds) => {
      const perf = window.__astroQaImmersive.getPerf()
      const rows = []
      let last = perf.snapshot().renders
      for (let s = 1; s <= seconds; s += 1) {
        await new Promise((r) => setTimeout(r, 1000))
        const snap = perf.snapshot()
        rows.push({ s, renders: snap.renders - last, keepAwake: snap.keepAwake, tris: snap.stats.triangles })
        last = snap.renders
      }
      return rows
    }, args.idleWatchS)
    console.log('idle watch', out.idleWatch.map((r) => `${r.s}s:${r.renders}${r.keepAwake ? `(${r.keepAwake})` : ''}/${r.tris}`).join(' '))
  }

  out.day = {}
  for (const [projection, fov] of [
    ['rectilinear', 72],
    ['stereographic', 120],
  ]) {
    await setView(page, projection, fov, site)
    const idle = await scenario(page, 'idle', { durationMs: 3000, settleMs: 800 })
    const pan = await scenario(page, 'pan', {
      durationMs: 5000,
      degPerS: PAN_DEG_PER_S,
      pitch: site.pitchDeg,
      settleMs: 300,
    })
    out.day[projection] = { fov, idle, pan }
    console.log(
      `day ${projection}@${fov}: idle ${idle.rendersPerSec} r/s${idle.keepAwake ? ` (${idle.keepAwake})` : ''} gpu p50 ${idle.gpuMs.p50} · pan p50/p95/max ${pan.frameMs.p50}/${pan.frameMs.p95}/${pan.frameMs.max} ms gpu p95 ${pan.gpuMs.p95} cpu p95 ${pan.tickCpuMs.p95} · ${pan.drawCalls} dc ${pan.triangles} tris`,
    )
  }
  if (args.quick) return out
  await setView(page, 'stereographic', 185, site)
  out.day.stereographic185 = {
    fov: 185,
    idle: await scenario(page, 'idle', { durationMs: 2000, settleMs: 800 }),
  }

  // Night: constellations, Milky Way, local halo volume pass.
  await setNight(page, site, true)
  await page.waitForTimeout(3000)
  out.night = {}
  for (const [projection, fov] of [
    ['rectilinear', 72],
    ['stereographic', 120],
  ]) {
    await setView(page, projection, fov, site)
    const idle = await scenario(page, 'idle', { durationMs: 3000, settleMs: 1500 })
    const pan = await scenario(page, 'pan', {
      durationMs: 5000,
      degPerS: PAN_DEG_PER_S,
      pitch: Math.max(site.pitchDeg, 10),
      settleMs: 300,
    })
    out.night[projection] = { fov, idle, pan }
    console.log(
      `night ${projection}@${fov}: path ${idle.path} passes ${idle.passes} · idle gpu p50 ${idle.gpuMs.p50} · pan p50/p95/max ${pan.frameMs.p50}/${pan.frameMs.p95}/${pan.frameMs.max} ms`,
    )
  }
  await setNight(page, site, false)
  await page.waitForTimeout(1500)

  if (args.ablate && quality === 'high') {
    out.ablations = await ablations(page, cdp, site)
    console.log('ablations', JSON.stringify(out.ablations))
  }

  // Walk 10 s at x1 on the default (stereographic) view.
  await setView(page, 'stereographic', 120, site)
  out.walk = await scenario(page, 'walk', { durationMs: 10_000, settleMs: 500 })
  console.log(
    `walk: p50/p95/max ${out.walk.frameMs.p50}/${out.walk.frameMs.p95}/${out.walk.frameMs.max} ms, >50ms ${out.walk.over50ms}`,
  )

  out.crossing = await crossing(page, site)
  console.log(
    `crossing: loader ${out.crossing.loaderVisibleMs} ms, ready +${out.crossing.readyMs} ms, window max ${out.crossing.crossingWindow.frameMs.max} ms, >100ms ${out.crossing.wholeReload.over100ms}`,
  )

  // Warm load: same site, HTTP cache populated, fresh document.
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitHooks(page)
  out.warmLoad = await enterAndTimeLoad(page, cdp, site)
  console.log('warm load', JSON.stringify(out.warmLoad))
  await page.waitForTimeout(1500)
  out.sceneAfterWarmLoad = await sceneState(page)
  return out
}

function buildSummary(report) {
  return report.runs
    .filter((r) => !r.error)
    .map((r) => ({
      site: r.site,
      quality: r.quality,
      coldFirstMeshMs: r.coldLoad?.firstTerrainMeshMs,
      coldReadyMs: r.coldLoad?.terrainReadyMs,
      coldNetMb: r.coldLoad?.netMb,
      warmFirstMeshMs: r.warmLoad?.firstTerrainMeshMs,
      warmReadyMs: r.warmLoad?.terrainReadyMs,
      warmNetMb: r.warmLoad?.netMb,
      idleRendersPerSec: r.day?.stereographic?.idle.rendersPerSec,
      idleGpuMsP50: r.day?.stereographic?.idle.gpuMs.p50,
      panRectFrameP95: r.day?.rectilinear?.pan.frameMs.p95,
      panRectGpuP95: r.day?.rectilinear?.pan.gpuMs.p95,
      panStereoFrameP95: r.day?.stereographic?.pan.frameMs.p95,
      panStereoGpuP95: r.day?.stereographic?.pan.gpuMs.p95,
      panTickCpuP95: r.day?.stereographic?.pan.tickCpuMs.p95,
      nightIdleGpuMsP50: r.night?.stereographic?.idle.gpuMs.p50,
      drawCalls: r.day?.rectilinear?.pan.drawCalls,
      terrainMeshes:
        (r.sceneAfterLoad?.inventory?.terrainNear?.meshes ?? 0) +
        (r.sceneAfterLoad?.inventory?.terrainFar?.meshes ?? 0),
      trianglesM: round((r.day?.rectilinear?.pan.triangles ?? 0) / 1e6, 2),
      walkFrameP50: r.walk?.frameMs.p50,
      walkFrameP95: r.walk?.frameMs.p95,
      walkGpuP50: r.walk?.gpuMs.p50,
      crossingLoaderMs: r.crossing?.loaderVisibleMs,
      crossingMaxFrameMs: r.crossing?.wholeReload.frameMs.max,
      crossingFramesOver100: r.crossing?.wholeReload.over100ms,
      jsHeapMb: r.sceneAfterLoad?.jsHeap?.usedMb,
      gpuGeometryMb: r.sceneAfterLoad?.gpuEstimateMb.geometry,
      gpuTextureMb: r.sceneAfterLoad?.gpuEstimateMb.texture,
      geometries: r.sceneAfterLoad?.snapshot.memory.geometries,
      textures: r.sceneAfterLoad?.snapshot.memory.textures,
    }))
}

function gitInfo() {
  try {
    const git = (cmd) => execSync(`git ${cmd}`, { cwd: appRoot, encoding: 'utf8' }).trim()
    return {
      ref: git('rev-parse --abbrev-ref HEAD'),
      sha: git('rev-parse --short HEAD'),
      dirty: git('status --porcelain --untracked-files=no').length > 0,
    }
  } catch {
    return null
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.summarizeOnly) {
    const report = JSON.parse(readFileSync(args.summarizeOnly, 'utf8'))
    report.summary = buildSummary(report)
    writeFileSync(args.summarizeOnly, JSON.stringify(report, null, 2))
    console.table(report.summary)
    return
  }
  if (!args.skipBuild) {
    await run('npx', ['vite', 'build', '--outDir', 'dist-perf', '--emptyOutDir'], {
      VITE_QA_HOOKS: '1',
      VITE_UMAMI_WEBSITE_ID: '',
    })
  }
  const preview = await startPreview(args.url)
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'astro-perf-'))
  runUserDataDir = userDataDir
  const launchArgs = [
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--enable-precise-memory-info',
    '--force_high_performance_gpu',
  ]
  if (args.uncapped) launchArgs.push('--disable-gpu-vsync', '--disable-frame-rate-limit')
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: args.viewport,
    deviceScaleFactor: args.dpr,
    args: launchArgs,
  })
  const report = {
    generatedAt: new Date().toISOString(),
    git: gitInfo(),
    appVersion: JSON.parse(readFileSync(path.join(appRoot, 'package.json'), 'utf8')).version,
    build: 'vite build (production) + VITE_QA_HOOKS=1, served by vite preview',
    browser: `chromium ${context.browser()?.version() ?? ''}`.trim(),
    viewport: args.viewport,
    dpr: args.dpr,
    vsync: !args.uncapped,
    mapDock: args.mapDock,
    panDegPerS: PAN_DEG_PER_S,
    date: QA_DATE,
    dayLocalHour: DAY_HOUR,
    nightLocalHour: NIGHT_HOUR,
    notes: [
      'frameMs = interval between consecutive rendered ticks (what the user sees).',
      'tickCpuMs = main-thread time inside the render tick (excludes React commits, which land in later tasks; see longTasks).',
      'gpuMs = EXT_disjoint_timer_query_webgl2 around the whole frame.',
      'gpuEstimateMb = geometry/texture bytes reachable from the scene graph; render targets excluded.',
    ],
    runs: [],
  }
  try {
    const page = context.pages()[0] ?? (await context.newPage())
    await context.addInitScript(initScript)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    page.on('pageerror', (err) => console.error('[pageerror]', String(err)))

    await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.bringToFront()
    report.refreshHz = await measureRefreshHz(page)

    for (const quality of args.qualities) {
      await page.evaluate(
        ({ q, mapDock }) => {
          localStorage.setItem(
            'astro-landscape.settings.v1',
            JSON.stringify({
              locale: 'fr',
              immersive: { terrainQuality: q, terrainQualityChosen: true },
              immersiveMap:
                mapDock === 'half' ? { phoneOpen: true } : { desktopMode: mapDock },
            }),
          )
        },
        { q: quality, mapDock: args.mapDock },
      )
      for (const siteKey of args.sites) {
        try {
          const row = await measureSite(page, cdp, siteKey, quality, args)
          if (!report.gpu) {
            report.gpu = await page
              .evaluate(() => window.__astroQaImmersive?.getPerf?.()?.gpuInfo() ?? null)
              .catch(() => null)
          }
          report.runs.push(row)
        } catch (err) {
          console.error(`[${siteKey}/${quality}]`, err)
          report.runs.push({ site: siteKey, quality, error: String(err) })
        }
        writeFileSync(args.out, JSON.stringify(report, null, 2))
      }
    }
  } finally {
    report.summary = buildSummary(report)
    writeFileSync(args.out, JSON.stringify(report, null, 2))
    await context.close()
    stopPreview(preview)
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }
  console.log(`\nWrote ${args.out}`)
}

export function setAppRoot(root) {
  appRoot = path.resolve(root)
}

export {
  ROOT,
  SITES,
  run,
  startPreview,
  stopPreview,
  initScript,
  waitHooks,
  enterAndTimeLoad,
  crossing,
  round,
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
