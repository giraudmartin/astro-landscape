import { expect, it } from 'vitest'
import { substormAt } from './auroraSubstorm'
import { defaultAurora, decodeAurora, encodeAurora } from './auroraSettings'
import { buildShareSearch, parseShareLink } from './shareLink'

const minute = 60000
const utc = Date.UTC(2026,11,10,23,28)

it('keeps the next simulated peak ahead, on a shareable minute, across midnight',()=>{
  for(let kp=0;kp<=9;kp++){
    let t = utc
    for(let i=0;i<30;i++){
      const {next} = substormAt(t,kp)
      expect(next).toBeGreaterThan(t)
      const period=144-8*kp
      expect(next-t).toBeLessThanOrEqual((period+2*Math.round(.19*period))*minute)
      expect(next%minute).toBe(0)
      const peak = substormAt(next,kp)
      expect(peak.stage).toBe('peak')
      expect(peak.energy).toBeGreaterThan(0)
      expect(substormAt(next-1,kp).energy).toBeCloseTo(peak.energy,7)
      expect(substormAt(next+1,kp).expansion).toBeCloseTo(peak.expansion,7)
      const before=Array.from({length:7},(_,i)=>substormAt(next-(12+i)*minute,kp).energy)
      expect(Math.min(...before)).toBeGreaterThan(0)
      expect(Math.max(...before)).toBeLessThan(peak.energy)
      t=next
    }
  }
})

it('varies the spacing and includes secondary maxima without overtaking the main peak',()=>{
  const intervals = new Set<number>()
  let t = substormAt(utc,4).next
  let revivals = 0
  for(let i=0;i<24;i++){
    const peak = substormAt(t,4)
    intervals.add(peak.next-t)
    for(let offset=1;offset<50;offset++){
      const sample = substormAt(t+offset*minute,4)
      expect(sample.energy).toBeLessThan(peak.energy)
      if(sample.stage==='revival') revivals++
    }
    t=peak.next
  }
  expect(intervals.size).toBeGreaterThan(10)
  expect(revivals).toBeGreaterThan(0)
})

it('passes through distinct stages at constant Kp, including a patchy recovery',()=>{
  const {next}=substormAt(utc,4)
  const at=(offset:number)=>substormAt(next+offset*minute,4)
  expect([-23,-10,-3,0,6,16,30,58].map(i=>at(i).stage)).toEqual([
    'quiet','growth','breakup','peak','expansion','fragmentation','recovery','quiet',
  ])
  expect(at(0).expansion).toBeGreaterThan(at(-10).expansion)
  expect(at(30).recovery).toBeGreaterThan(0)
})

it('restores a peak through a share link and upgrades old storm links',()=>{
  const aurora={...defaultAurora,enabled:true}
  const {next}=substormAt(utc,4)
  const url=buildShareSearch({lat:69,lon:19,utcMs:next,aurora})
  expect(parseShareLink(url)).toMatchObject({utcMs:next,aurora})
  expect(decodeAurora('storm4,100')).toEqual(aurora)
  expect(encodeAurora(aurora)).toBe('4,100')
})
