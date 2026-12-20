import { sampleGrid } from './ovation'

// OVATION is quantised on a one-degree grid. Smooth the scalar field
// before mapping intensities to colours, with cyclic longitude at Greenwich.
export function globeField(source: Float32Array) {
  const horizontal = new Float32Array(source.length)
  const result = new Float32Array(source.length)
  for (let y=0;y<=180;y++) {
    const lat = Math.abs(y-90)
    // Equatorial noise varies in width between forecasts. Exclude it
    // before diffusion on the globe only, leaving site readings intact.
    if (lat<=3) continue
    const sigma = 1.15 / Math.max(.09,Math.cos(lat*Math.PI/180))
    const radius = Math.ceil(3*sigma)
    const weights = Array.from({length:radius+1},(_,i)=>Math.exp(-.5*(i/sigma)**2))
    const total = 2*weights.reduce((sum,w)=>sum+w,0)-1
    const row = y*360
    for (let x=0;x<360;x++) {
      let sum = 0
      for (let i=-radius;i<=radius;i++) {
        const value = source[row+(360+x+i)%360]
        sum += value*weights[Math.abs(i)]
      }
      horizontal[row+x] = sum/total
    }
  }
  const kernel = [20,15,6,1]
  for (let y=0;y<=180;y++) {
    for (let x=0;x<360;x++) {
      let sum = 0
      for (let i=-3;i<=3;i++) {
        const row = Math.max(0,Math.min(180,y+i))
        sum += horizontal[row*360+x]*kernel[Math.abs(i)]
      }
      result[y*360+x] = sum/64
    }
  }
  return result
}

export function paintGlobe(grid:Float32Array, image:ImageData) {
  const field = globeField(grid)
  const {width,height,data} = image
  for (let y=0;y<height;y++) {
    const lat = Math.atan(Math.sinh(Math.PI*(1-2*(y+.5)/height)))*180/Math.PI
    for (let x=0;x<width;x++) {
      const value = sampleGrid(field,360*(x+.5)/width-180,lat)
      if (value<=0) continue
      const i = 4*(y*width+x)
      // Keep weak background counts translucent and retain headroom
      // between the bright core of the oval and its outer fringe.
      const strength = value**1.55
      data[i] = 28+Math.min(227,value*6)
      data[i+1] = 236+Math.min(19,value*2)-Math.max(0,value-40)*3.2
      data[i+2] = 170-Math.min(155,value*4)
      data[i+3] = 215*strength/(strength+9)
    }
  }
}
