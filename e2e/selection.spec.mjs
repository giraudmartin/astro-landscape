import {PNG} from 'pngjs'
import {test,expect,openPlanner} from './fixtures.mjs'

test.use({trace:'off'})
test('Le contour menthe suit uniquement l’exemplaire sélectionné',async({page,isMobile},info)=>{
  await openPlanner(page)
  await page.waitForFunction(()=>!!window.__astroQaApp)
  await page.evaluate(()=>window.__astroQaApp.enterImmersive({
    lat:45.921,lon:6.142,heightM:450,bearingDeg:180,pitchDeg:0,
    date:'2026-07-14',localHour:13,flatTerrain:true,
  }))
  await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
  const {width,height}=page.viewportSize()
  const gallery=async()=>{
    await page.locator('.fg-toggle').click()
    if(isMobile)await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
  }
  const done=page.locator('.fg-done')
  const canvas=page.locator('.immersive__canvas canvas').first()
  let peak=0
  const counts=async(label)=>{
    const image=await canvas.screenshot({path:'artifacts/namib/'+info.project.name+'-'+label+'.png'})
    const {data,width:w,height:h}=PNG.sync.read(image)
    const result=[0,0]
    peak=0
    // Sample the two tree silhouettes, excluding the mint controls and overlapping twigs.
    for(let y=Math.floor(h*.43);y<h*.65;y++)for(let x=Math.floor(w*.14);x<w*.76;x++){
      if(x>w*.36&&x<w*.54)continue
      const i=(y*w+x)*4
      if(x<w*.36)peak=Math.max(peak,data[i+1]-data[i])
      if(data[i+1]-data[i]>24&&data[i+1]-data[i+2]>10)result[x<w*.45?0:1]++
    }
    return result
  }
  for(const x of [.25,.65]){
    await gallery()
    await page.locator('[data-object=namib06]').click()
    if(isMobile)await page.touchscreen.tap(width*x,height*.65)
    else await page.mouse.click(width*x,height*.65)
    await expect(page.locator('.fg-sheet.editing')).toContainText('5.14')
    await page.locator('.fg-sheet input').nth(1).fill('45')
    await done.click()
  }
  const base=await counts('neutral')
  for(const i of [0,1]){
    await gallery()
    await page.locator('.fg-placed button').nth(i).click()
    await expect.poll(async()=>{
      const values=await counts('selected-'+i)
      return values[i]-base[i]>100&&values[1-i]-base[1-i]<30
    }).toBe(true)
    if(i===0){
      const initial=peak
      await expect.poll(async()=>{
        await counts('pulse')
        return Math.abs(initial-peak)
      }).toBeGreaterThan(15)
    }
    await done.click()
  }
  await expect.poll(async()=> (await counts('cleared')).every((n,i)=>n-base[i]<30)).toBe(true)
  if(!isMobile){
    const placed=page.locator('.fg-placed button')
    await page.mouse.click(width*.25,height*.62)
    await expect(done).toBeVisible()
    await page.keyboard.press('d')
    await expect(page.locator('.fg-sheet.placing')).toBeVisible()
    await page.keyboard.press('Delete')
    await page.keyboard.press('Escape')
    await gallery()
    await expect(placed).toHaveCount(2)
    await placed.first().click()
    await page.keyboard.press('d')
    await page.mouse.click(width*.45,height*.65)
    await expect(page.locator('.fg-sheet input').nth(1)).toHaveValue('45')
    await page.keyboard.press('Enter')
    await expect(done).toBeHidden()
    await gallery()
    await expect(placed).toHaveCount(3)
    await placed.last().click()
    await page.locator('.fg-sheet input').first().focus()
    await page.keyboard.press('Delete')
    await expect(done).toBeHidden()
    await gallery()
    const search=page.getByRole('searchbox').and(page.locator('.fg-search input'))
    await search.fill('d')
    await search.press('Home')
    await search.press('Delete')
    await expect(search).toHaveValue('')
    await expect(placed).toHaveCount(2)
  }
})
