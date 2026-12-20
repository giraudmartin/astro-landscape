import { describe, expect, it } from 'vitest'
import { PerspectiveCamera } from 'three'
import { groupDockPins } from '../DockFramings'
import { visibleTripods, tripodSites } from '../framingGroundMarker'
import type { PersonalFraming } from '../personalFramings'

const shot = { id: 'a', lat: 45, lon: 6, view: { bearingDeg: 90 } } as PersonalFraming

describe('framing markers', () => {
  it('groups projected tripods, anchors on the selection and separates on zoom', () => {
    const pins = [
      { x: 10, y: 80, shot },
      { x: 10, y: 80, shot: { ...shot, id: 'b' } },
      { x: 20, y: 80, shot: { ...shot, id: 'c' } },
    ]
    expect(groupDockPins(pins, 'b').map(g => g.ids)).toEqual([['b','a','c']])
    expect(groupDockPins(pins.map(p => ({ ...p, x: p.x * 6 })), null)
      .map(g => g.ids)).toEqual([['a','b'],['c']])
  })

  it('anchors each foot, merges overlapping sites and respects visibility', () => {
    const camera = new PerspectiveCamera(65, 1, .1, 200)
    camera.position.set(0, 4.7, 10)
    const slope = (x: number, north: number) => 3 + x * .25 + north * .3
    const sites = tripodSites([shot, { ...shot, id: 'b' }, { ...shot, id: 'c', lon: 6.00003 }])
    expect(sites.map(s => s.shots.length)).toEqual([2,1])
    const settings = { sites, activeId: 'b' }
    const pins = visibleTripods(settings, shot, camera, slope, 900, 900)
    expect(pins).toHaveLength(2)
    expect(pins[0]!.selected).toBe(true)
    for (const foot of pins[0]!.feet) expect(foot.y).toBeCloseTo(slope(foot.x, -foot.z))
    expect(visibleTripods({ ...settings, sites: [] }, shot, camera, slope, 900, 900)).toHaveLength(0)
    camera.position.z = 40
    expect(visibleTripods(settings, shot, camera, slope, 900, 900)[0]!.sites).toHaveLength(2)
    expect(visibleTripods(settings, shot, camera, (_,n) => n < -5 ? 12 : 3, 900, 900)).toHaveLength(0)
  })
})
