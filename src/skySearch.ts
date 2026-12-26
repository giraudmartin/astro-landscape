import { Body } from 'astronomy-engine'
import { bodyToHorizontal, objectHorizontalAt, type CelestialObject, type HorizontalPosition } from './celestialObjects'
import { horizonAltitudeAt } from './terrainHorizonProfile'

export type SkySite = { lat:number; lon:number; elevationM:number }
type Result = {object:CelestialObject; matchedOn:string; position:HorizontalPosition|null; blocked:boolean}

export function inDirection(azimuth:number, sector:number) {
  return !sector || Math.floor(((azimuth + 45) % 360) / 90) + 1 === sector
}

function nearMoon(a:HorizontalPosition, b:HorizontalPosition) {
  const rad = Math.PI/180
  const h1 = a.altitudeDeg*rad, h2 = b.altitudeDeg*rad
  return Math.sin(h1)*Math.sin(h2) + Math.cos(h1)*Math.cos(h2)*Math.cos((a.azimuthDeg-b.azimuthDeg)*rad) > Math.cos(30*rad)
}

export function searchPreview(
  candidates: {object:CelestialObject; matchedOn:string}[],
  ids: string[] | null,
  {lat,lon,elevationM}:SkySite, utc:number, sector:number, horizon:Float32Array|null,
) {
  const rows: Result[] = []
  let moon:HorizontalPosition|null = null
  for (const {object,matchedOn} of candidates) {
    const position = objectHorizontalAt(object,lat,lon,elevationM,utc)
    if (object.type==='moon') moon = position
    if (sector && (!position || !inDirection(position.azimuthDeg,sector))) continue
    const blocked = !!(position && horizon && position.altitudeDeg <= horizonAltitudeAt(horizon,position.azimuthDeg))
    rows.push({object,matchedOn,position,blocked})
    if (!ids && rows.length===12) break
  }
  if (!ids || !rows.length) return {hits:rows,featured:null}

  const light = bodyToHorizontal(Body.Sun,lat,lon,elevationM,utc).altitudeDeg
  let featured:Result|null = null
  let best = -Infinity
  for (const row of rows) {
    const {object,position,blocked} = row
    if (!position || blocked || position.altitudeDeg<=0) continue
    const deep = !object.catalogIds.body
    if ((deep && light > -12) || (object.type==='planet' && light > -6)) continue
    // Prefer a high target and downrank deep sky within 30° of the Moon.
    const glare = deep && moon && moon.altitudeDeg>0 && nearMoon(position,moon)
    const score = position.altitudeDeg - (glare ? 25 : 0) - Math.max(0,object.mag ?? 0)
    if (score>best) { best=score; featured=row }
  }
  // Keep history in its original order, even when it contains the featured object.
  const rank = (row:Result)=>row.blocked ? -90 : row.position?.altitudeDeg ?? -90
  const hits = ids.length ? ids.flatMap(id=>rows.filter(r=>r.object.id===id))
    : rows.filter(r=>r!==featured).sort((a,b)=>rank(b)-rank(a))
  return {hits,featured}
}
