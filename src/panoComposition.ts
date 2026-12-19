import { classicRows, panoramaCoverageDeg, panoramaCaptureDurationS, panoramaRowStepDeg, panoramaStepDeg, panoramaTopRowPitch } from './panorama'
import { rowSizes, rowOffset, type GridType } from './panoRows'
import { rad } from './panoProjection'
import type { PlanGeometry } from './panoAnalysis'

export function initialComposition(original:PlanGeometry,focal:number,utc:number,pose:number,interval:number,classicMp=24):Composition {
    const sky = {focal,utc,pose,interval,overlap:original.overlapPercent,tracking:false}
    const height = Math.min(180,panoramaCoverageDeg(original.v,original.rows,original.overlapPercent))
    const low = Math.max(-90,Math.min(90-height,original.pitch-height/2))
    return { gridType:original.gridType, target: { yaw:wrapAz(original.yaw),span:Math.min(360,panoramaCoverageDeg(original.h,original.columns,original.overlapPercent)),
      low,high:low+height }, kind:'single',sky,ground:{...sky,utc:utc-3600000},blend:6,seam:0,snake:true,sensorMp:classicMp,
      sensorW:2*focal*Math.tan(original.h*rad/2),sensorH:2*focal*Math.tan(original.v*rad/2) }
}

export type PanoLayer = 'sky' | 'ground' | 'classic'
export type Target = { yaw: number; span: number; low: number; high: number }
export type Exposure = { focal: number; overlap: number; pose: number; interval: number; utc: number; tracking: boolean }
export type Composition = {
  gridType?: GridType
  target: Target
  kind: 'single' | 'split' | 'sky'
  sky: Exposure
  ground: Exposure
  seam: number
  blend: number
  profile?: number[]
  snake: boolean
  sensorMp: number
  // Effective sensor dimensions, including orientation and crop factor.
  sensorW: number
  sensorH: number
}
export type ShotGrid = Exposure & {
  sizes?: number[]
  layer: PanoLayer; h: number; v: number; yaw: number; pitch: number; rows: number; columns: number
  dx: number; dy: number; top: number; snake: boolean; omitted: number[]
}
export const wrapAz = (n: number) => ((n % 360) + 360) % 360
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const valid = (n: unknown, min: number, max: number) => typeof n === 'number' && n >= min && n <= max

export function readComposition(raw: unknown): Composition | undefined {
  const c = raw as Composition
  const t = c?.target
  if(c?.gridType!==undefined && !['regular','adaptive','optimized'].includes(c.gridType))return
  if (!t || !valid(t.yaw,0,360) || !valid(t.span,1,360) || !valid(t.low,-90,89) ||
      !valid(t.high,t.low+1,90) || !['single','sky','split'].includes(c.kind) ||
      !valid(c.seam,-80,80) || !valid(c.blend,0,30) || !valid(c.sensorMp,1,500) ||
      !valid(c.sensorW,1,40) || !valid(c.sensorH,1,40) || typeof c.snake !== 'boolean') return
  if (c.profile !== undefined && (!Array.isArray(c.profile) || c.profile.length !== 360 ||
    !c.profile.every(n => valid(n,-90,90)))) return
  for (const e of [c.sky,c.ground]) {
    if (!e || !valid(e.focal,14,1200) || !valid(e.overlap,5,70) || !valid(e.pose,0.01,86400) ||
        !valid(e.interval,0,86400) || !valid(e.utc,0,864000000000000) || typeof e.tracking !== 'boolean') return
  }
  const n=shotCount(compositionGrids(c))
  return n>0 && n<=maxShots ? c : undefined
}

export function seamAt(c: Composition, az: number) {
  const i = Math.floor(wrapAz(az))
  const f = wrapAz(az) - i
  return c.seam + (c.profile ? c.profile[i]! * (1-f) + c.profile[(i+1)%360]! * f : 0)
}
export function classicGrid(p: PlanGeometry, camera: Exposure, omitted: number[]): ShotGrid {
  const dy = panoramaRowStepDeg(p.v,p.overlapPercent,p.rows)
  return { ...camera, ...p, sizes:p.sizes??classicRows(p,p.h,p.v,p.pitch), layer:'classic', dx: panoramaStepDeg(p.h,p.overlapPercent), dy,
    top: panoramaTopRowPitch(p.pitch,p.rows,dy), snake:false, omitted }
}

// Bound a level azimuth/altitude rectangle inside a perspective sensor.
// Off the central meridian, atan2(sin alt, cos alt * cos delta) bends the
// latitude line towards the pole. Reserve its maximum displacement.
function grid(c: Composition, layer: PanoLayer, low: number, high: number): ShotGrid {
  const e = layer === 'ground' ? c.ground : c.sky
  const h = 2*Math.atan(c.sensorW/(2*e.focal))/rad
  const v = 2*Math.atan(c.sensorH/(2*e.focal))/rad
  const half = Math.atan(Math.tan(h*rad/2)*Math.cos(v*rad/2))
  const cos = Math.cos(half)
  const bend = Math.asin((1-cos)/(1+cos))/rad
  const safeH = 2*half/rad
  const safeV = Math.max(v*0.4, v-2*bend)
  const count = (span: number, field: number, step: number) =>
    1 + Math.ceil(Math.max(0,span-field)/Math.min(field,step))
  const { span, yaw } = c.target
  const stride = Math.min(safeH,panoramaStepDeg(h,e.overlap))
  const columns = span===360 ? Math.ceil(360/stride) : count(span,safeH,stride)
  const rows = count(high-low,safeV,panoramaStepDeg(v,e.overlap))
  // Distribute a complete turn evenly so the last pair also overlaps.
  const dx = columns === 1 ? 0 : (span===360 ? 360/columns : (span-safeH)/(columns-1))
  const dy = rows === 1 ? 0 : (high-low-safeV)/(rows-1)
  const pitch = (low+high)/2
  const g={ ...e, layer,h,v,columns,rows,dx,dy,pitch,yaw,top:pitch+(rows-1)*dy/2,snake:c.snake,omitted:[] }
  return {...g,sizes:rowSizes(c.gridType,g,e.overlap,low,high)}
}

export function compositionGrids(c: Composition): ShotGrid[] {
  const { low, high, yaw, span } = c.target
  if (c.kind === 'single') return [grid(c,'classic',low,high)]
  let bottom = 90, top = -90
  // Interpolation is piecewise linear. Test the endpoints and each knot,
  // including those on the far side of the north seam.
  const west=yaw-span/2, east=yaw+span/2
  for (let i=Math.floor(west); i<=Math.ceil(east); i++) {
    const seam = seamAt(c,clamp(i,west,east))
    bottom = Math.min(bottom,seam)
    top = Math.max(top,seam)
  }
  const grids: ShotGrid[] = []
  const skyLow = Math.max(low,bottom-c.blend/2)
  const groundHigh = Math.min(high,top+c.blend/2)
  if (skyLow < high) grids.push(grid(c,'sky',skyLow,high))
  if (c.kind === 'split' && groundHigh > low) grids.push(grid(c,'ground',low,groundHigh))
  return grids.sort((a,b)=>a.utc-b.utc)
}
export const gridCount = (g: ShotGrid) => (g.sizes?.reduce((a,b)=>a+b,0) ?? g.columns*g.rows)-g.omitted.length
export const gridDuration = (g: ShotGrid) => panoramaCaptureDurationS(gridCount(g),g.pose,g.interval)
export const shotCount = (grids: ShotGrid[]) => grids.reduce((s,g)=>s+gridCount(g),0)
export const duration = (grids: ShotGrid[]) => grids.reduce((s,g)=>s+gridDuration(g),0)
export const maxShots = 720
export function shotList(grids: ShotGrid[]) {
  const shots = []
  if (shotCount(grids)>maxShots) return []
  for (const g of grids) {
    let n=0
    for (let r=0;r<g.rows;r++) for (let j=0;j<g.columns;j++) {
      const size=g.sizes?.[r]??g.columns
      if(j>=size)break
      const col = g.snake && r%2 ? size-1-j : j
      if (g.omitted.includes(r*g.columns+col)) continue
      shots.push({ grid:g, row:r+1, col:col+1, az:wrapAz(g.yaw+rowOffset(col,size,g.columns,g.dx)),
        alt:g.top-r*g.dy, utc:g.utc+n++*1000*Math.max(g.pose,g.interval) })
    }
  }
  return shots
}

export function fieldSheet(grids: ShotGrid[], lat:number, lon:number) {
  const header = 'id,layer,row,column,utc,latitude,longitude,azimuth_deg,altitude_deg,focal_mm,pose_s,interval_s,overlap_pct,tracking'
  return [header,...shotList(grids).map(({grid:g,row,col,utc,az,alt},i) =>
    [i+1,g.layer,row,col,new Date(utc).toISOString(),lat,lon,az.toFixed(3),alt.toFixed(3),g.focal,g.pose,
      Math.max(g.pose,g.interval),g.overlap,g.tracking].join(','))].join('\r\n')
}


/** Smallest clockwise arc enclosing a north-up map rectangle, relative to the tripod. */
export function sectorFromRect(x1:number,y1:number,x2:number,y2:number) {
  if(Math.min(x1,x2)<=0&&Math.max(x1,x2)>=0&&Math.min(y1,y2)<=0&&Math.max(y1,y2)>=0) {
    return {yaw:0,span:360}
  }
  const angles=[x1,x2].flatMap(x=>[y1,y2].map(y=>wrapAz(Math.atan2(x,-y)/rad))).sort((a,b)=>a-b)
  let gap=-1,start=0
  for(let i=0;i<angles.length;i++){
    const next=angles[i+1]??angles[0]!+360
    if(next-angles[i]!>gap) {gap=next-angles[i]!;start=next}
  }
  return {yaw:wrapAz(start+(360-gap)/2),span:Math.max(1,360-gap)}
}
