import { describe, it, expect } from 'vitest'
import { stackPlan, stackMask, focusPlan } from '../photoPlanning'
import { timelapseRuleOf500PoseS } from '../timelapse'
import { blurCoefficients, focusTargets, initialFocus, nearestTerrainDepth, skyFocus } from '../terrainFocus'

describe('field planning', () => {
  it('rates the sky at infinity using the sharpest selected focus plane', () => {
    const {hyper} = focusPlan(20, 2.8, 1, 2)
    const sky = (...targets:number[]) => skyFocus({focal:20, hyper, targets})
    expect(sky(2).level).toBe('soft')
    expect(sky(hyper)).toEqual({ratio:1,level:'borderline'})
    expect(sky(10).level).toBe('sharp')
    expect(sky(2,Infinity)).toEqual({ratio:0,level:'sharp'})
  })
  it('finds the nearest ground even on the frame edge and ignores sky', () => {
    expect(nearestTerrainDepth((u,v) => v < .5 ? 0 : 7 - u - v)).toBe(5)
  })
  it('does not suggest a focus stack for a sky-only frame', () => {
    const nearest = nearestTerrainDepth(() => 0)
    expect(focusTargets({ ...initialFocus, mode:'stack', nearest }, focusPlan(50, 7, 1, nearest))).toEqual([])
  })
  it('corrects the 500 rule for crop', () => {
    expect(timelapseRuleOf500PoseS(20, 1)).toBe(25)
    expect(timelapseRuleOf500PoseS(20, 1.6)).toBe(15.625)
  })
  it('counts gaps only between frames', () => {
    expect(stackPlan(16, 10, 12)).toEqual({ span: 180, duration: 190, integration: 160, gain: 4 })
  })
  it('estimates the sky shared with the first frame', () => {
    const frame = {lat: 0, yaw: 0, pitch: 90, roll: 0, vfov: 40, stereo: true}
    expect(stackMask(frame, 1.5, 16, 0)).toMatchObject({retained:1, crop:{x:0,y:0,scale:1}})
    const result = stackMask(frame, 1.5, 16, 600)
    expect(result.retained).toBeLessThan(1)
    expect(result.retained).toBeGreaterThan(0.9)
    expect(stackMask(frame, 1.5, 16, 1200).retained).toBeLessThan(result.retained)
  })
  it('keeps the proposed crop inside the shared area for both mounts and orientations', () => {
    const frame = {lat:45, yaw:130, pitch:28, roll:25, vfov:50, stereo:false}
    for (const aspect of [1.5, 2/3]) for (const span of [-3600,3600]) {
      const {crop, pixels, width, height, retained} = stackMask(frame, aspect, 32, span)
      expect(crop.scale).toBeGreaterThan(0.4)
      expect(crop.scale**2).toBeLessThanOrEqual(retained)
      let lost = 0
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const u = (x+.5)/width - crop.x, v = (y+.5)/height - crop.y
        if (u >= 0 && v >= 0 && u < crop.scale && v < crop.scale && pixels[4*(y*width+x)+3]) lost++
      }
      expect(lost).toBe(0)
    }
  })
  it('uses the opposite apparent motion for landscape on a tracker', () => {
    const frame = {lat: 0, yaw: 0, pitch: 90, roll: 0, vfov: 40, stereo: true}
    const sky = stackMask(frame, 1.5, 16, 600)
    const land = stackMask(frame, 1.5, 16, -600)
    expect(sky.retained).toBeCloseTo(land.retained)
    const left = 4 * (sky.width * 80 + 1) + 3
    expect(sky.pixels[left]).not.toBe(land.pixels[left])
  })
  it('matches thin lens depth limits at hyperfocal and infinity', () => {
    const {hyper} = focusPlan(50, 7, 1, 2)
    const [a,b] = blurCoefficients(50, hyper, hyper)
    expect(a).toBeCloseTo(1)
    expect(Math.abs(a - b/(hyper/2))).toBeCloseTo(1)
    expect(blurCoefficients(50, hyper, Infinity)).toEqual([0, hyper - 0.05])
  })
  it('covers the foreground to infinity with the selected focus planes', () => {
    const plan = focusPlan(50, 7, 1, 2)
    const settings = { ...initialFocus, mode:'stack' as const }
    expect(focusTargets({...settings,step:1},plan)).toEqual([plan.distances[1]])
    const targets = focusTargets(settings, plan)
    expect(targets.length).toBe(4)
    for (let z=2; z<1e5; z*=1.02) {
      expect(targets.some(d => {
        const [a,b] = blurCoefficients(50, plan.hyper, d)
        return Math.abs(a-b/z) <= 1.00001
      })).toBe(true)
    }
  })
  it('covers close subjects with increasing focus distances', () => {
    const result = focusPlan(20, 2.8, 1, 1)
    expect(result.hyper).toBeCloseTo(4.782)
    expect(result.distances[0]).toBeGreaterThan(1)
    expect(result.complete).toBe(true)
    expect(focusPlan(20, 2.8, 1, 10).distances).toEqual([])
    expect(focusPlan(200, 2.8, 1, 0.1).complete).toBe(false)
  })
})
