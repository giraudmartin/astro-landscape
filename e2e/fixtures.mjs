import { test as base, expect } from '@playwright/test'
import { PNG } from 'pngjs'
import { readFileSync } from 'node:fs'

const appVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version

// A flat DEM and a uniform satellite tile keep the map independent of remote servers.
function tile(r, g, b, size = 256) {
  const png = new PNG({ width: size, height: size })
  png.data.fill(Buffer.from([r, g, b, 255]))
  return PNG.sync.write(png)
}
const terrain = tile(128, 0, 0, 512) // Terrarium, 0 m
const satellite = tile(32, 65, 87)

export const test = base.extend({
  page: async ({ page, baseURL }, runTest, info) => {
    const errors = new Set()
    const diagnostics = new Set()
    page.on('pageerror', e => errors.add(e.stack ?? e.message))
    page.on('console', m => {
      if (m.type() !== 'error') return
      diagnostics.add(m.text().slice(0, 500))
      if (/Shader Error|GL_INVALID_OPERATION|Uncaught|Maximum update depth|WebGL context lost/i.test(m.text())) {
        errors.add(m.text())
      }
    })
    page.on('response', r => {
      if (r.status() >= 400 && r.url().startsWith(baseURL)) errors.add(r.status() + ' ' + r.url())
    })
    page.on('requestfailed', r => {
      const reason = r.failure()?.errorText
      if (r.url().startsWith(baseURL) && !reason?.includes('ABORTED')) errors.add(reason + ' ' + r.url())
    })
    await page.context().route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.pathname.startsWith('/__mapterhorn/') || url.hostname === 'tiles.mapterhorn.com') {
        return route.fulfill({ contentType: 'image/png', body: terrain })
      }
      if (url.origin === baseURL) return route.continue()
      if (url.hostname === 'server.arcgisonline.com') {
        return route.fulfill({ contentType: 'image/png', body: satellite })
      }
      return route.fulfill({ status: 204 })
    })
    await runTest(page)
    if (diagnostics.size) await info.attach('console', { body: [...diagnostics].join('\n'), contentType: 'text/plain' })
    expect([...errors], 'Erreurs navigateur et ressources locales').toEqual([])
  },
})
export { expect }

export async function seedPlanner(page, data = {}) {
  await page.addInitScript(seed => {
    if (sessionStorage.getItem('prepared')) return
    sessionStorage.setItem('prepared', '1')
    for (const [key, value] of Object.entries(seed)) {
      if (key === 'lastSeenVersion' && value === null) continue
      localStorage.setItem('astro-landscape.' + key,
        key === 'lastSeenVersion' ? value : JSON.stringify(value))
    }
  }, {
    lastSeenVersion: appVersion,
    'onboarding-intro-seen-v1': 1, 'onboarding-tour-seen-v1': 1,
    'onboarding-immersive-tour-seen-v2': 1, 'onboarding-seeded-v1': 1,
    'phone-terrain-low-v1': 1,
    'settings.v1': { locale: 'fr', immersive: { terrainQualityChosen: true, terrainQuality: 'low' } },
    'onboarding-coach-v1': { seen: ['save','framings','viewfinder','modes','quality','sky','weather','pl','spots','marker','alignment','foreground','panorama','timelapse','movement'] },
    ...data,
  })
}

export async function openPlanner(page, data = {}) {
  await seedPlanner(page, data)
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
}
