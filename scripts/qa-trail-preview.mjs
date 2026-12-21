import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const out = 'artifacts/timelapse'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] })
const server = await createServer({ logLevel:'silent', server: { hmr: false, port: 5197, host: '127.0.0.1' } })
try {
  await server.listen()
  for (const mobile of [false,true]) {
    const name = mobile ? 'mobile' : 'desktop'
    const page = await browser.newPage({ locale: 'fr', isMobile: mobile, hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1100, height: 700 } })
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', e => { errors.push(e.message); console.log(e.message) })
    page.on('console', m => { if (m.type() === 'error' && /Shader Error|GL_INVALID_OPERATION|Uncaught/.test(m.text())) errors.push(m.text()) })
    page.on('requestfailed', r => { if (r.url().startsWith('http://127') && !r.failure()?.errorText.includes('ABORTED')) console.log(r.url().slice(0,90)) })
    await page.addInitScript(() => {

      function seed(key, value) { localStorage.setItem('astro-landscape.' + key, JSON.stringify(value)) }
      for (const key of ['onboarding-intro-seen-v1','onboarding-tour-seen-v1','onboarding-immersive-tour-seen-v2','onboarding-seeded-v1','phone-terrain-low-v1']) seed(key,1)
      seed('settings.v1',{locale:'fr', immersive:{terrainQualityChosen:true,terrainQuality:'low'}})
    })
    await page.goto('http://127.0.0.1:5197/',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.__astroQaApp)
    await page.evaluate(()=>window.__astroQaApp.enterImmersive({lat:45,lon:6,heightM:100,bearingDeg:180,pitchDeg:45,date:'2026-10-10',localHour:23,flatTerrain:true}))
    await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
    if (!mobile) {
      await page.setViewportSize({ width: 1536, height: 960 })
      await page.locator('.vf-capture-capsule__gear').click()
      const card = page.locator('.vf-camera-pop')
      await card.waitFor()
      for (const height of [960, 560]) {
        await page.setViewportSize({ width: 1536, height })
        const bounds = await card.evaluate(el => ({
          bottom: el.getBoundingClientRect().bottom,
          overflow: el.scrollHeight - el.clientHeight,
        }))
        console.log('Camera', height, bounds)
        assert(bounds.bottom <= height)
        assert.equal(bounds.overflow > 0, height === 560)
        await page.screenshot({path:out+'/camera-'+height+'.png'})
      }
      await card.locator('.vf-camera-pop__close').click()
      await page.setViewportSize({ width: 1100, height: 700 })
    }
    await page.evaluate(() => window.dispatchEvent(new Event('astro-planner:open-timelapse-settings')))
    const panel = page.locator('.vf-tlapse-pop')
    const exposure = panel.locator('input').first()
    const warning = panel.getByRole('alert')
    const npf = panel.locator('.npf-output')
    const inputs = panel.locator('.npf-input input')
    await inputs.nth(1).fill('1.8')
    await inputs.nth(1).press('Enter')
    await inputs.last().fill('800')
    await inputs.last().press('Enter')
    assert.match(await npf.innerText(), /5,73 s.*11,46 s/)
    for (const [seconds, level] of [[5, 'strict'], [10, 'standard'], [12, 'over']]) {
      await exposure.fill(String(seconds))
      await exposure.press('Enter')
      assert.equal(await npf.getAttribute('data-level'), level)
    }
    await inputs.first().fill('45')
    await inputs.first().press('Enter')
    assert.match(await npf.innerText(), /4,62 s.*9,25 s/)
    const picker = panel.locator('.camera-picker')
    const body = picker.locator('.moon-preview-select-trigger')
    await body.click()
    await picker.getByRole('combobox').fill('R7')
    await picker.getByRole('option', {name: /Canon EOS R7/}).click()
    assert.match(await panel.locator('.camera-specs').innerText(), /32,5 MP/)
    assert.equal(await inputs.count(), 2)
    await body.click()
    await picker.getByRole('combobox').fill('Canon')
    await picker.scrollIntoViewIfNeeded()
    await page.screenshot({path:out+'/'+name+'-bodies.png'})
    await picker.getByRole('combobox').fill('R5 Mark II')
    await picker.getByRole('combobox').press('Enter')
    await picker.getByRole('combobox').waitFor({ state: 'hidden' })
    assert.match(await panel.locator('.camera-specs').innerText(), /45 MP/)
    await npf.scrollIntoViewIfNeeded()
    await page.screenshot({path:out+'/'+name+'-npf.png'})
    await exposure.fill('25')
    await exposure.press('Enter')
    assert.equal(await warning.count(), 0)
    await exposure.fill('26')
    await exposure.press('Enter')
    await warning.waitFor()
    assert.match(await warning.innerText(), /26 s.*500.*25 s/)
    await page.screenshot({path:out+'/'+name+'-warning.png'})
    const mount = panel.locator('.moon-preview-select-wrap [aria-haspopup="listbox"]')
    await mount.click()
    await page.keyboard.press('Escape')
    await mount.click()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await warning.waitFor({state:'hidden'})
    assert.equal(await npf.count(), 0)
    await mount.click()
    await panel.getByRole('option', { selected: true }).waitFor()
    await page.screenshot({path:out+'/'+name+'-mount.png'})
    await panel.getByRole('option', { name: /Tête motorisée/ }).click()
    assert(await panel.locator('.vf-tlapse-pop__preview').isDisabled())
    await exposure.fill('20')
    await exposure.press('Enter')
    const origin = await page.evaluate(() => window.__astroQaImmersive.getCameraXZ())
    const fields = panel.locator('.tl-motion fieldset')
    await fields.first().locator('button').click()
    await page.evaluate(() => window.__astroQaImmersive.setLook(210, 15))
    await fields.last().locator('button').click()
    await panel.locator('.tl-motion input[type=checkbox]').check()
    await panel.locator('.tl-motion input[type=range]').fill('200')
    const bearing = panel.locator('.tl-motion input[type=number]').last()
    await bearing.fill('90')
    await bearing.press('Enter')
    await page.screenshot({path:out+'/'+name+'-motion.png'})
    const download = page.waitForEvent('download')
    await panel.locator('.tl-sheet:not(.tl-photo-open)').click()
    const file = out+'/'+name+'-field.txt'
    await (await download).saveAs(file)
    const sheet = await readFile(file, 'utf8')
    assert.match(sheet, /180\.00°.*45\.00°/)
    assert.match(sheet, /210\.00°.*15\.00°/)
    assert.match(sheet, /200 cm.*90°/)
    assert.match(sheet, /Canon EOS R5 Mark II · 45 MP · f\/1.8 · ISO 800/)
    assert.match(sheet, /NPF stricte/)
    await panel.locator('.tl-photo-open').click()
    const photo = page.locator('.tl-photo canvas')
    const brightness = () => photo.evaluate(canvas => {
      const { data } = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
      let sum = 0
      for (let i=1;i<data.length;i+=4) sum += data[i]
      return 4*sum/data.length
    })
    await photo.waitFor()
    await page.waitForTimeout(300)
    const original = await brightness()
    assert(original > 0)
    const review = page.locator('.tl-photo')
    assert.match(await review.innerText(), /ISO 800/)
    await page.screenshot({path:out+'/'+name+'-review.png'})
    await photo.hover()
    await page.mouse.wheel(0,-300)
    await page.waitForFunction(()=>document.querySelector('.tl-photo canvas').style.transform.includes('scale(1.'))
    assert.equal(await brightness(), original)
    await photo.dblclick()
    await page.waitForFunction(()=>document.querySelector('.tl-photo canvas').style.transform.includes('scale(1)'))
    await photo.click()
    await review.locator('header').waitFor({state:'hidden',timeout:3000})
    await photo.click()
    const [image] = await Promise.all([
      page.waitForEvent('download'), review.getByRole('button', { name: 'Exporter PNG' }).click(),
    ])
    assert.match(image.suggestedFilename(), /\.png$/)
    await page.keyboard.press('Escape')
    await photo.waitFor({state:'hidden'})
    await page.waitForSelector('.tlapse-hud')
    await page.waitForSelector('.npf-hud')
    await page.evaluate(() => window.__astroQaImmersive.pauseTimelapse())
    await page.waitForFunction(()=>window.__astroQaImmersive.getTimelapseStatus().phase==='paused')
    for (const fraction of [1, 0, 0.5, 1]) {
      const state = await page.evaluate(fraction => {
        const api = window.__astroQaImmersive
        const last = api.getTimelapseStatus().shotCount - 1
        const i = Math.round(last * fraction)
        api.seekTimelapse(i)
        return { ...api.getCameraXZ(), ...api.getLook(), progress: i/last }
      }, fraction)
      assert(Math.abs(state.x - origin.x - 2*state.progress) < 1e-6)
      assert(Math.abs(state.z - origin.z) < 1e-6)
      assert(Math.abs(state.yaw - 180 - 30*state.progress) < 1e-6)
      assert(Math.abs(state.pitch - 45 + 30*state.progress) < 1e-6)
    }
    await page.locator('.tlapse-hud .tl-photo-open').click()
    await photo.waitFor()
    await page.screenshot({path:out+'/'+name+'-last.png'})
    await page.locator('.tl-photo__close').click()
    await page.evaluate(()=>window.__astroQaImmersive.exitTimelapsePreview())
    await page.waitForSelector('.tlapse-hud',{state:'hidden'})
    assert.deepEqual(await page.evaluate(()=>window.__astroQaImmersive.getCameraXZ()), origin)
    for(const poseS of [20,120,1,900]){
      await page.evaluate(poseS=>window.__astroQaImmersive.startTimelapsePreview({support:'fixed',poseS,intervalS:900,durationMin:120,playbackFps:1}),poseS)
      await page.waitForSelector('.tlapse-hud')
      await page.evaluate(()=>{const api=window.__astroQaImmersive;api.pauseTimelapse()})
      await page.waitForFunction(()=>window.__astroQaImmersive.getTimelapseStatus().phase==='paused'); await page.evaluate(()=>window.__astroQaImmersive.seekTimelapse(0)); await page.waitForTimeout(500)
      const status = await page.evaluate(() => window.__astroQaImmersive.getTimelapseStatus())
      assert.equal(status.shotIndex, 0)
      assert.equal(status.phase, 'paused')
      assert(status.starTrailArcRad > 0)
      await page.screenshot({path:out+'/'+name+poseS+'.png'})
      await page.evaluate(()=>window.__astroQaImmersive.exitTimelapsePreview())
      await page.waitForSelector('.tlapse-hud',{state:'hidden'})
    }
    assert.deepEqual(errors,[])
  }
} finally { await browser.close(); await server.close() }
