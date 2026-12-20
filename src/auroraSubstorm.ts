// Illustrative UTC sequence, independent of the frame rate and of NOAA.
// One jittered peak per interval. Whole minutes survive share-link rounding.
const minute = 60_000
function smooth(lo:number, hi:number, x:number) {
  const t = Math.max(0, Math.min(1, (x-lo)/(hi-lo)))
  return t*t*(3-2*t)
}

// Independent, repeatable variations for each episode, with no mutable RNG.
function variation(index:number, channel:number) {
  let x = Math.imul(index, 0x9e3779b1) + Math.imul(channel, 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d)
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b)
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

function bump(t:number, center:number, rise:number, fall:number) {
  return smooth(center-rise,center,t)*(1-smooth(center,center+fall,t))
}

export function substormAt(utc:number, kp:number) {
  const period = 144 - 8*kp
  const peak = (i:number) => (i*period + Math.round(period*.38*(variation(i,1)-.5)))*minute
  let index = Math.floor(utc/(period*minute))
  if (peak(index)>utc) index--
  else if (peak(index+1)<=utc) index++
  const prev = peak(index)
  const next = peak(index+1)
  // Fit the recovery before the next growth phase, including close peaks.
  const lead = (i:number) => 12+Math.round(6*variation(i,2))
  const growing = utc >= next-lead(index+1)*minute
  const peakIndex = growing ? index+1 : index
  const age = (utc-(growing ? next : prev))/minute
  const end = Math.min(40+28*variation(peakIndex,3),(next-prev)/minute-lead(index+1))
  const strength = (.45+.55*kp/9)*(.36+.64*variation(peakIndex,4))
  const onset = smooth(-lead(peakIndex),-3,age)
  const breakup = smooth(-4,0,age)
  const precursor = .19*variation(peakIndex,5)*bump(age,-8,3,4)
  const echo = (.18+.42*variation(peakIndex,6))*bump(age,6+7*variation(peakIndex,7),3,9)
  const revival = .55*variation(peakIndex,8)**2*bump(age,.65*end,4,8)
  const tail = 1-smooth(19,end,age)
  const surge = (echo+revival)*tail
  const decay = (1-.7*smooth(0,12,age))*tail
  const base = (.24*onset+precursor+.76*breakup)*decay
  // Low-level movement between events, continuous across episode boundaries.
  const background = (.07+.09*kp/9)*(1+.22*Math.sin(utc/minute*.15)+.15*Math.sin(utc/minute*.37))
  const energy = background+(strength-background)*(base+(1-base)*surge)
  const expansion = strength*(breakup*(1-smooth(2,17,age))*(1-surge)+surge)
  const recovery = strength*smooth(5,20,age)*tail*(1-surge)
  const stage = surge>.27 ? 'revival' : age < -4 ? 'growth' : age < -1 ? 'breakup' : age < 2 ? 'peak'
    : age < 10 ? 'expansion' : age < 20 ? 'fragmentation' : age < end ? 'recovery' : 'quiet'
  return {stage, next, energy, expansion, recovery} as const
}
