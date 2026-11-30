import { describe, expect, it } from 'vitest'
import { phoneBandLayout, popoverLayout } from '../onboarding/coach/coachLayout'

const viewport = { width: 1440, height: 900 }
const card = { width: 320, height: 200 }

describe('popoverLayout', () => {
  it('sits left of a right-rail button with the arrow pointing right', () => {
    const anchor = { top: 100, left: 1380, width: 44, height: 44 }
    const out = popoverLayout({ anchor, card, viewport, side: 'left', gap: 14 })
    expect(out.left).toBe(1380 - 14 - 320)
    expect(out.arrow).toBe('right')
    expect(out.top + out.arrowOffset).toBeCloseTo(122)
  })

  it('flips to the other side when the preferred one clips', () => {
    const anchor = { top: 300, left: 20, width: 40, height: 40 }
    const out = popoverLayout({ anchor, card, viewport, side: 'left', gap: 14 })
    expect(out.left).toBe(74)
    expect(out.arrow).toBe('left')
  })

  it('stays inside the viewport vertically', () => {
    const anchor = { top: 880, left: 1380, width: 44, height: 20 }
    const out = popoverLayout({ anchor, card, viewport, side: 'left', gap: 14 })
    expect(out.top + card.height).toBeLessThanOrEqual(viewport.height - 12)
  })

  it('points at the header of a tall open rail', () => {
    const anchor = { top: 80, left: 1100, width: 320, height: 600 }
    const out = popoverLayout({ anchor, card, viewport, side: 'left', gap: 14 })
    expect(out.top + out.arrowOffset).toBeCloseTo(136)
  })
})

describe('popoverLayout below a top bar', () => {
  it('centers under the viewfinder capsule with an up arrow at its middle', () => {
    const anchor = { top: 12, left: 500, width: 440, height: 44 }
    const out = popoverLayout({ anchor, card, viewport, side: 'below', gap: 14 })
    expect(out.top).toBe(70)
    expect(out.arrow).toBe('up')
    expect(out.left + out.arrowOffset).toBeCloseTo(720)
  })

  it('stays inside the viewport near an edge', () => {
    const anchor = { top: 12, left: 1300, width: 120, height: 44 }
    const out = popoverLayout({ anchor, card, viewport, side: 'below', gap: 14 })
    expect(out.left + card.width).toBeLessThanOrEqual(viewport.width - 12)
    expect(out.left + out.arrowOffset).toBeCloseTo(1360)
  })
})

describe('phoneBandLayout', () => {
  it('parks above the sheet when there is room', () => {
    const out = phoneBandLayout({
      card: { height: 180 },
      viewport: { height: 800 },
      obstacleTop: 500,
      safeTop: 44,
    })
    expect(out.top).toBe(500 - 180 - 12)
    expect(out.arrow).toBe('none')
  })

  it('moves to the top rather than hide the pin it explains', () => {
    const out = phoneBandLayout({
      card: { height: 200 },
      viewport: { height: 844 },
      obstacleTop: 700,
      safeTop: 44,
      avoid: { top: 400, left: 194, width: 1, height: 1 },
    })
    expect(out.top).toBe(56)
  })

  it('drops to the bottom edge when the sheet is near full-screen', () => {
    const out = phoneBandLayout({
      card: { height: 180 },
      viewport: { height: 800 },
      obstacleTop: 67,
      safeTop: 44,
    })
    expect(out.top).toBe(800 - 180 - 12)
  })
})
