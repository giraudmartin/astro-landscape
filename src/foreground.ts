export const humanPoses=['standing','stargazing','victory','pointing','sitting','summit','photographer','adjusting'] as const
export type Human={
  pose:typeof humanPoses[number]
  color:string
  lamp:'off'|'white'|'red'
  tilt:number
  beam:number
  anchor:'feet'|'seat'
}
function humanSettings(h?:Partial<Human>):Human{
  return {
    pose:h?.pose&&humanPoses.includes(h.pose)?h.pose:'standing',
    color:typeof h?.color==='string'&&/^#[a-f0-9]{6}$/i.test(h.color)?h.color:'#c4c5c6',
    lamp:h?.lamp==='white'||h?.lamp==='red'?h.lamp:'off',
    tilt:clamp(h?.tilt,-80,60,-10),beam:clamp(h?.beam,5,75,24),
    anchor:h?.anchor==='seat'?'seat':'feet',
  }
}
function clamp(n:unknown,min:number,max:number,fallback:number){
  return typeof n==='number'&&Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback
}

export const modelGroups = [
  {name:'people',models:['human']},
  {name:'landmarks',models:['bivouac','ringstind','banc','panneau','croix','eolienne']},
  {name:'nature',models:['sapin','arbre-mort','cactus','cairn']},
  {name:'namib',models:['namib06','namib01','namib02','namib03','namib04','namib05']},
] as const
export const catalogue=modelGroups.flatMap(group=>[...group.models])
export type BuiltInId = typeof catalogue[number]
export type LocalId = `local:${string}`
export type ModelId = BuiltInId | LocalId
export function isLocal(id:string):id is LocalId {
  return /^local:[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id)
}
export function minLiftM(model:ModelId){return isLocal(model)?-30:-5}
export const illuminated = new Set<ModelId>(['bivouac','ringstind','eolienne'])
export function isTent(id:ModelId){return id==='bivouac'||id==='ringstind'}
export type Placement = {
  id:string
  model:ModelId
  lat:number
  lon:number
  yaw:number
  scale:number
  lift:number
  light:'auto'|'on'|'off'
  power:number
  kelvin:number
  fabric?:string
  human?:Human
}

export function placement(model:ModelId, point:{lat:number;lon:number}):Placement {
  return {id:crypto.randomUUID(),model,lat:point.lat,lon:point.lon,yaw:0,scale:1,lift:0,
    ...(model==='human'?{human:humanSettings()}:{}),light:'auto',power:100,kelvin:model==='eolienne'?1800:2800}
}

export function normalizeForeground(value:unknown):Placement[] {
  if(!Array.isArray(value))return []
  const result:Placement[]=[]
  for(const item of value){
    if(!item || typeof item.model!=='string'||(!catalogue.includes(item.model as BuiltInId)&&!isLocal(item.model)) || !Number.isFinite(item.lat) ||
       !Number.isFinite(item.lon) || Math.abs(item.lat)>90 || Math.abs(item.lon)>180 ||
       typeof item.id!=='string' || !item.id || result.some(x=>x.id===item.id))continue
    result.push({id:item.id,model:item.model,
      ...(item.model==='human'?{human:humanSettings(item.human)}:{}),
      ...(isTent(item.model)&&typeof item.fabric==='string'&&/^#[a-f0-9]{6}$/i.test(item.fabric)?{fabric:item.fabric}:{}),lat:item.lat,lon:item.lon,
      yaw:clamp(item.yaw,-180,180,0),scale:item.model==='human'?clamp(item.scale,1/1.75,2.4/1.75,1):clamp(item.scale,.2,3,1),lift:clamp(item.lift,minLiftM(item.model),10,0),
      light:item.light==='off'||item.light==='on'?item.light:'auto',
      power:clamp(item.power,0,200,100),kelvin:clamp(item.kelvin,1800,9000,2800)})
    if(result.length>=24)break
  }
  return result
}

export function emission(item:Placement,altitude:number) {
  const darkness=Math.max(0,Math.min(1,-altitude/6))
  return item.power/100*(item.light==='off'?0:item.light==='on'?1:darkness)
}
