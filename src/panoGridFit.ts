import { cameraBasis, dot, scaleAdd, type Vec3 } from './panoOptics'
import { rowOffset, type GridType } from './panoRows'
import { classicRows, gridForRectangle, maxPanoramaCountForCoverage, panoramaRowStepDeg, panoramaStepDeg, panoramaTopRowPitch } from './panorama'
import { rad, skyAt } from './panoProjection'
import { screenTarget, type ScreenBox } from './panoScreenFrame'
import { perspectiveFovDeg } from './stelProjector'
import { wrapAz } from './panoComposition'

type Grid = {yaw:number; pitch:number; columns:number; rows:number}
type Plane = {x:number; y:number; z:number}

// Inverse stereo directions are proportional to (u,v,1-(u²+v²)/4).
// Each sensor edge is a half-space, so its minimum over a rectangle
// separates into two quadratics. Include interior minima, not just corners.
function minimum(a:number,b:number,lo:number,hi:number){
  const x=b>0 ? Math.max(lo,Math.min(hi,-a/(2*b))) : a+b*(lo+hi)>0 ? lo : hi
  return x*(a+b*x)
}

function covers(tiles:Plane[][],left:number,right:number,bottom:number,top:number,depth=0):boolean {
  const x=(left+right)/2,y=(bottom+top)/2
  let centerCovered=false
  for(const tile of tiles){
    let inside=true
    for(const p of tile){
      if(p.x*x+p.y*y+p.z*(1-(x*x+y*y)/4)<-1e-10){inside=false;break}
    }
    if(!inside)continue
    centerCovered=true
    if(tile.every(p=>p.z+minimum(p.x,-p.z/4,left,right)+minimum(p.y,-p.z/4,bottom,top)>=-1e-10))return true
  }
  // Shared coverage: subdivide only cells straddling a sensor boundary.
  // Never accept a cell that could not be certified.
  if(!centerCovered||depth>=14||tiles.length===1)return false
  return right-left>top-bottom
    ? covers(tiles,left,x,bottom,top,depth+1)&&covers(tiles,x,right,bottom,top,depth+1)
    : covers(tiles,left,right,bottom,y,depth+1)&&covers(tiles,left,right,y,top,depth+1)
}

export function fitScreenGrid(box:ScreenBox,width:number,height:number,yaw:number,pitch:number,fov:number,
  hFov:number,vFov:number,overlap:number,gridType?:GridType){
  const scale=2*Math.tan(perspectiveFovDeg(fov)*rad/2)/height
  const view={projection:'stereographic' as const,centerAzDeg:yaw,centerTan:pitch*rad,pxPerDeg:rad/scale,originShift:0}
  const camera=cameraBasis(yaw,pitch)
  const eye=(p:Vec3)=>({x:dot(p,camera.right),y:dot(p,camera.up),z:dot(p,camera.forward)})
  const center=skyAt(view,width,height,(box.left+box.right)/2,(box.top+box.bottom)/2)
  const aim={yaw:wrapAz(center.az),pitch:center.alt}
  const th=Math.tan(hFov*rad/2),tv=Math.tan(vFov*rad/2)
  const dx=panoramaStepDeg(hFov,overlap)
  function fits(grid:Grid){
    const dy=panoramaRowStepDeg(vFov,overlap,grid.rows)
    const top=panoramaTopRowPitch(grid.pitch,grid.rows,dy)
    const sizes=classicRows({...grid,overlapPercent:overlap,gridType},hFov,vFov,grid.pitch)
    const tiles:Plane[][]=[]
    for(let i=0;i<grid.rows;i++)for(let j=0;j<grid.columns;j++){
      const size=sizes?.[i]??grid.columns
      if(j>=size)break
      const {forward,right,up}=cameraBasis(grid.yaw+rowOffset(j,size,grid.columns,dx),top-i*dy)
      tiles.push([eye(scaleAdd(forward,th,right,1)),eye(scaleAdd(forward,th,right,-1)),
        eye(scaleAdd(forward,tv,up,1)),eye(scaleAdd(forward,tv,up,-1))])
    }
    return covers(tiles,(box.left-width/2)*scale,(box.right-width/2)*scale,
      (height/2-box.bottom)*scale,(height/2-box.top)*scale)
  }
  const single={...aim,columns:1,rows:1}
  if(fits(single))return {...single,verified:true}

  const target=screenTarget(box,width,height,yaw,pitch,fov)
  const angular={yaw:target.yaw,pitch:(target.high+target.low)/2}
  const nominal=gridForRectangle(target.span,target.high-target.low,hFov,vFov,overlap)
  const fallback={...angular,...nominal}
  const maxCols=maxPanoramaCountForCoverage(hFov,overlap)
  const maxRows=maxPanoramaCountForCoverage(vFov,overlap,180)
  // Limit interactive work on telephoto grids. Check smaller regular grids
  // first, then a few larger ones to compensate for curved sensor edges.
  const limit=Math.min(96,(nominal.columns+2)*(nominal.rows+2))
  const candidates:Pick<Grid,'columns'|'rows'>[]=[]
  for(let rows=1;rows<=Math.min(maxRows,limit);rows++){
    for(let columns=1;columns<=maxCols&&columns*rows<=limit;columns++)candidates.push({columns,rows})
  }
  candidates.sort((a,b)=>a.columns*a.rows-b.columns*b.rows)
  for(const size of candidates){
    for(const axis of [aim,angular]){
      const grid={...size,...axis}
      if(fits(grid))return {...grid,verified:true}
    }
  }
  return {...fallback,verified:false}
}
