import { bottomAltitude, projections, maxField, topAltitude, type StripProjection } from './panoProjection'
import { forward, planeHeight, sphereHeight } from './panoProjectionMath'
/**
 * On-screen window into the cylindrical strip.
 *
 * x is azimuth (a drag loops through 360°). y is tan(altitude), so a degree
 * at the horizon is as wide as a degree of azimuth. The master itself stays
 * equirectangular; this is only how it is read.
 */
import {
  PANO_STRIP_BOT_DEG,
} from './panoStrip'

const D2R = Math.PI / 180

/** At minimum zoom the complete strip fits inside half the viewport. */
export function panoStripMinPxPerDeg(width: number, height: number, projection: StripProjection): number {
  const mode = projections.indexOf(projection)
  if (mode >= 3) return width * D2R / (2 * forward(mode, maxField(projection) * D2R / 2, 0, 0, true))
  const { top, bot } = cylindricalTanEnds(projection)
  return Math.min(Math.max(1, width) / 360, Math.max(1, height) * D2R / (top - bot)) / 2
}

export const PANO_STRIP_MAX_PX_PER_DEG = 48

export type PanoStripView = {
  projection: StripProjection
  /** Vertical shift of the projection origin, as a fraction of viewport height. */
  originShift: number
  /** Azimuth, degrees, at the horizontal center. Loops through 360. */
  centerAzDeg: number
  /** Pixels per degree of azimuth, and per degree of altitude at the horizon. */
  pxPerDeg: number
  /** tan(altitude) at the vertical center of the viewport. */
  centerTan: number
}

export function wrapStripDeg(deg: number): number {
  const x = deg % 360
  return x < 0 ? x + 360 : x
}

export function cylindricalTanEnds(projection: StripProjection): { top: number; bot: number } {
  return {
    top: planeHeight(projections.indexOf(projection), topAltitude(projection) * D2R),
    bot: planeHeight(projections.indexOf(projection), bottomAltitude(projection) * D2R),
  }
}

/** Shortest signed azimuth delta, degrees, in (−180, 180]. */
export function stripAzimuthDelta(azimuthDeg: number, centerAzDeg: number): number {
  return ((azimuthDeg - centerAzDeg + 540) % 360) - 180
}

/**
 * Open level with the horizon and fit the lower terrain limit.
 */
export function fitPanoStripView(
  viewportW: number,
  viewportH: number,
  centerAzDeg: number,
  projection: StripProjection = 'mercator',
): PanoStripView {
  const { bot } = cylindricalTanEnds(projection)
  const fromHeight = Math.max(1, viewportH) * D2R / (-2 * bot)
  return {
    projection,
    originShift: 0,
    centerAzDeg: wrapStripDeg(centerAzDeg),
    pxPerDeg: Math.max(fromHeight, viewportW / 360, panoStripMinPxPerDeg(viewportW, viewportH, projection)),
    centerTan: 0,
  }
}

function pxPerTan(pxPerDeg: number): number {
  return pxPerDeg / D2R
}

export function stripXForAzimuth(
  view: PanoStripView,
  viewportW: number,
  azimuthDeg: number,
): number {
  return viewportW / 2 + stripAzimuthDelta(azimuthDeg, view.centerAzDeg) * view.pxPerDeg
}

export function stripYForAltitude(
  view: PanoStripView,
  viewportH: number,
  altitudeDeg: number,
): number {
  const tan = planeHeight(projections.indexOf(view.projection),
    Math.min(topAltitude(view.projection), Math.max(bottomAltitude(view.projection), altitudeDeg)) * D2R,
  )
  return viewportH * (0.5 + view.originShift) - (tan - view.centerTan) * pxPerTan(view.pxPerDeg)
}

export function stripAzimuthAt(
  view: PanoStripView,
  viewportW: number,
  xPx: number,
): number {
  return wrapStripDeg(view.centerAzDeg + (xPx - viewportW / 2) / view.pxPerDeg)
}

export function stripAltitudeAt(
  view: PanoStripView,
  viewportH: number,
  yPx: number,
): number {
  const tan = view.centerTan - (yPx - viewportH * (0.5 + view.originShift)) / pxPerTan(view.pxPerDeg)
  return sphereHeight(projections.indexOf(view.projection), tan) / D2R
}

/** Permit black margins while keeping part of the strip in reach. */
export function clampStripVertical(view: PanoStripView, viewportH: number): PanoStripView {
  const { top, bot } = cylindricalTanEnds(view.projection)
  if (projections.indexOf(view.projection) >= 3) return { ...view, centerTan: Math.max(-Math.PI / 2, Math.min(Math.PI / 2, view.centerTan)) }
  const margin = Math.max(viewportH, 1) / (4 * pxPerTan(view.pxPerDeg))
  const centerTan = Math.min(top + margin, Math.max(bot - margin, view.centerTan))
  return { ...view, centerTan }
}

/** Grab the strip: drag right moves the image right (center azimuth decreases). */
export function panPanoStripView(
  view: PanoStripView,
  dxPx: number,
  dyPx: number,
  viewportH: number,
): PanoStripView {
  return clampStripVertical(
    {
      ...view,
      centerAzDeg: wrapStripDeg(view.centerAzDeg - dxPx / view.pxPerDeg),
      centerTan: view.centerTan + dyPx / pxPerTan(view.pxPerDeg),
    },
    viewportH,
  )
}

/**
 * Zoom around a viewport point. `factor` > 1 zooms in.
 * The altitude and azimuth under that point stay put.
 */
export function zoomPanoStripView(
  view: PanoStripView,
  factor: number,
  anchorX: number,
  anchorY: number,
  viewportW: number,
  viewportH: number,
): PanoStripView {
  const az = stripAzimuthAt(view, viewportW, anchorX)
  const tan =
    view.centerTan - (anchorY - viewportH / 2) / pxPerTan(view.pxPerDeg)
  const pxPerDeg = Math.min(
    PANO_STRIP_MAX_PX_PER_DEG,
    Math.max(panoStripMinPxPerDeg(viewportW, viewportH, view.projection), view.pxPerDeg * factor),
  )
  if (pxPerDeg === view.pxPerDeg && factor >= 1) return view
  const minScale = panoStripMinPxPerDeg(viewportW, viewportH, view.projection)
  // Ease from the opening composition into a broad panorama. Portrait screens
  // reach this field at a much smaller pixel density than landscape screens.
  const openingScale = fitPanoStripView(viewportW, viewportH, view.centerAzDeg, view.projection).pxPerDeg
  const overviewScale = Math.max(minScale, Math.min(openingScale * 0.75, viewportW / 220))
  const blend = pxPerDeg <= overviewScale ? 1 :
    Math.max(0, (openingScale - pxPerDeg) / Math.max(0.001, openingScale - overviewScale))
  const mode = projections.indexOf(view.projection)
  const centered = mode >= 3
  const centerAzDeg = centered ? view.centerAzDeg : wrapStripDeg(az - (anchorX - viewportW / 2) / pxPerDeg)
  const centerTan = centered ? view.centerTan : tan + (anchorY - viewportH / 2) / pxPerTan(pxPerDeg)
  const horizon = forward(mode, 0, 0, centerTan, false)
  const shift = 1/6 + horizon * pxPerTan(pxPerDeg) / viewportH
  const originShift = blend * Math.max(-0.4, Math.min(0.4, shift))
  return clampStripVertical({ ...view, centerAzDeg, pxPerDeg, centerTan, originShift }, viewportH)
}

/** CSS clip for overlays sharing the single visible turn of the panorama. */
export function stripClip(view: PanoStripView, width: number, height: number): string {
  if (projections.indexOf(view.projection) >= 3) return 'inset(0)'
  const side = Math.max(0, width / 2 - 180 * view.pxPerDeg)
  const top = Math.max(0, stripYForAltitude(view, height, topAltitude(view.projection)))
  const bottom = Math.max(0, height - stripYForAltitude(view, height, PANO_STRIP_BOT_DEG))
  return `inset(${top}px ${side}px ${bottom}px)`
}
