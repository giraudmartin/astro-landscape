import * as T from 'three'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {attachStelProjector} from '../stelProjector'
import type {Human} from '../foreground'
import {levels,poses,sockets} from './poses.json'
import {alignLeg,cameraGeometry,legGeometry} from './photoKit'
import {fetchScan} from '../scanSession'

export async function loadHumans(){
  const [packet]=await Promise.all([fetchScan('human'),MeshoptDecoder.ready])
  if(!packet||packet.byteLength!==levels.at(-1)!.positions.at(-1)![1])throw Error('Human geometry unavailable')
  const bytes=new Uint8Array(packet)
  const cache=new Map<string,T.BufferGeometry>()
  function geometry(pose:Human['pose'],lod:number){
    const key=pose+lod
    const existing=cache.get(key)
    if(existing)return existing
    const level=levels[lod]
    const positions=new Float32Array(3*level.count)
    const packed=new Int16Array(4*level.count)
    const indices=new Uint16Array(level.indices)
    const [start,end]=level.positions[poses.indexOf(pose)]
    MeshoptDecoder.decodeVertexBuffer(new Uint8Array(packed.buffer),level.count,8,bytes.subarray(start,end))
    MeshoptDecoder.decodeIndexBuffer(new Uint8Array(indices.buffer),indices.length,2,bytes.subarray(level.index[0],level.index[1]))
    for(let i=0;i<level.count;i++)for(let k=0;k<3;k++)positions[i*3+k]=packed[i*4+k]/10000
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.BufferAttribute(positions,3))
    g.setIndex(new T.BufferAttribute(indices,1))
    g.computeVertexNormals()
    cache.set(key,g)
    return g
  }
  const band=new T.CylinderGeometry(.082,.085,.023,40,1,true).scale(1,1,1.31)
  const housing=new T.SphereGeometry(1,16,10).scale(.041,.025,.023)
  const lens=new T.SphereGeometry(1,16,10).scale(.018,.014,.008)
  const casing=new T.MeshStandardMaterial({color:0x252731,roughness:.89})
  const cameraBody=cameraGeometry(),tube=legGeometry()
  const equipment=new T.MeshStandardMaterial({vertexColors:true,roughness:.7,side:T.DoubleSide})
  attachStelProjector(equipment,{terrainSafe:true})
  attachStelProjector(casing,{terrainSafe:true})
  function create(root:T.Group,h:Human){
    const skin=new T.MeshStandardMaterial({roughness:.94})
    const glass=new T.MeshBasicMaterial()
    const body=new T.Mesh(geometry(h.pose,2),skin)
    const head=new T.Group(),pivot=new T.Group()
    const strap=new T.Mesh(band,casing),lamp=new T.Mesh(housing,casing),bulb=new T.Mesh(lens,glass)
    const camera=new T.Mesh(cameraBody,equipment)
    const legs=Array.from({length:3},()=>new T.Mesh(tube,equipment))
    root.add(body,head,camera,...legs)
    head.add(strap,pivot)
    strap.position.y=.044
    pivot.position.set(0,.044,.116)
    pivot.add(lamp,bulb)
    bulb.position.z=.023
    for(const mat of [skin,glass])attachStelProjector(mat,{terrainSafe:true})
    // Hidden meshes are also excluded from ray picking and the depth proxies.
    for(const m of [strap,lamp,bulb,camera,...legs]){
      m.raycast=function(ray,hits){if(this.visible)T.Mesh.prototype.raycast.call(this,ray,hits)}
    }
    let previous:Human|undefined,lod=2
    function update(settings:Human,pixels:number,power:number,ground:(east:number,north:number)=>number){

      const cuts=[300,80,15]
      while(lod>0&&pixels>cuts[lod-1]*1.08)lod--
      while(lod<3&&pixels<cuts[lod]*.92)lod++
      const next=geometry(settings.pose,lod)
      const changed=body.geometry!==next
      body.geometry=next
      if(previous!==settings){
        skin.color.set(settings.color)
        new T.Matrix4().fromArray(sockets[settings.pose].head).decompose(head.position,head.quaternion,head.scale)
        pivot.rotation.x=-settings.tilt*T.MathUtils.DEG2RAD
        strap.visible=lamp.visible=bulb.visible=settings.lamp!=='off'
        const frame=sockets[settings.pose]
        camera.visible='camera' in frame
        for(const leg of legs)leg.visible=camera.visible
        if('camera' in frame)camera.position.fromArray(frame.camera,12)
        previous=settings
      }
      if(camera.visible){
        // Sample the DEM at each foot in the same east/north frame as the person.
        // Preserve the user's vertical offset for the entire assembly.
        const s=root.scale.x,cos=Math.cos(root.rotation.y),sin=Math.sin(root.rotation.y)
        const base=ground(root.position.x,-root.position.z)
        const heightAt=(x:number,z:number)=>{
          const y=ground(root.position.x+s*(cos*x+sin*z),-root.position.z+s*(sin*x-cos*z))
          return Number.isFinite(y)?Math.min(camera.position.y*.7,(y-base)/s):0
        }
        legs.forEach((leg,i)=>alignLeg(leg,camera.position,i,heightAt))
      }
      glass.color.set(settings.lamp==='red'?0xff2411:0xfff3dc).multiplyScalar(power*4)
      if(settings.pose==='sitting'&&settings.anchor==='seat')root.position.y-=root.scale.y*sockets.sitting.seat
      return changed
    }
    return {update,bulb,dispose(){skin.dispose();glass.dispose()}}
  }
  return {create,dispose(){
    bytes.fill(0)
    cache.forEach(g=>g.dispose())
    for(const g of [band,housing,lens,casing,cameraBody,tube,equipment])g.dispose()
  }}
}
export type HumanAssets=Awaited<ReturnType<typeof loadHumans>>
export type Person=ReturnType<HumanAssets['create']>
