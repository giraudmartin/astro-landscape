/**
 * Fixed-view canvas captures for before / after render comparisons.
 *
 *   node scripts/perf-captures.mjs --out artifacts/captures/before [--root <checkout>] [--skip-build]
 *   node scripts/perf-captures.mjs --compare artifacts/captures/before artifacts/captures/after
 *
 * --root builds and serves another checkout (e.g. a worktree of the previous
 * commit) so both sets come from the same script and browser settings.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const SITES = {
  mirador: { lat: 28.7542, lon: -17.8845, heightM: 740, bearingDeg: 270, pitchDeg: -8 },
  lacblanc: { lat: 45.9813, lon: 6.8878, heightM: 2352, bearingDeg: 150, pitchDeg: 2 },
}
const VIEWS = [
  ['rect72', 'rectilinear', 72],
  ['stereo120', 'stereographic', 120],
  ['stereo185', 'stereographic', 185],
]
const QA_DATE = '2025-06-15'
const DAY_HOUR = 17
const NIGHT_HOUR = 23.5

function parseArgs(argv) {
  const args = { root: ROOT, port: '4181', quality: 'high', skipBuild: false, sites: Object.keys(SITES) }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--root') args.root = path.resolve(argv[++i])
    else if (a === '--out') args.out = path.resolve(argv[++i])
    else if (a === '--port') args.port = argv[++i]
    else if (a === '--quality') args.quality = argv[++i]
    else if (a === '--sites') args.sites = argv[++i].split(',')
    else if (a === '--skip-build') args.skipBuild = true
    else if (a === '--diag') {
      // key=value[,key=value]: booleans and numbers only.
      args.diag = Object.fromEntries(argv[++i].split(',').map((kv) => {
        const [k, v] = kv.split('=')
        return [k, v === 'true' ? true : v === 'false' ? false : Number(v)]
      }))
    }
    else if (a === '--only') args.only = new RegExp(argv[++i])
    else if (a === '--halo-off') args.haloOff = true
    else if (a === '--lp-off') args.lpOff = true
    else if (a === '--compare') args.compare = [path.resolve(argv[++i]), path.resolve(argv[++i])]
  }
  return args
}

function run(cwd, cmd, cmdArgs, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, cmdArgs, { cwd, env: { ...process.env, ...env }, stdio: 'inherit', shell: true })
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}`))))
  })
}

async function startPreview(cwd, port) {
  const child = spawn(
    'npx',
    ['vite', 'preview', '--outDir', 'dist-perf', '--port', port, '--strictPort', '--host', '127.0.0.1'],
    { cwd, stdio: 'pipe', shell: true },
  )
  child.stdout.on('data', () => {})
  child.stderr.on('data', (d) => process.stderr.write(d))
  const url = `http://127.0.0.1:${port}`
  const start = Date.now()
  while (Date.now() - start < 30_000) {
    try {
      if ((await fetch(url)).ok) return { child, url }
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  child.kill()
  throw new Error('vite preview did not start')
}

function stopPreview(child) {
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else child.kill('SIGTERM')
}

function siteUtcMs(lon, hour) {
  const [y, m, d] = QA_DATE.split('-').map(Number)
  return Date.UTC(y, m - 1, d) - Math.round(lon / 15) * 3_600_000 + hour * 3_600_000
}

function initScript() {
  for (const k of [
    'astro-landscape.onboarding-intro-seen-v1',
    'astro-landscape.onboarding-tour-seen-v1',
    'astro-landscape.onboarding-immersive-tour-seen-v2',
    'astro-landscape.onboarding-seeded-v1',
    'astro-landscape.phone-terrain-low-v1',
  ]) {
    try {
      localStorage.setItem(k, '1')
    } catch {
      /* ignore */
    }
  }
}

async function capture(args) {
  if (!args.skipBuild) {
    await run(args.root, 'npx', ['vite', 'build', '--outDir', 'dist-perf', '--emptyOutDir'], {
      VITE_QA_HOOKS: '1',
      VITE_UMAMI_WEBSITE_ID: '',
    })
  }
  mkdirSync(args.out, { recursive: true })
  const { child, url } = await startPreview(args.root, args.port)
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'astro-cap-'))
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1600, height: 900 },
    deviceScaleFactor: 1,
    args: [
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--force_high_performance_gpu',
    ],
  })
  const log = []
  try {
    await context.addInitScript(initScript)
    const page = context.pages()[0] ?? (await context.newPage())
    page.on('pageerror', (err) => console.error('[pageerror]', String(err)))
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.evaluate((q) => {
      localStorage.setItem(
        'astro-landscape.settings.v1',
        JSON.stringify({ locale: 'fr', immersive: { terrainQuality: q, terrainQualityChosen: true } }),
      )
    }, args.quality)
    for (const siteKey of args.sites) {
      const site = SITES[siteKey]
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => !!window.__astroQaApp, null, { timeout: 60_000 })
      await page.evaluate(
        ({ site, date, hour }) =>
          window.__astroQaApp.enterImmersive({ ...site, date, localHour: hour }),
        { site, date: QA_DATE, hour: DAY_HOUR },
      )
      const t0 = Date.now()
      await page.waitForFunction(
        () => {
          const imm = window.__astroQaImmersive
          const ui = imm?.getPerf?.()?.snapshot().ui
          return !!imm && imm.isTerrainReady() && ui && !ui.loaderVisible
        },
        null,
        { timeout: 300_000, polling: 250 },
      )
      console.log(`${siteKey}: ready in ${Date.now() - t0} ms`)
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__?.hideDebugUi?.())
      if (args.diag) {
        await page.evaluate((d) => window.__astroQaImmersive.getPerf().setDiag(d), args.diag)
      }
      if (args.haloOff) await page.evaluate(() => window.__astroQaImmersive.setLocalHalo({ enabled: false }))
      if (args.lpOff) await page.evaluate(() => window.__astroQaImmersive.setSkyLpAmount(0))
      for (const night of [false, true]) {
        const utc = siteUtcMs(site.lon, night ? NIGHT_HOUR : DAY_HOUR)
        await page.evaluate((utc) => window.__astroQaApp.setPlayheadUtcMs(utc), utc)
        for (const [label, projection, fov] of VIEWS) {
          const name = `${siteKey}-${night ? 'night' : 'day'}-${label}.png`
          if (args.only && !args.only.test(name)) continue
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
          if (night && !args.haloOff) {
            // The halo lands whenever its worker finishes: capture it settled,
            // not racing the fixed timeout below.
            await page
              .waitForFunction(
                () => {
                  const status = window.__astroQaImmersive.getLocalHaloDebug?.()?.status
                  return status !== 'loading' && status !== 'computing'
                },
                null,
                { timeout: 90_000, polling: 250 },
              )
              .catch(() => {})
          }
          // Adaptive refine converges over a few hundred frames at rest.
          await page.waitForTimeout(night ? 6000 : 5000)
          await page.locator('.immersive__canvas canvas').first().screenshot({ path: path.join(args.out, name) })
          const state = await page.evaluate(() => {
            const imm = window.__astroQaImmersive
            const halo = imm.getLocalHaloDebug?.() ?? null
            return { stats: imm.getPerf().snapshot().stats, haloStatus: halo?.status ?? null }
          })
          log.push({ name, ...state })
          console.log(`  ${name} halo ${state.haloStatus}`)
        }
      }
    }
  } finally {
    writeFileSync(path.join(args.out, 'captures.json'), JSON.stringify(log, null, 2))
    await context.close()
    stopPreview(child)
    await rm(userDataDir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Per-image mean abs diff, share of pixels off by > 24/255, and a diff heatmap. */
async function compare([beforeDir, afterDir]) {
  const outDir = path.join(afterDir, 'diff')
  mkdirSync(outDir, { recursive: true })
  const browser = await chromium.launch({ headless: false })
  const page = await browser.newPage()
  const rows = []
  for (const name of readdirSync(beforeDir).filter((f) => f.endsWith('.png'))) {
    let after
    try {
      after = readFileSync(path.join(afterDir, name)).toString('base64')
    } catch {
      rows.push({ name, missing: true })
      continue
    }
    const before = readFileSync(path.join(beforeDir, name)).toString('base64')
    const res = await page.evaluate(
      async ({ a, b }) => {
        const load = async (b64) => {
          const img = new Image()
          img.src = `data:image/png;base64,${b64}`
          await img.decode()
          return img
        }
        const [ia, ib] = await Promise.all([load(a), load(b)])
        const w = Math.min(ia.width, ib.width)
        const h = Math.min(ia.height, ib.height)
        const read = (img) => {
          const c = new OffscreenCanvas(w, h)
          const ctx = c.getContext('2d')
          ctx.drawImage(img, 0, 0)
          return ctx.getImageData(0, 0, w, h).data
        }
        const da = read(ia)
        const db = read(ib)
        const out = new ImageData(w, h)
        let sum = 0
        let off = 0
        for (let i = 0; i < da.length; i += 4) {
          const d = Math.max(
            Math.abs(da[i] - db[i]),
            Math.abs(da[i + 1] - db[i + 1]),
            Math.abs(da[i + 2] - db[i + 2]),
          )
          sum += d
          if (d > 24) off += 1
          const v = Math.min(255, d * 4)
          out.data[i] = v
          out.data[i + 1] = v * 0.3
          out.data[i + 2] = 0
          out.data[i + 3] = 255
        }
        const c = new OffscreenCanvas(w, h)
        c.getContext('2d').putImageData(out, 0, 0)
        const blob = await c.convertToBlob({ type: 'image/png' })
        const buf = new Uint8Array(await blob.arrayBuffer())
        let bin = ''
        for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
        const px = w * h
        return { meanAbs: sum / px, offPct: (off * 100) / px, diff: btoa(bin) }
      },
      { a: before, b: after },
    )
    writeFileSync(path.join(outDir, name), Buffer.from(res.diff, 'base64'))
    rows.push({ name, meanAbs: Number(res.meanAbs.toFixed(3)), offPct: Number(res.offPct.toFixed(3)) })
  }
  await browser.close()
  writeFileSync(path.join(outDir, 'compare.json'), JSON.stringify(rows, null, 2))
  console.table(rows)
}

const args = parseArgs(process.argv.slice(2))
const job = args.compare ? compare(args.compare) : capture(args)
job.catch((err) => {
  console.error(err)
  process.exit(1)
})
