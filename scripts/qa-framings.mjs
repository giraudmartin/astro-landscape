import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const out = 'artifacts/framings'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] })
const server = await createServer({ logLevel:'silent', server: { hmr: false, port: 5194, host: '127.0.0.1' } })
try {
  await server.listen()
  for (const mobile of [false, true]) {
    const name = mobile ? 'mobile' : 'desktop'
    const page = await browser.newPage({ locale: 'fr', isMobile: mobile, hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1536, height: 940 } })
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', e => { errors.push(e.message); console.log(e.message) })
    page.on('console', m => { if (m.type() === 'error' && /Shader Error|GL_INVALID_OPERATION|Uncaught/.test(m.text())) console.log(m.text().slice(0,120)) })
    page.on('requestfailed', r => { if (r.url().startsWith('http://127') && !r.failure()?.errorText.includes('ABORTED')) console.log(r.url().slice(0,90)) })
    await page.addInitScript(() => {
      if (sessionStorage.getItem('check-saved-library')) return
      function seed(key, value) { localStorage.setItem('astro-landscape.' + key, JSON.stringify(value)) }
      for (const key of ['onboarding-intro-seen-v1','onboarding-tour-seen-v1','onboarding-immersive-tour-seen-v2','onboarding-seeded-v1','phone-terrain-low-v1']) seed(key,1)
      seed('settings.v1',{locale:'fr', immersive:{terrainQualityChosen:true,terrainQuality:'low'}})
      seed('onboarding-coach-v1',{seen:['save','framings','viewfinder','modes','quality','sky','weather','pl','spots','marker']})
      const spots = ['Départ','Balcon de la montagne avec un nom très long pour le test','Col'].map((name,i)=>({name,id:'s'+i,lat:45+i,lon:6,heightM:100}))
      Object.assign(spots[1], { lat: 28.7611, lon: -17.8673 })
      seed('personal-spots.v1',spots)
      seed('personal-framings.v1',[...spots.slice(1),{id:'gone',name:'Orphelin',lat:47.0001,lon:6.000000123}].map((s,i)=>({
        id:'f'+i, name:'Photo '+(i+1),spotId:s.id,spotName:s.name,lat:s.lat,lon:s.lon,
        // The original Mirador demo stored a longitude-based clock.
        ...(i === 0
          ? { peakUtc:'2027-05-08T02:00:00.000Z',peakLocal:'2027-05-08T01:00:00',localDate:'2027-05-08' }
          : i === 2 ? { peakUtc:'2026-10-11T19:00:47.000Z',peakLocal:'2026-10-11T21:00:47',localDate:'2026-10-11' }
          : { peakUtc:'2026-10-10T19:00:47.000Z',peakLocal:'2026-10-10T21:00:47',localDate:'2026-10-10' }),
        view:{frameMode:'dslr',bearingDeg:220,pitchDeg:5,focalMm:35},
      })))
    })
    const snap = label => page.screenshot({path:out+'/'+name+'-'+label+'.png'})
    const click = selector => page.locator(selector).click()
    const open = () => click('.immersive__framings-btn')
    const afterMove = async () => {
      assert.equal(await page.locator('.framings-rail').isVisible(), !mobile)
      if (mobile) await open()
    }
    const selectField = async (field, text) => {
      const group = page.locator('[data-field="'+field+'"]')
      await group.locator('button[aria-haspopup]').click()
      await group.getByRole('option',{name:text,exact:true}).click()
    }
    const filter = () => click('.framings-panel__filter button[aria-haspopup]')
    const choose = text => page.locator('.framings-panel__filter [role=option]').filter({hasText:text}).click()
    try {
      await page.goto('http://127.0.0.1:5194/',{waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>window.__astroQaApp)
      // Map boot and refresh must show saved places before any list selection.
      const colPin = page.locator('.personal-spot-marker').filter({ hasText: 'Col' })
      for (let pass = 0; pass < 2; pass++) {
        if (pass) await page.reload({waitUntil:'domcontentloaded'})
        await page.waitForFunction(()=>window.__astroMap)
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('.personal-spot-marker')).some(pin=>{
          const rect=pin.getBoundingClientRect()
          return rect.left>0 && rect.right<innerWidth && rect.top>0 && rect.bottom<innerHeight &&
            getComputedStyle(pin).opacity==='1' && pin.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))
        }))
        await page.evaluate(()=>window.__astroMap.jumpTo({center:[6,47],zoom:10,pitch:0}))
        await colPin.waitFor({state:'visible'})
        await page.waitForFunction(()=>Array.from(document.querySelectorAll('.personal-spot-marker')).some(pin=>{
          const rect=pin.getBoundingClientRect()
          return pin.textContent.includes('Col') && rect.left>0 && rect.right<innerWidth &&
            rect.top>0 && rect.bottom<innerHeight && getComputedStyle(pin).opacity==='1'
        }))
      }
      await colPin.evaluate(el=>el.remove())
      await page.evaluate(()=>window.__astroMap.panBy([10,0],{duration:0}))
      await colPin.waitFor({state:'visible', timeout:4000})
      const colLabel = colPin.locator('.personal-spot-marker__label')
      assert.equal(await colLabel.isVisible(),false)
      await snap('pins')
      if (!mobile) {
        await colPin.hover()
        await colLabel.waitFor({state:'visible'})
        assert.match(await colLabel.evaluate(el=>getComputedStyle(el,'::after').content),/1 cadrage/)
        await page.mouse.move(20,20)
        await colLabel.waitFor({state:'hidden'})
        await page.keyboard.press('Tab')
        await colPin.focus()
        await colLabel.waitFor({state:'visible'})
        await colPin.evaluate(el=>el.blur())
      }
      await click('.framings-control button')
      await filter()
      await choose('Sans spot enregistré')
      await click('.framings-item__edit:not(.library-preview)')
      await selectField('attachId','Créer un spot ici')
      await page.locator('[name=newSpotName]').fill('Point test')
      await selectField('status','Planifié')
      await snap('create')
      await click('.framings-form button[type=submit]')
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-spots.v1')).spots.some(s=>s.name==='Point test'))
      await page.evaluate(()=>sessionStorage.setItem('check-saved-library','1'))
      await page.reload({waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>window.__astroQaApp)
      await click('.my-spots-control__toggle')
      await page.locator('.my-spots-row').filter({hasText:'Point test'}).locator('.spot-framing-count').click()
      assert.match(await page.locator('.framings-item__planning').innerText(),/Planifié/)
      // Explicitly detach at the exact coordinates of the newly created spot.
      await click('.framings-item__edit:not(.library-preview)')
      await selectField('attachId','Sans spot enregistré')
      await click('.framings-form button[type=submit]')
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')).some(r=>r.id==='f2' && r.detached))
      await page.reload({waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>window.__astroQaApp)
      await click('.framings-control button')
      await filter()
      await choose('Sans spot enregistré')
      assert.equal(await page.locator('.framings-item').count(),1)
      await click('.framings-item__edit:not(.library-preview)')
      await selectField('attachId','Balcon de la montagne avec un nom très long pour le test')
      await click('.framings-form button[type=submit]')
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')).some(r=>r.id==='f2' && r.spotId==='s1' && !r.detached && r.lat===47.0001))
      await page.evaluate(()=>sessionStorage.removeItem('check-saved-library'))
      await page.reload({waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>window.__astroQaApp)
      await click('.my-spots-control__toggle')
      assert.equal(await page.locator('.my-spots-row').count(),3)
      await snap('spots')
      await page.locator('.my-spots-row').filter({hasText:'Col'}).locator('.spot-framing-count').click()
      assert.equal(await page.locator('.framings-item').count(),1)
      await filter()
      await choose('Sans spot enregistré')
      await click('.library-filter-row .library-toggle')
      assert.equal(await page.locator('.library-filters input[type=checkbox]').count(),1)
      assert.ok(await page.locator('.personal-spot-marker').count() > 0)
      await snap('filters')
      await click('.library-filter-row .library-toggle')
      await click('.library-preview')
      await page.waitForSelector('.library-cone')
      await page.waitForTimeout(900)
      await snap('preview')
      assert.equal(await page.locator('.framings-rail').isVisible(), !mobile)
      await page.locator('.library-map-preview button').first().click()
      await page.waitForSelector('.library-cone',{state:'detached'})
      await click('.framings-item__edit:not(.library-preview)')
      await selectField('status','Planifié')
      await click('.framings-form button[type=submit]')
      await click('.library-filter-row .library-toggle')
      await page.locator('.library-filters input[type=search]').fill('Orphelin')
      await selectField('type','Photo')
      assert.equal(await page.locator('.framings-item').count(),1)
      await selectField('type','Timelapse')
      assert.equal(await page.locator('.framings-item').count(),0)
      await click('.library-filters .library-toggle')
      await click('.library-filter-row .library-toggle')
      await filter()
      await choose('Col')
      await page.evaluate(()=>window.__astroQaApp.enterImmersive({lat:45,lon:6,heightM:100,bearingDeg:150,pitchDeg:2,date:'2026-10-10',localHour:22,flatTerrain:true}))
      await page.waitForFunction(()=>window.__astroQaImmersive)
      await open()
      await page.waitForSelector('.framings-empty')
      await snap('empty')
      const clock = () => page.locator('.moon-timeline-dock__datetime').innerText()
      const originTime = await clock()
      const origin = await page.evaluate(()=>window.__astroQaImmersive.getLook())
      await page.locator('.framings-panel__display-btn').last().click()
      await snap('calendar')
      await click('.framings-empty button')
      assert.equal(await page.locator('.framings-item__spot').count(),3)
      await snap('all')
      assert.equal(await page.locator('.framings-item').count(),3)
      await filter()
      await snap('options')
      await choose('Balcon')
      await page.locator('.framings-item__clock').filter({ hasText: /^03:00$/ }).waitFor()
      assert.match(await page.locator('.framings-night h3').innerText(), /7.*8 mai 2027/)
      assert.equal(await page.locator('.framings-item').count(),1)
      assert.match(await page.locator('.framings-rail__spot').innerText(),/Départ/)
      await click('.framings-item__row')
      await page.waitForSelector('.framings-return')
      await page.waitForTimeout(500)
      await snap('return')
      if (!mobile) {
        const button = await page.locator('.framings-return').boundingBox()
        const stage = await page.locator('.immersive__canvas').boundingBox()
        assert.ok(Math.abs(button.x + button.width / 2 - stage.x - stage.width / 2) < 1)
      }
      assert.match(await clock(), /03:00/)
      const lock = page.locator('[data-frame-lock]')
      const assertLocked = () => page.waitForSelector('[data-frame-lock][aria-pressed="true"]', {state:'attached',timeout:5000})
      await assertLocked()
      const unlock = async () => {
        if (mobile) await page.locator('.framings-rail .mobile-rail-backdrop').click({position:{x:10,y:15}})
        else await open()
        await lock.click()
        assert.equal(await lock.getAttribute('aria-pressed'),'false')
        await open()
      }
      const lockedLook = await page.evaluate(()=>window.__astroQaImmersive.getLook())
      await page.evaluate(()=>window.__astroQaImmersive.setLook(134, 18))
      await afterMove()
      await page.waitForTimeout(600)
      assert.equal(await page.evaluate(()=>window.__astroQaImmersive.getLook().yaw),134)
      assert.equal(await page.locator('.framings-current__restore').isDisabled(),true)
      assert.equal(await page.locator('.framings-current__update').isDisabled(),true)
      assert.equal(await page.locator('.framings-current small').count(),0)
      await filter()
      await choose('Col')
      await click('.framings-panel__save')
      const attached = page.locator('.framings-form [data-field=attachId] .moon-preview-select-trigger')
      assert.match(await attached.innerText(), /Balcon/)
      await snap('default-spot')
      await page.locator('.framings-form input[name=name]').fill('Depuis B')
      await click('.framings-form button[type=submit]')
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')).some(r=>r.name==='Depuis B'))
      const saved = await page.evaluate(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')).find(r=>r.name==='Depuis B'))
      assert.equal(saved.spotId,'s1')
      assert.match(saved.spotName,/Balcon/)
      assert.equal(saved.view.bearingDeg,lockedLook.yaw)
      assert.equal(saved.view.pitchDeg,lockedLook.pitch)
      await assertLocked()
      assert.ok(Math.abs(saved.lat - 28.7611) < 1e-6)
      const old = await page.evaluate(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')).find(r=>r.id==='f0'))
      assert.equal(old.peakLocal,'2027-05-08T01:00:00')
      assert.equal(old.peakUtc,'2027-05-08T02:00:00.000Z')
      const update = page.locator('.framings-current__update')
      const restore = page.locator('.framings-current__restore')
      await page.waitForSelector('.framings-current__restore:disabled')
      assert.equal(await restore.locator('svg').count(), 1)
      await filter()
      await choose('Ce spot')
      await page.waitForSelector('.framings-item.is-active .framings-thumb__img')
      // On flat terrain the 35 mm frame points 5° up, while the observer looks 18° up.
      // The horizon must therefore be close to 63% of the thumbnail height.
      const horizon = await page.locator('.framings-item.is-active .framings-thumb__img').evaluate(async img=>{
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 100
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img,0,0,1,100)
        const pixels = ctx.getImageData(0,0,1,100).data
        return Array.from({length:100},(_,y)=>pixels[4*y+1]).findIndex(g=>g < 20)
      })
      assert.ok(horizon >= 58 && horizon <= 68, 'thumbnail horizon at ' + horizon)
      const panel = page.locator('.framings-panel')
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth))
      assert.ok(await panel.locator('.framings-item__clock svg').first().evaluate(el => getComputedStyle(el).stroke !== 'none'))
      await page.locator('.framings-rail').screenshot({path:out+'/'+name+'-panel.png',animations:'disabled'})
      if (!mobile) {
        const handle = await page.locator('.framings-rail .rail-resize-handle').boundingBox()
        await page.mouse.move(handle.x + handle.width / 2, 300)
        await page.mouse.down()
        await page.mouse.move(handle.x - 205, 300, {steps: 4})
        await page.mouse.up()
        await page.waitForFunction(()=>document.querySelector('.framings-panel')?.clientWidth > 440)
        await page.locator('.framings-rail').screenshot({path:out+'/wide-panel.png',animations:'disabled'})
      }
      await filter()
      await choose('Col')
      const adjust = () => page.evaluate(() => {
        window.__astroQaImmersive.setLook(176, 12)
        window.__astroQaApp.setPlayheadUtcMs(Date.parse('2027-05-08T02:37:51Z'))
      })
      await unlock()
      await adjust()
      await page.waitForSelector('.framings-current__update:enabled')
      assert.equal(await restore.isEnabled(), true)
      await snap('changes')
      if (!mobile) {
        await open()
        await page.locator('.vf-capture-capsule__mode').filter({hasText:'Libre'}).click()
        await page.evaluate(()=>window.__astroQaImmersive.setLook(134,18))
        await open()
        await page.waitForSelector('.framings-current__restore:enabled')
        assert.equal(await update.isDisabled(), true)
        await click('.framings-current__deselect')
        await click('[role=dialog] .spot-save-card__cancel')
      }
      await click('.framings-current__restore')
      await page.waitForTimeout(650)
      await assertLocked()
      assert.match(await clock(), /03:00/)
      assert.equal(await update.isDisabled(), true)
      assert.equal(await restore.isDisabled(), true)
      await snap('unchanged')
      const moveTripod = lat => page.evaluate(async ({lat, lon}) => {
        const { getImmersiveCommands } = await import('/src/immersiveViewBridge.ts')
        getImmersiveCommands().teleportTo(lat, lon)
      }, { lat, lon: saved.lon })
      await moveTripod(saved.lat + 0.00009)
      await page.waitForSelector('.framings-current__update:enabled')
      assert.equal(await restore.isEnabled(), true)
      assert.match(await page.locator('.framings-current small').innerText(), /10 m/)
      assert.match(await page.locator('.framings-current small').innerText(), /Modifié/)
      assert.match(await page.locator('.framings-current__location').innerText(), /Balcon/)
      await snap('walk')
      await click('.framings-item__row')
      await page.locator('[role=dialog] .spot-save-card__cancel').click()
      assert.equal(await update.isEnabled(), true)
      if (!mobile) {
        await restore.click()
        await page.waitForFunction(lat => Math.abs(window.__astroQaImmersive.getMapView().lat - lat) < 1e-8, saved.lat)
        await page.waitForSelector('.framings-current__restore:disabled')
        await page.waitForTimeout(500)
        await moveTripod(saved.lat + 0.00009)
        await page.waitForSelector('.framings-current__update:enabled')
      }
      const closePanel = async () => {
        if (mobile) await page.locator('.framings-rail .mobile-rail-backdrop').click({position:{x:10,y:15}})
        else await open()
      }
      await closePanel()
      await page.evaluate(()=>window.__astroQaImmersive.setLook(180,-10))
      await page.waitForTimeout(600)
      const trigger = page.locator('.framings-rail__tripods')
      const toggleTripods = async visible => {
        await open()
        await trigger.click()
        assert.equal(await trigger.getAttribute('aria-pressed'),String(visible))
        await closePanel()
      }
      const badge = page.locator('.shot-tripod.is-selected')
      await badge.waitFor()
      assert.equal(await badge.locator('b').innerText(),'2')
      await badge.locator('span').click()
      await page.waitForSelector('.tripod-shots .framings-thumb__img')
      assert.equal(await page.locator('.tripod-shots section button').count(),2)
      assert.equal(await page.locator('.tripod-shots time small').count(),0)
      assert.match(await page.locator('.tripod-shots [aria-current=true]').innerText(),/Depuis B/)
      await snap('tripod-list')
      await page.keyboard.press('Escape')
      await toggleTripods(false)
      await badge.waitFor({state:'detached'})
      await toggleTripods(true)
      await badge.waitFor()
      await page.waitForTimeout(300)
      const groundShot = await snap('ground-marker')
      const greenPixels = await page.evaluate(async png => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + png
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(image, 0, 0)
        const data = ctx.getImageData(image.width / 2 - 60, image.height / 2 - 18, 120, 36).data
        let n = 0
        for (let i=0; i<data.length; i+=4) {
          if (data[i+1]>80 && data[i+1]>data[i]*1.6 && data[i+2]>data[i]) n++
        }
        return n
      }, groundShot.toString('base64'))
      console.log(name, 'ground marker pixels', greenPixels)
      assert.ok(greenPixels > 12)
      // Read the actual thumbnail before WebP compression, without saving a copy.
      await open()
      await page.evaluate(() => {
        const original = HTMLCanvasElement.prototype.toBlob
        HTMLCanvasElement.prototype.toBlob = function(cb, type, quality) {
          if (type === 'image/webp' && Math.max(this.width, this.height) === 320) {
            HTMLCanvasElement.prototype.toBlob = original
            const data = this.getContext('2d').getImageData(this.width/2-14,this.height/2-4,28,8).data
            window.thumbHasMarker = data.some((g,i)=>i%4===1 && g>45 && g>data[i-1]*1.6 && data[i+1]>data[i-1])
          }
          return original.call(this, cb, type, quality)
        }
      })
      await click('.framings-panel__save')
      await page.waitForFunction(()=>window.thumbHasMarker !== undefined)
      assert.equal(await page.evaluate(()=>window.thumbHasMarker),false)
      await click('.framings-rail__back')
      await closePanel()
      await click('.immersive__map-dock-btn')
      const cluster = page.locator('.dock-framing.is-selected')
      await cluster.waitFor({state:'visible'})
      await page.waitForTimeout(750)
      assert.equal(await cluster.innerText(),'2')
      const checkReturnCenter = async () => {
        const offset = await page.evaluate(() => {
          const btn = document.querySelector('.framings-return').getBoundingClientRect()
          const stage = document.querySelector('.immersive__canvas').getBoundingClientRect()
          const compass = document.querySelector('.moon-preview-bearing-tape').getBoundingClientRect()
          return { x: Math.abs(btn.left + btn.width/2 - stage.left - stage.width/2), top: btn.top - Math.max(stage.top, compass.bottom) }
        })
        assert.ok(offset.x < 1 && offset.top >= 0, JSON.stringify(offset))
      }
      await checkReturnCenter()
      await snap('dock-group')
      await cluster.click()
      await page.waitForSelector('.framings-item.is-active')
      assert.equal(await page.locator('.framings-item').count(),2)
      assert.match(await page.locator('.framings-panel__filter').innerText(),/Sélection sur la carte/)
      await filter()
      await choose('Col')
      await closePanel()
      await click('.immersive__map-dock-btn')
      if (!mobile) {
        await page.waitForTimeout(600)
        await checkReturnCenter()
        await snap('return-large-map')
        await click('.immersive__map-dock-btn')
      }
      await page.evaluate(view=>window.__astroQaImmersive.setLook(view.bearingDeg,view.pitchDeg),saved.view)
      await open()
      await moveTripod(saved.lat)
      await page.waitForSelector('.framings-current__restore:disabled')
      assert.equal(await update.isDisabled(), true)
      assert.equal(await page.evaluate(()=>window.__astroQaImmersive.getLook().yaw), saved.view.bearingDeg)
      await unlock()
      await adjust()
      await page.waitForSelector('.framings-current__update:enabled')
      await page.evaluate(() => {
        const original = Storage.prototype.setItem
        Storage.prototype.setItem = function(key, value) {
          if (key === 'astro-landscape.personal-framings.v1') {
            Storage.prototype.setItem = original
            throw new DOMException('Full', 'QuotaExceededError')
          }
          original.call(this, key, value)
        }
      })
      await update.click()
      await page.getByText(/Échec de l’écriture locale/).first().waitFor()
      await page.waitForTimeout(300)
      await snap('storage-error')
      assert.equal(await page.evaluate(async saved => {
        const { getFramingThumb } = await import('/src/framingThumbStore.ts')
        const rows = JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1'))
        return rows.find(row=>row.id === saved.id).thumbId === saved.thumbId &&
          !!(await getFramingThumb(saved.thumbId))
      },saved),true)
      await update.click()
      await page.waitForSelector('.framings-current__update:disabled')
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')).some(r=>r.name==='Depuis B' && r.view.bearingDeg===176))
      const rows = await page.evaluate(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')))
      assert.equal(rows.length,4)
      assert.deepEqual(rows.find(r=>r.id==='f0'),old)
      const updated = rows.find(r=>r.id===saved.id)
      assert.equal(updated.peakUtc,'2027-05-08T02:37:51.000Z')
      assert.equal(updated.createdAtIso,saved.createdAtIso)
      assert.ok(updated.thumbId && updated.thumbId !== saved.thumbId)
      await assertLocked()
      await page.waitForSelector('.framings-current__restore:disabled')
      await page.evaluate(()=>window.__astroQaImmersive.setLook(130, 4))
      await page.waitForTimeout(500)
      assert.equal(await restore.isDisabled(), true)
      await unlock()
      await click('.framings-current__restore')
      await page.waitForTimeout(650)
      await assertLocked()
      assert.equal(await page.evaluate(()=>window.__astroQaImmersive.getLook().yaw),176)
      assert.match(await clock(), /03:37/)
      await click('.framings-current__deselect')
      assert.equal(await page.locator('.framings-current').count(),0)
      assert.equal(await page.locator('.framings-panel__save').innerText(),'Enregistrer')
      assert.equal(await page.evaluate(()=>window.__astroQaImmersive.getLook().yaw),176)
      assert.match(await clock(), /03:37/)
      await assertLocked()
      assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1'))),rows)
      await click('.framings-panel__save')
      assert.match(await attached.innerText(), /Balcon/)
      await selectField('attachId','Col')
      assert.equal(await attached.innerText(),'Col')
      await click('.framings-rail__back')
      await click('.framings-item__row')
      assert.match(await page.locator('.framings-return').innerText(),/Départ/)
      await click('.framings-return')
      await page.waitForTimeout(700)
      const restored = await page.evaluate(()=>window.__astroQaImmersive.getLook())
      console.log(name,origin,restored,originTime,await clock())
      assert.equal(await clock(),originTime)
      await snap('restored')
      assert.ok(Math.abs(restored.yaw-origin.yaw)<0.1 && Math.abs(restored.pitch-origin.pitch)<0.1)
      await afterMove()
      await filter()
      await choose('Ce spot')
      await page.waitForSelector('.framings-empty')
      assert.match(await page.locator('.framings-rail__spot').innerText(),/Départ/)
      await filter()
      await choose('Orphelin')
      await click('.framings-item__edit:not(.library-preview)')
      await selectField('attachId','Col')
      assert.ok(await page.locator('.framings-form [data-field=attachId]').evaluate(el=>el.getBoundingClientRect().right <= innerWidth))
      await snap('attach')
      await click('.framings-form button[type=submit]')
      await filter()
      await choose('Col')
      await page.evaluate(async () => {
        const { getImmersiveCommands } = await import('/src/immersiveViewBridge.ts')
        getImmersiveCommands().teleportTo(45.0001,6)
      })
      await page.locator('.framings-item__row').filter({hasText:'Photo 3'}).click()
      assert.match(await page.locator('.framings-return').innerText(),/Revenir au point de départ/)
      // The linked spot is about 11 m away. Open directly at the recorded tripod.
      assert.equal(await page.locator('dialog[open]').count(),0)
      await page.waitForSelector('.framings-return')
      await page.waitForTimeout(500)
      await afterMove()
      assert.match(await page.locator('.framings-rail__spot').innerText(),/47\.00010/)
      assert.equal(await page.locator('.framings-current__location').count(),0)
      assert.match(await page.locator('.framings-current strong').getAttribute('title'), /Col/)
      await click('.framings-panel__save')
      assert.equal(await attached.innerText(),'Col')
      await click('.framings-rail__back')
      const tripod = await page.evaluate(async () => {
        const { getImmersiveView } = await import('/src/immersiveViewBridge.ts')
        const { lat, lon } = getImmersiveView()
        return { lat, lon }
      })
      assert.deepEqual(tripod, { lat:47.0001, lon:6.000000123 })
      await snap('moved')
      // Two different captures 11 m apart must share the renderer and region.
      await page.evaluate(() => {
        window.originalCanvas = document.querySelector('.immersive__canvas canvas')
        window.sawLoader = false
        window.loaderObserver = new MutationObserver(records => {
          for (const record of records) for (const node of record.addedNodes) {
            if (node.matches?.('.immersive__loader') || node.querySelector?.('.immersive__loader')) window.sawLoader = true
          }
        })
        window.loaderObserver.observe(document.body, { childList: true, subtree: true })
      })
      for (const [name, lat] of [['Photo 2',47],['Photo 3',47.0001]]) {
        await page.locator('.framings-item__row').filter({hasText:name}).click()
        await page.waitForFunction(lat => Math.abs(window.__astroQaImmersive.getMapView()?.lat - lat) < 1e-8,lat)
        await page.waitForTimeout(500)
        const state = await page.evaluate(() => ({
          sameCanvas: !!window.originalCanvas && window.originalCanvas === document.querySelector('.immersive__canvas canvas'),
          region: window.__astroQaImmersive.getMapView().regionLat,
          loader: window.sawLoader,
        }))
        assert.deepEqual(state, {sameCanvas:true,region:47.0001,loader:false})
        await afterMove()
      }
      // View two sites side by side, then line them up behind one another.
      await closePanel()
      const lookFrom = (lat,lon,yaw) => page.evaluate(async ({lat,lon,yaw}) => {
        const { getImmersiveCommands } = await import('/src/immersiveViewBridge.ts')
        getImmersiveCommands().teleportTo(lat,lon)
        window.__astroQaImmersive.setLook(yaw,-3)
      },{lat,lon,yaw})
      const waitPins = n => page.waitForFunction(n => document.querySelectorAll('.shot-tripod').length===n,n)
      await lookFrom(47.00005,6.00042,270)
      await waitPins(2)
      await page.waitForTimeout(500)
      await snap('tripods-separated')
      await toggleTripods(false)
      await waitPins(0)
      await toggleTripods(true)
      await waitPins(2)
      await lookFrom(47.0003,6,180)
      await waitPins(1)
      await page.waitForFunction(()=>document.querySelector('.shot-tripod b')?.textContent==='2')
      await badge.click()
      assert.equal(await page.locator('.tripod-shots section').count(),2)
      assert.equal(await page.locator('.tripod-shots time small').count(),2)
      await snap('tripods-grouped')
      await page.locator('.tripod-shots section button').filter({hasText:'Photo 3'}).click()
      await click('.spot-save-card__delete--solid')
      await page.waitForFunction(()=>Math.abs(window.__astroQaImmersive.getMapView().lat-47.0001)<1e-8)
      await page.waitForTimeout(500)
      assert.equal(await page.evaluate(()=>window.sawLoader),false)
      await open()
      await page.evaluate(()=>window.loaderObserver.disconnect())
      if (mobile) await page.locator('.framings-rail .mobile-rail-backdrop').click({position:{x:10,y:15}})
      else await open()
      if (!mobile) {
        await page.locator('.vf-capture-capsule__mode').filter({hasText:'Libre'}).click()
        await page.evaluate(()=>window.__astroQaImmersive.setLook(134,18))
      }
      await click('.framings-return')
      assert.equal(await page.locator('[role=dialog] .spot-save-card__cancel').count(),0)
      const linked = await page.evaluate(()=>JSON.parse(localStorage.getItem('astro-landscape.personal-framings.v1')).find(r=>r.id==='f2'))
      assert.equal(linked.lat,47.0001)
      assert.equal(linked.spotId,'s2')
      await page.evaluate(()=>window.__astroQaApp.exitImmersive())
      await click('[aria-controls="framings-rail"]:visible')
      assert.match(await page.locator('.framings-panel__filter').innerText(),/Col/)
      await page.evaluate(()=>sessionStorage.setItem('check-saved-library','1'))
      await page.reload({waitUntil:'domcontentloaded'})
      await page.waitForFunction(()=>window.__astroMap)
      await page.evaluate(()=>window.__astroMap.jumpTo({center:[6,47],zoom:8,pitch:0}))
      await colPin.waitFor({state:'visible'})
      await click('.my-spots-control__toggle')
      await page.locator('.my-spots-row__select').filter({hasText:'Col'}).click()
      await page.waitForFunction(()=>window.__astroMap.isMoving())
      assert.equal(await colPin.count(),1)
      await page.waitForSelector('.spot-action-marker')
      await colPin.waitFor({state:'detached',timeout:6000})
      const activeLabel = page.locator('.spot-action-marker__label')
      await activeLabel.waitFor({state:'visible'})
      assert.equal(await activeLabel.textContent(),'Col')
      assert.equal(await activeLabel.getAttribute('data-framings'),'2 cadrages')
      assert.deepEqual(errors,[])
      console.log(name,'OK')
    } catch (e) {
      await snap('error')
      console.log(name,e.stack.slice(0,800))
      process.exitCode = 1
    } finally { await page.close() }
  }
} finally { await browser.close(); await server.close() }
