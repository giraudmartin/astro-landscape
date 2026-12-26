import {describe,it,expect} from 'vitest'
import {readFileSync,existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {scanKey,openScan} from '../sadr3d'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {humanPoses,normalizeForeground,placement} from '../foreground'
import {Matrix4,Mesh,Vector3} from 'three'
import {alignLeg,jointDrop} from '../humans/photoKit'
import {levels,poses,sockets} from '../humans/poses.json'

describe('human foreground',()=>{
  const base=placement('human',{lat:45,lon:6})
  it('round-trips all poses and normalizes corrupted or foreign controls',()=>{
    for(const pose of humanPoses){
      const human={pose,color:'#7ab12c',lamp:'red',tilt:55,beam:41,anchor:'seat'}
      const tuned={...base,scale:1.9/1.75,human,power:130}
      expect(normalizeForeground(JSON.parse(JSON.stringify([tuned])))).toEqual([tuned])
    }
    const invalid={pose:'unknown',lamp:'blue',color:'red',tilt:710,beam:-10}
    expect(normalizeForeground([{...base,human:invalid}])[0].human).toEqual({...base.human,tilt:60,beam:5})
    expect(normalizeForeground([{...base,model:'banc'}])[0].human).toBeUndefined()
  })
  it.each(['photographer','adjusting'] as const)('grounds all three legs for %s on a slope',pose=>{
    const frame=sockets[pose]
    const center=new Vector3().fromArray(frame.camera,12)
    const slope=(x:number,z:number)=>.13*x-.22*z
    const feet=[]
    for(let i=0;i<3;i++){
      const leg=new Mesh()
      alignLeg(leg,center,i,slope)
      leg.updateMatrix()
      const foot=new Vector3(0,1,0).applyMatrix4(leg.matrix)
      expect(foot.y).toBeCloseTo(slope(foot.x,foot.z),6)
      expect(leg.position.y).toBeCloseTo(center.y-jointDrop,6)
      feet.push(foot)
    }
    expect(feet[0].distanceTo(feet[1])).toBeGreaterThan(.5)
    expect(new Vector3().fromArray(frame.handRight,12).distanceTo(center)).toBeLessThan(.15)
    if(pose==='adjusting'){
      const knob=center.clone().add(new Vector3(.046,-.131,0))
      expect(new Vector3().fromArray(frame.handLeft,12).distanceTo(knob)).toBeLessThan(.1)
    }
  })
  const keyPath=join(homedir(),'Sadr3D-Private/Namib.sadrkey')
  it.skipIf(!existsSync(keyPath))('decodes all shared index buffers and keeps feet grounded and stature constant',async()=>{
    await MeshoptDecoder.ready
    const key=await scanKey(Uint8Array.from(readFileSync(keyPath)).buffer)
    const file=Uint8Array.from(readFileSync('src/namib/human.sadr3d'))
    const bytes=new Uint8Array(await openScan('human',file.buffer,key))
    expect(bytes.length).toBeLessThan(1_000_000)
    expect(poses).toEqual(humanPoses)
    for(const level of levels){
      const indices=new Uint16Array(level.indices)
      MeshoptDecoder.decodeIndexBuffer(new Uint8Array(indices.buffer),indices.length,2,bytes.subarray(...level.index))
      expect(indices.every(i=>i<level.count)).toBe(true)
      for(const [i,pose] of humanPoses.entries()){
        const packed=new Int16Array(level.count*4)
        MeshoptDecoder.decodeVertexBuffer(new Uint8Array(packed.buffer),level.count,8,bytes.subarray(...level.positions[i]))
        // Compare the actual packed skull to four points beneath the headband.
        // A preview-only yaw leaking into the mesh leaves the socket behind.
        if(level===levels[0]){
          const frame=new Matrix4().fromArray(sockets[pose].head)
          const vertex=new Vector3()
          for(const [x,z] of [[.082,0],[-.082,0],[0,.106],[0,-.106]]){
            const reference=new Vector3(x,.044,z).applyMatrix4(frame)
            let nearest=Infinity
            for(let k=0;k<packed.length;k+=4){
              vertex.fromArray(packed,k).multiplyScalar(.0001)
              nearest=Math.min(nearest,reference.distanceToSquared(vertex))
            }
            expect(Math.sqrt(nearest),pose+' headband').toBeLessThan(.016)
          }
        }
        const heights=packed.filter((_,k)=>k%4===1)
        expect(Math.abs(Math.min(...heights))).toBeLessThan(100)
        expect(Math.abs(Math.max(...heights)/10000-sockets[pose].size[1])).toBeLessThan(.02)
      }
    }
    expect(sockets.standing.size[1]).toBe(1.75)
    expect(sockets.victory.size[1]).toBeGreaterThan(1.75)
    expect(sockets.sitting.size[1]).toBeLessThan(1.75)
  })
})
