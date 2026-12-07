/**
 * On-screen window into the cylindrical strip.
 *
 * x is azimuth (a drag loops through 360°). y is tan(altitude), so a degree
 * at the horizon is as wide as a degree of azimuth. The master itself stays
 * equirectangular; this is only how it is read.
 */
import {
  PANO_STRIP_BOT_DEG,
  PANO_STRIP_CYL_TOP_DEG,
} from './panoStrip'

const D2R = Math.PI / 180

/** Zoomed out enough that the viewport shows exactly one 360° copy. */
export function panoStripMinPxPerDeg(viewportW: number): number {
  return Math.max(0.05, viewportW / 360)
}

export const PANO_STRIP_MAX_PX_PER_DEG = 48

export type PanoStripView = {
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

export function cylindricalTanEnds(): { top: number; bot: number } {
  return {
    top: Math.tan(PANO_STRIP_CYL_TOP_DEG * D2R),
    bot: Math.tan(PANO_STRIP_BOT_DEG * D2R),
  }
}

/** Shortest signed azimuth delta, degrees, in (−180, 180]. */
export function stripAzimuthDelta(azimuthDeg: number, centerAzDeg: number): number {
  return ((azimuthDeg - centerAzDeg + 540) % 360) - 180
}

/**
 * Whole cylindrical height fitted to the viewport, centered on `centerAzDeg`.
 * If that would repeat the 360° strip across the width, zoom in until one
 * copy fills the width.
 */
export function fitPanoStripView(
  viewportW: number,
  viewportH: number,
  centerAzDeg: number,
): PanoStripView {
  const { top, bot } = cylindricalTanEnds()
  const tanSpan = Math.max(1e-4, top - bot)
  const fromHeight = (Math.max(viewportH, 1) * D2R) / tanSpan
  const pxPerDeg = Math.max(fromHeight, panoStripMinPxPerDeg(viewportW))
  return clampStripVertical(
    {
      centerAzDeg: wrapStripDeg(centerAzDeg),
      pxPerDeg,
      centerTan: (top + bot) / 2,
    },
    viewportH,
  )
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
  const tan = Math.tan(
    Math.min(PANO_STRIP_CYL_TOP_DEG, Math.max(PANO_STRIP_BOT_DEG, altitudeDeg)) * D2R,
  )
  return viewportH / 2 - (tan - view.centerTan) * pxPerTan(view.pxPerDeg)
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
  const tan = view.centerTan - (yPx - viewportH / 2) / pxPerTan(view.pxPerDeg)
  return Math.atan(tan) / D2R
}

/** Keep the visible tan window inside the cylindrical strip. */
export function clampStripVertical(view: PanoStripView, viewportH: number): PanoStripView {
  const { top, bot } = cylindricalTanEnds()
  const half = (Math.max(viewportH, 1) / 2) / pxPerTan(view.pxPerDeg)
  const minCenter = bot + half
  const maxCenter = top - half
  const centerTan =
    minCenter > maxCenter ? (top + bot) / 2 : Math.min(maxCenter, Math.max(minCenter, view.centerTan))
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
    Math.max(panoStripMinPxPerDeg(viewportW), view.pxPerDeg * factor),
  )
  const centerAzDeg = wrapStripDeg(az - (anchorX - viewportW / 2) / pxPerDeg)
  const centerTan = tan + (anchorY - viewportH / 2) / pxPerTan(pxPerDeg)
  return clampStripVertical({ centerAzDeg, pxPerDeg, centerTan }, viewportH)
}
