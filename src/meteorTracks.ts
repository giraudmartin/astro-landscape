import { Vector3 } from 'three'

type Point = { x:number, y:number }
export type ProjectMeteor = (dir:Vector3) => Point | null
const rad = Math.PI / 180
export function direction(alt:number, az:number) {
  return new Vector3(Math.cos(alt*rad)*Math.sin(az*rad), Math.sin(alt*rad), -Math.cos(alt*rad)*Math.cos(az*rad))
}

// Keep the same sky when panning through a composite.
export function makeTracks(count:number, seed:number) {
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  return Array.from({length:count}, () => ({
    start: direction(Math.asin(.08+.92*rand())/rad, 360*rand()),
    length: .08+.42*rand(), brightness: .14+1.6*rand()**5, tint:rand(), peak:.55+.31*rand(),
  }))
}
export type Track = ReturnType<typeof makeTracks>[number]

// Keep short flashes legible at low frame rates. Longer tracks retain their
// speed-dependent crossing time. This is a display adjustment.
export function trackDuration(track:Track, speed:number) {
  return Math.hypot(.45,track.length*110/speed)
}

export function drawTrack(ctx:CanvasRenderingContext2D, project:ProjectMeteor, radiant:Vector3,
  track:Track, speed:number, seconds?:number) {
  const {start, length, brightness, tint, peak} = track
  const axis = radiant.clone().cross(start)
  const angle = axis.length()*length
  if (angle < .004) return
  axis.normalize()
  const duration = trackDuration(track,speed)
  const progress = seconds === undefined ? 1 : seconds/duration
  const at = (u:number) => project(start.clone().applyAxisAngle(axis, angle*u))
  const end = Math.min(1,progress)
  const head = at(end)
  const warm = speed < 45 || tint < .22
  const colors = warm ? ['255,208,156','255,245,226','255,158,105']
    : ['102,229,151','238,244,255','255,164,159']
  // One continuous gradient per visible arc avoids bright seams at the joins.
  const steps = 16
  const arc:Point[] = []
  function stroke(last:number) {
    if (arc.length<2) return
    const first = arc[0], tip = arc[arc.length-1]
    const gradient = ctx.createLinearGradient(first.x,first.y,tip.x,tip.y)
    for (let i=0;i<=24;i++) {
      const u = end*(last-(1-i/24)*(arc.length-1))/steps
      const lag = seconds === undefined ? 0 : (progress-u)*duration
      const flare = Math.exp(-(((u-peak)*(9+tint*10))**2))
      const power = brightness * Math.sin(Math.PI*u)**.65 * (.68+flare*1.35) * Math.exp(-lag*7)
      const color = colors[u<.18+.28*tint ? 0 : u<.86 ? 1 : 2]
      gradient.addColorStop(i/24,'rgba('+color+','+Math.min(1,power)+')')
    }
    ctx.beginPath()
    ctx.moveTo(first.x,first.y)
    for (const p of arc) ctx.lineTo(p.x,p.y)
    ctx.strokeStyle = gradient
    ctx.lineWidth = .65+brightness*.48
    ctx.stroke()
    ctx.globalAlpha = .09
    ctx.lineWidth *= 3
    ctx.stroke()
    ctx.globalAlpha = .035
    ctx.lineWidth *= 2
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  for (let i=0;i<=steps;i++) {
    const p = at(end*i/steps)
    const prev = arc[arc.length-1]
    if (!p || (prev && Math.hypot(p.x-prev.x,p.y-prev.y)>ctx.canvas.clientWidth*.5)) {
      stroke(i-1)
      arc.length=0
    }
    if (p) arc.push(p)
  }
  stroke(steps)
  if (head && seconds !== undefined && progress<1) {
    const intensity = brightness*Math.sin(Math.PI*progress)**.6*(1+Math.exp(-(((progress-peak)*12)**2)))
    const radius = 4+intensity*5
    const glow = ctx.createRadialGradient(head.x,head.y,0,head.x,head.y,radius)
    glow.addColorStop(0,'white')
    glow.addColorStop(.14,'rgba(255,244,218,.48)')
    glow.addColorStop(1,'rgba(215,228,255,0)')
    ctx.fillStyle = glow
    ctx.globalAlpha = Math.min(1,intensity*2)
    ctx.fillRect(head.x-radius,head.y-radius,2*radius,2*radius)
    ctx.globalAlpha = 1
  }
}

export function marker(ctx:CanvasRenderingContext2D, p:Point|null, label:string) {
  if (!p) return
  ctx.save()
  ctx.translate(p.x,p.y)
  ctx.shadowColor = '#020515'
  ctx.shadowBlur = 4
  ctx.strokeStyle = ctx.fillStyle = '#baf6e0'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.arc(0,0,2,0,Math.PI*2)
  ctx.fill()
  for(let i=0;i<8;i++){
    ctx.rotate(Math.PI/4)
    ctx.beginPath()
    ctx.moveTo(5,0)
    ctx.lineTo(i%2 ? 12 : 9,0)
    ctx.stroke()
  }
  ctx.font = '500 13px system-ui'
  ctx.textAlign = 'center'
  ctx.fillText(label,0,28)
  ctx.restore()
}
