import {chromium} from 'playwright'
import {writeFileSync} from 'node:fs'
import {PNG} from 'pngjs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:'chromium'})
const page=await browser.newPage({viewport:{width:1080,height:640}})
const result={errors:[],http:{},sites:{}}
page.on('pageerror',e=>result.errors.push(e.message))
page.on('response',r=>{if(r.status()>=400){const k=new URL(r.url()).hostname+r.status();result.http[k]=(result.http[k]||0)+1}})
page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('Failed to load resource')){console.log(m.text().slice(0,600));result.errors.push(m.text().slice(0,800))}})
await page.addInitScript(()=>{
 for(const k of ['intro-seen-v1','tour-seen-v1','immersive-tour-seen-v2','seeded-v1'])localStorage.setItem('astro-landscape.onboarding-'+k,'1')
 localStorage.setItem('astro-landscape.settings.v1',JSON.stringify({locale:'fr',immersive:{terrainQuality:'low',terrainQualityChosen:true},immersiveMap:{desktopMode:'hidden'}}))
})
async function snap(key){
 await page.waitForTimeout(1200)
 const buf=await page.screenshot({path:'docs/eau/auto-'+key+'.png'})
 const {data}=PNG.sync.read(buf)
 let mean=0
 for(let y=330;y<470;y++)for(let x=200;x<880;x++){
  const i=4*(y*1080+x)
  mean+=.2126*data[i]+.7152*data[i+1]+.0722*data[i+2]
 }
 result[key]=mean/(680*140)
 console.log(key,result[key])
}
try{
for(const spot of process.argv.length>2?process.argv.slice(2):['annecy','loire','raz']){
 await page.goto('http://127.0.0.1:5180/?water=1&lab=1&spot='+spot,{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady()&&document.querySelector('#water-lab div')?.textContent.includes('Kio'),null,{timeout:100000})
 const panel=page.locator('#water-lab')
 result.sites[spot]=await panel.locator('div').first().textContent()
 assert.ok(result.sites[spot].includes({raz:'Mer',loire:'Rivière',annecy:'Lac'}[spot]))
 console.log(spot,result.sites[spot])
 await panel.evaluate(p=>p.style.visibility='hidden')
 await snap(spot)
 if(spot==='annecy'){
   for(const speed of [10,0]){
    await page.evaluate(speed=>{const w=document.querySelector('#water-lab input');w.value=speed;w.dispatchEvent(new Event('input',{bubbles:true}))},speed)
    await snap('wind'+speed)
   }
   await page.evaluate(()=>{
    window.__astroQaApp.setPlayheadUtcMs(Date.parse('2026-06-15T00:00Z'))
    window.__astroQaImmersive.setLocalHalo({enabled:false})
   })
   for(const amount of [0,1]){
    await page.evaluate(x=>window.__astroQaImmersive.setSkyLpAmount(x),amount)
    await page.waitForTimeout(2400)
    await snap('lp'+amount)
   }
   await page.evaluate(()=>window.__astroQaImmersive.setLocalHalo({enabled:true,intensity:1}))
   await page.waitForFunction(()=>window.__astroQaImmersive.getLocalHaloDebug()?.status==='ready',null,{timeout:180000})
   await snap('halo')
   await page.evaluate(()=>window.__astroQaImmersive.setLocalHalo({intensity:0}))
   await snap('no-halo')
   result.haloStatus=await page.evaluate(()=>window.__astroQaImmersive.getLocalHaloDebug())
   assert.ok(result.lp1>result.lp0+5)
   assert.ok(result.halo>result['no-halo']+1)
 }
}
assert.deepEqual(result.errors,[])
}finally{
 writeFileSync(process.argv.length>2?'docs/eau/auto-'+process.argv.slice(2).join('-')+'.json':'docs/eau/auto.json',JSON.stringify(result,null,2))
 await browser.close()
}
