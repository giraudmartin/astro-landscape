import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Replace the sky-only QA shell with a finite test plane matching its groundYAt=0.
// This plugin only runs on this test server, never in the application.
const plane = {
  name: 'focus-plane', enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/localTerrainMesh.ts')) return
    const start = code.indexOf('const geometry = new THREE.SphereGeometry(', code.indexOf('export function createFlatLocalTerrainMesh'))
    const end = code.indexOf('material.userData.isFlatTerrain', start)
    assert(start > 0 && end > start)
    return code.slice(0, start) + `
      const geometry = new THREE.PlaneGeometry(200, 200, 400, 400).rotateX(-Math.PI/2)
      const material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide})
      const eyeHeight = {value: TRIPOD_HEIGHT_M}
      const eyeXZ = {value: new THREE.Vector2()}
    ` + code.slice(end)
  }
}

const out = 'artifacts/focus'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-swiftshader'] })
const server = await createServer({ plugins:[plane],logLevel:'silent', server: { hmr: false, port: 5198, host: '127.0.0.1' } })
try {
  await server.listen()
 for(const [name,width,height] of [['desktop',1536,940],['portrait',390,844],['landscape',844,390]]){
 const mobile=name!=='desktop'
 const page=await browser.newPage({locale:'fr',viewport:{width,height},isMobile:mobile,hasTouch:mobile})
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', e => { errors.push(e.message); console.log(e.message) })
    page.on('console', m => { if (m.type() === 'error' && /Shader Error|GL_INVALID_OPERATION|Uncaught/.test(m.text())) errors.push(m.text()) })
    page.on('requestfailed', r => { if (r.url().startsWith('http://127') && !r.failure()?.errorText.includes('ABORTED')) console.log(r.url().slice(0,90)) })
    await page.addInitScript(() => {

      function seed(key, value) { localStorage.setItem('astro-landscape.' + key, JSON.stringify(value)) }
      for (const key of ['onboarding-intro-seen-v1','onboarding-tour-seen-v1','onboarding-immersive-tour-seen-v2','onboarding-seeded-v1','phone-terrain-low-v1']) seed(key,1)
      seed('settings.v1',{locale:'fr', immersive:{focalMm:50,timelapse:{cameraModel:'Canon EOS 6D Mark II',aperture:7},showConstellations:false,terrainQualityChosen:true,terrainQuality:'low'}})
    })
    await page.goto('http://127.0.0.1:5198/',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.__astroQaApp)
    await page.evaluate(()=>window.__astroQaApp.enterImmersive({lat:45,lon:6,heightM:100,bearingDeg:180,pitchDeg:-8,date:'2026-07-14',localHour:0.5,flatTerrain:true}))
    await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
 const modes=page.locator('.vf-capture-capsule__mode')
 if(!await modes.count())await page.locator('[data-tour-anchor="vf-lens"]').first().click()
 if(await modes.nth(1).getAttribute('aria-checked')==='true')await modes.first().click()
 await modes.nth(1).click()
 assert.equal(await page.locator('.focus-panel').count(),0)
 await page.mouse.move(width/2,height/2)
 if(mobile)await page.keyboard.press('Escape'); await page.waitForTimeout(1200)
const b=page.locator('.photo-shutter')
 await b.click()
 const panel=page.locator('.review-panel')
 await page.locator('.tl-photo canvas').waitFor()
 const tabs=page.locator('.tl-photo nav button')
 await panel.locator('.review-trails input').check()
 await panel.getByRole('button',{name:'6 h',exact:true}).click()
 const exposure=panel.locator('.tl-photo__settings input').nth(1)
 assert.equal(await exposure.inputValue(),'21600')
 await page.screenshot({path:out+'/'+name+'-trails.jpg',quality:92})
 await exposure.fill('20')
 assert.equal(await tabs.count(),3)
 assert.equal(await tabs.nth(1).innerText(),'Mise au point')
 await tabs.nth(2).click()
 const fields=panel.locator('.tl-photo__settings input')
 assert.equal(await fields.count(),3)
 assert.equal(await panel.locator('.review-list, .review-trails, .npf-output').count(),0)
 assert.equal(await fields.first().inputValue(),'20')
 await fields.first().fill('10')
 await fields.nth(1).fill('32')
 assert.equal(await fields.nth(2).inputValue(),'12')
 assert.match(await panel.innerText(),/6 min 22 s/)
 await tabs.first().click()
 assert.equal(await exposure.inputValue(),'10')
 assert(await panel.locator('.review-trails input').isChecked())
 await panel.locator('.review-trails input').uncheck()
 await tabs.nth(2).click()
 assert.equal(await fields.nth(1).inputValue(),'32')
 const views=panel.locator('.stack-views button')
 assert.equal(await views.count(),3)
 assert.match(await panel.innerText(),/MP sur/)
 const photo=page.locator('.tl-photo canvas')
 const pixels=()=>photo.evaluate(c=>c.toDataURL())
 await views.first().click()
 const original=await pixels()
 await views.nth(1).click()
 const shift=await pixels()
 assert(shift!==original)
 await page.screenshot({path:out+'/'+name+'-shift.jpg',quality:92})
 await views.last().click()
 const crop=await pixels()
 assert(crop!==shift && crop!==original)
 await page.screenshot({path:out+'/'+name+'-crop.jpg',quality:92})
 await panel.locator('.focus-options button').last().click()
 assert.match(await panel.innerText(), /100 % du ciel/)
 assert.equal(await views.count(),0)
 assert((await pixels())===original)
 await page.screenshot({path:out+'/'+name+'-eq.jpg',quality:92})
 await panel.locator('.focus-options button').first().click()
 await tabs.nth(1).click()
 await page.screenshot({path:out+'/'+name+'-review.jpg',quality:92})
 const canvas=page.locator('.tl-photo canvas')
 const focus=page.locator('.focus-panel').first()
 await focus.waitFor({timeout:5000})
 const sample = () => canvas.evaluate(c => [...c.getContext('2d').getImageData(c.width/2,c.height*.65,1,1).data])
 await page.waitForFunction(()=> {
   const c=document.querySelector('.tl-photo canvas')
   return Math.max(...c.getContext('2d').getImageData(c.width/2,c.height*.65,1,1).data.slice(0,3))>40
 })
 console.log(name, 'overlay', await sample())
 const checkSky=async level=>{
   assert.equal(await panel.locator('.focus-sky').getAttribute('data-level'),level)
   await page.waitForFunction(expected=>{
     const c=document.querySelector('.tl-photo canvas')
     const [r,g,b]=c.getContext('2d').getImageData(c.width*.42,c.height*.06,1,1).data
     if(expected==='sharp')return g>r+20 && g>b
     if(expected==='soft')return r>g+30 && r>b
     return r>g+5 && g>b+5
   },level,{timeout:5000})
 }
 await checkSky('borderline')
 const help=focus.locator('.focus-mode-help')
 const hyperHelp=await help.innerText()
 assert.match(hyperHelp,/\d+[,]\d+ m/)
 assert.equal(await panel.locator('input[type=checkbox]').count(),0)
 const viewport=page.locator('.tl-photo__viewport')
 const tinted=await sample()
 await viewport.press('Enter')
 await page.locator('.tl-photo.is-clean').waitFor()
 assert.deepEqual(await sample(),tinted)
 await viewport.press('Enter')
 await focus.locator('button').nth(1).click()
 assert.match(await help.innerText(),/étoile brillante/)
 await checkSky('sharp')
 await focus.locator('button').first().click()
 await checkSky('borderline')
 const aperture=focus.locator('input').first()
 await aperture.fill('16')
 assert.notEqual(await help.innerText(),hyperHelp)
 await page.waitForFunction(()=> {
   const c=document.querySelector('.tl-photo canvas')
   const [r,g]=c.getContext('2d').getImageData(c.width/2,c.height*.65,1,1).data
   return g>r
 })
 await aperture.fill('7')
 await focus.getByRole('button',{name:'Focus stacking'}).click()
 assert.match(await help.innerText(),/chaque distance/)
 assert.equal(await tabs.nth(1).getAttribute('aria-pressed'),'true')
 assert.equal(await panel.locator('input[type=checkbox]').count(),0)
 assert.equal(await focus.locator('input[type=number]').count(),1)
 // The lower edge intersects the test plane at a different depth per viewport.
 const nearest = parseFloat((await focus.locator('output').innerText()).replace(',','.'))
 assert(nearest > 4 && nearest < 5.5, name+' nearest '+nearest)
 await checkSky('sharp')
 const distance = focus.locator('input[type=number]').last()
 const stepButtons = panel.locator('.focus-options').last().locator('button')
 await stepButtons.first().click()
 await checkSky('soft')
 await page.waitForTimeout(500)
 await page.screenshot({path:out+'/'+name+'-focus.jpg',quality:92})
 await focus.locator('button').first().click()
 const box=await canvas.boundingBox()
 const x=box.x+box.width*.5,y=box.y+box.height*.55
 const reading=viewport.locator('.tl-photo__distance')
 let estimate
 if(!mobile){
   await page.mouse.move(x,y)
   await reading.waitFor()
   estimate=parseFloat((await reading.innerText()).replace('≈','').replace(',','.'))
   await page.screenshot({path:out+'/desktop-hover.jpg',quality:92})
   await page.mouse.move(x,box.y+box.height*.06)
   await reading.waitFor({state:'hidden'})
 }
 await page.mouse.click(x,y)
 await page.waitForTimeout(500)
 assert.equal(await focus.locator('button').nth(2).getAttribute('aria-pressed'),'true')
 assert.match(await help.innerText(),/sujet précis/)
 const d=Number(await distance.inputValue())
 assert(d>nearest)
 if(!mobile) assert(Math.abs(d-estimate)<.01)
 console.log(name, 'focus', d, 'm')
 await page.screenshot({path:out+'/'+name+'-picked.jpg',quality:94})
 await page.mouse.wheel(0,-350)
 await page.waitForTimeout(350)
 await page.mouse.click(x,y)
 await page.waitForTimeout(350)
 assert(Math.abs(Number(await distance.inputValue())-d)<.05)
 const dl=page.waitForEvent('download')
 await page.locator('.tl-photo__action').first().click()
 const file=await dl
 const bytes=await (await import('node:fs/promises')).readFile(await file.path())
 const color=await page.evaluate(async url=>{
   const img=new Image()
   img.src=url
   await img.decode()
   const ctx=document.createElement('canvas').getContext('2d')
   ctx.drawImage(img,-img.width/2,-img.height*.65)
   return [...ctx.getImageData(0,0,1,1).data]
 },'data:image/png;base64,'+bytes.toString('base64'))
 assert(Math.max(...color.slice(0,3))<30,'Tint in export '+color)
 await tabs.first().click()
 assert(Math.max(...(await sample()).slice(0,3))<30)
 await page.locator('.tl-photo__close').click()
 assert.equal(await panel.count(),0)
 await b.click()
 await canvas.waitFor()
 await page.keyboard.press('Escape')
 await panel.waitFor({state:'hidden'})
 assert.deepEqual(errors,[])
 await page.close()
 }
}finally{await browser.close();await server.close()}
