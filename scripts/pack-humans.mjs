// Run after prepare-human.py. One shared index stream per LOD, eight sets of bind-space
// positions quantized to 0.1 mm. No skeleton evaluation on the render thread.
import {createCipheriv,randomBytes} from 'node:crypto'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {MeshoptEncoder as encoder,MeshoptSimplifier as simplify} from 'meshoptimizer'
import {PNG} from 'pngjs'
import {cameraGeometry,legGeometry,alignLeg} from '../src/humans/photoKit.ts'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {BufferGeometry,BufferAttribute,Vector3,Mesh} from 'three'
await Promise.all([encoder.ready,simplify.ready])
const dest='src/humans'
mkdirSync(dest,{recursive:true})
const raw=name=>readFileSync('artifacts/human/'+name)
const indices=new Uint32Array(raw('indices.bin').buffer)
const poses=['standing','stargazing','victory','pointing','sitting','summit','photographer','adjusting']
const frames=poses.map(name=>new Float32Array(raw(name+'.bin').buffer))
const sockets={},levels=[],chunks=[]
let length=0
function append(bytes){
  const offset=length
  length+=bytes.length
  chunks.push(bytes)
  return [offset,length]
}
for(const [i,name] of poses.entries()){
  sockets[name]=JSON.parse(raw(name+'.json'))
  const g=new BufferGeometry()
  // thumbnail() rotates its input. Keep the packed vertices in socket space.
  g.setAttribute('position',new BufferAttribute(frames[i].slice(),3))
  g.setIndex(new BufferAttribute(indices,1))
  g.computeVertexNormals()
  let preview=g
  if(sockets[name].camera){
    const center=new Vector3().fromArray(sockets[name].camera,12)
    const camera=cameraGeometry().translate(...center.toArray())
    const legs=[0,1,2].map(j=>{
      const leg=new Mesh(legGeometry())
      alignLeg(leg,center,j,()=>0)
      leg.updateMatrix()
      return leg.geometry.applyMatrix4(leg.matrix)
    })
    for(const part of [camera,...legs])part.deleteAttribute('color')
    preview=mergeGeometries([g,camera,...legs])
  }
  preview.computeBoundingBox()
  sockets[name].size=preview.boundingBox.getSize(new Vector3()).toArray().map(n=>+n.toFixed(4))
  thumbnail(preview,name,[15,65,10,57,65,5,81,-80][i])
}
for(const budget of [40800,12000,3000,960]){
  const [idx]=simplify.simplify(indices,frames[0],3,budget*3,.1)
  const [map,count]=encoder.reorderMesh(idx,true,false)
  const index=append(encoder.encodeIndexBuffer(new Uint8Array(idx.buffer,idx.byteOffset,idx.byteLength),idx.length,4))
  const positions=frames.map(frame=>{
    const stream=new Int16Array(count*4)
    for(let i=0;i<map.length;i++)if(map[i]<count)
      for(let k=0;k<3;k++)stream[4*map[i]+k]=Math.round(frame[3*i+k]*10000)
    return append(encoder.encodeVertexBufferLevel(new Uint8Array(stream.buffer),count,8,2,0))
  })
  levels.push({count,indices:idx.length,index,positions})
  console.log(count,idx.length/3,length)
}
const rawKey=readFileSync(join(homedir(),'Sadr3D-Private/Namib.sadrkey'))
try{
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',rawKey,iv)
  cipher.setAAD(Buffer.from('SADR3D01:human'))
  const packet=Buffer.concat([Buffer.from('SADR3D01'),iv,cipher.update(Buffer.concat(chunks)),cipher.final(),cipher.getAuthTag()])
  writeFileSync('src/namib/human.sadr3d',packet)
}finally{rawKey.fill(0)}
writeFileSync(dest+'/poses.json',JSON.stringify({poses,sockets,levels})+'\n')

// Orthographic preview with interpolated normals and a depth buffer.
function thumbnail(g,name,angle){
  const indices=g.index.array
  const n=384,img=new PNG({width:n,height:n}),depth=new Float32Array(n*n).fill(-Infinity)
  g.rotateY(angle*Math.PI/180)
  g.computeBoundingBox()
  const origin=g.boundingBox.getCenter(new Vector3())
  const scale=n*.93/g.boundingBox.getSize(new Vector3()).y
  const p=Array.from({length:g.attributes.position.count},(_,i)=>{
    const v=new Vector3().fromBufferAttribute(g.attributes.position,i).sub(origin).multiplyScalar(scale)
    const normal=new Vector3().fromBufferAttribute(g.attributes.normal,i)
    return {x:n/2+v.x,y:n/2-v.y,z:v.z,l:Math.min(255,132+100*normal.dot(new Vector3(-.5,.65,.6))+55*(1-Math.abs(normal.z)))}
  })
  for(let i=0;i<indices.length;i+=3){
    const a=p[indices[i]],b=p[indices[i+1]],c=p[indices[i+2]]
    const d=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y)
    if(d>=0)continue
    for(let y=Math.ceil(Math.min(a.y,b.y,c.y));y<=Math.max(a.y,b.y,c.y);y++)
      for(let x=Math.ceil(Math.min(a.x,b.x,c.x));x<=Math.max(a.x,b.x,c.x);x++){
        const u=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/d
        const v=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/d,w=1-u-v
        const j=y*n+x,z=u*a.z+v*b.z+w*c.z
        if(Math.min(u,v,w)<0||depth[j]>=z)continue
        depth[j]=z
        img.data.fill(u*a.l+v*b.l+w*c.l,j*4,j*4+3)
        img.data[j*4+3]=255
      }
  }
  writeFileSync('artifacts/human/'+name+'.png',PNG.sync.write(img))
  const small=new PNG({width:n/3,height:n/3})
  for(let i=0;i<small.data.length;i+=4){
    let sum=0,count=0
    for(let j=0;j<9;j++){
      const offset=4*((Math.floor(i/4/small.width)*3+Math.floor(j/3))*n+i/4%small.width*3+j%3)
      if(img.data[offset+3]){sum+=img.data[offset];count++}
    }
    small.data.fill(sum/count,i,i+3)
    small.data[i+3]=count*255/9
  }
  writeFileSync(dest+'/'+name+'.png',PNG.sync.write(small))
}
