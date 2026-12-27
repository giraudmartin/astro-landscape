import { type Quaternion, type Vector3 } from 'three'
import { HYG_BRIGHT_STARS } from './hygBrightStars'
import { j2000ToNasaMapDirection } from './celestialVectors'
import { refractSkyRay } from './skyRefraction'
import { horizonAltitudeAt } from './terrainHorizonProfile'
import { useLocale } from './i18n'

// Each pair starts with the two guide stars, in sighting order.
const north = {
  hips: [53910,54061,58001,59774,62956,65378,67301,11767,85822,82080,77055,79822,75097,72607],
  chains: [[0,1,3,2,0],[3,4,5,6],[7,8,9,10,11,12,13,10]],
}
const south = {
  hips: [61084,60718,62434,59747,71683,68702],
  chains: [[0,1],[2,3],[4,5]],
}

function prepare({hips,chains}: typeof north) {
  const rays = hips.map(hip => {
    const star = HYG_BRIGHT_STARS.find(s => s.hip === hip)!
    return j2000ToNasaMapDirection(star.raHours, star.decDeg)
  })
  return {rays, chains}
}
const patterns = [prepare(north), prepare(south)]
type Point = { x:number; y:number }

export function projectLandmarks(isSouth:boolean, sky:Quaternion, pole:Vector3,
  project:(ray:Vector3) => Point | null, profile:Float32Array | null, width:number, height:number) {
  const {rays, chains} = patterns[Number(isSouth)]
  const local = rays.map(ray => refractSkyRay(ray.clone().applyQuaternion(sky)))
  function visible(ray:Vector3) {
    const az = Math.atan2(ray.x,-ray.z)*180/Math.PI
    const ridge = profile ? horizonAltitudeAt(profile,az) : 0
    return Math.asin(ray.y)*180/Math.PI > (Number.isFinite(ridge) && ridge > -90 ? ridge : 0)
  }
  const points = local.map(ray => visible(ray) ? project(ray) : null)
  const destination = isSouth ? pole : local[7]
  const end = visible(destination) ? project(destination) : null
  const hidden = !visible(local[0]) || !visible(local[1])
  const inView = points.slice(0,2).every(p => p && p.x>=0 && p.y>=0 && p.x<=width && p.y<=height)
  // Sample the arcs in sky coordinates so wide projections and the horizon
  // don't turn the guide into a straight line across the landscape.
  function arc(a:Vector3,b:Vector3,steps:number) {
    let path = '', last:Point|null = null
    for (let i=0;i<=steps;i++) {
      const ray = a.clone().lerp(b,i/steps).normalize()
      const p = visible(ray) ? project(ray) : null
      if (p) path += (last && Math.abs(last.x-p.x)<width/2 ? 'L' : 'M')+p.x+' '+p.y
      last = p
    }
    return path
  }
  const lines = chains.map(chain => chain.slice(1).map((id,i) => arc(local[chain[i]],local[id],8)).join('')).join('')
  const guide = hidden ? '' : arc(local[1],destination,48)
  return {points,end,hidden,inView,lines,guide,width,height}
}

export function PolarLandmarks({map,south}: {map:ReturnType<typeof projectLandmarks>; south:boolean}) {
  const { t } = useLocale()
  const { points, end, lines, guide, width, height } = map
  const labels:[Point|null,string][] = [
    [end, t(south?'polar.south':'polar.polaris')],
    [points[0], south?'Gacrux':'Merak'], [points[1], south?'Acrux':'Dubhe'],
    [points[3], t(south?'polar.crux':'polar.dipper')],
    [points[south?5:12],t(south?'polar.centauri':'polar.littleDipper')],
  ]
  const used:{x:number;y:number;w:number}[] = []
  return <g className="polar-landmarks">
    <path d={lines} stroke="#c6def6" strokeOpacity=".78" />
    <path d={guide} stroke="#ffda87" strokeWidth="1.6" strokeDasharray="7 6"/>
    {points.map((p,i) => p && <circle key={i} cx={p.x} cy={p.y} r={i<2?3:2} fill="#f3f8ff"/>)}
    {end && <circle cx={end.x} cy={end.y} r="15" stroke="#ffda87"/>}
    {labels.map(([p,label],i) => {
      if (!p || p.x<0 || p.y<0 || p.x>width || p.y>height) return null
      const w = label.length*7+6, pad = i===0 ? 23 : 12
      const position = [[pad,4],[-pad-w,4],[-w/2,-pad-5],[-w/2,pad+12],
        [-w,-pad-12],[-w,pad+22],[0,-pad-12],[0,pad+22]].find(([dx,dy]) => {
        const x=p.x+dx,y=p.y+dy
        if (x<4 || x+w>width-4 || y<16 || y>height-4) return false
        if (width<760 && x+w>width-50 && Math.abs(y-height/2)<114) return false
        if (used.some(r => Math.abs(r.y-y)<18 && x<r.x+r.w+4 && x+w+4>r.x)) return false
        if (points.some(s => s && Math.abs(s.y-y+4)<12 && s.x>x-6 && s.x<x+w+6)) return false
        used.push({x,y,w})
        return true
      })
      return position && <text key={label} x={p.x+position[0]} y={p.y+position[1]}
        fill={i===0?'#ffda87':'#eef5ff'}>{label}</text>
    })}
  </g>
}
