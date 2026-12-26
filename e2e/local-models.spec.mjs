import {test,expect,openPlanner} from './fixtures.mjs'
import {readFile} from 'node:fs/promises'
import {SphereGeometry} from 'three'
import {PNG} from 'pngjs'

// Exercise the full triangle and texture-side budgets without shipping a large fixture.
function largeModel(){
  const sphere=new SphereGeometry(1,500,251)
  const png=new PNG({width:4096,height:1024})
  png.data.fill(255)
  const buffers=[sphere.attributes.position,sphere.attributes.normal,sphere.attributes.uv,sphere.index].map(a=>Buffer.from(a.array.buffer))
  buffers.push(PNG.sync.write(png))
  let length=0
  const bufferViews=buffers.map(b=>{
    const byteOffset=length
    length+=b.length
    return {buffer:0,byteOffset,byteLength:b.length}
  })
  const info={
    asset:{version:'2.0'},buffers:[{byteLength:length}],bufferViews,
    images:[{bufferView:4,mimeType:'image/png'}],textures:[{source:0}],
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],
    accessors:[sphere.attributes.position,sphere.attributes.normal,sphere.attributes.uv,sphere.index].map((attr,i)=>({
      bufferView:i,count:attr.count,componentType:i===3?5125:5126,type:['VEC3','VEC3','VEC2','SCALAR'][i],
      ...(!i?{min:[-1,-1,-1],max:[1,1,1]}:{}),
    })),
    scenes:[{nodes:[0]}],nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2},indices:3,material:0}]}],
  }
  const json=JSON.stringify(info)
  const text=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
  const padded=Math.ceil(length/4)*4
  const header=Buffer.alloc(20)
  ;[0x46546c67,2,28+text.length+padded,text.length,0x4e4f534a].forEach((v,i)=>header.writeUInt32LE(v,4*i))
  const bin=Buffer.alloc(8)
  bin.writeUInt32LE(padded)
  bin.writeUInt32LE(0x004e4942,4)
  return Buffer.concat([header,text,bin,...buffers,Buffer.alloc(padded-length)])
}

test.use({trace:'off'})
test('prompt, import GLB local, réouverture, placement et suppression',async({page,isMobile,context},info)=>{
  test.setTimeout(150000)
  const shots='artifacts/foreground/'+info.project.name+'-'
  await context.grantPermissions(['clipboard-write','clipboard-read'])
  const enter=async()=>{
    await page.waitForFunction(()=>!!window.__astroQaApp)
    await page.evaluate(()=>window.__astroQaApp.enterImmersive({
      lat:45.921,lon:6.142,heightM:450,bearingDeg:180,pitchDeg:-14,
      date:'2026-07-14',localHour:13,flatTerrain:true,
    }))
    await page.waitForFunction(()=>window.__astroQaImmersive?.isTerrainReady())
  }
  const gallery=async()=>{
    await page.locator('.fg-toggle').click()
    if(isMobile)await page.locator('.fg-sheet.more').getByText('Objets 3D').click()
  }
  await openPlanner(page)
  await enter()
  await gallery()
  await page.locator('.fg-add').click()
  const dialog=page.locator('.fg-sheet.import')
  const file=dialog.locator('input[type=file]')
  await expect(file).toBeAttached()
  await dialog.screenshot({path:shots+'import.png'})
  await dialog.locator('summary').click()
  await dialog.getByLabel('Description').fill('Cabane en bois')
  await dialog.getByLabel('Dimensions réelles').fill('3 × 2 × 4 m')
  await dialog.getByText('Copier le prompt').click()
  await expect(dialog.getByRole('status')).toHaveText('Prompt copié')
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toContain('3 × 2 × 4 m')
  await dialog.locator('summary').click()
  await file.setInputFiles({name:'invalid.glb',mimeType:'model/gltf-binary',buffer:Buffer.from('bad')})
  await expect(dialog.getByRole('alert')).toBeVisible()
  await file.setInputFiles({name:'sphere.glb',mimeType:'model/gltf-binary',buffer:largeModel()})
  await expect(dialog.getByText(/Textures réduites/)).toBeVisible()
  await dialog.getByText('Autre fichier').click()
  const bytes=await readFile('prototypes/objets/models/banc.glb')
  await file.setInputFiles({name:'bench.glb',mimeType:'model/gltf-binary',buffer:bytes})
  await expect(dialog.locator('canvas')).toBeVisible()
  await dialog.getByLabel('Nom du modèle').fill('Banc personnel')
  await dialog.getByLabel('Hauteur réelle').fill('1.5')
  await dialog.screenshot({path:shots+'preview.png'})
  await dialog.getByText('Ajouter à mes objets').click()
  const saved=page.locator('.fg-mine [data-object]')
  await expect(saved).toContainText('Banc personnel')
  const id=await saved.getAttribute('data-object')
  await page.reload()
  await enter()
  await gallery()
  await expect(saved).toHaveAttribute('data-object',id)
  await page.locator('.fg-search input').fill('personnel')
  await expect(saved).toContainText('1,50 m')
  await saved.click()
  const {width,height}=page.viewportSize()
  await page.mouse.click(width*.46,height*.53)
  await expect(page.locator('.fg-sheet.editing')).toContainText('1.50')
  await page.locator('.fg-done').click()
  await page.screenshot({path:shots+'local-scene.png'})
  await gallery()
  await expect(page.locator('.fg-placed button')).toContainText('Banc personnel')
  const remove=page.locator('.fg-remove')
  const confirm=page.getByRole('dialog',{name:'Supprimer le modèle ?'})
  await remove.click()
  await expect(confirm).toContainText('Banc personnel')
  await expect(confirm.getByRole('button',{name:'Annuler'})).toBeFocused()
  await page.screenshot({path:shots+'confirm-local.png'})
  await page.keyboard.press('Escape')
  await expect(confirm).toBeHidden()
  await expect(saved).toBeVisible()
  await remove.click()
  await confirm.getByRole('button',{name:'Annuler'}).click()
  await expect(page.locator('.fg-placed button')).toHaveCount(1)
  await remove.click()
  await confirm.getByRole('button',{name:'Supprimer',exact:true}).click()
  await expect(saved).toHaveCount(0)
  await expect(page.locator('.fg-placed button')).toHaveCount(0)
})
