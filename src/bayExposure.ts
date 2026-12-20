// Sample the uninterrupted stretch of sea in 48 directions. A missing tile
// cannot establish shelter, so count an unknown direction as open.
export function bayExposure(isSea: (east: number, south: number) => boolean | undefined) {
  const rays = 48
  const blocked: boolean[] = []
  for (let i=0; i<rays; i++) {
    const theta=i*2*Math.PI/rays
    let shore=false
    for (let d=20; d<=1100; d+=20) {
      const water=isSea(d*Math.sin(theta),-d*Math.cos(theta))
      if (water===undefined) break
      if (!water) {shore=true;break}
    }
    blocked.push(shore)
  }
  let gap=0, widest=0
  for(const hit of [...blocked,...blocked]) {
    gap=hit ? 0 : gap+1
    widest=Math.max(widest,gap)
  }
  const shelter=blocked.filter(Boolean).length/rays
  const opening=Math.min(widest,rays)*360/rays
  return {shelter,opening,bay:shelter>=.55 && opening<=160}
}
