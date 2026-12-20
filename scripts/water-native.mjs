import {preview} from 'vite'
import {chromium} from 'playwright'
import {writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
import {PNG} from 'pngjs'
const extra=process.argv.includes('--scenes')
const phone=process.argv.includes('--phone')
const port=phone?4198:4199
const dir='docs/eau/'+(phone?'pixel':'desktop')
mkdirSync(dir,{recursive:true})
const result={errors:[],http:{},tests:{}}
const server=await preview({build:{outDir:'artifacts/water-native'},preview:{host:'127.0.0.1',port,strictPort:true}})
let browser,page
async function shot(name){
 const data=await page.screenshot({path:dir+'/'+name+'.png',timeout:15000})
 const img=PNG.sync.read(data)
 const colors=new Set()
 for(let i=0;i<img.data.length;i+=320)colors.add(img.data.readUInt32BE(i))
 console.log(name,img.width,img.height,colors.size)
 assert.ok(colors.size>40)
}
async function press(locator){
 if(phone){
  await locator.waitFor({timeout:6000})
  await locator.scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  const {x,y,width,height}=await locator.boundingBox()
  const cdp=await page.context().newCDPSession(page)
  await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:x+width/2,y:y+height/2}]})
  await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]})
  await cdp.detach()
  await page.waitForTimeout(400)
 }
 else await locator.click({timeout:5000})
}
async function open(){
 await press(page.locator('[data-tour-anchor="vf-scene"]:visible').first())
 await press(page.getByRole('menuitem').filter({hasText:/Paysage|Landscape/}))
 await press(page.locator('.landscape-water > summary'))
}
async function close(){
 await press(page.locator('[data-tour-anchor="vf-scene"]:visible').first())
}
async function measure(name){
 await page.waitForTimeout(1000)
 result.tests[name]=await page.evaluate(async()=>{
  const imm=window.__astroQaImmersive,perf=imm.getPerf()
  const frame=()=>new Promise(r=>requestAnimationFrame(r))
  perf.setGpuTiming(true)
  for(let i=0;i<15;i++){imm.setLook(157+i*.01,-6);await frame()}
  perf.drainSamples()
  for(let i=0;i<100;i++){imm.setLook(157+6*Math.sin(i*.06),-6);await frame()}
  const {renderAt,cpuMs,gpuMs}=perf.drainSamples()
  const dt=renderAt.slice(1).map((t,i)=>t-renderAt[i]).sort((a,b)=>b-a)
  const avg=a=>a.reduce((s,n)=>s+n,0)/a.length
  const {stats,memory,drawingBuffer,eye}=perf.snapshot()
  imm.setLook(157,-6)
  return {frames:dt.length,fps:1000/avg(dt),low:1000/avg(dt.slice(0,Math.ceil(dt.length*.01))),cpu:avg(cpuMs),gpu:avg(gpuMs),stats,memory,drawingBuffer,eye}
 })
 console.log(name,result.tests[name])
 await page.waitForTimeout(400)
 await shot(name)
}
try{
 browser=phone?await chromium.connectOverCDP('http://127.0.0.1:9228',{timeout:10000,noDefaults:true}):await chromium.launch({channel:'chromium'})
 page=phone?await browser.contexts()[0].newPage():await browser.newPage({viewport:{width:1440,height:900}})
 page.on('pageerror',e=>{result.errors.push(e.message);console.log(e.message)})
 page.on('response',r=>{if(r.status()>=400){const k=new URL(r.url()).hostname+r.status();result.http[k]=(result.http[k]||0)+1}})
 page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource')){console.log(m.text().slice(0,600));result.errors.push(m.text().slice(0,800))}})
 await page.addInitScript(()=>{
  if(!location.origin.startsWith('http://127.0.0.1:419'))return
  for(const k of ['intro-seen-v1','tour-seen-v1','immersive-tour-seen-v2','seeded-v1'])localStorage.setItem('astro-landscape.onboarding-'+k,'1')
  localStorage.setItem('astro-landscape.settings.v1',JSON.stringify({locale:'fr',immersive:{terrainQuality:'low',terrainQualityChosen:true},immersiveMap:{desktopMode:'hidden',phoneOpen:false}}))
 })
 await page.goto('http://127.0.0.1:'+port+'/?at=45.893,6.158&az=157&pitch=-6&fov=48&t=2026-06-15T12:00Z',{waitUntil:'domcontentloaded'})
 console.log('loaded')
 await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady(),null,{timeout:130000})
 await page.waitForTimeout(2000)
 result.device=await page.evaluate(()=>({gpu:window.__astroQaImmersive.getPerf().gpuInfo(),width:innerWidth,height:innerHeight,dpr:devicePixelRatio,touch:navigator.maxTouchPoints}))
 console.log(result.device)
 if(extra){
  await page.evaluate(()=>{
   window.__astroQaImmersive.setLocalHalo({enabled:false})
   window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-06-15T00:00Z'))
  })
  for (const lp of [0,1]){
   await page.evaluate(x=>window.__astroQaImmersive.setSkyLpAmount(x),lp)
   await page.waitForTimeout(3000)
   await shot('night'+lp)
  }
  await page.goto('http://127.0.0.1:'+port+'/?at=64.246275,-14.9705&az=0&pitch=-6&fov=65&t=2026-06-15T15:00Z&waterView=1.auto.0.110.35.85.90.25',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady(),null,{timeout:100000})
  await page.waitForTimeout(2200)
  await shot('sand')
  await open()
  result.sand=await page.locator('.landscape-water').innerText()
  console.log(result.sand)
  assert.match(result.sand,/Baie abritée/)
  await press(page.locator('.water-controls summary'))
  assert.equal(await page.locator('input[name=wet]').inputValue(),'90')
  await page.locator('input[name=wet]').fill('0')
  await close()
  await page.waitForTimeout(1200)
  await shot('dry')
 }else{
 await shot('initial')
 await open()
 await shot('panel')
 const water=page.locator('.water-controls')
 console.log(await water.innerText())
 assert.deepEqual(await water.locator('input[type=range]:visible').evaluateAll(inputs=>inputs.map(input=>input.name)),['reflection'])
 await press(water.locator('summary'))
 assert.ok(await water.locator('input[name=wind]').isVisible())
 await shot('advanced')
 await press(water.locator('input[type=checkbox]'))
 await close()
 await measure('off')
 await open()
 await press(water.locator('input[type=checkbox]'))
 await close()
 await measure('on')
 await open()
 await water.locator('select').first().selectOption('bay')
 await press(water.locator('summary'))
 await water.locator('input[name=wet]').fill('65')
 await page.waitForTimeout(850)
 result.link=page.url()
 assert.match(result.link,/waterView=1.bay./)
 assert.match(result.link,/\.65\.25/)
 await press(water.locator('button'))
 await close()
 await measure('auto')
 if(!phone){
  await page.goto(result.link+'&mode=strip',{waitUntil:'domcontentloaded'})
  await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady()&&window.__astroQaImmersive.getStripView(),null,{timeout:90000})
  await page.waitForTimeout(5000)
  await shot('pano')
  result.reopened=await page.evaluate(()=>window.__astroQaImmersive.getMapView()?.water)
  assert.equal(result.reopened?.wet,65)
  assert.equal(result.reopened?.type,'bay')
 }
 }
 assert.deepEqual(result.errors,[])
} catch(e){
 console.log(String(e).slice(0,1200))
 if(page?.url().startsWith('http://127.0.0.1:419'))await shot('failed').catch(()=>{})
 process.exitCode=1
} finally{
 writeFileSync(dir+(extra?'/scenes.json':'/results.json'),JSON.stringify(result,null,2))
 await page?.close().catch(()=>{})
 await browser?.close()
 server.httpServer.close()
}
