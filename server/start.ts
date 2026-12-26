import {gunzipSync} from 'node:zlib'
import {createServer} from 'node:http'
import {fileURLToPath} from 'node:url'
import {readFile} from 'node:fs/promises'
import {scanHandler} from './scans.ts'
import {openScan,scanKey,scanParts} from '../src/sadr3d.ts'

const keyFile=process.env.SADR_KEY_FILE
if(!keyFile)throw Error('Missing SADR_KEY_FILE')
const root=fileURLToPath(new URL('../src/namib/',import.meta.url))
const raw=await readFile(keyFile)
const master=await scanKey(Uint8Array.from(raw).buffer)
raw.fill(0)
for(const id of ['namib01','namib02','namib03','namib04','namib05','namib06','rondane','ringstind','human']){
  const file=await readFile(new URL('../src/namib/'+id+'.sadr3d',import.meta.url))
  const mesh=await openScan(id,Uint8Array.from(file).buffer,master)
  if(id.startsWith('namib'))scanParts(mesh)
  else if(id==='human'){
    const manifest=JSON.parse(await readFile(new URL('../src/humans/poses.json',import.meta.url),'utf8'))
    if(mesh.byteLength!==manifest.levels.at(-1).positions.at(-1)[1])throw Error('Invalid pose package')
  }else{
    const glb=gunzipSync(new Uint8Array(mesh))
    if(glb.toString('ascii',0,4)!=='glTF'||glb.readUInt32LE(8)!==glb.length)throw Error('Invalid tent '+id)
    glb.fill(0)
  }
  new Uint8Array(mesh).fill(0)
}
console.log('Sadr3D: 9 packages verified')
if(!process.argv.includes('--check')){
  const handle=scanHandler({root,keyFile,origin:'https://sphere.sadr3d.com'})
  const server=createServer({requestTimeout:10000,headersTimeout:5000},handle)
  server.maxConnections=128
  server.listen(5198,'127.0.0.1')
}
