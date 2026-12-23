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
    await page.evaluate(()=>window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-10-10T21:00:00Z')))
    await page.evaluate(() => window.dispatchEvent(new Event('astro-planner:open-timelapse-settings')))
    const panel = page.locator('.vf-tlapse-pop')
    const exposure = panel.locator('input').first()
    const warning = panel.getByRole('alert')
    await panel.waitFor()
    const range = panel.locator('.tl-range-open')
    await range.filter({hasText: '23:00'}).waitFor()
    const pickerBar = page.locator('.tl-range-picker')
    const originalRange = await range.innerText()
    await range.click()
    await page.locator('.moon-timeline-dock').waitFor()
    const track = page.locator('.tl-range-track')
    const touch = mobile ? await page.context().newCDPSession(page) : null
    const dragEdge = async (side, minutes, expected) => {
      const checkPreview = async () => {
        await page.locator('.moon-timeline-dock__time-main').filter({hasText:expected}).waitFor({timeout:5000})
        assert.equal(await page.locator('.moon-preview-timeline__viewport').getAttribute('aria-valuenow'),
          await handle.getAttribute('aria-valuenow'))
      }
      const handle = track.locator('.tl-edge--' + side)
      const box = await handle.boundingBox()
      const x = box.x + box.width / 2
      const y = box.y + box.height / 2
      const dx = (await track.boundingBox()).width * minutes / 480
      if (touch) {
        await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x,y}]})
        await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x:x+dx,y}]})
        await checkPreview()
        await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]})
        return
      }
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx, y, {steps: 4})
      await checkPreview()
      await page.mouse.up()
    }
    await track.waitFor()
    await dragEdge('start', -30, '22:30')
    await dragEdge('end', 30, '01:30')
    assert.deepEqual(await pickerBar.locator("strong").allTextContents(), ["22:30", "01:30+1"])
    await page.screenshot({path:out+'/'+name+'-handles.png'})
    await pickerBar.getByRole('button', { name: 'Valider', exact: true }).click()
    assert.match(await range.innerText(), /22:30 → 01:30/)
    await range.click()
    await dragEdge('start', 30, '23:00')
    await dragEdge('end', -30, '01:00')
    await pickerBar.getByRole('button', { name: 'Valider', exact: true }).click()
    assert.equal(await range.innerText(), originalRange)
    await range.click()
    await pickerBar.getByRole('button', { name: 'Fixer le début', exact: true }).click()
    await pickerBar.getByRole('button',{name:'Annuler'}).click()
    assert.equal(await range.innerText(), originalRange)
    await range.click()
    await pickerBar.getByRole('button', { name: 'Fixer le début', exact: true }).click()
    await page.screenshot({path:out+'/'+name+'-range.png'})
    if (!mobile) {
      await page.setViewportSize({width:1536,height:960})
      await page.locator('button.moon-timeline-dock__time-main').click()
      const clock = page.locator('.moon-timeline-dock__time-input')
      await clock.fill('01:30:00')
      await clock.press('Enter')
      await pickerBar.getByText(/01:30/).waitFor()
    }
    await pickerBar.getByRole('button', { name: 'Valider la fin', exact: true }).click()
    assert.match(await range.innerText(), mobile ? /23:00 → 01:00/ : /23:00 → 01:30/)
    assert.equal(await panel.locator('.camera-picker, .npf-input, .npf-output, .tl-photo-open').count(), 0)
    console.log(name, await range.innerText())
    if (process.argv.includes('--range-only')) { await page.close(); continue }
    await panel.locator('.vf-camera-pop__close').click()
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
    // At compact widths the first tap expands the lens controls.
    await page.locator('[data-tour-anchor="vf-lens"]').click()
    if (!await page.locator('.vf-camera-pop').count()) await page.locator('.vf-capture-capsule__gear').click()
    const equipment = page.locator('.vf-camera-pop')
    const picker = equipment.locator('.camera-picker')
    const body = picker.locator('.moon-preview-select-trigger')
    await body.click()
    await picker.getByRole('combobox').fill('R7')
    await picker.getByRole('option', {name: /Canon EOS R7/}).click()
    assert.match(await equipment.locator('.camera-specs').innerText(), /32,5 MP/)
    await body.click()
    await picker.getByRole('combobox').fill('Canon')
    await picker.scrollIntoViewIfNeeded()
    await page.screenshot({path:out+'/'+name+'-bodies.png'})
    await picker.getByRole('combobox').fill('R5 Mark II')
    await picker.getByRole('combobox').press('Enter')
    await picker.getByRole('combobox').waitFor({ state: 'hidden' })
    assert.match(await equipment.locator('.camera-specs').innerText(), /45 MP/)
    await equipment.locator('.vf-camera-pop__close').click()
    await page.evaluate(() => window.dispatchEvent(new Event('astro-planner:open-timelapse-settings')))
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
    await mount.click()
    await panel.getByRole('option', { selected: true }).waitFor()
    await page.screenshot({path:out+'/'+name+'-mount.png'})
    await panel.getByRole('option', { name: /Tête motorisée/ }).click()
    assert(await panel.locator('.vf-tlapse-pop__preview').isDisabled())
    await exposure.fill('20')
    await exposure.press('Enter')
    const origin = await page.evaluate(() => window.__astroQaImmersive.getCameraXZ())
    assert.equal(await panel.locator('.tl-rail-open, .tl-rail-controls button').count(),0)
    await panel.locator('.tl-motion input[type=checkbox]').check()
    assert.equal(await panel.locator('.tl-motion input[type=range], .tl-directions').count(),0)
    const reverse = panel.getByRole('button',{name:/Inverser/})
    await reverse.click()
    const originY = await page.evaluate(() => window.__astroQaImmersive.getCameraY())
    const editor = page.locator('.rail-editor')
    const originalLook = await page.evaluate(() => window.__astroQaImmersive.getLook())
    await panel.locator('.tl-rail-open').click()
    assert.equal(await editor.locator('.rail-stats strong').last().innerText(),'90.0°')
    const clearance = editor.locator('.rail-clearance')
    const groundLevel = -parseInt((await clearance.innerText()).match(/(-?\d+) cm/)[1], 10)
    for (const offset of [-1, 0, 1]) {
      await editor.locator('input').fill(String(groundLevel + offset))
      assert.equal(await clearance.getAttribute('data-negative'), String(offset < 0))
      assert.equal(await editor.getByRole('alert').count(), 0)
    }
    await editor.getByRole('button',{name:'Annuler'}).click()
    await panel.locator('.tl-rail-open').click()
    const viewport = await editor.locator('.rail-scene').boundingBox()
    assert.deepEqual(viewport, { x: 0, y: 0, ...page.viewportSize() })
    const zoom = editor.locator('.rail-reset')
    const cx = viewport.width / 2, cy = viewport.height / 2
    if (touch) {
      const points = gap => [-1,1].map((sign,id)=>({x:cx+sign*gap,y:cy+85,id}))
      await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(45)})
      await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(75)})
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    } else {
      await page.mouse.move(cx,cy+85)
      await page.mouse.wheel(0,-150)
    }
    await page.waitForFunction(()=>parseFloat(document.querySelector('.rail-reset').textContent)>1)
    await zoom.click()
    await editor.getByRole('button',{name:'Dézoomer',exact:true}).click()
    assert.equal(await zoom.innerText(),'0.8×')
    await zoom.click()
    const dragRail = async (mode, dx, dy) => {
      const box = await editor.locator('[data-drag='+mode+'] circle').first().boundingBox()
      const x=box.x+box.width/2, y=box.y+box.height/2
      await page.mouse.move(x,y)
      await page.mouse.down()
      await page.mouse.move(x+dx,y+dy,{steps:5})
      await page.mouse.up()
    }
    await dragRail('move',55,-10)
    assert.notEqual(await editor.locator('.rail-stats strong').first().innerText(),'100 cm')
    await dragRail('rise',0,-32)
    assert.match(await editor.locator('output').innerText(),/^\+/)
    await page.screenshot({path:out+'/'+name+'-rail.png'})
    await editor.getByRole('button',{name:'Annuler'}).click()
    assert.deepEqual(await page.evaluate(() => window.__astroQaImmersive.getLook()),originalLook)
    await panel.locator('.tl-rail-open').click()
    await editor.locator('input').fill('75')
    await editor.locator('.rail-save').click()
    assert.deepEqual(await page.evaluate(() => window.__astroQaImmersive.getLook()),originalLook)
    await panel.locator('.tl-aim').first().click()
    const aimPicker = page.locator('.tl-aim-picker')
    await aimPicker.getByText('Arrivée').click()
    assert.equal((await page.evaluate(() => window.__astroQaImmersive.getCameraXZ())).x,origin.x+1)
    assert.equal(await page.evaluate(() => window.__astroQaImmersive.getCameraY()),originY+.75)
    await page.evaluate(() => window.__astroQaImmersive.setLook(210, 15))
    await page.screenshot({path:out+'/'+name+'-aim.png'})
    await aimPicker.getByRole('button', { name: 'Enregistrer' }).click()
    assert.deepEqual(await page.evaluate(() => window.__astroQaImmersive.getCameraXZ()),origin)
    await panel.locator('.tl-aim').last().click()
    await page.evaluate(() => window.__astroQaImmersive.setLook(90, 30))
    await aimPicker.getByRole('button', { name: 'Annuler' }).click()
    assert.deepEqual(await page.evaluate(() => window.__astroQaImmersive.getCameraXZ()),origin)
    await page.screenshot({path:out+'/'+name+'-motion.png'})
    const download = page.waitForEvent('download')
    await panel.locator('.tl-sheet').click()
    const file = out+'/'+name+'-field.txt'
    await (await download).saveAs(file)
    const sheet = await readFile(file, 'utf8')
    assert.match(sheet, /180\.00°.*45\.00°/)
    assert.match(sheet, /210\.00°.*15\.00°/)
    assert.match(sheet, /125 cm.*90°.*\+75 cm/)
    assert.match(sheet, /Canon EOS R5 Mark II · 45 MP/)
    assert.doesNotMatch(sheet, /ISO [0-9]/)
    assert.match(sheet, /NPF stricte/)
    await panel.locator('.vf-tlapse-pop__preview').click()
    await page.waitForSelector('.tlapse-hud')
    assert.equal(await page.locator('.tlapse-hud .npf-hud, .tlapse-hud .tl-photo-open').count(), 0)
    await page.evaluate(() => window.__astroQaImmersive.pauseTimelapse())
    await page.waitForFunction(()=>window.__astroQaImmersive.getTimelapseStatus().phase==='paused')
    for (const fraction of [1, 0, 0.5, 1]) {
      const state = await page.evaluate(fraction => {
        const api = window.__astroQaImmersive
        const last = api.getTimelapseStatus().shotCount - 1
        const i = Math.round(last * fraction)
        api.seekTimelapse(i)
        return { ...api.getCameraXZ(), ...api.getLook(), y: api.getCameraY(), progress: i/last }
      }, fraction)
      assert(Math.abs(state.x - origin.x - state.progress) < 1e-6)
      assert(Math.abs(state.y - originY - .75*state.progress) < 1e-6)
      assert(Math.abs(state.z - origin.z) < 1e-6)
      assert(Math.abs(state.yaw - 180 - 30*state.progress) < 1e-6)
      assert(Math.abs(state.pitch - 45 + 30*state.progress) < 1e-6)
    }
    await page.screenshot({path:out+'/'+name+'-last.png'})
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
