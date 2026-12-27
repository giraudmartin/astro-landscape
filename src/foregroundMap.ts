import type {Map as DockMap} from 'maplibre-gl'
import type {Placement} from './foreground'

// The dock and the immersive object editor mount independently.
let current:DockMap|null=null
const listeners=new Set<()=>void>()
export const getForegroundMap=()=>current
export function subscribeForegroundMap(fn:()=>void){
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export function setForegroundMap(map:DockMap|null){
  current=map
  listeners.forEach(fn=>fn())
}

// The dock is flat, north up. MapLibre uses 512 px tiles in Mercator.
export function pixelsPerMeter(lat:number,zoom:number){
  return 512*2**zoom/(40_075_016.686*Math.cos(lat*Math.PI/180))
}
export function focusPlacement(map:DockMap,item:Placement,size:number[]){
  const {clientWidth:w,clientHeight:h}=map.getContainer()
  const span=Math.hypot(size[0],size[2])*item.scale
  const zoom=Math.log2(.62*Math.min(w,h)/(span*pixelsPerMeter(item.lat,0)))
  map.jumpTo({center:[item.lon,item.lat],zoom:Math.min(map.getMaxZoom(),zoom)})
}
