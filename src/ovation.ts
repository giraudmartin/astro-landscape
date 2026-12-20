import { Body, EquatorFromVector, GeoVector, RotateVector, Rotation_EQJ_EQD, SiderealTime } from 'astronomy-engine'

const rad = Math.PI / 180
export const size = 401
export const extent = 55
export const forecastURL = 'https://services.swpc.noaa.gov/json/ovation_aurora_latest.json'

// WMM2025 centred dipole, geocentric north pole (NOAA NCEI).
const pole = 80.79 * rad
const lon = -72.76 * rad
const cp = Math.cos(pole), sp = Math.sin(pole)
function midnight(date: Date) {
  const sun = EquatorFromVector(RotateVector(Rotation_EQJ_EQD(date), GeoVector(Body.Sun, date, true)))
  const angle = (sun.ra - SiderealTime(date)) * 15 * rad - lon
  return Math.PI + Math.atan2(Math.sin(angle), sp*Math.cos(angle) - cp*Math.tan(sun.dec*rad))
}

export function readForecast(data: Record<string, unknown>) {
  const date = new Date(String(data['Forecast Time']))
  const points = data.coordinates
  if (!Number.isFinite(date.getTime()) || !Array.isArray(points) || points.length !== 360*181)
    throw Error('Grille NOAA invalide')
  const grid = new Float32Array(360*181)
  for (const [x,y,a] of points) {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x<0 || x>=360 || Math.abs(y)>90 || !Number.isFinite(a))
      throw Error('Coordonnées NOAA invalides')
    grid[(90+y)*360+x] = Math.max(0, Math.min(100,a))
  }
  return { date, grid }
}

// Geographic grid sampled cyclically across longitude 0°.
export function sampleGrid(grid: Float32Array, longitude: number, latitude: number) {
  const u = (360+longitude)%360
  const v = 90+latitude
  const col = Math.floor(u), row = Math.min(179, Math.floor(v))
  const sample = (j: number) => grid[j*360+col]*(1-u+col)+grid[j*360+(col+1)%360]*(u-col)
  return sample(row)*(1-v+row)+sample(row+1)*(v-row)
}

export function projectForecast(data: Record<string, unknown>) {
  const { date, grid } = readForecast(data)
  const origin = midnight(date)
  const pixels = new Uint8Array(size*size)
  const scale = 2*extent/(size-1)
  for (let i=0; i<pixels.length; i++) {
    // Inverse polar projection, magnetic longitude increases eastward.
    const x = (i%size)*scale-extent, y = Math.floor(i/size)*scale-extent
    const theta = Math.hypot(x,y)*rad
    const az = origin + Math.atan2(x,y)
    const mx = Math.sin(theta)*Math.cos(az), my = Math.sin(theta)*Math.sin(az), mz = Math.cos(theta)
    const longitude = (lon+Math.atan2(my,sp*mx+cp*mz))/rad
    const latitude = Math.asin(sp*mz-cp*mx)/rad
    pixels[i] = Math.round(2.55*sampleGrid(grid,longitude,latitude))
  }
  return { date, pixels }
}

export function sampleForecast(pixels: Uint8Array, x: number, y: number) {
  const index = (a: number) => Math.round((a/extent+1)*(size-1)/2)
  return pixels[index(y)*size+index(x)] / 255
}
