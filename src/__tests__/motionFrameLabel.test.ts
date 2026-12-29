import { expect, it } from 'vitest'
import { motionLabelPosition } from '../MotionFrameLabel'

it('keeps the original frame corners when controls do not cover them', () => {
  const strokes = [[{ x: 120, y: 80 }, { x: 650, y: 310 }]]
  expect(motionLabelPosition(strokes, true, 844, 390, [])).toEqual({ x: 156, y: 95 })
  expect(motionLabelPosition(strokes, false, 844, 390, [])).toEqual({ x: 614, y: 295 })
})

it('moves Start along the frame out of the expanded controls in landscape', () => {
  const controls = [{ left: 8, right: 477, top: 10, bottom: 197 }]
  const strokes = [[{ x: 200, y: 50 }, { x: 260, y: 200 }]]
  expect(motionLabelPosition(strokes, true, 844, 390, controls)).toEqual({ x: 296, y: 215 })
})

it('keeps End above the timeline when all visible points are behind it', () => {
  const dock = [{ left: 7, top: 398, right: 313, bottom: 558 }]
  const pos = motionLabelPosition([[{ x: 298, y: 450 }]], false, 320, 568, dock)
  expect(pos?.y).toBe(384)
  expect(motionLabelPosition([[{ x: 400, y: 450 }]], false, 320, 568, dock)).toBeUndefined()
})
