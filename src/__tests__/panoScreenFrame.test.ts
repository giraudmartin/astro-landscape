import { describe, expect, it } from 'vitest'
import { fitScreenGrid } from '../panoGridFit'
import { frameBox, frameKey, frameScale, screenTarget } from '../panoScreenFrame'
import { projectSky, rad, skyAt } from '../panoProjection'
import { perspectiveFovDeg } from '../stelProjector'
import { DEFAULT_PANORAMA_PLAN, gridForRectangle } from '../panorama'
import { wrapAz } from '../panoComposition'

describe('3D panorama rectangle',()=>{
  const width=1300,height=800,fov=90
  const view={projection:'stereographic' as const,centerAzDeg:359,centerTan:70*rad,
    pxPerDeg:height*rad/(2*Math.tan(perspectiveFovDeg(fov)*rad/2)),originShift:0}
  it('covers the whole screen rectangle across north at high elevation',()=>{
    const box={left:300,right:1000,top:320,bottom:680}
    const target=screenTarget(box,width,height,359,70,fov)
    expect(target.yaw).toBeCloseTo(359)
    expect(target.span).toBeLessThan(180)
    for(let x=300;x<=1000;x+=10)for(let y=320;y<=680;y+=20){
      const {az,alt}=skyAt(view,width,height,x,y)
      expect(Math.abs(wrapAz(az-target.yaw+180)-180)).toBeLessThanOrEqual(target.span/2+.001)
      expect(alt).toBeLessThanOrEqual(target.high+.001)
      expect(alt).toBeGreaterThanOrEqual(target.low-.001)
    }
  })
  it('identifies a zenith inside the frame even when no corner reaches it',()=>{
    const {y}=projectSky(view,width,height,359,90)
    const target=screenTarget({left:500,right:800,top:y-30,bottom:y+70},width,height,359,70,fov)
    expect(target.span).toBe(360)
    expect(target.high).toBe(90)
  })
})

describe('rectangle shortcut for the standard panorama grid',()=>{
  it('uses the current overlap on both axes and rounds up only when necessary',()=>{
    expect(gridForRectangle(88,66,40,30,40)).toEqual({columns:3,rows:3})
    expect(gridForRectangle(88.01,66.01,40,30,40)).toEqual({columns:4,rows:4})
    expect(gridForRectangle(88,66,40,30,70)).toEqual({columns:5,rows:5})
  })
  it('uses the same minimum and maximum as the steppers',()=>{
    expect(gridForRectangle(5,3,40,30,40)).toEqual({columns:1,rows:1})
    expect(gridForRectangle(360,180,40,30,40)).toEqual({columns:14,rows:9})
  })
})

describe('optical coverage of the drawn rectangle',()=>{
  const h=2*Math.atan(12/35)/rad,v=2*Math.atan(18/35)/rad
  const box=(w:number,t:number)=>({left:650-w/2,right:650+w/2,top:400-t/2,bottom:400+t/2})
  it('replaces seven nominal columns with one verified portrait at +75°',()=>{
    const rect=box(242,231)
    const target=screenTarget(rect,1300,800,218,75,90)
    expect(gridForRectangle(target.span,target.high-target.low,h,v,34)).toEqual({columns:7,rows:1})
    expect(fitScreenGrid(rect,1300,800,218,75,90,h,v,34)).toMatchObject({columns:1,rows:1,verified:true})
  })
  it('accepts a single sensor even when the frame surrounds a pole',()=>{
    for(const pitch of [-89,89]){
      expect(fitScreenGrid(box(210,210),1300,800,359,pitch,90,h,v,34)).toMatchObject({columns:1,rows:1,verified:true})
    }
  })
  it.each([[30,500,450],[55,800,400],[0,800,400]])('covers the actual rectangle at pitch %d',(pitch,w,t)=>{
    const grid=fitScreenGrid(box(w,t),1300,800,359,pitch,90,h,v,40)
    expect(grid.verified).toBe(true)
    if(pitch===55)expect(grid.columns*grid.rows).toBeLessThan(14)
    const view={projection:'stereographic' as const,centerAzDeg:359,centerTan:pitch*rad,
      pxPerDeg:800*rad/(2*Math.tan(perspectiveFovDeg(90)*rad/2)),originShift:0}
    let missed=0
    for(let i=0;i<=100;i++)for(let j=0;j<=100;j++){
      const {az,alt}=skyAt(view,1300,800,650+w*(i/100-.5),400+t*(j/100-.5))
      let inside=false
      for(let c=0;c<grid.columns;c++)for(let r=0;r<grid.rows;r++){
        const a=(az-grid.yaw-(c-(grid.columns-1)/2)*h*.6)*rad
        const tilt=(grid.pitch+((grid.rows-1)/2-r)*v*.6)*rad
        const b=alt*rad,z=Math.cos(a)*Math.cos(b)
        const depth=z*Math.cos(tilt)+Math.sin(b)*Math.sin(tilt)
        if(Math.abs(Math.cos(b)*Math.sin(a))<=depth*12/35 &&
          Math.abs(Math.sin(b)*Math.cos(tilt)-z*Math.sin(tilt))<=depth*18/35)inside=true
      }
      if(!inside)missed++
    }
    expect(missed).toBe(0)
  })
})

describe('reopening a panorama in the viewfinder', () => {
  const plan = { ...DEFAULT_PANORAMA_PLAN, columns: 2, rows: 2 }
  const center = { yaw: 359, pitch: 10 }
  const scale = frameScale(800, 90)
  const drawnFrame = { geometry: frameKey(plan, 30, 20, center.pitch), width: 400*scale, height: 240*scale }

  it('scales a drawn selection with the viewport and tracks north continuously', () => {
    const rect = frameBox({ ...plan, drawnFrame }, 30, 20, center, 800, 400, 1, 10, 90)
    expect(rect.right - rect.left).toBeCloseTo(200)
    expect(rect.bottom - rect.top).toBeCloseTo(120)
    expect((rect.left + rect.right)/2).toBeLessThan(400)
  })

  it('uses the new grid after a manual edit and keeps all handles reachable', () => {
    const changed = { ...plan, columns: 14 }
    const rect = frameBox({ ...changed, drawnFrame }, 30, 20, center, 390, 844, 1, 10, 60)
    expect(rect).toEqual(frameBox(changed, 30, 20, center, 390, 844, 1, 10, 60))
    expect(rect.left).toBeGreaterThan(0)
    expect(rect.right).toBeLessThan(390)
    expect(rect.bottom).toBeGreaterThan(rect.top)
  })
})
