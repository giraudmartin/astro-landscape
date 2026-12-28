import { clamp, wrapAz, type Target } from './panoComposition'
import { projectSky, skyAt, rad } from './panoProjection'
import { geometryKey, panoramaCoverageDeg, type PanoramaPlan } from './panorama'
import { perspectiveFovDeg } from './stelProjector'

export type ScreenBox = { left:number; right:number; top:number; bottom:number }

// The 3D view is stereographic. A horizontal screen edge can reach a higher
// altitude in the middle than at either end. Follow the entire perimeter,
// unwrapping longitude as we go, including when a side crosses north.
export function screenTarget(box:ScreenBox,width:number,height:number,yaw:number,pitch:number,fov:number):Target {
  const view={projection:'stereographic' as const,centerAzDeg:yaw,centerTan:pitch*rad,
    pxPerDeg:height*rad/(2*Math.tan(perspectiveFovDeg(fov)*rad/2)),originShift:0}
  const {left,right,top,bottom}=box
  const containsPole=(alt:number)=>{
    const p=projectSky(view,width,height,yaw,alt)
    return p.visible && left<p.x && p.x<right && top<p.y && p.y<bottom
  }
  const zenith=containsPole(90), nadir=containsPole(-90)
  let high=zenith?90:-90,low=nadir?-90:90
  let last=yaw,west=Infinity,east=-Infinity
  function edge(x:number,y:number,dx:number,dy:number){
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/2))
    for(let i=0;i<steps;i++){
      const {az,alt}=skyAt(view,width,height,x+dx*i/steps,y+dy*i/steps)
      high=Math.max(high,alt)
      low=Math.min(low,alt)
      if(Math.abs(alt)>89.999999)continue
      last+=wrapAz(az-last+180)-180
      west=Math.min(west,last)
      east=Math.max(east,last)
    }
  }
  edge(left,top,right-left,0)
  edge(right,top,0,bottom-top)
  edge(right,bottom,left-right,0)
  edge(left,bottom,0,top-bottom)
  const span=zenith||nadir?360:clamp(east-west,1,360)
  high=Math.max(-89,high)
  return {yaw:wrapAz(span===360?yaw:(west+east)/2),span,low:Math.min(low,high-1),high}
}

export function frameScale(height:number, fov:number) {
  return 2 * Math.tan(perspectiveFovDeg(fov)*rad/2) / height
}

export function frameKey(plan:PanoramaPlan, h:number, v:number, pitch:number) {
  const target = plan.editor?.composition?.target
  return geometryKey(plan,h,v,pitch) + (target ? '/' + [target.span,target.low,target.high].join('/') : '')
}

export function frameBox(plan:PanoramaPlan, h:number, v:number, center:{yaw:number;pitch:number},
  width:number, height:number, yaw:number, pitch:number, fov:number):ScreenBox {
  const scale = frameScale(height,fov)
  const point = projectSky({projection:'stereographic',centerAzDeg:yaw,centerTan:pitch*rad,
    pxPerDeg:rad/scale,originShift:0},width,height,center.yaw,center.pitch)
  const saved = plan.drawnFrame?.geometry === frameKey(plan,h,v,center.pitch) ? plan.drawnFrame : undefined
  const target = plan.editor?.composition?.target
  // Older plans only have the angular field. Project its central horizontal and vertical spans.
  const extent = (degrees:number) => 4*Math.tan(Math.min(359,degrees)*rad/4)
  const w = saved?.width ?? extent(target?.span ?? panoramaCoverageDeg(h,plan.columns,plan.overlapPercent))
  const hgt = saved?.height ?? extent(target ? target.high-target.low : panoramaCoverageDeg(v,plan.rows,plan.overlapPercent))
  // Keep the handles reachable even when the view is zoomed in or aimed off the plan.
  function bounds(position:number, size:number, limit:number) {
    const margin = Math.min(18,limit/8)
    const length = clamp(size/scale,Math.min(16,limit/2),limit-2*margin)
    const start = clamp((Number.isFinite(position) ? position : limit/2)-length/2,margin,limit-margin-length)
    return [start,start+length] as const
  }
  const [left,right] = bounds(point.x,w,width)
  const [top,bottom] = bounds(point.y,hgt,height)
  return {left,right,top,bottom}
}
