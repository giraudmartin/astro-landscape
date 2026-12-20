import { expect, it } from 'vitest'
import { bayExposure } from '../bayExposure'

it('distinguishes a sheltered inlet from a straight coast and missing data',()=>{
  expect(bayExposure((x,z)=>Math.abs(x)<300 && z<400).bay).toBe(true)
  expect(bayExposure(x=>x<80).bay).toBe(false)
  expect(bayExposure(()=>undefined).bay).toBe(false)
  expect(bayExposure(()=>true).opening).toBe(360)
})

it('joins the two ends of an opening across north',()=>{
  expect(bayExposure((x,z)=>z<0 || Math.hypot(x,z)<100).opening).toBeGreaterThan(160)
})
