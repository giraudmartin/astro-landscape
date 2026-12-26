import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries,mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'

// Local origin at the lens mount, optical axis +Z. One shared draw per assembly.
function assembly(){
  const parts:T.BufferGeometry[]=[]
  function part(g:T.BufferGeometry,color:number){
    g.deleteAttribute('uv')
    const geometry=g.index?g:mergeVertices(g)
    const rgb=new T.Color(color)
    const colors=new Float32Array(geometry.attributes.position.count*3)
    for(let i=0;i<colors.length;i+=3)rgb.toArray(colors,i)
    geometry.setAttribute('color',new T.BufferAttribute(colors,3))
    parts.push(geometry)
  }
  return {part,finish:()=>mergeGeometries(parts)}
}
const rubber=0x20242a,carbon=0x373d46,alloy=0x626871,glass=0x25445c
export const jointDrop=.185
export function cameraGeometry(){
  const {part,finish}=assembly()
  const box=(w:number,h:number,d:number,x:number,y:number,z:number,c=carbon)=>
    part(new RoundedBoxGeometry(w,h,d,1,.007).translate(x,y,z),c)
  const ring=(r:number,h:number,z:number,c:number)=>
    part(new T.CylinderGeometry(r,r,h,24).rotateX(Math.PI/2).translate(0,0,z),c)
  box(.151,.098,.061,-.012,0,-.021)
  box(.043,.107,.079,-.069,-.004,-.013,rubber)
  box(.059,.027,.063,0,.056,-.03)
  box(.039,.024,.016,0,.055,-.065,rubber)
  box(.088,.063,.008,.009,-.007,-.055,glass)
  for(const x of [-.059,.047])part(new T.CylinderGeometry(.015,.015,.013,16).translate(x,.053,-.02),alloy)
  ring(.044,.014,.014,alloy)
  ring(.046,.117,.078,carbon)
  ring(.048,.042,.063,rubber)
  ring(.049,.024,.119,rubber)
  ring(.05,.004,.136,0x985032)
  part(new T.CylinderGeometry(.057,.049,.043,24,1,true).rotateX(Math.PI/2).translate(0,0,.159),rubber)
  ring(.045,.004,.141,glass)
  box(.085,.012,.052,0,-.055,-.012,alloy)
  part(new T.SphereGeometry(.027,16,10).translate(0,-.083,0),alloy)
  part(new T.CylinderGeometry(.033,.035,.058,20).translate(0,-.121,0),carbon)
  part(new T.CylinderGeometry(.017,.017,.041,12).rotateZ(Math.PI/2).translate(.046,-.131,0),rubber)
  part(new T.CylinderGeometry(.046,.052,.04,12).translate(0,-.168,0),carbon)
  return finish()
}

// Unit length along +Y. Extend each tube independently down to its footing.
export function legGeometry(){
  const {part,finish}=assembly()
  for(let i=0;i<3;i++){
    const r=.014-i*.002
    part(new T.CylinderGeometry(r,r,1/3,10).translate(0,(i+.5)/3,0),carbon)
    if(i<2)part(new T.CylinderGeometry(r+.002,r+.002,.034,12).translate(0,(i+1)/3,0),rubber)
  }
  part(new T.CylinderGeometry(.014,.012,.026,10).translate(0,.987,0),rubber)
  return finish()
}

const up=new T.Vector3(0,1,0)
export function alignLeg(leg:T.Mesh,center:T.Vector3,i:number,heightAt:(x:number,z:number)=>number){
  const angle=i*Math.PI*2/3+.46
  const dx=Math.sin(angle),dz=Math.cos(angle)
  leg.position.set(center.x+.031*dx,center.y-jointDrop,center.z+.031*dz)
  const radius=leg.position.y*.355
  const x=center.x+radius*dx,z=center.z+radius*dz
  const direction=new T.Vector3(x,heightAt(x,z),z).sub(leg.position)
  leg.scale.y=direction.length()
  leg.quaternion.setFromUnitVectors(up,direction.normalize())
}
