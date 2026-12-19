import { clamp, wrapAz, type Target } from './panoComposition'
import { projectSky, skyAt, rad } from './panoProjection'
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
