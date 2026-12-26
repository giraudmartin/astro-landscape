import {randomBytes,createCipheriv} from 'node:crypto'
import {existsSync} from 'node:fs'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {scanKey,openScan,scanParts} from '../src/sadr3d.ts'

const dir=join(homedir(),'Sadr3D-Private')
const path=join(dir,'Namib.sadrkey')
const out=new URL('../src/namib/',import.meta.url)
await mkdir(dir,{recursive:true,mode:0o700})
let raw
try{raw=await readFile(path)}catch(err){
  if(err.code!=='ENOENT')throw err
  // Do not silently rotate a lost key and overwrite existing encrypted scans.
  if(existsSync(new URL('namib06.sadr3d',out)))throw Error('Restore the original Namib.sadrkey first')
  raw=randomBytes(32)
  await writeFile(path,raw,{flag:'wx',mode:0o600})
}
const key=await scanKey(Uint8Array.from(raw).buffer)

function compile(b){
  assert.equal(b.toString('ascii',0,4),'glTF')
  const n=b.readUInt32LE(12)
  const j=JSON.parse(b.toString('utf8',20,20+n))
  assert.equal(j.meshes.length,1)
  assert.equal(j.meshes[0].primitives.length,1)
  assert.deepEqual(j.nodes,[{mesh:0,name:j.nodes[0].name}])
  const p=j.meshes[0].primitives[0],m=j.materials[p.material]
  function view(i){
    const v=j.bufferViews[i],start=28+n+(v.byteOffset??0)
    assert(!v.byteStride && !v.buffer && start+v.byteLength<=b.length)
    return b.subarray(start,start+v.byteLength)
  }
  function attribute(i,type,component){
    const a=j.accessors[i]
    assert(a.type===type && a.componentType===component && !a.byteOffset && !a.sparse)
    return view(a.bufferView)
  }
  function jpeg(texture){
    const img=j.images[j.textures[texture.index].source]
    assert.equal(img.mimeType,'image/jpeg')
    return view(img.bufferView)
  }
  const pos=attribute(p.attributes.POSITION,'VEC3',5126)
  const normal=attribute(p.attributes.NORMAL,'VEC3',5126)
  const uv=attribute(p.attributes.TEXCOORD_0,'VEC2',5126)
  const indices=attribute(p.indices,'SCALAR',5123)
  const color=jpeg(m.pbrMetallicRoughness.baseColorTexture),bump=jpeg(m.normalTexture)
  const header=Buffer.alloc(16)
  ;[pos.length/12,indices.length/2,color.length,bump.length].forEach((v,i)=>header.writeUInt32LE(v,4*i))
  return Buffer.concat([header,pos,normal,uv,indices,color,bump])
}

const outputs=[]
for(let i=1;i<=6;i++){
  const id='namib0'+i
  const mesh=compile(await readFile(join(dir,'Namib',id+'.glb')))
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',raw,iv)
  cipher.setAAD(Buffer.from('SADR3D01:'+id))
  const file=Buffer.concat([Buffer.from('SADR3D01'),iv,cipher.update(mesh),cipher.final(),cipher.getAuthTag()])
  const decoded=await openScan(id,Uint8Array.from(file).buffer,key)
  assert(mesh.equals(Buffer.from(decoded)))
  const parts=scanParts(decoded)
  console.log(id,parts.index.length/3,'triangles,',file.length,'bytes')
  outputs.push([new URL(id+'.sadr3d',out),file])
}
raw.fill(0)
for(const [target,bytes] of outputs)await writeFile(target,bytes)
