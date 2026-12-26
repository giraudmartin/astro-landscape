import { PNG } from 'pngjs'
import { test, expect, openPlanner } from './fixtures.mjs'

test.use({trace:'off'})
for(const flat of [true,false])test("diffusion de la lumière du bivouac de nuit"+(flat?' sur fond noir':' sur relief'),async({page,isMobile})=>{
  await openPlanner(page)
  await page.waitForFunction(()=>!!window.__astroQaApp)
  await page.evaluate(flatTerrain=>window.__astroQaApp.enterImmersive({
    lat:45.921,lon:6.142,heightM:450,bearingDeg:180,pitchDeg:-14,
    date:'2026-07-14',localHour:1,flatTerrain,
  }),flat)
  await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
  const gallery=async()=>{
    await page.locator('.fg-toggle').click()
    if(isMobile)await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
  }
  await gallery()
  const model=isMobile?'ringstind':'bivouac'
  await page.locator('[data-object='+model+']').click()
  const {width,height}=page.viewportSize()
  await page.mouse.click(width*.46,height*.53)
  const editor=page.locator('.fg-sheet.editing')
  await expect(editor).toContainText('X Y Z')
  await editor.locator('input[max="180"]').fill('-150')
  const capture=async (name,mode)=>{
    await editor.getByRole('button',{name:mode,exact:true}).click()
    await editor.locator('.fg-done').click()
    await expect(editor).toBeHidden()
    const canvas=page.locator('.immersive__canvas canvas')
    return PNG.sync.read(await canvas.screenshot({path:'artifacts/foreground/'+model+(flat?'-':'-terrain-')+name+'.png'})).data
  }
  const on=await capture('on','Allumé')
  await gallery()
  await page.locator('.fg-placed button').click()
  const off=await capture('off','Éteint')
  let warm=0,clipped=0
  for(let i=0;i<on.length;i+=4){
    if(on[i]<=off[i]+30||on[i]<=on[i+2]+20)continue
    warm++
    if(on[i]>=254)clipped++
  }
  expect(clipped).toBeLessThan(warm*.01)
  expect(warm).toBeGreaterThan(width*height*.005)
})
