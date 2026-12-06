/**
 * Terrain tile network diagnostic: cold load then reload (warm) per site and
 * quality, every request logged through CDP and bucketed by host.
 *
 * Each site/quality pair gets a fresh Chromium profile, so "cold" means an
 * empty HTTP cache AND an empty Cache Storage / IndexedDB.
 *
 * Usage:
 *   node scripts/perf-tilecache.mjs [--skip-build] [--root <checkout>]
 *     [--runs lacblanc:high,mirador:high,mirador:low]
 *     [--out scripts/perf-tilecache-before.json] [--reloads 1]
 *     [--block-cache-storage]   (simulates a browser without Cache Storage / IDB)
 *     [--http-cache-mb 128]     (bounded HTTP cache, as when shared with other sites)
 */
import { execSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { chromium } from '@playwright/test'
import {
  ROOT,
  SITES,
  crossing,
  enterAndTimeLoad,
  initScript,
  round,
  run,
  setAppRoot,
  startPreview,
  stopPreview,
  waitHooks,
} from './perf-measure.mjs'

let appRoot = ROOT

function parseArgs(argv) {
  const args = {
    url: 'http://127.0.0.1:4181',
    out: path.join(ROOT, 'scripts', 'perf-tilecache-before.json'),
    runs: ['lacblanc:high', 'mirador:high', 'mirador:low'],
    reloads: 1,
    skipBuild: false,
    blockCacheStorage: false,
    viewport: { width: 1600, height: 900 },
    dpr: 2,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    const next = () => argv[++i]
    if (a === '--url') args.url = next()
    else if (a === '--out') args.out = path.resolve(next())
    else if (a === '--runs') args.runs = next().split(',')
    else if (a === '--reloads') args.reloads = Number(next())
    else if (a === '--skip-build') args.skipBuild = true
    else if (a === '--block-cache-storage') args.blockCacheStorage = true
    else if (a === '--http-cache-mb') args.httpCacheMb = Number(next())
    else if (a === '--root') {
      appRoot = path.resolve(next())
      setAppRoot(appRoot)
    }
  }
  return args
}

function bucketOf(host) {
  if (host.includes('mapterhorn')) return 'mapterhorn'
  if (host.includes('arcgisonline') || host.includes('arcgis')) return 'esri'
  if (host.startsWith('127.0.0.1') || host.startsWith('localhost')) return 'app'
  return 'other'
}

/** Strip z/x/y from a tile URL so volatile query params stand out. */
function urlShape(url) {
  try {
    const u = new URL(url)
    return `${u.host}${u.pathname.replace(/\/\d+/g, '/N')}${u.search ? '?…' : ''}`
  } catch {
    return url
  }
}

/** Every CDP network event of one load, folded per request. */
function attachRecorder(cdp, pwContext) {
  const reqs = new Map()
  const pwUrls = []
  const get = (id) => {
    let r = reqs.get(id)
    if (!r) {
      r = { id }
      reqs.set(id, r)
    }
    return r
  }
  const on = {
    'Network.requestWillBeSent': (e) => {
      const r = get(e.requestId)
      if (r.url && e.redirectResponse) r.redirects = (r.redirects ?? 0) + 1
      r.url = e.request.url
      r.t = e.timestamp
      r.initiator = e.initiator?.type
    },
    'Network.requestServedFromCache': (e) => {
      get(e.requestId).servedFromCache = true
    },
    'Network.responseReceived': (e) => {
      const r = get(e.requestId)
      const h = Object.fromEntries(
        Object.entries(e.response.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
      )
      r.status = e.response.status
      r.fromDiskCache = !!e.response.fromDiskCache
      r.fromSW = !!e.response.fromServiceWorker
      r.cacheControl = h['cache-control'] ?? null
      r.etag = h.etag ?? null
      r.expires = h.expires ?? null
      r.lastModified = h['last-modified'] ?? null
      r.contentLength = Number(h['content-length'] ?? NaN)
    },
    'Network.loadingFinished': (e) => {
      const r = get(e.requestId)
      r.bytes = e.encodedDataLength || 0
      r.done = true
    },
    'Network.loadingFailed': (e) => {
      const r = get(e.requestId)
      r.failed = true
      r.canceled = !!e.canceled
      r.error = e.errorText
    },
  }
  for (const [k, f] of Object.entries(on)) cdp.on(k, f)
  const onPw = (req) => pwUrls.push(req.url())
  pwContext.on('request', onPw)
  return {
    stop() {
      for (const [k, f] of Object.entries(on)) cdp.off(k, f)
      pwContext.off('request', onPw)
      return { reqs: [...reqs.values()].filter((r) => r.url && /^https?:/.test(r.url)), pwUrls }
    },
  }
}

function summarize({ reqs, pwUrls }) {
  const byBucket = {}
  for (const r of reqs) {
    const host = new URL(r.url).host
    const b = bucketOf(host)
    const s = (byBucket[b] ??= {
      requests: 0,
      networkMb: 0,
      fromHttpCache: 0,
      fromNetwork: 0,
      failed: 0,
      canceled: 0,
      statuses: {},
      duplicateUrls: 0,
      duplicateNetworkFetches: 0,
      headers: {},
      urlShapes: {},
      hosts: {},
    })
    s.requests += 1
    s.hosts[host] = (s.hosts[host] ?? 0) + 1
    const cached = r.fromDiskCache || r.servedFromCache
    if (r.failed) {
      s.failed += 1
      if (r.canceled) s.canceled += 1
    } else if (cached) s.fromHttpCache += 1
    else s.fromNetwork += 1
    // CDP encodedDataLength counts headers too; cache hits report ~0.
    if (!cached) s.networkMb += r.bytes ?? 0
    if (r.status != null) s.statuses[r.status] = (s.statuses[r.status] ?? 0) + 1
    const hk = `cc=${r.cacheControl ?? '-'} etag=${r.etag ? 'yes' : 'no'} expires=${r.expires ? 'yes' : 'no'}`
    if (r.status === 200 && b !== 'app') s.headers[hk] = (s.headers[hk] ?? 0) + 1
    const shape = urlShape(r.url)
    s.urlShapes[shape] = (s.urlShapes[shape] ?? 0) + 1
  }
  const perUrl = new Map()
  for (const r of reqs) {
    const list = perUrl.get(r.url) ?? []
    list.push(r)
    perUrl.set(r.url, list)
  }
  const dupSamples = []
  for (const [url, list] of perUrl) {
    if (list.length < 2) continue
    const s = byBucket[bucketOf(new URL(url).host)]
    s.duplicateUrls += 1
    const net = list.filter((r) => !r.failed && !(r.fromDiskCache || r.servedFromCache)).length
    s.duplicateNetworkFetches += Math.max(0, net - 1)
    if (dupSamples.length < 12 && bucketOf(new URL(url).host) !== 'app') {
      dupSamples.push({
        url: urlShape(url) + ' ' + new URL(url).pathname.split('/').slice(-3).join('/'),
        times: list.length,
        network: net,
        canceled: list.filter((r) => r.canceled).length,
      })
    }
  }
  for (const s of Object.values(byBucket)) s.networkMb = round(s.networkMb / 1048576, 1)
  // Requests Playwright saw that the page CDP session did not: dedicated workers.
  const cdpCounts = new Map()
  for (const r of reqs) cdpCounts.set(r.url, (cdpCounts.get(r.url) ?? 0) + 1)
  const workerByBucket = {}
  for (const u of pwUrls) {
    if (!/^https?:/.test(u)) continue
    const c = cdpCounts.get(u) ?? 0
    if (c > 0) cdpCounts.set(u, c - 1)
    else {
      const b = bucketOf(new URL(u).host)
      workerByBucket[b] = (workerByBucket[b] ?? 0) + 1
    }
  }
  const totalMb = round(
    reqs.reduce((a, r) => a + (r.fromDiskCache || r.servedFromCache ? 0 : r.bytes ?? 0), 0) /
      1048576,
    1,
  )
  return { totalNetworkMb: totalMb, byBucket, workerOnlyRequests: workerByBucket, duplicateSamples: dupSamples }
}

async function appCounters(page) {
  return page.evaluate(() => {
    const stats = window.__netStats?.() ?? null
    const tiles = window.__terrainTileCacheStats?.() ?? null
    return { netStats: stats, tileCache: tiles }
  })
}

async function storageEstimate(page) {
  return page.evaluate(async () => {
    try {
      const e = await navigator.storage.estimate()
      return { usageMb: Math.round((e.usage ?? 0) / 1048576), quotaMb: Math.round((e.quota ?? 0) / 1048576) }
    } catch {
      return null
    }
  })
}

function blockStorageScript() {
  try {
    Object.defineProperty(window, 'caches', { value: undefined, configurable: true })
    Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true })
  } catch {
    /* ignore */
  }
}

/** Time (after the 3 s settle) until the tile store has no queued writes; null without a store. */
async function waitStoreDrain(page, maxMs = 60_000) {
  const t0 = Date.now()
  for (;;) {
    const pending = await page
      .evaluate(() => globalThis.__terrainTileCacheStats?.().pendingWrites ?? null)
      .catch(() => null)
    if (pending == null) return null
    if (pending === 0) return Date.now() - t0
    if (Date.now() - t0 > maxMs) return -1
    await page.waitForTimeout(250)
  }
}

async function oneLoad(page, cdp, context, site, label) {
  const rec = attachRecorder(cdp, context)
  const timeline = await enterAndTimeLoad(page, cdp, site)
  // Background refine fetches after "ready" still belong to this visit.
  await page.waitForTimeout(3000)
  const net = summarize(rec.stop())
  const counters = await appCounters(page)
  const storeDrainMs = await waitStoreDrain(page)
  const firstWrite = counters?.tileCache?.firstWriteMs
  const out = {
    label,
    storeDrainMs,
    firstStoreWriteMs: firstWrite ? firstWrite - timeline.t0 : null,
    storeOpenedMs: counters?.tileCache?.openedAtMs
      ? counters.tileCache.openedAtMs - timeline.t0
      : null,
    firstTerrainMeshMs: timeline.firstTerrainMeshMs,
    terrainUnlockedMs: timeline.terrainUnlockedMs,
    terrainReadyMs: timeline.terrainReadyMs,
    loaderHiddenMs: timeline.loaderHiddenMs,
    timedOut: timeline.timedOut,
    marks: timeline.marks,
    cdpNetMbDuringLoad: timeline.netMb,
    ...net,
    appCounters: counters,
    storage: await storageEstimate(page),
  }
  const b = net.byBucket
  console.log(
    `${label}: unlocked ${out.terrainUnlockedMs} ms · ready ${out.terrainReadyMs} ms · net ${net.totalNetworkMb} MB` +
      ` · mapterhorn ${b.mapterhorn?.requests ?? 0} req / ${b.mapterhorn?.networkMb ?? 0} MB (${b.mapterhorn?.fromHttpCache ?? 0} http-cache)` +
      ` · esri ${b.esri?.requests ?? 0} req / ${b.esri?.networkMb ?? 0} MB (${b.esri?.fromHttpCache ?? 0} http-cache)` +
      ` · worker-only ${JSON.stringify(net.workerOnlyRequests)}` +
      ` · store open ${out.storeOpenedMs} ms · first write ${out.firstStoreWriteMs} ms · store drain +${out.storeDrainMs} ms`,
  )
  return out
}

/**
 * `site:quality` → cold load then `--reloads` warm reloads.
 * `a:q+b:q+a:q`  → one load per step in the same profile (cache pressure).
 */
async function measureRun(args, spec) {
  const steps = spec.split('+').map((s) => {
    const [siteKey, quality, extra] = s.split(':')
    return { siteKey, quality, site: SITES[siteKey], walk: extra === 'walk' }
  })
  const sequence = steps.length > 1
  const { siteKey, quality, site } = steps[0]
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'astro-tilecache-'))
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: args.viewport,
    deviceScaleFactor: args.dpr,
    args: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--force_high_performance_gpu',
      // A real browser shares one bounded HTTP cache with every other site.
      ...(args.httpCacheMb ? [`--disk-cache-size=${Math.round(args.httpCacheMb * 1048576)}`] : []),
    ],
  })
  const out = { site: sequence ? spec : siteKey, siteName: site.name, quality, loads: [] }
  try {
    await context.addInitScript(initScript)
    if (args.blockCacheStorage) await context.addInitScript(blockStorageScript)
    const page = context.pages()[0] ?? (await context.newPage())
    page.on('pageerror', (err) => console.error('[pageerror]', String(err)))
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.bringToFront()
    const setQuality = (q) =>
      page.evaluate((q) => {
        localStorage.setItem(
          'astro-landscape.settings.v1',
          JSON.stringify({ locale: 'fr', immersive: { terrainQuality: q, terrainQualityChosen: true } }),
        )
      }, q)
    if (sequence) {
      console.log(`\n=== sequence ${spec} ===`)
      for (const [i, step] of steps.entries()) {
        await setQuality(step.quality)
        await page.reload({ waitUntil: 'domcontentloaded' })
        await waitHooks(page)
        out.loads.push(
          await oneLoad(page, cdp, context, step.site, `s${i}_${step.siteKey}_${step.quality}`),
        )
        if (step.walk) {
          // Walk out, preload and cross into the next region (perf-measure crossing).
          const rec = attachRecorder(cdp, context)
          const walk = await crossing(page, step.site)
          await page.waitForTimeout(3000)
          const net = summarize(rec.stop())
          out.loads.push({
            label: `s${i}_walk`,
            crossingReadyMs: walk.readyMs,
            crossingLoaderMs: walk.loaderVisibleMs,
            ...net,
            appCounters: await appCounters(page),
            storage: await storageEstimate(page),
          })
          console.log(`s${i}_walk: crossing ready ${walk.readyMs} ms · net ${net.totalNetworkMb} MB`)
        }
      }
      return out
    }
    await setQuality(quality)
    console.log(`\n=== ${site.name} · ${quality} ===`)
    for (let i = 0; i <= args.reloads; i += 1) {
      await page.reload({ waitUntil: 'domcontentloaded' })
      await waitHooks(page)
      out.loads.push(await oneLoad(page, cdp, context, site, i === 0 ? 'cold' : `warm${i}`))
    }
  } catch (err) {
    console.error(err)
    out.error = String(err)
  } finally {
    await context.close()
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }
  return out
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.skipBuild) {
    await run('npx', ['vite', 'build', '--outDir', 'dist-perf', '--emptyOutDir'], {
      VITE_QA_HOOKS: '1',
      VITE_UMAMI_WEBSITE_ID: '',
    })
  }
  const preview = await startPreview(args.url)
  const git = (cmd) => execSync(`git ${cmd}`, { cwd: appRoot, encoding: 'utf8' }).trim()
  const report = {
    generatedAt: new Date().toISOString(),
    git: { ref: git('rev-parse --abbrev-ref HEAD'), sha: git('rev-parse --short HEAD') },
    appVersion: JSON.parse(readFileSync(path.join(appRoot, 'package.json'), 'utf8')).version,
    blockCacheStorage: args.blockCacheStorage,
    httpCacheMb: args.httpCacheMb ?? 'chromium default',
    notes: [
      'Fresh Chromium profile per run: cold = empty HTTP cache + empty Cache Storage.',
      'networkMb = CDP encodedDataLength of responses not served from the HTTP cache.',
      'workerOnlyRequests = requests Playwright saw that the page CDP session did not (dedicated workers).',
    ],
    runs: [],
  }
  try {
    for (const spec of args.runs) {
      report.runs.push(await measureRun(args, spec))
      writeFileSync(args.out, JSON.stringify(report, null, 2))
    }
  } finally {
    report.summary = report.runs.map((r) => ({
      site: r.site,
      quality: r.quality,
      ...Object.fromEntries(
        (r.loads ?? []).flatMap((l) => [
          [`${l.label}NetMb`, l.totalNetworkMb],
          [`${l.label}UnlockedMs`, l.terrainUnlockedMs],
          [`${l.label}ReadyMs`, l.terrainReadyMs],
        ]),
      ),
    }))
    writeFileSync(args.out, JSON.stringify(report, null, 2))
    stopPreview(preview)
  }
  console.table(report.summary)
  console.log(`\nWrote ${args.out}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
