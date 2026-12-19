import source from './panoProjectionMath.ts?raw'
import { forward, stripInverse, sphereHeight } from './panoProjectionMath'
import type { PanoStripView } from './panoStripView'

export const baseProjections = ['mercator', 'equirectangular', 'cylindrical', 'rectilinear', 'panini', 'stereographic'] as const
// Modes 6–8 rotate the sphere before applying the corresponding mode 0–2.
export const projections = [...baseProjections, 'mercatorOblique', 'equirectangularOblique', 'cylindricalOblique'] as const
export type StripProjection = typeof projections[number]
export function isOblique(p: StripProjection) { return projections.indexOf(p) >= 6 }
export function baseProjection(p: StripProjection) { return baseProjections[projections.indexOf(p) % 6]! }
export function isCyclic(p: StripProjection) { return projections.indexOf(p) % 6 < 3 }
export function orientedProjection(p: StripProjection) {
  return isCyclic(p) ? projections[projections.indexOf(p) % 6 + 6]! : p
}
export const rad = Math.PI / 180
export function isStripProjection(s: unknown): s is StripProjection {
  return projections.some(p => p === s)
}
export function topAltitude(p: StripProjection) { return baseProjection(p) === 'mercator' ? 80 : baseProjection(p) === 'cylindrical' ? 78 : 90 }
export function bottomAltitude(p: StripProjection) { return -topAltitude(p) }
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
  const latitude = mode >= 6 ? sphereHeight(mode - 6, y) / rad : alt
  const front = mode < 3 || mode >= 6 || Math.cos(stripInverse(mode, x, y, view.centerTan, true) - lon) > 0.99999
  return { x: width * (0.5 + (view.reviewOffsetX ?? 0)) + x * scale, y: height * (0.5 + view.originShift) - y * scale,
    latitude, visible: Math.abs(latitude) <= topAltitude(view.projection) && front }
}
export function skyAt(view: PanoStripView, width: number, height: number, x: number, y: number) {
  const mode = projections.indexOf(view.projection)
  const u = (x - width * (0.5 + (view.reviewOffsetX ?? 0))) * rad / view.pxPerDeg
  const v = (height * (0.5 + view.originShift) - y) * rad / view.pxPerDeg
  return { az: view.centerAzDeg + stripInverse(mode,u,v,view.centerTan,true) / rad,
    alt: stripInverse(mode,u,v,view.centerTan,false) / rad }
}
