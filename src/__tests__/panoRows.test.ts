import { loadAppSettings } from '../appSettings'
import { expect, it, vi } from 'vitest'
import { classicRows } from '../panorama'
import { analyzePano, type PlanGeometry } from '../panoAnalysis'
import { gridCount, classicGrid, compositionGrids, duration, fieldSheet, shotCount, shotList, initialComposition } from '../panoComposition'
import { gridTypes } from '../panoRows'
import { sensorOverlap } from '../panoOptics'

const camera={focal:35,overlap:40,pose:20,interval:30,tracking:false,utc:0}
const h=360/Math.PI*Math.atan(12/35),v=360/Math.PI*Math.atan(18/35)
const plan:PlanGeometry={h,v,pitch:70,yaw:173,columns:9,rows:2,overlapPercent:40,projection:'stereographic'}

it('matches the 35 mm portrait comparison and preserves the end bearings without roll',()=>{
  const results=gridTypes.map(gridType=>{
    const g=classicGrid({...plan,gridType},camera,[])
    const shots=shotList([g])
    expect(shots).toHaveLength(shotCount([g]))
    expect(fieldSheet([g],45,6).split('\r\n')).toHaveLength(shots.length+1)
    for(const row of [1,2]){
      const line=shots.filter(s=>s.row===row)
      expect(line[0]!.az).toBeCloseTo(plan.yaw-4*g.dx)
      expect(line.at(-1)!.az).toBeCloseTo(plan.yaw+4*g.dx)
      for(const [i,s] of line.entries()){
        expect(s.alt).toBeCloseTo(g.top-(row-1)*g.dy)
        expect(s).not.toHaveProperty('roll')
        if(i && line.length<9)expect(sensorOverlap(s.az-line[i-1]!.az,s.alt,12/35,18/35)).toBeGreaterThanOrEqual(.4)
      }
    }
    return [shots.length,duration([g])]
  })
  expect(results).toEqual([[18,530],[13,380],[10,290]])
})

it.each(['adaptive','optimized'] as const)('keeps the horizon regular and mirrors the nadir in %s',gridType=>{
  const p={...plan,gridType}
  expect(classicRows(p,h,v,0)).toBeUndefined()
  expect(classicRows(p,h,v,-70)).toEqual(classicRows(p,h,v,70)?.reverse())
})

it.each(['adaptive','optimized'] as const)('covers the whole composed 360° field with snake order in %s',gridType=>{
  const recipe=initialComposition(plan,35,0,20,30)
  recipe.target={yaw:359,span:360,low:12,high:90}
  recipe.gridType=gridType
  const grids=compositionGrids(recipe)
  const g=grids[0]!
  expect(shotCount(grids)).toBeLessThan(g.columns*g.rows)
  const shots=shotList(grids)
  expect(shots.find(s=>s.row===2)!.col).toBe(g.sizes![1])
  expect(shots.at(-1)!.utc).toBe((shots.length-1)*30000)
  const analysis=analyzePano({...plan,projection:'equirectangular',custom:{recipe,grids}})
  expect(analysis.counts.every(n=>n>0)).toBe(true)
})

it('retains the selection after restoring settings and sums separate sky and ground cadences',()=>{
  const recipe=initialComposition(plan,35,0,20,30)
  recipe.kind='split'
  recipe.gridType='optimized'
  recipe.target={yaw:180,span:220,low:-30,high:90}
  recipe.ground={...camera,pose:65,interval:60}
  const panorama={...plan,enabled:true,gridType:recipe.gridType,editor:{
    composition:recipe,projection:'mercator',geometry:'test',yawOffset:0,pitch:0}}
  vi.stubGlobal('localStorage',{getItem:()=>JSON.stringify({immersive:{panorama}})})
  try{
    const loaded=loadAppSettings().immersive.panorama
    expect(loaded.gridType).toBe('optimized')
    expect(loaded.editor?.composition?.gridType).toBe('optimized')
    const layers=compositionGrids(loaded.editor!.composition!)
    const sky=layers.find(g=>g.layer==='sky')!
    const ground=layers.find(g=>g.layer==='ground')!
    expect(gridCount(sky)).toBeLessThan(sky.columns*sky.rows)
    expect(duration(layers)).toBe(gridCount(ground)*65+gridCount(sky)*30-10)
  } finally { vi.unstubAllGlobals() }
})
