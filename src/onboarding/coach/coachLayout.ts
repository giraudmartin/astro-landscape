import type { CoachSide } from './coachTips'

export type CoachRect = {
  top: number
  left: number
  width: number
  height: number
}

export type CoachArrow = 'left' | 'right' | 'up' | 'none'

export type CoachLayout = {
  top: number
  left: number
  /** Card edge carrying the pointer arrow (side facing the anchor). */
  arrow: CoachArrow
  /** Arrow center, px from the card top (left / right) or left edge (up). */
  arrowOffset: number
}

const MARGIN = 12
const ARROW_INSET = 18
/** Tall anchors (open rails) point near their header, not their middle. */
const TALL_ANCHOR_PX = 160
const TALL_ANCHOR_POINT_Y = 56
/** Phone: room kept around an avoided pin: its radial spokes reach ±103px. */
const PHONE_AVOID_PAD = 104

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(max, Math.max(min, value))
}

/** Desktop / laptop: popover beside the anchor, flipped when it would clip. */
export function popoverLayout(input: {
  anchor: CoachRect
  card: { width: number; height: number }
  viewport: { width: number; height: number }
  side: CoachSide
  gap: number
}): CoachLayout {
  const { anchor, card, viewport, gap } = input
  if (input.side === 'below') return belowLayout(input)
  const leftOf = anchor.left - gap - card.width
  const rightOf = anchor.left + anchor.width + gap
  const fitsLeft = leftOf >= MARGIN
  const fitsRight = rightOf + card.width <= viewport.width - MARGIN

  let side: Exclude<CoachSide, 'below'> = input.side
  if (side === 'left' && !fitsLeft && fitsRight) side = 'right'
  if (side === 'right' && !fitsRight && fitsLeft) side = 'left'

  const left = clamp(
    side === 'left' ? leftOf : rightOf,
    MARGIN,
    viewport.width - card.width - MARGIN,
  )

  const pointY =
    anchor.height > TALL_ANCHOR_PX
      ? anchor.top + TALL_ANCHOR_POINT_Y
      : anchor.top + anchor.height / 2
  const top = clamp(
    pointY - card.height / 2,
    MARGIN,
    viewport.height - card.height - MARGIN,
  )

  const overlapsAnchor =
    left < anchor.left + anchor.width && left + card.width > anchor.left
  return {
    top,
    left,
    arrow: overlapsAnchor ? 'none' : side === 'left' ? 'right' : 'left',
    arrowOffset: clamp(pointY - top, ARROW_INSET, card.height - ARROW_INSET),
  }
}

/** Top-bar anchors (viewfinder capsule): card centered under the bar. */
function belowLayout(input: {
  anchor: CoachRect
  card: { width: number; height: number }
  viewport: { width: number; height: number }
  gap: number
}): CoachLayout {
  const { anchor, card, viewport, gap } = input
  const pointX = anchor.left + anchor.width / 2
  const left = clamp(
    pointX - card.width / 2,
    MARGIN,
    viewport.width - card.width - MARGIN,
  )
  return {
    top: clamp(
      anchor.top + anchor.height + gap,
      MARGIN,
      viewport.height - card.height - MARGIN,
    ),
    left,
    arrow: 'up',
    arrowOffset: clamp(pointX - left, ARROW_INSET, card.width - ARROW_INSET),
  }
}

/**
 * Phone: full-width band parked just above the bottom obstacle (open sheet
 * or timeline). A near full-screen sheet leaves no room above it: the band
 * then sits at the bottom edge, keeping the sheet header and close usable.
 */
export function phoneBandLayout(input: {
  card: { height: number }
  viewport: { height: number }
  obstacleTop: number
  safeTop: number
  /** Small anchor the band must not hide (the map pin it talks about). */
  avoid?: CoachRect
}): CoachLayout {
  const { card, viewport, obstacleTop, safeTop, avoid } = input
  const minTop = safeTop + MARGIN
  const above = Math.min(obstacleTop, viewport.height) - card.height - MARGIN
  const bottom = Math.max(minTop, viewport.height - card.height - MARGIN)
  const preferred = above >= minTop ? above : bottom
  let top = preferred
  if (avoid) {
    const clear = (y: number) =>
      y + card.height + PHONE_AVOID_PAD <= avoid.top ||
      y >= avoid.top + avoid.height + PHONE_AVOID_PAD
    top = [preferred, minTop].find(clear) ?? preferred
  }
  return {
    top,
    left: MARGIN,
    arrow: 'none',
    arrowOffset: 0,
  }
}
