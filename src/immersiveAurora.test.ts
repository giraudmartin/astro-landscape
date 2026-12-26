import { expect, it, vi } from 'vitest'
import type { WebGLRenderer } from 'three'
import { createAurora, type AuroraField } from './immersiveAurora'
import { defaultAurora } from './auroraSettings'
import { createAstroSkyDome } from './skyDome'
import { size } from './ovation'

it('shares auroral light between water and sky and drops it when disabled', () => {
  const aurora = createAurora(createAstroSkyDome())
  const render = vi.fn()
  const setRenderTarget = vi.fn()
  const saved = {}
  const renderer = {render, setRenderTarget, getRenderTarget: () => saved} as unknown as WebGLRenderer
  const update = (enabled:boolean, now:number) => aurora.update(
    {...defaultAurora, enabled}, undefined, {lat:65,lon:18}, Date.UTC(2026,11,11), -20, now, false)
  update(true, 0)
  const mirror = aurora.cloudLight(renderer)
  expect(mirror).toBeTruthy()
  expect(aurora.cloudLight(renderer)).toBe(mirror)
  expect(render).toHaveBeenCalledTimes(1)
  expect(setRenderTarget).toHaveBeenLastCalledWith(saved)
  update(true, 100)
  aurora.cloudLight(renderer)
  expect(render).toHaveBeenCalledTimes(2)
  update(false, 200)
  expect(aurora.cloudLight(renderer)).toBeNull()
  expect(render).toHaveBeenCalledTimes(2)
  aurora.dispose()
})

it('skips idle frames and disposes only resources owned by the aurora', () => {
  const sky = createAstroSkyDome()
  const aurora = createAurora(sky)
  const site = {lat:65,lon:18}
  const settings = {...defaultAurora, enabled:true, kp:9}
  const time = Date.UTC(2026,11,11)
  const released:string[] = []
  for (const [name,resource] of Object.entries({
    material:aurora.mesh.material,
    texture:aurora.mesh.material.uniforms.field.value,
    profile:sky.lightPollutionProfile, sky:sky.geometry,
  })) resource.addEventListener('dispose',()=>released.push(name))
  for (const [config,sun] of [
    [defaultAurora,-20], [settings,0], [{...settings,gain:0},-20],
    [{...settings,forecast:true},-20],
  ] as const) {
    expect(aurora.update(config,undefined,site,time,sun,0,false)).toBe(false)
    expect(aurora.mesh.visible).toBe(false)
  }
  expect(aurora.update(settings,undefined,site,time,-20,0,false)).toBe(true)
  expect(aurora.mesh.visible).toBe(true)
  aurora.dispose()
  expect(aurora.mesh.geometry).toBe(sky.geometry)
  expect(released.sort()).toEqual(['material','texture'])
})

it('crossfades live grids without moving the curtains abruptly, skips blending in captures', () => {
  const aurora = createAurora(createAstroSkyDome())
  const settings = {...defaultAurora,enabled:true,forecast:true}
  const site = {lat:64,lon:-15}
  const grid = (minute:number, value:number):AuroraField => ({
    south:false, date:new Date(Date.UTC(2026,11,9,1,minute)), observed:undefined,
    pixels:new Uint8Array(size*size).fill(value), grid:new Float32Array(360*181),
  })
  const apply = (f:AuroraField, now:number, still=false) =>
    aurora.update(settings,f,site,f.date.getTime(),-25,now,still)
  const first = grid(0,20), next = grid(5,80)
  const u = aurora.mesh.material.uniforms
  const sample = () => u.field.value.image.data[0]
  aurora.update({...settings,forecast:false},undefined,site,first.date.getTime(),-25,0,false)
  expect(u.storm.value.x).toBe(1)
  apply(first,0)
  expect(u.storm.value.toArray()).toEqual([0,0,0])
  apply(first,10000)
  const before = u.phase.value
  apply(next,10010)
  expect(u.phase.value-before).toBeCloseTo(.0016,5)
  expect(sample()).toBe(20)
  apply(next,11010)
  expect(sample()).toBe(50)
  apply(next,12010)
  expect(sample()).toBe(80)
  expect(apply(grid(10,100),13000,true)).toBe(false)
  expect(sample()).toBe(100)
  aurora.dispose()
})

it('keeps curtains moving without simulated peaks', () => {
  const aurora = createAurora(createAstroSkyDome())
  const u = aurora.mesh.material.uniforms
  const render = (peaks:boolean, now:number) => aurora.update(
    {...defaultAurora,enabled:true,peaks},undefined,{lat:69,lon:19},Date.UTC(2026,11,11),-25,now,false)
  render(true,0)
  expect(u.pulse.value).toBeGreaterThan(0)
  render(false,100)
  const phase = u.phase.value
  render(false,2000)
  expect(u.phase.value).not.toBe(phase)
  expect(u.pulse.value).toBe(0)
  expect(u.storm.value.toArray()).toEqual([0,0,0])
  expect(u.gain.value).toBe(1)
  aurora.dispose()
})
