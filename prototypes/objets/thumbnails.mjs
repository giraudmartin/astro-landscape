import { chromium } from 'playwright'
import { mkdir, writeFile } from 'node:fs/promises'

const browser = await chromium.launch({channel:'msedge',args:['--enable-unsafe-swiftshader']})
try {
  const page = await browser.newPage()
  await page.goto(new URL('../../artifacts/objets/index.html',import.meta.url).href)
  await page.waitForSelector('#items img')
  const dir = new URL('./thumbs/',import.meta.url)
  await mkdir(dir,{recursive:true})
  const images = await page.locator('#items img').evaluateAll(nodes=>nodes.map(img=>{
    const canvas=document.createElement('canvas')
    canvas.width=canvas.height=160
    canvas.getContext('2d').drawImage(img,0,0,160,160)
    return [img.dataset.id,canvas.toDataURL('image/webp',.86).split(',')[1]]
  }))
  for(const [id,data] of images)await writeFile(new URL(id+'.webp',dir),Buffer.from(data,'base64'))
} finally { await browser.close() }
