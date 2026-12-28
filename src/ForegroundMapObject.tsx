import {useLayoutEffect,useRef} from 'react'
import type {Map as DockMap} from 'maplibre-gl'
import type {Placement} from './foreground'
import type {ForegroundStore} from './foregroundStore'
import {pixelsPerMeter} from './foregroundMap'

export function ForegroundMapObject({map,item,size,store,selected,title}:{
  map:DockMap;item:Placement;size:number[];store:ForegroundStore;selected:boolean;title:string
}){
  const ref=useRef<HTMLButtonElement>(null)
  const drag=useRef<{id:number;x:number;y:number}|null>(null)
  const src=store.plans.get(item.model)
  useLayoutEffect(()=>{
    const node=ref.current!
    const position=()=>{
      const {x,y}=map.project([item.lon,item.lat])
      const k=pixelsPerMeter(item.lat,map.getZoom())*item.scale
      const w=size[0]*k,h=size[2]*k
      node.classList.toggle('is-dot',!src||Math.max(w,h)<12)
      node.style.width=w+'px'
      node.style.height=h+'px'
      node.style.transform=`translate3d(${x}px,${y}px,0) translate(-50%,-50%) rotate(${-item.yaw}deg)`
    }
    position()
    map.on('move',position)
    map.on('resize',position)
    return ()=>{map.off('move',position);map.off('resize',position)}
  },[map,item,size,src])
  return <button type="button" ref={ref} className="fg-map-object" aria-label={title} aria-pressed={selected}
    onClick={e=>{e.stopPropagation();store.select(item.id)}}
    onKeyDown={e=>e.stopPropagation()}
    onPointerDown={e=>{
      if(e.button!==0||drag.current)return
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      const p=map.project([item.lon,item.lat])
      drag.current={id:e.pointerId,x:e.clientX-p.x,y:e.clientY-p.y}
      store.select(item.id)
    }}
    onPointerMove={e=>{
      const d=drag.current
      if(!d||d.id!==e.pointerId)return
      const {clientWidth:w,clientHeight:h}=map.getContainer()
      const {lat,lng}=map.unproject([Math.max(0,Math.min(w,e.clientX-d.x)),Math.max(0,Math.min(h,e.clientY-d.y))]).wrap()
      store.edit(item.id,{lat,lon:lng})
    }}
    onLostPointerCapture={()=>{drag.current=null}}>
    {src&&<img src={src} draggable={false} alt=""/>}
  </button>
}
