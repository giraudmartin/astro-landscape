import source from './panoProjectionMath.ts?raw'
import { forward, stripInverse } from './panoProjectionMath'
import type { PanoStripView } from './panoStripView'

export const projections = ['mercator', 'equirectangular', 'cylindrical', 'rectilinear', 'panini', 'stereographic'] as const
export type StripProjection = typeof projections[number]
export const rad = Math.PI / 180
export function isStripProjection(s: unknown): s is StripProjection {
  return projections.some(p => p === s)
}
export function topAltitude(p: StripProjection) { return p === 'mercator' ? 80 : p === 'cylindrical' ? 78 : 90 }
export function bottomAltitude(p: StripProjection) { return p === 'mercator' ? -80 : p === 'cylindrical' ? -78 : -90 }
export function maxField(p: StripProjection) { return p === 'rectilinear' ? 140 : p === 'panini' ? 200 : p === 'stereographic' ? 300 : 360 }

// The same scalar functions run in JS and GLSL. Translate only declarations,
// scalar types and standard-library spellings; no projection equations here.
export const projectionGLSL = source.replaceAll('\r', '').replace(/export function/g, 'float')
  .replace(/(\w+): number/g, 'float $1').replace(/(\w+): boolean/g, 'bool $1')
  .replace(/\): number/g, ')').replace(/\b(?:const|let) /g, 'float ')
  .replaceAll('Math.atan2', 'atan').replaceAll('Math.', '').replaceAll('===', '==')
  .split('\n').map(line => /^\s*(?:float \w+ =|if .* return |return |\w+ =)/.test(line) ? line + ';' : line).join('\n')

export function projectSky(view: PanoStripView, width: number, height: number, az: number, alt: number) {
  const mode = projections.indexOf(view.projection)
  const lon = (az - view.centerAzDeg - 360 * Math.floor((az - view.centerAzDeg + 180) / 360)) * rad
  const x = forward(mode, lon, alt * rad, view.centerTan, true)
  const y = forward(mode, lon, alt * rad, view.centerTan, false)
  const scale = view.pxPerDeg / rad
  const back = stripInverse(mode, x, y, view.centerTan, true)
  return { x: width / 2 + x * scale, y: height * (0.5 + view.originShift) - y * scale,
    visible: alt >= bottomAltitude(view.projection) && alt <= topAltitude(view.projection) && Math.cos(back - lon) > 0.99999 }
}
export function skyAt(view: PanoStripView, width: number, height: number, x: number, y: number) {
  const mode = projections.indexOf(view.projection)
  const u = (x - width / 2) * rad / view.pxPerDeg
  const v = (height * (0.5 + view.originShift) - y) * rad / view.pxPerDeg
  return { az: view.centerAzDeg + stripInverse(mode,u,v,view.centerTan,true) / rad,
    alt: stripInverse(mode,u,v,view.centerTan,false) / rad }
}
