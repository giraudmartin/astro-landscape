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
 const buf=await page.screenshot({path:'docs/eau/bay-'+key+'.png'})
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
for(const spot of process.argv.length>2?process.argv.slice(2):['stokksnes','vestrahorn','raz']){
 await page.goto('http://127.0.0.1:5180/?water=1&lab=1&spot='+spot+(spot==='stokksnes'?'&wet=90':''),{waitUntil:'domcontentloaded'})
 await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady()&&document.querySelector('#water-lab div')?.textContent.includes('Kio'),null,{timeout:100000})
 const panel=page.locator('#water-lab')
 result.sites[spot]=await panel.locator('div').first().textContent()
 console.log(spot,result.sites[spot])
 assert.ok(result.sites[spot].includes(spot==='raz'?'Détection Mer':'Détection Baie'))
 if(spot==='stokksnes') assert.equal(await panel.locator('input').nth(6).inputValue(),'90')
 await panel.evaluate(p=>p.style.visibility='hidden')
 async function change(type,wet,raw=false){
  await panel.evaluate((p,[t,w,r])=>{
   const inputs=p.querySelectorAll('input')
   inputs[0].value=0
   inputs[5].checked=r
   inputs[6].value=w
   p.querySelectorAll('select')[2].selectedIndex=t
   p.dispatchEvent(new Event('input',{bubbles:true}))
  },[type,wet,raw])
 }
 await change(0,0)
 await snap(spot)
 if(spot==='stokksnes'){
  await change(0,50)
  await snap('damp')
  await change(0,90)
  await snap('wet')
  assert.ok(Math.abs(result.wet-result.stokksnes)>2)
  await change(0,90,true)
  await snap('mask')
 }
 if(spot==='vestrahorn'){
  for(const [index,name] of [[3,'sea'],[1,'lake'],[4,'river'],[2,'inlet']]){
   await change(index,0)
   await snap(name)
  }
  assert.ok(Math.abs(result.sea-result.inlet)>2)
  await change(0,0)
  await panel.locator('input').first().evaluate(w=>{w.value=10;w.dispatchEvent(new Event('input',{bubbles:true}))})
  await snap('wind')
  await change(0,0)
  await panel.evaluate(p=>p.style.visibility='visible')
  await snap('panel')
 }
}
assert.deepEqual(result.errors,[])
}finally{
 writeFileSync('docs/eau/bay'+process.argv.slice(2).join('-')+'.json',JSON.stringify(result,null,2))
 await browser.close()
}
