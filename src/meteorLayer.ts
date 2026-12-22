import { AdditiveBlending, Camera, CanvasTexture, LinearFilter, Mesh, PlaneGeometry, Scene,
  ShaderMaterial, type Vector3, type WebGLRenderer } from 'three'
import { projectSky } from './panoProjection'
import { stripClip, type PanoStripView } from './panoStripView'
import { stelProjectEye } from './stelProjector'
import { direction, drawTrack, makeTracks, marker, trackDuration, type ProjectMeteor, type Track } from './meteorTracks'
import type { showerAt } from './meteorShowers'

export type MeteorSettings = ReturnType<typeof showerAt> & { name:string, density:number, frequency:number }

// Illustrative full-sky track budgets, independent of the estimated hourly rate.
const trackCount = (s:MeteorSettings) => s.rate>0 ? [0,80,240,480][s.density] ?? 0 : 0

export function createMeteorLayer(host:HTMLElement, wake:()=>void) {
  const canvas = document.createElement('canvas')
  canvas.className = 'celestial-sky-marker-layer'
  canvas.style.mixBlendMode = 'screen'
  const ctx = canvas.getContext('2d')!
  // The main viewport retains terrain depth. Draw the sky texture at the far
  // plane so even a halo or a partial streak is clipped at the actual ridge.
  const texture = new CanvasTexture(canvas)
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  const scene = new Scene()
  const camera2D = new Camera()
  const quad = new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({
    transparent:true, depthWrite:false, depthTest:true, blending:AdditiveBlending,
    uniforms:{ meteors:{value:texture} },
    vertexShader:'varying vec2 v; void main(){v=uv; gl_Position=vec4(position.xy,1.,1.);}',
    fragmentShader:'uniform sampler2D meteors; varying vec2 v; void main(){gl_FragColor=texture2D(meteors,v);}',
  }))
  quad.frustumCulled=false
  scene.add(quad)
  let settings:MeteorSettings | null = null
  let project:ProjectMeteor = () => null
  let latest:Parameters<typeof view> | undefined
  let lastView = ''
  let lastRefresh = 0
  let width = 0, height = 0
  let frame = 0, timer = 0
  let tracks:Track[] = []
  const live:{ track:Track, time:number }[] = []

  function draw() {
    if (!settings || !width) return
    const { altitudeDeg, azimuthDeg, name, speed, density } = settings
    const radiant = direction(altitudeDeg,azimuthDeg)
    ctx.clearRect(0,0,width,height)
    texture.needsUpdate = true
    if (altitudeDeg <= 0) return
    ctx.globalCompositeOperation = 'lighter'
    if (density) {
      const count = trackCount(settings)
      for (let i=0;i<count;i++) drawTrack(ctx,project,radiant,tracks[i],speed)
    } else {
      const now = performance.now()
      while (live.length && now-live[0].time>1000*(trackDuration(live[0].track,speed)+.65)) live.shift()
      for (const item of live) drawTrack(ctx,project,radiant,item.track,speed,(now-item.time)/1000)
    }
    ctx.globalCompositeOperation = 'source-over'
    marker(ctx, project(radiant), name)
  }
  function animate() {
    draw()
    if (!latest?.[2]) wake()
    frame = live.length ? requestAnimationFrame(animate) : 0
  }
  function schedule() {
    if (!settings || settings.density || settings.rate < .0001) return
    const delay = -Math.log(1-Math.random()) * 60000/(settings.rate*settings.frequency)
    timer = window.setTimeout(() => {
      if (!document.hidden && delay < 2e9) {
        live.push({track:makeTracks(1,1+Math.floor(Math.random()*1e9))[0],time:performance.now()})
        if (!frame) animate()
      }
      schedule()
    }, Math.min(delay,2e9))
  }
  function set(next:MeteorSettings|null) {
    const reset = next?.name!==settings?.name || next?.density!==settings?.density || !next?.rate
    settings = next
    lastView = ''
    clearTimeout(timer)
    if (reset) {
      cancelAnimationFrame(frame)
      frame = 0
      live.length = 0
    }
    wake()
    if (!next) { canvas.remove(); return }
    if (!canvas.parentNode) {
      canvas.style.visibility = 'hidden'
      host.appendChild(canvas)
    }
    const count = trackCount(next)
    if (tracks.length<count) tracks = makeTracks(count, 427)
    if (latest) view(...latest)
    schedule()
  }
  function view(camera:Camera, fov:number, strip:PanoStripView|null, blocked?:(dir:Vector3)=>boolean) {
    latest = [camera,fov,strip,blocked]
    if (!settings) return
    width = host.clientWidth
    height = host.clientHeight
    if (!width || !height) return
    const scale = Math.min(devicePixelRatio,2)
    // Keep a static composite while the background redraws (water, aurora).
    const key = [width,height,scale,fov,...camera.position.toArray(),...camera.quaternion.toArray(),
      strip ? JSON.stringify(strip) : ''].join(',')
    // Periodically recheck terrain as finer elevation tiles arrive.
    const now = performance.now()
    if (key===lastView && (!strip || now-lastRefresh<750)) return
    lastView = key
    lastRefresh = now
    if (canvas.width!==Math.round(width*scale) || canvas.height!==Math.round(height*scale)) {
      canvas.width = Math.round(width*scale)
      canvas.height = Math.round(height*scale)
      ctx.setTransform(scale,0,0,scale,0,0)
    }
    canvas.style.clipPath = strip ? stripClip(strip,width,height) : ''
    canvas.style.visibility = strip ? 'visible' : 'hidden'
    const inverse = camera.quaternion.clone().invert()
    project = dir => {
      if (dir.y<=0) return null
      let x:number, y:number
      if (strip) {
        const p = projectSky(strip,width,height,Math.atan2(dir.x,-dir.z)*180/Math.PI, Math.asin(dir.y)*180/Math.PI)
        if (!p.visible) return null
        x=p.x
        y=p.y
      } else {
        const eye = dir.clone().applyQuaternion(inverse)
        eye.z *= -1
        const p = stelProjectEye(eye,fov,width/height)
        if (!p) return null
        x=(1+p.ndcX)*width/2
        y=(1-p.ndcY)*height/2
      }
      if (x < -40 || x > width+40 || y < -40 || y > height+40 || blocked?.(dir)) return null
      return {x,y}
    }
    draw()
  }
  function render(renderer:WebGLRenderer, camera:Camera, fov:number) {
    if (!settings) return
    view(camera,fov,null)
    if (!width || !height || settings.altitudeDeg<=0) return
    const clear = renderer.autoClear
    renderer.autoClear = false
    try { renderer.render(scene,camera2D) }
    finally { renderer.autoClear = clear }
  }
  function dispose() {
    set(null)
    quad.geometry.dispose()
    quad.material.dispose()
    texture.dispose()
  }
  return { set, view, render, dispose }
}
