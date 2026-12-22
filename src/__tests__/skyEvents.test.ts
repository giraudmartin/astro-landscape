import { expect, it } from 'vitest'
import { inSeason, skyEvents } from '../skyEvents'

it('lists active showers and locally observable events in chronological order',()=>{
  const events = skyEvents(2026,45,6)
  expect(events.filter(e=>e.shower)).toHaveLength(7)
  const perseids = events.find(e=>e.shower?.en==='Perseids')!
  expect(inSeason(perseids,Date.UTC(2026,7,2))).toBe(true)
  expect(inSeason(perseids,Date.UTC(2026,8,2))).toBe(false)
  expect(events.some(e=>e.kind==='solar' && new Date(e.peak).toISOString().startsWith('2026-08-12'))).toBe(true)
  expect(events.some(e=>e.kind==='lunar')).toBe(true)
  expect(events.every((e,i)=>!i || events[i-1].peak<=e.peak)).toBe(true)
  expect(events.filter(e=>!e.shower).every(e=>e.altitude>0)).toBe(true)
})
