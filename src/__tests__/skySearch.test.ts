import { describe, expect, it } from 'vitest'
import { SOLAR_SYSTEM_OBJECTS, objectHorizontalAt } from '../celestialObjects'
import { inDirection, searchPreview } from '../skySearch'

const site = { lat:44.1, lon:6.23, elevationM:450 }
const utc = Date.parse('2026-08-12T20:30Z')
const bodies = SOLAR_SYSTEM_OBJECTS.map(object=>({object,matchedOn:''}))

describe('sky search preview',()=>{
  it('splits the compass into four disjoint sectors across north',()=>{
    for (const [az,expected] of [[359,1],[0,1],[45,2],[135,3],[225,4],[315,1]] as const) {
      expect([1,2,3,4].filter(s=>inDirection(az,s))).toEqual([expected])
      expect(inDirection(az,0)).toBe(true)
    }
  })
  it('keeps the typed order and computes the bearing at the given instant',()=>{
    const result = searchPreview(bodies,null,site,utc,0,null)
    expect(result.featured).toBeNull()
    expect(result.hits.map(h=>h.object)).toEqual(SOLAR_SYSTEM_OBJECTS.slice(0,12))
    expect(result.hits[0]!.position).toEqual(objectHorizontalAt(bodies[0]!.object,site.lat,site.lon,site.elevationM,utc))
  })
  it('does not promote a hidden target and keeps history accessible',()=>{
    const ids = ['body:jupiter','body:moon']
    const day = Date.parse('2026-08-12T12:00Z')
    const visible = searchPreview(bodies,ids,site,day,0,null)
    expect(visible.featured?.position?.altitudeDeg).toBeGreaterThan(0)
    const hidden = searchPreview(bodies,ids,site,day,0,new Float32Array(360).fill(90))
    expect(hidden.featured).toBeNull()
    expect(hidden.hits.map(h=>h.object.id)).toEqual(ids)
  })
})
