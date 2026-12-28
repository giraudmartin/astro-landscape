import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocale } from './i18n'
import { clamp, compositionGrids, maxShots, shotCount, type Composition } from './panoComposition'
import { classicRows, type PanoramaPlan } from './panorama'
import { PhotoFrameOverlay } from './PhotoFrameOverlay'
import type { ViewfinderOrientation } from './lensFov'
import { projectSky, rad } from './panoProjection'
import { perspectiveFovDeg } from './stelProjector'
import { fitScreenGrid } from './panoGridFit'
import { frameBox, frameScale, screenTarget, type ScreenBox } from './panoScreenFrame'

type Point = { x:number; y:number }
type Gesture = { id:number; start:Point; action:string; original?:ScreenBox }

function adjustment(original:ScreenBox,action:string,dx:number,dy:number,width:number,height:number):ScreenBox {
  const {left,right,top,bottom}=original
  if(action==='move'){
    const x=clamp(dx,-left,width-right)
    const y=clamp(dy,-top,height-bottom)
    return {left:left+x,right:right+x,top:top+y,bottom:bottom+y}
  }
  // Apply pointer deltas so grabbing the edge of a handle never snaps it.
  return {
    left:action.includes('w')?clamp(left+dx,0,right-8):left,
    right:action.includes('e')?clamp(right+dx,left+8,width):right,
    top:action.includes('n')?clamp(top+dy,0,bottom-8):top,
    bottom:action.includes('s')?clamp(bottom+dy,top+8,height):bottom,
  }
}

function Selection({rect,editable}:{rect:ScreenBox;editable:boolean}){
  const {left,right,top,bottom}=rect
  const w=right-left,h=bottom-top
  const corners=[
    {x:left,y:top,corner:'nw',side:'n'}, {x:right,y:top,corner:'ne',side:'e'},
    {x:right,y:bottom,corner:'se',side:'s'}, {x:left,y:bottom,corner:'sw',side:'w'}
  ]
  const radius=Math.min(15,w/3,h/3)
  return <>
    <rect data-action="move" x={left} y={top} width={w} height={h}
      fill="#8affc510" stroke="#8affc5" strokeWidth="1.5" cursor={editable?'move':'crosshair'}/>
    {editable&&corners.map(({x,y,side},i)=>{
      const end=corners[(i+1)%4]!
      return <line key={side} data-action={side} x1={x} y1={y} x2={end.x} y2={end.y}
        stroke="transparent" strokeWidth={Math.min(16,radius*2)} cursor={i%2?'ew-resize':'ns-resize'}/>
    })}
    {editable&&corners.map(({x,y,corner},i)=><g key={corner}>
      <circle cx={x} cy={y} r={Math.min(3.5,radius)} fill="#8affc5" stroke="#10151b" strokeWidth="1.25"/>
      <circle cx={x} cy={y} r={radius} data-action={corner} fill="transparent" cursor={i%2?'nesw-resize':'nwse-resize'}/>
    </g>)}
  </>
}

export function PanoDraw({width,height,yaw,pitch,fov,hFov,vFov,plan,orientation,initialCenter,close,apply}:{
  initialCenter?: {yaw:number; pitch:number}
  width:number; height:number; yaw:number; pitch:number; fov:number; hFov:number; vFov:number; plan:PanoramaPlan; orientation:ViewfinderOrientation
  close:()=>void; apply:(value:{extent:{width:number;height:number};columns:number;rows:number;yaw:number;pitch:number;composition?:Composition})=>void
}) {
  const {messages,t}=useLocale()
  const labels=messages.viewfinder.pano.analysis
  const overlap=plan.overlapPercent
  const [initial] = useState(() => initialCenter && {
    ...initialCenter, rect:frameBox(plan,hFov,vFov,initialCenter,width,height,yaw,pitch,fov)
  })
  const [selection,setSelection]=useState<ScreenBox | undefined>(initial?.rect)
  const [box,setBox]=useState<ScreenBox>()
  const drag=useRef<Gesture|null>(null)
  useEffect(()=>{
    const escape=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){ event.stopImmediatePropagation(); close() }
    }
    window.addEventListener('keydown',escape,true)
    return ()=>window.removeEventListener('keydown',escape,true)
  },[close])

  const read=(e:React.PointerEvent<SVGSVGElement>)=>{
    const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
    return {x:clamp(point.x,0,width),y:clamp(point.y,0,height)}
  }
  function update(e:React.PointerEvent<SVGSVGElement>,finish=false){
    const gesture=drag.current
    if(!gesture||gesture.id!==e.pointerId)return
    const a=gesture.start, p=read(e)
    if(finish)drag.current=null
    const {action,original}=gesture
    let next:ScreenBox
    if(original&&action){
      next=adjustment(original,action,p.x-a.x,p.y-a.y,width,height)
    }else{
      if(Math.abs(p.x-a.x)<8||Math.abs(p.y-a.y)<8){setBox(undefined);return}
      next={left:Math.min(p.x,a.x),right:Math.max(p.x,a.x),top:Math.min(p.y,a.y),bottom:Math.max(p.y,a.y)}
    }
    if (original && next.left===original.left && next.right===original.right &&
        next.top===original.top && next.bottom===original.bottom) {
      setBox(undefined)
      return
    }
    if(finish)setSelection(next)
    setBox(finish?undefined:next)
  }
  const rect=box??selection
  const untouched = !!initial && rect === initial.rect
  const source=plan.editor?.composition
  const composition=useMemo(()=>untouched ? source : rect && source && {...source,target:screenTarget(rect,width,height,yaw,pitch,fov)},
    [untouched,source,rect,width,height,yaw,pitch,fov])
  const grid=useMemo(()=>initial && untouched ? {columns:plan.columns,rows:plan.rows,
    yaw:initial.yaw,pitch:initial.pitch,verified:true,composition} : composition ? {columns:plan.columns,rows:plan.rows,yaw:composition.target.yaw,
    pitch:(composition.target.low+composition.target.high)/2,verified:true,composition} : rect&&fitScreenGrid(rect,width,height,yaw,pitch,fov,hFov,vFov,overlap,plan.gridType),
    [initial,untouched,composition,plan.columns,plan.rows,rect,width,height,yaw,pitch,fov,hFov,vFov,overlap,plan.gridType])
  const axis=selection&&grid&&projectSky({
    projection:'stereographic',centerAzDeg:yaw,centerTan:pitch*rad,originShift:0,
    pxPerDeg:height*rad/(2*Math.tan(perspectiveFovDeg(fov)*rad/2)),
  },width,height,grid.yaw,grid.pitch)
  const sizes=grid && classicRows({...grid,overlapPercent:overlap,gridType:plan.gridType},hFov,vFov,grid.pitch)
  const count=composition?shotCount(compositionGrids(composition)):grid?(sizes?.reduce((a,b)=>a+b,0)??grid.columns*grid.rows):0
  const valid=!composition || (count>0 && count<=maxShots)
  const summary=composition ? count+' '+t(count===1?'viewfinder.pano.viewUnit':'viewfinder.pano.viewsUnit') : undefined
  return <>
    {rect && grid && valid && <PhotoFrameOverlay
      stageW={width} stageH={height} stageVfovDeg={fov} orientation={orientation}
      frameMode="pano" opticalVfovDeg={vFov} opticalHfovDeg={hFov}
      panorama={untouched ? {...plan,showFrames:true} : {...plan,editor:plan.editor && composition ? {...plan.editor,composition}:undefined,optimization:undefined,showFrames:true,columns:grid.columns,rows:grid.rows}}
      worldLock={{locked:true,lockYawDeg:grid.yaw,lockPitchDeg:grid.pitch,lookYawDeg:yaw,lookPitchDeg:pitch}}
    />}
    <div className="pano-drawing">
    <svg width="100%" height="100%" viewBox={'0 0 '+width+' '+height}
      onPointerDown={e=>{
        if(e.button!==0||drag.current)return
        setBox(undefined)
        const action=(e.target as SVGElement).dataset.action??''
        drag.current={id:e.pointerId,start:read(e),action,original:selection}
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={e=>update(e)}
      onPointerUp={e=>update(e,true)}
      onLostPointerCapture={e=>{if(drag.current?.id===e.pointerId){setBox(undefined);drag.current=null}}}>
      {rect&&<Selection rect={rect} editable={!!selection}/>}
      {axis?.visible&&grid&&<g transform={'translate('+axis.x+' '+axis.y+')'} pointerEvents="none"
        data-axis-yaw={grid.yaw} data-axis-pitch={grid.pitch} fill="none" stroke="#fff" strokeWidth="1.5"
        style={{filter:'drop-shadow(0 1px 2px #000)'}}>
        <circle r="6"/>
        <path d="M-10 0h6M4 0h6M0 -10v6M0 4v6"/>
      </g>}
    </svg>
    <div role="toolbar" aria-label={labels.draw}>
      <span>{summary??(grid?(sizes?.join(' + ')??grid.columns+' × '+grid.rows)+' · '+count+' '+t(count===1?'viewfinder.pano.viewUnit':'viewfinder.pano.viewsUnit')+' · '+overlap+'%':labels.startDraw)}</span>
      {!valid&&<span className="pano-review__warning">{count?labels.excess:labels.noSky}</span>}
      {grid&&!grid.verified&&<span className="pano-review__warning">{labels.unverified}</span>}
      <button type="button" onClick={close}>{labels.abortFrame}</button>
      {selection&&grid&&<button type="button" disabled={!!box||!valid} className="pano-drawing__apply" onClick={()=>{
        if (untouched) return close()
        const scale = frameScale(height,fov)
        apply({...grid,extent:{width:(selection.right-selection.left)*scale,height:(selection.bottom-selection.top)*scale}})
      }}>
        {labels.centerApply}
      </button>}
    </div>
  </div>
  </>
}
