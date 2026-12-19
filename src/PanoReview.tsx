import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NumberField } from './PanoCompose'
import { ShotPanel } from './PanoPlanner'
import { classicGrid, compositionGrids, duration, maxShots, seamAt, shotCount, initialComposition, type Composition } from './panoComposition'
import { useLocale } from './i18n'
import { coveredCrop, analyzePano, type Box, type PlanGeometry, type ReviewMode } from './panoAnalysis'
import { baseProjection, baseProjections, isCyclic, isOblique, orientedProjection, skyAt, rad } from './panoProjection'
import { projectPanoramaOnStrip } from './panoStripFrames'
import type { PanoStripView } from './panoStripView'
import { type PanoramaEdit, panoramaCaptureDurationS, panoramaCoverageDeg } from './panorama'
import { formatTimelapseVideoSeconds } from './timelapse'

const colors = ['#fa6464', '#ffb34e', '#53dfa1', '#579fff']

const icons = {
  compose: 'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15 M5 16L10 10L13 13L16 9L20 16Z',
  shots: 'M3 7H7L9 4H15L17 7H21V20H3Z M16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13',
  undo: 'M9 4L3 10L9 16 M4 10H14Q21 10 21 18',
  redo: 'M15 4L21 10L15 16 M20 10H10Q3 10 3 18',
  projection: 'M2 5Q12 9 22 5V19Q12 15 2 19Z M8 7V17 M16 7V17 M2 12H22',
  coverage: 'M2 8L12 3L22 8L12 13Z M2 12L12 17L22 12 M2 16L12 21L22 16',
  crop: 'M6 2V18H22 M2 6H18V22',
  optimize: 'M4 20L19 5 M15 3L16 7L20 8L16 9L15 13L14 9L10 8L14 7Z M6 4V10M3 7H9M18 15V21M15 18H21',
  preview: 'M2 12Q12 -3 22 12Q12 27 2 12Z M15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12',
  back: 'M20 12H4M11 5L4 12L11 19',
  apply: 'M4 12L10 18L20 6',
  grid: 'M3 3H21V21H3ZM9 3V21M15 3V21M3 9H21M3 15H21',
  fit: 'M3 9V3H9 M15 3H21V9 M21 15V21H15 M9 21H3V15',
  pan: 'M12 2V22M2 12H22M9 5L12 2L15 5M9 19L12 22L15 19M5 9L2 12L5 15M19 9L22 12L19 15',
  minus: 'M5 12H19', plus: 'M5 12H19M12 5V19',
  clock: 'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12 M12 7V12L16 14',
}
function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
}

// Stylised graticules for the six projection selectors.
function Diagram({ index }: { index: number }) {
  const [curve, pinch, lines] = ([[0,0,9],[0,0,6],[9,0,6],[0,0,5],[-10,7,6],[-15,15,5]] as const)[index]!
  const w = index === 3 ? 26 : 36
  const h = index === 0 ? 17 : 13
  const bend = curve / 2
  return <svg viewBox="-46 -23 92 46" width="82" height="44" stroke="currentColor" fill="none" aria-hidden="true">
    <path d={`M${-w} ${-h} q${w} ${curve} ${2*w} 0 q${pinch} ${h} 0 ${2*h} q${-w} ${-curve} ${-2*w} 0 q${-pinch} ${-h} 0 ${-2*h}Z`}
      fill="currentColor" fillOpacity=".08" strokeWidth="1.6" />
    {[-1,0,1].map(n => <path key={n} opacity=".82"
      d={`M${-w-pinch*(n ? .375 : .5)} ${n*lines} Q0 ${n*(lines-bend)} ${w+pinch*(n ? .375 : .5)} ${n*lines}
      M${n*w/2} ${-h+bend*(1-n*n/4)} Q${n*(w+pinch)/2} 0 ${n*w/2} ${h-bend*(1-n*n/4)}`} />)}
  </svg>
}

function mapBox(box: Box, x: number, y: number, scale: number) {
  return { left: x + box.x * scale, top: y + box.y * scale,
    width: box.width * scale, height: box.height * scale }
}

// Measure angular length along the projected midlines, including turns >180°.
function dimensions(view: PanoStripView, width: number, height: number, box: Box) {
  function length(horizontal: boolean) {
    if (horizontal && ['mercator', 'equirectangular', 'cylindrical'].includes(view.projection)) {
      return box.width / view.pxPerDeg
    }
    let sum = 0
    let last
    for (let i = 0; i <= 128; i++) {
      const p = skyAt(view, width, height, box.x + box.width * (horizontal ? i / 128 : 0.5),
        box.y + box.height * (horizontal ? 0.5 : i / 128))
      if (last) {
        const dot = Math.sin(last.alt * rad) * Math.sin(p.alt * rad) +
          Math.cos(last.alt * rad) * Math.cos(p.alt * rad) * Math.cos((p.az - last.az) * rad)
        sum += Math.acos(Math.min(1, Math.max(-1, dot))) / rad
      }
      last = p
    }
    return sum
  }
  return `${length(true).toFixed(1)}° × ${length(false).toFixed(1)}°`
}

type Props = {
  geometry: PlanGeometry
  width: number
  height: number
  omitted: number[]
  pose: number
  interval: number
  saved?: PanoramaEdit
  lat:number; lon:number; focal:number; utc:number; profile:number[]|null
  onSimulate:(time:number|null,ready?:(source:HTMLCanvasElement)=>void)=>void
  onApply: (omitted: number[], draft: PanoramaEdit, reframe?: boolean) => void
  onView: (view: PanoStripView | null) => void
  onClose: () => void
}

export function PanoReview({ lat, lon, focal, utc, profile, onSimulate, saved, geometry: original, width, height, omitted, pose, interval, onApply, onView, onClose }: Props) {
  const { t, messages } = useLocale()
  const labels = messages.viewfinder.pano.analysis
  const [mode, setMode] = useState<ReviewMode>('projection')
  const [recipe,setRecipe] = useState(saved?.composition)
  const [simulation,setSimulation] = useState<number|null>(null)
  const [hidden,setHidden] = useState<string[]>(saved?.composition ? [] : ['classic'])
  const [showFrames,setFrames] = useState(false)
  const [classicMp,setClassicMp]=useState(saved?.sensorMp??24)
  const [heatmap,setHeatmap] = useState(false)
  const value = useMemo<Composition>(() => {
    if(recipe) return recipe
    return initialComposition(original,focal,utc,pose,interval,classicMp)
  },[recipe,original,focal,utc,pose,interval,classicMp])
  const geometry = useMemo(()=>recipe?{...original,yaw:recipe.target.yaw,pitch:(recipe.target.high+recipe.target.low)/2}:original,[recipe,original])

  const [projection, setProjection] = useState(geometry.projection)
  const [axis, setAxis] = useState({
    yaw: geometry.yaw + (saved?.yawOffset ?? 0),
    pitch: saved?.pitch ?? (isCyclic(projection) && !isOblique(projection) ? 0 : geometry.pitch),
  })
  const [live, setLive] = useState<typeof axis>()
  const [manual, setManual] = useState(saved?.crop)
  const [removed, setRemoved] = useState(omitted)
  const grids = useMemo(()=>recipe?compositionGrids(recipe):[classicGrid(original,value.sky,removed)],[recipe,original,value,removed])
  const excessive = !!recipe && shotCount(grids)>maxShots
  const plan = useMemo(() => ({ ...geometry, projection, axis,
    custom:recipe?{recipe,grids:excessive?[]:grids}:undefined }), [geometry, projection, axis, recipe, grids, excessive])
  const base = useMemo(() => analyzePano(plan), [plan])
  const result = useMemo(() => live
    ? analyzePano({...plan,projection:orientedProjection(projection),axis:live},removed,true)
    : removed.length ? analyzePano(plan, removed) : base, [plan, base, removed,live,projection])
  const { bounds, counts } = result
  const view = result.view
  const planeW = result.width
  const planeH = result.height
  const crop = manual && coveredCrop(manual, result) ? manual : result.crop
  const hasCrop = crop.width > 0
  const focus = mode === 'preview' && hasCrop ? crop : bounds
  const stage = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ left: 0, top: 0, w: width, h: height })
  const [zoom, setZoom] = useState(1)
  const [hand, setHand] = useState(false)
  const [grid, setGrid] = useState(false)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [anchor,setAnchor]=useState<{density:number;x:number;y:number}>()
  const [space,setSpace]=useState(false)
  const fit = () => { setAnchor(undefined); setZoom(1); setHand(false); setPan({ x: 0, y: 0 }) }
  useLayoutEffect(() => {
    const node = stage.current!
    const measure = () => setArea({ left: node.offsetLeft, top: node.offsetTop, w: node.clientWidth, h: node.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  }, [mode, width, height])
  const margin = area.w < 600 ? 32 : 64
  // Coverage is sampled on a different plane as the sphere rotates. Keep the
  // projected origin and angular scale fixed in screen space until explicit fit.
  const scale = zoom * (anchor ? anchor.density/view.pxPerDeg :
    Math.min(Math.max(1, area.w - margin) / Math.max(1, focus.width),
      Math.max(1, area.h - margin) / Math.max(1, focus.height)))
  const density=scale*view.pxPerDeg
  const limitX = mode==='projection'?Infinity:Math.max(0, (focus.width * scale - area.w + margin) / 2)
  const limitY = mode==='projection'?Infinity:Math.max(0, (focus.height * scale - area.h + margin) / 2)
  const px = Math.max(-limitX, Math.min(limitX, pan.x))
  const py = Math.max(-limitY, Math.min(limitY, pan.y))
  const translation=isCyclic(view.projection)&&!isOblique(view.projection)?view.centerTan*density/rad:0
  const x = area.w/2 + px + (anchor?anchor.x*zoom-planeW*scale/2:-(focus.x+focus.width/2)*scale)
  const y = area.h/2 + py + (anchor?anchor.y*zoom-planeH*scale/2-translation:-(focus.y+focus.height/2)*scale)
  function pinView(){
    if(!anchor)setAnchor({density:density/zoom,x:(x+planeW*scale/2-area.w/2-px)/zoom,
      y:(y+planeH*scale/2+translation-area.h/2-py)/zoom})
  }
  function previewAxis(next:typeof axis){pinView();setLive(next)}
  const changeZoom = (factor: number, mx=0,my=0) => {
    const next = Math.max(1,Math.min(8, zoom * factor))
    if(next===zoom)return
    if(next===1&&mode!=='projection')return fit()
    setZoom(next)
    setPan({ x: mx+(px-mx)*next/zoom, y: my+(py-my)*next/zoom })
  }
  const panning = mode==='projection'?(hand||space):zoom>1
  const image = mapBox(focus, x, y, scale)
  const canvas = useRef<HTMLCanvasElement>(null)
  const foreground = useRef<HTMLCanvasElement>(null)
  const [developing,setDeveloping] = useState(false)
  const composite = mode==='preview' && recipe?.kind==='split' && grids.length===2 && recipe.ground.utc!==recipe.sky.utc
  // The two series share projection and crop. Capture the ground first,
  // then leave the sky live so stars retain their native resolution.
  const rect = useRef(image)
  useLayoutEffect(()=>{rect.current=image})
  useLayoutEffect(()=>{
    const reset=()=>onSimulate(null)
    if(mode!=='preview' || !recipe) {
      if(mode==='shots' && simulation!==null) {
        onSimulate(simulation)
        return reset
      }
      return
    }
    const skyTime=grids.find(g=>g.layer!=='ground')?.utc ?? grids[0]?.utc ?? utc
    if(!composite) {
      onSimulate(skyTime)
      return reset
    }
    const target=foreground.current!
    target.width=1
    const timer=window.setTimeout(()=>{
      setDeveloping(true)
      onSimulate(recipe.ground.utc,source=>{
        const r=rect.current
        const rx=source.width/width, ry=source.height/height
        target.width=Math.max(1,Math.round(r.width*rx))
        target.height=Math.max(1,Math.round(r.height*ry))
        const ctx=target.getContext('2d')!
        ctx.drawImage(source,(area.left+r.left)*rx,(area.top+r.top)*ry,r.width*rx,r.height*ry,0,0,target.width,target.height)
        const mask=document.createElement('canvas')
        mask.width=crop.width
        mask.height=crop.height
        const m=mask.getContext('2d')!
        const pixels=m.createImageData(mask.width,mask.height)
        for(let y=0;y<mask.height;y++) for(let x=0;x<mask.width;x++) {
          const {az,alt}=skyAt(result.view,result.width,result.height,crop.x+x+.5,crop.y+y+.5)
          const weight=.5+(seamAt(recipe,az)-alt)/Math.max(.001,recipe.blend)
          pixels.data[4*(y*mask.width+x)+3]=255*Math.max(0,Math.min(1,weight))
        }
        m.putImageData(pixels,0,0)
        ctx.globalCompositeOperation='destination-in'
        ctx.drawImage(mask,0,0,target.width,target.height)
        onSimulate(skyTime,()=>setDeveloping(false))
      })
    },120)
    return ()=>{window.clearTimeout(timer);reset()}
  },[mode,recipe,simulation,onSimulate,composite,area.left,area.top,crop,grids,result,width,height,utc])
  useLayoutEffect(() => {
    onView({ ...view, pxPerDeg: density,
      originShift: (area.top + y + planeH*scale/2) / height - 0.5,
      reviewOffsetX: (area.left + x + planeW * scale / 2) / width - 0.5 })
  }, [area, width, height, view, planeW, planeH, scale, density, x, y, onView])
  useLayoutEffect(() => () => onView(null), [onView])

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const pixels = ctx.createImageData(result.width, result.height)
    const rgb = colors.map(color => parseInt(color.slice(1), 16))
    for (let i = 0; i < counts.length; i++) {
      const heat = mode === 'coverage' || mode === 'optimize' || heatmap
      const color = heat ? rgb[Math.min(3, counts[i]!)]! : 0x06080b
      pixels.data[i * 4] = color >> 16
      pixels.data[i * 4 + 1] = (color >> 8) & 255
      pixels.data[i * 4 + 2] = color & 255
      pixels.data[i * 4 + 3] = heat ? 146 : counts[i] ? 0 : 219
    }
    ctx.putImageData(pixels, 0, 0)
  }, [counts, result, mode, heatmap])
  // Keep the frame lines vector-based at any magnification.
  const strokes = useMemo(() => {
    if (excessive || mode==='preview' || !(showFrames || mode==='shots' || mode==='coverage')) return []
    return grids.filter(g=>mode==='coverage' || mode==='projection' || mode==='crop' || !hidden.includes(g.layer)).map(g=>{
      const { tiles } = projectPanoramaOnStrip({
        ...g, overlapPercent:g.overlap, stripView:view, stageW:planeW, stageH:planeH,
        opticalHfovDeg:g.h, opticalVfovDeg:g.v, framingYawDeg:g.yaw, framingPitchDeg:g.pitch,
        showFrames:true,showOverlap:false,outlinesOnly:true,
      })
      return { layer:g.layer, d:tiles.flatMap(tile => tile.strokes.map(path =>
        path.map(({ x, y }, i) => (i ? 'L' : 'M') + x.toFixed(3) + ' ' + y.toFixed(3)).join('')
      )).join('') }
    })
  }, [grids, mode, view, hidden, showFrames, planeW, planeH, excessive])

  // One snapshot per edit, independent of how many pointer events it took.
  const snapshot = { projection, axis, manual, removed, mode, recipe, classicMp }
  type Snapshot = typeof snapshot
  const [past, setPast] = useState<Snapshot[]>([])
  const [future, setFuture] = useState<Snapshot[]>([])
  const remember = () => {
    setPast([...past.slice(-49), snapshot])
    setFuture([])
  }
  const restore = (redo: boolean) => {
    const stack = redo ? future : past
    const next = stack.at(-1)
    if (!next) return
    if (redo) { setPast([...past, snapshot]); setFuture(stack.slice(0, -1)) }
    else { setFuture([...future, snapshot]); setPast(stack.slice(0, -1)) }
    setProjection(next.projection)
    setAxis(next.axis)
    setRemoved(next.removed)
    setManual(next.manual)
    setDeveloping(false)
    setMode(next.mode)
    setRecipe(next.recipe)
    setClassicMp(next.classicMp)
    setHidden(next.recipe?[]:['classic'])
    setSimulation(null)
    setLive(undefined)
    fit()
  }
  useLayoutEffect(() => {
    const release=()=>setSpace(false)
    const keyUp=(event:KeyboardEvent)=>{if(event.code==='Space')release()}
    const handleKey = (event: KeyboardEvent) => {
      if(mode==='projection'&&event.code==='Space'&&!(event.target instanceof HTMLInputElement)&&!(event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible'))){
        event.preventDefault()
        setSpace(true)
      }
      if ((event.ctrlKey || event.metaKey) && !(event.target instanceof HTMLInputElement)) {
        const key = event.key.toLowerCase()
        if (key === 'z' || key === 'y') {
          event.preventDefault()
          event.stopImmediatePropagation()
          restore(event.shiftKey || key === 'y')
        }
      }
      if (event.key === 'Escape') {
        event.stopImmediatePropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKey, true)
    window.addEventListener('keyup',keyUp)
    window.addEventListener('blur',release)
    return () => {
      window.removeEventListener('keydown', handleKey, true)
      window.removeEventListener('keyup',keyUp)
      window.removeEventListener('blur',release)
    }
  })

  const orient = (next: typeof axis, p = orientedProjection(projection)) => {
    remember()
    if(live) pinView()
    else fit()
    setProjection(p)
    setAxis(next)
    setManual(undefined)
  }
  const drag = useRef<{ x: number; y: number; corner: string; box: Box; id: number; changed?: boolean; pan?: { x: number; y: number } } | null>(null)
  function move(event: React.PointerEvent) {
    const start = drag.current
    if (!start || start.id !== event.pointerId) return
    if (start.pan) {
      setPan({ x: start.pan.x + event.clientX - start.x, y: start.pan.y + event.clientY - start.y })
      return
    }
    const dx = (event.clientX - start.x) / scale
    const dy = (event.clientY - start.y) / scale
    if (mode === 'projection') {
      previewAxis({ yaw: axis.yaw - dx / view.pxPerDeg,
        pitch: Math.max(-90, Math.min(90, axis.pitch + dy / view.pxPerDeg)) })
    } else {
      const { corner, box } = start
      const left = corner.includes('w'), top = corner.includes('n')
      const next = {
        x: box.x + (left || !corner ? Math.round(dx) : 0),
        y: box.y + (top || !corner ? Math.round(dy) : 0),
        width: box.width + (corner ? Math.round(dx) * (left ? -1 : 1) : 0),
        height: box.height + (corner ? Math.round(dy) * (top ? -1 : 1) : 0),
      }
      if (coveredCrop(next, result)) {
        if (!start.changed) { remember(); start.changed = true }
        setManual(next)
      }
    }
  }
  const total = shotCount(grids) + removed.length
  const edit = (next:Composition|undefined) => {
    remember()
    setRecipe(next)
    setRemoved(next?[]:omitted)
    setSimulation(null)
    setHidden(next?[]:['classic'])
    if (next && recipe && (next.sky.focal!==recipe.sky.focal || next.ground.focal!==recipe.ground.focal ||
        next.sky.overlap!==recipe.sky.overlap || next.ground.overlap!==recipe.ground.overlap ||
        next.profile!==recipe.profile || next.blend!==recipe.blend || next.seam!==recipe.seam)) setManual(undefined)
    if (!next || next.target !== recipe?.target || next.kind !== recipe?.kind) {
      setManual(undefined)
      fit()
    }
  }
  const options = {lat,lon,value,custom:!!recipe,grids,edit,hidden,
    toggle:(name:string)=>setHidden(hidden.includes(name)?hidden.filter(x=>x!==name):[...hidden,name])}
  const group = mode==='projection'||mode==='crop'?'assemble':mode==='coverage'||mode==='optimize'?'shots':mode
  const switchTool = (next:ReviewMode) => {
    if(mode===next)return
    fit()
    setSimulation(null)
    if(next==='shots')setHidden([])
    setDeveloping(false)
    setMode(next)
  }
  const fieldH = recipe?.target.span ?? panoramaCoverageDeg(geometry.h, geometry.columns, geometry.overlapPercent)
  const fieldV = recipe ? recipe.target.high-recipe.target.low : panoramaCoverageDeg(geometry.v, geometry.rows, geometry.overlapPercent)
  const time = (shots: number) => panoramaCaptureDurationS(shots, pose, interval)
  const rows = Array.from({ length: geometry.rows }, (_, row) =>
    geometry.columns - removed.filter(id => Math.floor(id / geometry.columns) === row).length)
  const strip = messages.immersive.panoStrip
  const current = live ?? axis
  const wrap = (value: number) => ((value % 360) + 360) % 360
  const unit = t('viewfinder.pano.viewsUnit')
  const finishAxis = () => { if (live && !drag.current) { orient(live); setLive(undefined) } }
  const dims = hasCrop ? dimensions(result.view, result.width, result.height, crop) : '--'
  const ratio = hasCrop ? (crop.width / crop.height).toFixed(2) + ':1' : '--'
  const sampling = Math.min(...grids.map(g=>g.focal))*Math.sqrt(value.sensorMp/(value.sensorW*value.sensorH))
  const estimatedMp = crop.width*crop.height*(rad*sampling/result.view.pxPerDeg)**2
  const coverage = useMemo(() => {
    const bins = [0,0,0,0]
    for (let y = bounds.y; y < bounds.y + bounds.height; y++) {
      for (let x = bounds.x; x < bounds.x + bounds.width; x++) {
        bins[Math.min(3, counts[y * result.width + x]!)]!++
      }
    }
    return bins.map(n => n / Math.max(1, bounds.width * bounds.height))
  }, [bounds, counts, result.width])
  const commit=(reframe:boolean)=>onApply(removed,{
    sensorMp:classicMp, composition:recipe, projection, yawOffset:wrap(axis.yaw-geometry.yaw+180)-180,
    pitch:axis.pitch, crop:crop===manual ? manual : undefined,
  },reframe)
  return <section className="pano-review" data-mode={mode} role="dialog" aria-modal="true" aria-label={labels.open}>
    <div ref={stage} tabIndex={-1} className="pano-review__image" data-mode={panning ? 'pan' : mode}
      onWheel={event => {
        if(developing||event.ctrlKey||!event.deltaY||drag.current)return
        const rect=event.currentTarget.getBoundingClientRect()
        changeZoom(event.deltaY<0?1.2:1/1.2,event.clientX-rect.left-area.w/2,event.clientY-rect.top-area.h/2)
      }}
      onDoubleClick={event=>{
        if(mode!=='projection'||panning)return
        const rect=event.currentTarget.getBoundingClientRect()
        const point=skyAt(view,planeW,planeH,(event.clientX-rect.left-x)/scale,(event.clientY-rect.top-y)/scale)
        orient({yaw:point.az,pitch:point.alt})
      }}
      onPointerDown={event => {
        if (drag.current || event.button !== 0) return
        const target = event.target as HTMLElement
        const movingCrop = mode === 'crop' && !hand && target.closest('.pano-review__crop')
        if (!movingCrop && mode !== 'projection' && !panning) return
        event.currentTarget.focus({preventScroll:true})
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, y: event.clientY, corner: target.dataset.corner ?? '', box: crop, id: event.pointerId,
          pan: panning && !movingCrop ? { x: px, y: py } : undefined }
      }}
      onPointerMove={move}
      onPointerUp={event => {
        if (drag.current?.id !== event.pointerId) return
        if (live) orient(live)
        setLive(undefined)
        drag.current = null
      }}
      onLostPointerCapture={event => {
        if (event.pointerId === drag.current?.id) { drag.current = null; setLive(undefined) }
      }}>
      {mode !== 'preview' && <canvas ref={canvas} width={result.width} height={result.height}
        style={{ ...mapBox({x: 0, y: 0, width: result.width, height: result.height}, x, y, scale) }} />}
      {!!strokes.length && <svg aria-hidden="true" viewBox={'0 0 ' + planeW + ' ' + planeH}
        style={{ position:'absolute', pointerEvents:'none', left:x, top:y, width:planeW*scale, height:planeH*scale }}>
        {strokes.map(({layer,d})=><path key={layer} d={d} fill="none" stroke={layer==='sky'?'#75b8ff':layer==='ground'?'#78efb1':'#ffffffae'}
          strokeWidth={1.2} vectorEffect="non-scaling-stroke" />)}
      </svg>}
      {composite&&<canvas ref={foreground} className="pc-foreground" style={image}/>}
      <div className="pano-review__mat" style={image} />
      {developing&&<span className="pc-progress" role="status">{labels.assemble}...</span>}
      {mode === 'crop' && hasCrop && <div className="pano-review__crop" style={mapBox(crop, x, y, scale)}>
        {['nw','ne','se','sw'].map(corner => <i key={corner} data-corner={corner} />)}
      </div>}
      {grid && <div className="pano-review__grid" style={mode === 'crop' ? mapBox(crop, x, y, scale) : image} />}
    </div>
    <nav>
      <button className="pano-review__back" aria-label={labels.back} title={labels.back} onClick={onClose}><Icon name="back"/><span>{labels.back}</span></button>
      <div className="pano-review__history">
        <button disabled={!past.length} aria-label={labels.undo} title={labels.undo + ' (Ctrl+Z)'} onClick={() => restore(false)}><Icon name="undo"/></button>
        <button disabled={!future.length} aria-label={labels.redo} title={labels.redo + ' (Ctrl+Shift+Z)'} onClick={() => restore(true)}><Icon name="redo"/></button>
      </div>
      <div className="pano-review__tabs">
        {(['assemble','shots','preview'] as const).map(tab => <button key={tab} data-tab={tab}
          aria-pressed={tab === group} disabled={!hasCrop && tab==='preview'}
          onClick={() => switchTool(tab==='assemble'?'projection':tab)}>
          <Icon name={tab==='assemble'?'projection':tab}/>{labels[tab]}</button>)}
      </div>
      <button className="pano-review__apply" disabled={!hasCrop} onClick={() => commit(false)}><Icon name="apply"/>{labels.confirm}</button>
    </nav>
    {mode !== 'preview' && <aside key={mode}>
      <h2>{labels[group]}</h2>
      {mode==='projection' && <button className="pc-wide" data-reframe disabled={!hasCrop}
        onClick={()=>commit(true)}><Icon name="compose"/>{labels.reframe}</button>}
      {group==='assemble' && <div className="pc-switch">
        <button data-tool="projection" aria-pressed={mode==='projection'} onClick={()=>switchTool('projection')}>{strip.projection}</button>
        <button data-tool="crop" disabled={!hasCrop} aria-pressed={mode==='crop'} onClick={()=>switchTool('crop')}>{labels.crop}</button>
      </div>}
      {group==='shots' && <div className="pc-switch">
        {(['shots','coverage','optimize'] as const).map(tool=>tool==='optimize' && (recipe || (original.gridType && original.gridType!=='regular')) ? null :
          <button key={tool} data-tool={tool} aria-pressed={mode===tool} onClick={()=>switchTool(tool)}>{tool==='shots'?labels.details:labels[tool]}</button>)}
      </div>}
      {mode==='shots' && <ShotPanel {...options} profile={profile} simulation={simulation} simulate={setSimulation}/>}
      {mode === 'projection' && <>
        <div className="pano-review__choices">
          {baseProjections.map((p, index) => <button key={p} data-projection={p}
            aria-pressed={baseProjection(projection) === p} onClick={() => {
              if (p === baseProjection(projection)) return
              const level = isCyclic(projection) && !isOblique(projection)
              orient(level && !isCyclic(p) ? { yaw: geometry.yaw, pitch: geometry.pitch } : axis,
                level ? p : orientedProjection(p))
            }}><Diagram index={index}/>{strip[p]}</button>)}
        </div>
        <h3>{labels.orientation}</h3>
        <div className="pano-review__angles">
          {(['yaw','pitch'] as const).map(key => {
            const value = key === 'yaw' ? wrap(current.yaw) : current.pitch
            const label = labels[key]
            return <div key={key}>
              <label>{label}<span><input type="number" step="0.1" key={value}
                defaultValue={Number(value.toFixed(1))} onKeyDown={event => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }} onBlur={event => {
                  const n = event.currentTarget.valueAsNumber
                  const bounded = Number.isFinite(n) ? (key === 'yaw' ? wrap(n) : Math.max(-90, Math.min(90, n))) : value
                  event.currentTarget.value = String(Number(bounded.toFixed(1)))
                  if (bounded !== Number(value.toFixed(1))) orient({ ...axis, [key]: bounded })
                }} />°</span></label>
              <input aria-label={label} type="range" min={key === 'yaw' ? 0 : -90} max={key === 'yaw' ? 360 : 90}
                value={value} step={0.1} onChange={event => previewAxis({ ...axis, [key]: event.currentTarget.valueAsNumber })}
                onPointerCancel={() => setLive(undefined)} onPointerUp={finishAxis} onKeyUp={finishAxis} onBlur={finishAxis}/>
            </div>
          })}
        </div>
        <div className="pano-review__actions">
          <button onClick={() => orient({ yaw: geometry.yaw, pitch: geometry.pitch })}>{strip.centerOnPlan}</button>
          {isCyclic(projection) && <button onClick={() => orient({ yaw: geometry.yaw, pitch: 0 }, baseProjection(projection))}>{labels.level}</button>}
        </div>
        <p>{labels.drag}</p>
      </>}
      {mode === 'coverage' && <>
        <p>{labels.area}</p>
        <div className="pano-review__bar">{coverage.map((fraction,i) =>
          <span key={i} style={{width: fraction * 100 + '%', background: colors[i]}}/>)}</div>
        {[labels.none, labels.one, labels.two, labels.many].map((label, i) =>
          <div className="pano-review__pair" key={label}><span><i style={{ background: colors[i] }} />{label}</span>
            <b>{(coverage[i]! * 100).toFixed(1)} %</b></div>)}
        <h3>{labels.field}</h3>
        <strong>≈ {fieldH.toFixed(0)}° × {fieldV.toFixed(0)}°</strong>
        {result.clipped && <p className="pano-review__warning">{labels.clipped}</p>}
      </>}
      {mode === 'crop' && <>
        <p>{labels.move}</p>
        <h3>{labels.ratio}</h3>
        <div className="pano-review__actions">
          {([[1,1],[3,2],[16,9],[2,1],[3,1],[4,1]] as const).map(([w,h]) => {
            const size = Math.floor(Math.min(result.crop.width / w, result.crop.height / h))
            const cw = size * w, ch = size * h
            return <button key={w + ':' + h} disabled={!size} aria-pressed={crop === manual && crop.width === cw && crop.height === ch}
              onClick={() => { remember(); fit(); setManual({ x: result.crop.x + Math.floor((result.crop.width - cw) / 2),
                y: result.crop.y + Math.floor((result.crop.height - ch) / 2), width: cw, height: ch }) }}>{w}∶{h}</button>
          })}
        </div>
        <div className="pano-review__actions"><button aria-pressed={crop !== manual} onClick={() => { remember(); fit(); setManual(undefined) }}>{labels.automatic}</button></div>
        <h3>{crop === manual ? labels.manual : labels.automatic}</h3>
        <strong>{dims}</strong><p>{ratio}</p>
      </>}
      {mode === 'optimize' && <>
        {[[labels.initial,total],[labels.result,total - removed.length]].map(([label,n]) =>
          <div key={label}><h3>{label}</h3><strong>{n} {unit}</strong> · {formatTimelapseVideoSeconds(time(Number(n)))}</div>)}
        <div className="pano-review__actions">
          {removed.length ? <button onClick={() => { remember(); fit(); setRemoved([]) }}>{labels.restore}</button> :
            base.removals.length ? <button onClick={() => { remember(); fit(); setRemoved(base.removals) }}>
              {labels.reduce} {base.removals.length} {unit} · −{formatTimelapseVideoSeconds(time(total) - time(total - base.removals.length))}
            </button> : labels.keep}
        </div>
        <h3>{labels.rows}</h3><strong>{rows.join(' + ')}</strong>
        {(removed.length > 0 || base.removals.length > 0) && <p>{labels.limit}</p>}
      </>}
      {group==='assemble' && <div className="pc-switch pc-overlays">
        <button aria-pressed={showFrames} onClick={()=>setFrames(!showFrames)}>{labels.frames}</button>
        <button aria-pressed={heatmap} onClick={()=>setHeatmap(!heatmap)}>{labels.coverage}</button>
      </div>}
      {mode==='crop' && hasCrop && <>
        <NumberField label={labels.mp} value={value.sensorMp} min={1} max={500} unit="MP" update={sensorMp=>{if(recipe) edit({...recipe,sensorMp}); else {remember();setClassicMp(sensorMp)}}}/>
        <p>{labels.estimate} <b>{estimatedMp.toFixed(1)} MP</b><br/>{labels.pixelsHint}</p>
      </>}
      {!hasCrop && <p className="pano-review__warning">{excessive?labels.excess:!grids.length?labels.noSky:labels.empty}</p>}
    </aside>}
    <footer>
      <span className="pano-review__summary"><Icon name="coverage"/><span>{total - removed.length} {unit}</span>
        <Icon name="clock"/><span>{formatTimelapseVideoSeconds(duration(grids))}</span></span>
      <span className="pano-review__dimensions">{strip[baseProjection(projection)]} · {dims} · {ratio}</span>
      <div>
        <button aria-pressed={grid} aria-label={labels.grid} title={labels.grid} onClick={() => setGrid(!grid)}><Icon name="grid"/></button>
        <button disabled={(zoom === 1 && mode!=='projection') || (mode !== 'projection' && mode !== 'crop')} aria-pressed={hand} aria-label={labels.pan} title={labels.pan} onClick={() => setHand(!hand)}><Icon name="pan"/></button>
        <button disabled={zoom === 1} aria-label={labels.zoomOut} onClick={() => changeZoom(0.8)}><Icon name="minus"/></button>
        <output>{Math.round(zoom * 100)}%</output>
        <button disabled={developing || zoom >= 8} aria-label={labels.zoomIn} onClick={() => changeZoom(1.25)}><Icon name="plus"/></button>
        <button aria-label={labels.fit} title={labels.fit} onClick={fit}><Icon name="fit"/></button>
      </div>
    </footer>
  </section>
}
