import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir,copyFile,readFile,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const out = 'artifacts/foreground'
await mkdir(out, { recursive: true })
const browser = await chromium.launch({ channel:'msedge', args: ['--enable-unsafe-swiftshader'] })
const server = await createServer({ logLevel:'silent', server: { hmr: false, port: 5197, host: '127.0.0.1' } })
try {
  await server.listen()
 const real=process.argv.includes('--terrain')
 for(const [name,width,height] of (real?[['terrain',1536,940]]:[['desktop',1536,940],['portrait',390,844],['landscape',844,390]])){
 const mobile=width<1000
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
    await page.goto('http://127.0.0.1:5197/',{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>window.__astroQaApp)
    await page.evaluate(real=>window.__astroQaApp.enterImmersive({lat:45.921,lon:6.142,heightM:450,bearingDeg:180,pitchDeg:-14,date:'2026-07-14',localHour:13,flatTerrain:!real}),real)
    await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady(),null,{timeout:90000})

 const snap=label=>page.screenshot({path:out+'/'+name+'-'+label+'.png'})
 await page.waitForTimeout(900)
 await snap('start')
 const toggle=page.locator('.fg-toggle')
 await toggle.click()
 if(mobile){
   await snap('more')
   assert.equal(await page.locator('.fg-sheet.more button').count(),2)
   await page.locator('.fg-sheet.more button').first().click()
 }
 const grid=page.locator('.fg-grid')
 assert.equal(await grid.locator('img').count(),16)
 await page.waitForFunction(()=>[...document.querySelectorAll('.fg-grid img')].every(i=>i.naturalWidth))
 await snap('gallery')
 await page.locator('[data-object=bivouac]').click()
 const place=async(x,y)=>mobile?page.touchscreen.tap(x,y):page.mouse.click(x,y)
 await place(width*.45,height*.57)
 await page.waitForSelector('.fg-sheet.editing')
 await page.waitForFunction(()=>document.querySelector('.fg-sheet.editing small')?.textContent.includes('X Y Z'))
 await page.locator('.fg-row button').nth(1).click()
 await page.locator('.fg-sheet input').nth(4).fill('4300')
 await snap('edit')
 await page.locator('.fg-done').click()
 await page.waitForTimeout(600)
 await snap('placed')
 await toggle.click()
 if(mobile)await page.locator('.fg-sheet.more button').first().click()
 await page.locator('.fg-placed button').first().click()
 assert.equal(await page.locator('.fg-sheet input').nth(4).inputValue(),'4300')
 await page.locator('.fg-row').last().locator('button').first().click()
 await place(width*.62,height*.62)
 await page.locator('.fg-row').last().locator('button').nth(1).click()
 assert.equal(await page.locator('.fg-sheet').count(),0)
 if(!mobile){
   await page.mouse.move(width*.45,height*.5)
   await page.mouse.down()
   await page.mouse.move(width*.49,height*.5,{steps:5})
   await page.mouse.up()
   await page.locator('.fg-done').click()
   if(real){
     await toggle.click()
     await page.locator('[data-object=banc]').click()
     await place(width*.76,height*.49)
     await page.waitForFunction(()=>document.querySelector('.fg-sheet.editing small')?.textContent.includes('X Y Z'))
     await page.locator('.fg-done').click()
     await snap('bench')
   }
   const modes=page.locator('.vf-capture-capsule__mode')
   await modes.nth(1).click()
   await page.keyboard.press('Escape')
   await page.locator('.photo-shutter').click()
   await page.locator('.tl-photo canvas').waitFor()
   const [photo]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Exporter PNG'}).click()])
   await copyFile(await photo.path(),out+'/'+name+'-photo.png')
   await page.keyboard.press('Escape')
   await page.evaluate(()=>window.__astroQaImmersive.startTimelapsePreview({support:'motorized',
     motion:{start:{yaw:180,pitch:-14},end:{yaw:180,pitch:-14},railCm:95,railAz:90},
     poseS:1,intervalS:600,durationMin:60,playbackFps:2}))
   await page.locator('.tl-open-export').click()
   await page.locator('.tl-sizes button').first().click()
   const [video]=await Promise.all([page.waitForEvent('download',{timeout:90000}),page.locator('.tl-save').click()])
   await copyFile(await video.path(),out+'/'+name+'.mp4')
   const frames=await page.evaluate(async data=>{
     const v=document.createElement('video')
     v.src='data:video/mp4;base64,'+data
     await new Promise((ok,fail)=>{v.onloadeddata=ok;v.onerror=fail})
     const canvas=document.createElement('canvas')
     canvas.width=480
     canvas.height=Math.round(480*v.videoHeight/v.videoWidth)
     const result=[]
     for(const time of [.05,v.duration-.1]){
       await new Promise(ok=>{v.onseeked=ok;v.currentTime=time})
       canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height)
       result.push(canvas.toDataURL().split(',')[1])
     }
     return result
   },(await readFile(await video.path())).toString('base64'))
   assert.notEqual(frames[0],frames[1])
   for(const [i,data] of frames.entries())await writeFile(out+'/'+name+'-rail'+i+'.png',Buffer.from(data,'base64'))
 }
 assert.deepEqual(errors,[])
 console.log('passed',name)
 await page.close()
 }
} finally { await browser.close(); await server.close() }
