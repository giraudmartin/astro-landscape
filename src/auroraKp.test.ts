import { expect, test } from 'vitest'
import { kpAt } from './auroraKp'

const rows = [
  {time_tag:'2026-12-20T21:00:00',kp:4.67,observed:'estimated',noaa_scale:'G1'},
  {time_tag:'2026-12-21T00:00:00Z',kp:3,observed:'predicted',noaa_scale:null},
]
const midnight = Date.UTC(2026,11,21)

test('matches the UTC forecast instant across a Kp boundary',()=>{
  expect(kpAt(rows,midnight-1)).toMatchObject({value:4.67,status:'estimated',scale:'G1',end:midnight})
  expect(kpAt(rows,midnight)).toMatchObject({value:3,status:'predicted',start:midnight})
  expect(kpAt(rows,midnight+10800000)).toBeNull()
})

test('keeps observed zero distinct from missing or invalid Kp',()=>{
  const sample = {...rows[1],observed:'observed'}
  expect(kpAt([{...sample,kp:0}],midnight)?.value).toBe(0)
  for(const kp of [null,NaN,-1,10,'']) expect(kpAt([{...sample,kp}],midnight)).toBeNull()
  expect(kpAt(null,midnight)).toBeNull()
})
