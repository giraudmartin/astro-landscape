import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { PhotoFrameOverlay } from '../PhotoFrameOverlay'

it('distinguishes short and long pans across north and hides tiny arrows', () => {
  function arrows(yaw: number, longPan = false) {
    const html = renderToStaticMarkup(PhotoFrameOverlay({
      stageW: 1200, stageH: 800, stageVfovDeg: 100, orientation: 'landscape',
      opticalVfovDeg: 40,
      worldLock: { locked: false, lockYawDeg: 0, lockPitchDeg: 0, lookYawDeg: 0, lookPitchDeg: 0 },
      motionPath: { start: { yaw: 350, pitch: 0 }, end: { yaw, pitch: 0 }, longPan, railCm: 0, railAz: 0 },
    }))
    return Array.from(html.matchAll(/<polyline points="([^"]+)" marker-end=/g), match => {
      const xs = match[1]!.split(' ').map(pair => parseFloat(pair))
      return Math.sign(xs[xs.length - 1]! - xs[0]!)
    })
  }
  expect(arrows(10)).toEqual([1])
  expect(arrows(10, true)).toEqual([-1, -1])
  expect(arrows(351)).toEqual([])
  expect(arrows(350, true)).toEqual([1, 1])
})

it('projects motorized endpoints like locked photos across north, including sensor roll', () => {
  for (const lookYawDeg of [350, 10]) {
    const worldLock = { locked: false, lockYawDeg: 0, lockPitchDeg: 0, lookYawDeg, lookPitchDeg: 10 }
    const view = {
      stageW: 1200, stageH: 800, stageVfovDeg: 100, orientation: 'landscape' as const,
      opticalVfovDeg: 40, frameRollDeg: 15, worldLock,
    }
    const motionFrames = [
      { endpoint: 'start' as const, label: 'Départ', yaw: 355, pitch: 10 },
      { endpoint: 'end' as const, label: 'Arrivée', yaw: 8, pitch: 15 },
    ]
    const html = renderToStaticMarkup(PhotoFrameOverlay({ ...view, motionFrames }))
    for (const { endpoint, yaw, pitch } of motionFrames) {
      const locked = renderToStaticMarkup(PhotoFrameOverlay({
        ...view, worldLock: { ...worldLock, locked: true, lockYawDeg: yaw, lockPitchDeg: pitch },
      }))
      const outline = locked.match(/<polyline points="([^"]+)"/)![1]
      expect(html).toContain(`data-motion-frame="${endpoint}"><polyline points="${outline}"`)
    }
  }
})

// Intersect the horizontal centre line with the SVG mask's closed cells.
function maskContains(path: string, x: number) {
  return path.split('M').slice(1).some(cell => {
    const points = cell.slice(0, -1).split(' ').map(p => p.split(',').map(Number))
    let inside = false
    points.forEach(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]
      if ((ay > 500) !== (by > 500) && x < ax + (500 - ay) * (bx - ax) / (by - ay)) {
        inside = !inside
      }
    })
    return inside
  })
}

it('keeps the 14 mm photo cutout on the correct side throughout a full turn', () => {
  const halfAngle = Math.atan(18 / 14)
  for (const yaw of [0, 45, 93, 118, 128, 129, 150, 180, 210, 231, 242, 267, 315, 360]) {
    const html = renderToStaticMarkup(PhotoFrameOverlay({
      stageW: 2000, stageH: 1000, stageVfovDeg: 140.8, orientation: 'landscape',
      opticalHfovDeg: halfAngle * 360 / Math.PI,
      opticalVfovDeg: Math.atan(12 / 14) * 360 / Math.PI,
      worldLock: { locked: true, lockYawDeg: 0, lockPitchDeg: 0, lookYawDeg: yaw, lookPitchDeg: 0 },
    }))
    const path = html.match(/<mask[^>]*>.*?<path d="([^"]*)"/)![1]
    for (const x of [37, 173, 419, 701, 1000, 1299, 1581, 1827, 1963]) {
      const offset = 2 * Math.atan((x - 1000) / 500 * Math.tan(140.8 * Math.PI / 720))
      const inFrame = Math.cos(yaw * Math.PI / 180 + offset) > Math.cos(halfAngle)
      expect(maskContains(path, x), 'yaw ' + yaw + ', x ' + x).toBe(inFrame)
    }
  }
})
