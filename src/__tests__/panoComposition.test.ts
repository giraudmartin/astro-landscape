import { describe, expect, it } from 'vitest'
import { analyzePano, coveredCrop } from '../panoAnalysis'
import { compositionGrids, duration, fieldSheet, gridCount, readComposition, seamAt,
  sectorFromRect, shotCount, shotList, type Composition } from '../panoComposition'
import { aimPanorama, DEFAULT_PANORAMA_PLAN, normalizePanoramaEditor } from '../panorama'

const camera = { focal:35, overlap:40, pose:20, interval:30, utc:Date.UTC(2026,4,16,0,42), tracking:true }
const base:Composition = {
  target:{ yaw:359, span:220, low:-35, high:70 },kind:'split',sky:camera,
  ground:{...camera, focal:24,utc:camera.utc-3600000,tracking:false},
  seam:0,blend:6,snake:true,sensorMp:24,sensorW:24,sensorH:36,
}
function analyze(recipe:Composition) {
  return analyzePano({ columns:1,rows:1,h:35,v:50,overlapPercent:40,pitch:0,yaw:recipe.target.yaw,
    projection:'equirectangular',custom:{recipe,grids:compositionGrids(recipe)} })
}

describe('panorama composition',()=>{
  it('uses the short arc across north and south and a full turn around the tripod',()=>{
    expect(sectorFromRect(-1,-1,1,-2)).toEqual({yaw:0,span:90})
    expect(sectorFromRect(1,2,-1,1)).toEqual({yaw:180,span:90})
    expect(sectorFromRect(-1,-1,1,1).span).toBe(360)
    expect(sectorFromRect(2,1,1,-1)).toEqual({yaw:90,span:90})
  })
  it('uses independent lenses, timing and snake order in the field sheet',()=>{
    const grids=compositionGrids(base)
    const [ground,sky]=grids
    expect(sky!.columns).toBeGreaterThan(ground!.columns)
    const shots=shotList(grids)
    expect(shots[sky!.columns+gridCount(ground!)]!.col).toBe(sky!.columns)
    expect(shots[sky!.columns+gridCount(ground!)]!.az).toBeCloseTo(shots[sky!.columns+gridCount(ground!)-1]!.az)
    expect(shots[0]!.utc).toBe(base.ground.utc)
    expect(shots[gridCount(ground!)]!.utc).toBe(base.sky.utc)
    expect(shots.every(s=>s.az>=0&&s.az<360&&Math.abs(s.alt)<=90)).toBe(true)
    expect(duration(grids)).toBe(shotCount(grids)*30-20)
    const csv=fieldSheet(grids,45,6)
    expect(csv.split('\r\n')).toHaveLength(shots.length+1)
    expect(csv).toContain(',24,20,30,40,false')
    expect(csv).toContain(',35,20,30,40,true')
  })
  it.each([14,24,35,85])('covers a sky and foreground rectangle with %i mm sky lens',focal=>{
    const a=analyze({...base,sky:{...camera,focal}})
    expect(a.counts.every(n=>n>0)).toBe(true)
    expect(coveredCrop(a.crop,a)).toBe(true)
  })
  it('covers a full turn including the last column without duplicating shot centres',()=>{
    const c:Composition={...base,kind:'single',target:{yaw:180,span:360,low:-90,high:90}}
    const shots=shotList(compositionGrids(c))
    expect(new Set(shots.map(s=>s.az+'_'+s.alt)).size).toBe(shots.length)
    expect(analyze(c).counts.every(n=>n>0)).toBe(true)
  })
  it('uses terrain to split the frame and excludes ground below the sky-only seam',()=>{
    const profile=Array(360).fill(10)
    profile[359]=20
    const c={...base,profile}
    expect(seamAt(c,-.5)).toBe(15)
    expect(analyze(c).counts.every(n=>n>0)).toBe(true)
    const a=analyze({...c,kind:'sky'})
    expect(a.counts[a.counts.length-1]).toBe(0)
    expect(a.crop.height).toBeLessThan(a.height)
  })
  it('rejects invalid and unbounded stored plans before 3D rendering',()=>{
    expect(readComposition({...base,profile:[0]})).toBeUndefined()
    expect(readComposition({...base,sky:{...camera,focal:1200}})).toBeUndefined()
    const edit={geometry:'a',yawOffset:0,pitch:0,projection:'equirectangular',composition:base}
    expect(normalizePanoramaEditor(JSON.parse(JSON.stringify(edit)))?.composition).toEqual(base)
  })
})


describe('repositioning a drawn panorama',()=>{
  const plan={...DEFAULT_PANORAMA_PLAN,editor:{geometry:'test',composition:base,
    projection:'mercatorOblique' as const,pitch:5,yawOffset:12}}
  it('keeps the angular extent and both exposure settings when crossing north',()=>{
    const moved=aimPanorama(plan,361,10).editor!
    expect(moved.composition?.target).toEqual({yaw:1,span:220,low:-42.5,high:62.5})
    expect(moved.composition?.sky).toEqual(base.sky)
    expect(moved.composition?.ground).toEqual(base.ground)
    expect(moved.pitch).toBe(-2.5)
    expect(plan.editor.composition.target.yaw).toBe(359)
  })
  it('stops at the poles without shrinking the frame',()=>{
    expect(aimPanorama(plan,-2,89).editor?.composition?.target).toEqual({yaw:358,span:220,low:-15,high:90})
    expect(aimPanorama(plan,2,-89).editor?.composition?.target).toEqual({yaw:2,span:220,low:-90,high:15})
  })
})
