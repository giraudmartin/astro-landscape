import {chromium} from 'playwright'
import {VectorTile} from '@mapbox/vector-tile'
import {PbfReader} from 'pbf'
import {writeFileSync} from 'node:fs'
const sites = [
 ['Annecy',45.893,6.158],['Léman',46.45,6.59],['Lac Blanc',45.981,6.889],
 ['Mont-Saint-Michel',48.639,-1.518],['Pointe du Raz',48.04,-4.744],
 ['Geiranger',62.107,7.185],['Loire',47.388,0.685],
 ['Étang des Ibis',48.8902,2.117],['Sahara',26.729,5.315],['Serre-Ponçon',44.51,6.35]]
const browser=await chromium.launch({channel:'chromium'})
try{
const page=await browser.newPage()
const results=[]
for(const [name,lat,lon] of sites){
 const x=Math.floor((180+lon)/360*16384),y=Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*8192)
 const path='14/'+x+'/'+y
 const t=performance.now()
 const osm=await fetch('https://tiles.versatiles.org/tiles/osm/'+path)
 if(!osm.ok) throw Error(String(osm.status))
 const bytes=await osm.arrayBuffer()
 const layers=new VectorTile(new PbfReader(new Uint8Array(bytes))).layers
 const shapes=Object.entries(layers).filter(([k])=>k==="ocean"||k==="water_polygons").flatMap(([k,layer])=>
 Array.from({length:layer?.length??0},(_,i)=>{
 const f=layer.feature(i)
 return {kind:k==="ocean"?k:f.properties.kind,rings:f.loadGeometry().map(r=>r.map(p=>[p.x*512/f.extent,p.y*512/f.extent]))}
 }))
 const ms=Math.round(performance.now()-t)
 const dem=await fetch('https://tiles.mapterhorn.com/'+path+'.webp')
 const stats=await page.evaluate(async({shapes,b64})=>{
 const ctx=document.createElement('canvas')
 ctx.width=ctx.height=512
 const c=ctx.getContext('2d',{willReadFrequently:true})
 for(const {rings} of shapes){
 c.beginPath()
 for(const ring of rings){ring.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath()}
 c.fill('evenodd')
 }
 const a=c.getImageData(0,0,512,512).data
 if(!b64)return {pixels:a.filter((v,i)=>i%4===3&&v>127).length}
 const img=await createImageBitmap(await(await fetch('data:image/webp;base64,'+b64)).blob())
 c.drawImage(img,0,0,512,512)
 const d=c.getImageData(0,0,512,512).data
 const inner=[],edge=[]
 for(let i=0;i<512*512;i++)if(a[i*4+3]>127){
 const h=d[i*4]*256+d[i*4+1]+d[i*4+2]/256-32768
 if(i%512<3||i%512>508||i<1536||i>=509*512)continue
 ;([3,-3,1536,-1536].every(j=>a[(i+j)*4+3]>127)?inner:edge).push(h)
 }
 function summary(arr){arr.sort((a,b)=>a-b);return [arr.length,...[.05,.5,.95].map(q=>arr[Math.floor(arr.length*q)])]}
 return {inner:summary(inner),edge:summary(edge)}
 },{shapes,b64:dem.ok?Buffer.from(await dem.arrayBuffer()).toString('base64'):null})
 const row={name,lat,lon,path,bytes:bytes.byteLength,ms,kinds:[...new Set(shapes.map(s=>s.kind))],dem:dem.status,...stats}
 results.push(row);console.log(row);writeFileSync('docs/eau/sites.json',JSON.stringify(results,null,2))
}
}finally{await browser.close()}
