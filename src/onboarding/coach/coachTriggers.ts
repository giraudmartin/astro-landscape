/** Map zoom where the spot marker is close enough to be worth explaining. */
export const MARKER_COACH_MIN_ZOOM = 12

/** Keep the marker clear of screen edges / chrome before triggering. */
const MARKER_COACH_EDGE_PX = 48

/** Hover dwell on a control before its tip shows (skips fly-by passes). */
export const COACH_HOVER_DELAY_MS = 400

export function shouldTriggerMarkerCoach(
  zoom: number,
  markerPx: { x: number; y: number } | null,
  viewport: { width: number; height: number },
): boolean {
  if (!Number.isFinite(zoom) || zoom < MARKER_COACH_MIN_ZOOM) return false
  if (!markerPx) return false
  const { x, y } = markerPx
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false
  return (
    x >= MARKER_COACH_EDGE_PX &&
    y >= MARKER_COACH_EDGE_PX &&
    x <= viewport.width - MARKER_COACH_EDGE_PX &&
    y <= viewport.height - MARKER_COACH_EDGE_PX
  )
}
