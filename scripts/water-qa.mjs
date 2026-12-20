import {preview} from 'vite'
import {chromium} from 'playwright'
import {writeFileSync} from 'node:fs'
import {PNG} from 'pngjs'
const server=await preview({build:{outDir:'artifacts/dist-water'},preview:{host:'127.0.0.1',port:4219,strictPort:true}})
const browser=await chromium.launch({channel:'chromium'})
const page=await browser.newPage({viewport:{width:1080,height:640},deviceScaleFactor:1})
const errors=[], report={errors,tests:{}}
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource')){errors.push(m.text().slice(0,1200));console.log(m.text().slice(0,1200))}})
const failed={}
page.on('response',r=>{if(r.status()>=400){const key=new URL(r.url()).hostname+r.status();failed[key]=(failed[key]||0)+1}})
report.failed=failed
const light=process.argv.includes('--light')
const save=()=>writeFileSync(light?'docs/eau/light.json':process.argv.includes('--extra')?'docs/eau/extra.json':'docs/eau/perf.json',JSON.stringify(report,null,2))
try{
await page.addInitScript(()=>{
 for(const k of ['intro-seen-v1','tour-seen-v1','immersive-tour-seen-v2','seeded-v1'])localStorage.setItem('astro-landscape.onboarding-'+k,'1')
 localStorage.setItem('astro-landscape.settings.v1',JSON.stringify({locale:'fr',immersive:{terrainQuality:'low',terrainQualityChosen:true},immersiveMap:{desktopMode:'hidden'}}))
})
await page.goto('http://127.0.0.1:4219/?water=1&lab=1&spot=annecy',{waitUntil:'domcontentloaded'})
await page.waitForFunction(()=>window.__astroQaApp)
const t=Date.now()

await page.waitForSelector('#water-lab')
console.log('panel',Date.now()-t)
await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady()&&document.querySelector('#water-lab div')?.innerText.includes('Kio'),null,{timeout:180000})
report.ready=Date.now()-t
report.hydro=await page.locator('#water-lab div').first().innerText()
console.log('ready',report.ready,report.hydro)
await page.waitForTimeout(2000)
report.gpu=await page.evaluate(()=>{
 const gl=document.querySelector('.immersive__canvas canvas').getContext('webgl2')
 const ext=gl.getExtension('WEBGL_debug_renderer_info')
 window.__astroQaImmersive.getPerf().setGpuTiming(true)
 return ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
})
const set=async(m,q=1)=>page.evaluate(([m,q])=>{
 const panel=document.querySelector('#water-lab')
 panel.style.visibility='hidden'
 const [mode,quality]=panel.querySelectorAll('select')
 mode.selectedIndex=m;quality.selectedIndex=q;mode.dispatchEvent(new Event('input',{bubbles:true}))
 window.__astroQaImmersive.setLook(157,-6)
},[m,q])
async function snap(key){
 await page.waitForTimeout(650)
 const buf=await page.screenshot({path:'docs/eau/'+key+'.png'})
 const {data}=PNG.sync.read(buf)
 const colors=new Set()
 for(let i=0;i<data.length;i+=320)colors.add(data.readUInt32BE(i))
 console.log(key,colors.size)
 if(colors.size<40)throw Error('blank')
}
if(light){
 await set(2)
 await page.evaluate(()=>{
  window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-06-15T00:00Z'))
  const w=document.querySelector('#water-lab input')
  w.value=0;w.dispatchEvent(new Event('input',{bubbles:true}))
 })
 for(const amount of [0,1]){
  await page.evaluate(x=>window.__astroQaImmersive.setSkyLpAmount(x),amount)
  await page.waitForTimeout(1400)
  await snap('lp'+amount)
 }
 await page.evaluate(()=>window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-06-15T12:00Z')))
 await set(3)
 await page.evaluate(()=>{
  const imm=window.__astroQaImmersive
  imm.getPerf().teleport(-500,550)
  imm.setLook(125,-10)
 })
 await snap('shore')
 report.shore=await page.evaluate(()=>window.__astroQaImmersive.getPerf().snapshot().eye)
 await page.goto('http://127.0.0.1:4219/',{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>window.__astroQaApp)
 const start=Date.now()
 await page.evaluate(()=>window.__astroQaApp.enterImmersive({lat:45.893,lon:6.158,heightM:447,bearingDeg:157,pitchDeg:-6,date:'2026-06-15',localHour:15}))
 await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady(),null,{timeout:120000})
 report.warmOriginal=Date.now()-start
 report.originalPanel=await page.locator('#water-lab').count()
 await snap('original')
}else{
if(!process.argv.includes('--extra')){
for(const [key,m,q] of [['A',0],['B',1],['C',2],['D25',3,0],['D50',3,1],['D100',3,2],['A2',0]]){
 await set(m,q)
 await snap(key)
 const sample=await page.evaluate(async()=>{
 const imm=window.__astroQaImmersive,p=imm.getPerf()
 const frame=()=>new Promise(r=>requestAnimationFrame(r))
 for(let i=0;i<15;i++){imm.setLook(157+i*.01,-6);await frame()}
 p.drainSamples()
 for(let i=0;i<150;i++){imm.setLook(157+6*Math.sin(i*.04),-6);await frame()}
 const {cpuMs,gpuMs,renderAt}=p.drainSamples()
 const dt=renderAt.slice(1).map((t,i)=>t-renderAt[i]).sort((a,b)=>b-a)
 const avg=a=>a.reduce((s,n)=>s+n,0)/a.length
 const {stats,memory,drawingBuffer,eye}=p.snapshot()
 return {frames:dt.length,ms:avg(dt),fps:1000/avg(dt),low:1000/avg(dt.slice(0,Math.ceil(dt.length*.01))),cpu:avg(cpuMs),gpu:avg(gpuMs),stats,memory,drawingBuffer,eye,heap:performance.memory?.usedJSHeapSize}
 })
 console.log(key,sample.fps,sample.stats)
 report.tests[key]=sample;save()
}
await set(2)
for(const [key,date,fov,speed] of [['sunrise','2026-06-15T03:50Z',65,1],['sunset','2026-06-15T19:25Z',45,11],['blue','2026-06-15T19:55Z',45,3],['new','2026-06-15T00:00Z',45,0],['full','2026-06-29T22:00Z',45,2],['tele','2026-06-29T22:00Z',6,2]]){
 await page.evaluate(([date,fov,speed])=>{
 window.__astroQaApp.setDate(new Date(Date.parse(date)+7200000).toISOString().slice(0,10))
 window.__astroQaApp.setPlayheadUtcMs(Date.parse(date))
 window.__astroQaImmersive.setStageFov(fov)
 const w=document.querySelector('#water-lab input')
 w.value=speed;w.dispatchEvent(new Event('input',{bubbles:true}))
 },[date,fov,speed])
 await snap(key)
}
}
await page.evaluate(()=>{window.__astroQaImmersive.setStageFov(48);window.__astroQaImmersive.setLook(157,-6)})
await set(3)
if(!process.argv.includes('--extra'))await snap('moonD')
await set(2)
await page.evaluate(()=>{
 window.__astroQaApp.setDate('2026-06-15')
 window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-06-15T05:10Z'))
 window.__astroQaImmersive.setLook(69,-5)
 const inputs=document.querySelectorAll('#water-lab input')
 inputs[0].value=0;inputs[2].value=5
})
await snap('sun')
await page.evaluate(()=>{const w=document.querySelector('#water-lab input');w.value=12;w.dispatchEvent(new Event('input',{bubbles:true}))})
await snap('wind')
await page.evaluate(()=>{window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-06-15T12:00Z'));document.querySelector('#water-lab input').value=3})
await set(3)
const style=await page.addStyleTag({content:'.immersive .move-stack {display:flex !important; visibility:visible !important}'})
await page.locator('.eye-height__input').fill('85',{timeout:3000})
await page.locator('.eye-height__input').press('Enter')
await style.evaluate(el=>el.remove())
await snap('high')
report.high=await page.evaluate(()=>window.__astroQaImmersive.getPerf().snapshot().eye)
await page.evaluate(()=>{const a=document.querySelectorAll('#water-lab input');a[5].click();a[4].click()})
await snap('mask')
await page.evaluate(()=>{const a=document.querySelectorAll('#water-lab input');a[5].click();a[4].click()})
await page.setViewportSize({width:390,height:844})
await page.evaluate(()=>document.querySelector('#water-lab').style.visibility='visible')
await snap('mobile')
await page.setViewportSize({width:1080,height:640})
report.moves=[]
for(const [lat,lon,heightM] of [[45.981,6.889,2353],[48.04,-4.744,0],[45.893,6.158,447]]){
 await page.evaluate(()=>window.__astroQaApp.exitImmersive())
 await page.waitForTimeout(500)
 await page.evaluate(opts=>window.__astroQaApp.enterImmersive(opts),{lat,lon,heightM,bearingDeg:157,pitchDeg:-10,date:'2026-06-15',localHour:15})
 await page.waitForFunction(lat=>window.__astroQaImmersive?.isTerrainReady()&&window.__astroQaImmersive.getPerf()?.snapshot().origin.lat===lat&&document.querySelector('#water-lab div')?.innerText.includes('Kio'),lat,{timeout:120000})
 await set(3)
 if(lat===45.981)await page.evaluate(()=>window.__astroQaImmersive.setLook(310,-48))
 await snap('spot'+lat)
 report.moves.push(await page.evaluate(()=>({lat:window.__astroQaImmersive.getPerf().snapshot().origin.lat,status:document.querySelector('#water-lab div').textContent,memory:window.__astroQaImmersive.getPerf().snapshot().memory})))
 save()
}
}
}finally{
 save()
 await page.screenshot({path:'artifacts/water-last.png'})
 await browser.close();server.httpServer.close()
}
