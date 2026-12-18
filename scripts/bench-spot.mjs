import { chromium } from '@playwright/test'
import { createServer } from 'vite'

// node scripts/bench-spot.mjs — real interactive terrain, no new production hooks.
const server = await createServer({ server: { host: '127.0.0.1', port: 5198 } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ channel: 'msedge', args: [
    '--enable-unsafe-swiftshader', '--enable-precise-memory-info', '--js-flags=--expose-gc',
  ] })
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.on('pageerror', e => console.error(e.message))
  const utc = '2026-11-16T09:52:55Z'
  await page.goto(server.resolvedUrls.local[0] +
    '?at=-39.413,174.08&target=dso:NGC0224&landmark=-39.296,174.064&az=354&pitch=9&fov=10&map=large&t=' + utc,
    { waitUntil: 'domcontentloaded' })
  console.dir(await page.evaluate(async ({ utc, nearby }) => {
    const bridge = await import('/src/immersiveViewBridge.ts')
    const { landscapeOffset, angleGap } = await import('/src/landscapeTarget.ts')
    const { j2000ToHorizontal } = await import('/src/celestialObjects/position.ts')
    const { EARTH_RADIUS_M } = await import('/src/globeConstants.ts')
    const { spotCorridor } = await import('/src/spotCorridor.ts')
    const deadline = performance.now() + 120000
    while (!bridge.getImmersiveCommands()?.spotTerrain?.() || bridge.getTerrainStatus() !== 'ready' || bridge.getImmersiveView()?.teleportPending) {
      if (performance.now() > deadline) throw Error('Terrain timeout ' + bridge.getTerrainStatus())
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    const view = bridge.getImmersiveView()
    const origin = { lat: view.regionLat, lon: view.regionLon }
    const target = { lat: -39.296, lon: 174.064 }
    const height = bridge.getImmersiveCommands().spotTerrain()
    // Optional control to distinguish a pin below the ridge from a broken visibility test.
    if (nearby) {
      const base = landscapeOffset(origin, target)
      let best = -Infinity
      for (let x = -300; x <= 300; x += 10) for (let y = -300; y <= 300; y += 10) {
        const z = height(base.east + x, base.north + y)
        if (z > best) {
          best = z
          target.lat = origin.lat + (base.north + y) / 111320
          target.lon = origin.lon + (base.east + x) / (111320 * Math.cos(origin.lat * Math.PI / 180))
        }
      }
    }
    const { east, north } = landscapeOffset(origin, target)
    const summit = height(east, north)
    if (!(summit > 2000)) throw Error('Unexpected summit ' + summit + JSON.stringify(origin))
    const sky = (lat, lon, alt) => j2000ToHorizontal(0.7123, 41.269, lat, lon, alt, Date.parse(utc))
    const box = { offset: 0.5, vertical: 2, tolerance: 2 }
    const eye = 1.7
    const { bearing, turn, lonScale, bands } = spotCorridor(origin, target, eye, height, sky, box)
    const rad = Math.PI / 180
    const curvature = d => d * d / (2 * EARTH_RADIUS_M)
    // Transverse strip 13–14 km. Keep the same ray step at every grid density.
    function scan(step, rayStep, refine) {
      const rows = Math.ceil(1000 / step)
      const cols = Math.ceil(14000 * 2 * box.tolerance * rad / step)
      const scores = new Uint8Array(rows * cols)
      let missing = 0, blocked = 0, outside = 0, valid = 0, reads = 0
      let visibilityMs = 0
      for (let row = 0; row < rows; row++) {
        const d = 13000 + (row + 0.5) * 1000 / rows
        for (let col = 0; col < cols; col++) {
          const a = bearing + turn * d + ((col + 0.5) * 2 / cols - 1) * box.tolerance * rad
          const x = d * Math.sin(a), y = d * Math.cos(a)
          const z = height(east + x, north + y) + eye
          if (!Number.isFinite(z)) { missing++; continue }
          const obj = sky(target.lat + y / 111320, target.lon + x / lonScale, z)
          const slope = (summit - z - curvature(d)) / d
          const err = Math.max(angleGap(obj.azimuthDeg, a / rad - 180) / box.tolerance,
            Math.abs(obj.altitudeDeg - Math.atan(slope) / rad - box.offset) / box.vertical)
          if (err > 1) { outside++; continue }
          const sx = Math.sin(obj.azimuthDeg * rad), sy = Math.cos(obj.azimuthDeg * rad)
          const rise = Math.tan(obj.altitudeDeg * rad)
          let visible = true
          // At 30 km this high M31 ray is above the local terrain. This is a
          // bounded benchmark, not an all-sky horizon test.
          const start = performance.now()
          for (let t = rayStep; t <= 30000; t += refine && Math.abs(t - d) <= 150 ? 5 : rayStep) {
            const base = z + curvature(t)
            const ground = t < d ? height(east + x * (1 - t/d), north + y * (1 - t/d)) : 0
            const horizon = height(east + x + t * sx, north + y + t * sy)
            reads += t < d ? 2 : 1
            if (!Number.isFinite(ground + horizon)) { missing++; visible = false; break }
            if ((t < d && ground > base + t * slope) || horizon > base + t * rise) {
              blocked++; visible = false; break
            }
          }
          visibilityMs += performance.now() - start
          if (visible) { scores[row * cols + col] = 1 + Math.round(254 * (1 - err)); valid++ }
        }
      }
      return { step, rayStep, refine, valid, blocked, missing, outside, reads, scores, visibilityMs }
    }
    const results = []
    let reference, refined
    for (const [step, rayStep, refine = false] of [[100,30], [50,30], [25,30], [50,15], [50,30,true], [50,5]]) {
      const times = []
      const heap = []
      let stats
      window.gc()
      const before = performance.memory.usedJSHeapSize
      for (let i = 0; i < 6; i++) {
        await new Promise(requestAnimationFrame)
        const start = performance.now()
        stats = scan(step, rayStep, refine)
        times.push(Math.round((performance.now() - start) * 10) / 10)
        heap.push(performance.memory.usedJSHeapSize - before)
      }
      const { scores, visibilityMs, ...counts } = stats
      if (step === 50 && rayStep === 30 && !refine) reference = scores
      if (refine) refined = scores
      const changes = step === 50 ? scores.filter((v, i) => v !== reference[i]).length : undefined
      const vsRefined = rayStep === 5 ? scores.filter((v, i) => v !== refined[i]).length : undefined
      window.gc()
      results.push({ ...counts, changes, vsRefined, bytes: scores.byteLength, lastVisibilityMs: visibilityMs,
        cold: times.shift(), times, median: [...times].sort((a,b) => a-b)[2],
        maxObservedHeapDelta: Math.max(...heap), retainedDelta: performance.memory.usedJSHeapSize - before })
    }
    return { origin, target, summit, sky: sky(origin.lat, origin.lon, 300), bands: bands.length, results }
  }, { utc, nearby: process.argv.includes('--nearby') }), { depth: null })
} finally {
  await browser?.close()
  await server.close()
}
