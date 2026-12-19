import { sensorOverlap } from './panoOptics'

export const gridTypes = ['regular','adaptive','optimized'] as const
export type GridType = typeof gridTypes[number]
const rad = Math.PI / 180

export function rowOffset(col:number, size:number, columns:number, dx:number) {
  return size <= 1 ? 0 : (col/(size-1)-0.5)*(columns-1)*dx
}

// Match neighbours in both directions, including columns between
// the centres of two more widely spaced shots in the previous row.
export function adjacentRange(col:number,current:number,next:number){
  const ratio=(next-1)/Math.max(1,current-1)
  const first=Math.min(Math.floor(col*ratio),Math.ceil((col-.5)*ratio))
  const last=Math.max(Math.ceil(col*ratio),Math.floor((col+.5)*ratio))
  return [Math.max(0,first),Math.min(next-1,last)] as const
}

type Geometry = {
  columns:number; rows:number; h:number; v:number; top:number; dx:number; dy:number
}

// Preserve the two outside aims. Every intermediate aim is a pure azimuth
// change at the row's elevation. No extra rotation around the optical axis.
export function rowSizes(type:GridType|undefined, g:Geometry, overlap:number, low=-90, high=90) {
  const {columns,rows,h,v,top,dx,dy}=g
  if (!type || type==='regular' || columns<3 || columns*rows>10000) return
  const th=Math.tan(h*rad/2), tv=Math.tan(v*rad/2)
  const span=(columns-1)*dx
  const result=Array.from({length:rows},(_,r)=>{
    const pitch=top-r*dy
    const p=pitch*rad
    const sin=Math.sin(p), cos=Math.cos(p)
    // Keep the band up to the neighbouring row midpoints. At the outer
    // edges use the requested latitude, or the common usable edge of a
    // regular row (its scalloped outline varies with azimuth).
    const edge=(angle:number)=>{
      const a=angle*rad
      return Math.atan2(Math.sin(a)*Math.cos(dx*rad/2),Math.cos(a))/rad
    }
    const bottom=Math.max(low, r===rows-1 ? Math.max(pitch-v/2,edge(pitch-v/2)) : pitch-dy/2)
    const upper=Math.min(high, r===0 ? Math.min(pitch+v/2,edge(pitch+v/2)) : pitch+dy/2)
    const nearest=Math.max(0,bottom,-upper)
    if(nearest<1e-6 || bottom>upper)return columns
    // In the camera basis, the extrema of each sensor half-plane on
    // this band occur at an endpoint in latitude and at 0 or half-gap
    // in longitude (the horizontal constraint is tightest at half-gap).
    function valid(gap:number) {
      const a=gap*rad/2
      const x=Math.sin(a),z=Math.cos(a)
      for(const lat of [bottom,upper]){
        const y=Math.sin(lat*rad), c=Math.cos(lat*rad)
        const depth=y*sin+c*z*cos
        if(c*x>th*depth+1e-10 || Math.abs(y*cos-c*z*sin)>tv*depth+1e-10)return false
      }
      return sensorOverlap(gap,pitch,th,tv)>=overlap/100-1e-9
    }
    // Adaptive keeps the nominal step at the widest latitude of the
    // band. Optimized tests wider intervals against the actual sensors.
    const limit=type==='adaptive' ? Math.min(90,dx/Math.cos(nearest*rad)) : 90
    for(let n=Math.max(2,1+Math.ceil(span/limit));n<columns;n++){
      if(valid(span/(n-1)))return n
    }
    return columns
  })
  return result.some(n=>n<columns) ? result : undefined
}
