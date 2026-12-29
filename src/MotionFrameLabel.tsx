import { useLayoutEffect, useRef, useState } from 'react'
import type { Pt2 } from './panoOptics'

type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>

// The 62 × 20 badge needs a small gap around both the stroke and the UI.
export function motionLabelPosition(strokes: Pt2[][], start: boolean, w: number, h: number, boxes: Box[]) {
  const inset = Math.min(92, w / 2)
  let best = Infinity
  let point: Pt2 | undefined
  function consider(x: number, y: number, score: number) {
    if (score >= best || x < 35 || x > w - 35 || y < 14 || y > h - 14) return
    if (boxes.some(b => x > b.left - 35 && x < b.right + 35 && y > b.top - 14 && y < b.bottom + 14)) return
    point = { x, y }
    best = score
  }
  for (const stroke of strokes) for (const p of stroke) {
    if (p.x < 0 || p.x > w || p.y < 0 || p.y > h) continue
    const x = Math.max(inset, Math.min(w - inset, p.x + (start ? 36 : -36)))
    const y = Math.max(14, Math.min(h - 14, p.y + (start ? 15 : -15)))
    const score = start ? p.x + p.y : w - p.x + h - p.y
    consider(x, y, score)
    // If a corner is obscured, favour a nearby point on the frame before
    // displacing the badge to the nearest free edge of a panel.
    if (score >= best) continue
    for (const b of boxes) {
      for (const edge of [b.top - 14, b.bottom + 14]) consider(x, edge, score + 2 * Math.abs(edge - y))
      for (const edge of [b.left - 35, b.right + 35]) consider(edge, y, score + 2 * Math.abs(edge - x))
    }
  }
  return point
}

export function MotionFrameLabel({ strokes, start, color, label, width, height }: {
  strokes: Pt2[][]; start: boolean; color: string; label: string; width: number; height: number
}) {
  const ref = useRef<SVGGElement>(null)
  const [boxes, setBoxes] = useState<Box[]>([])
  useLayoutEffect(() => {
    const svg = ref.current!.ownerSVGElement!
    const selector = '.tl-picker, .moon-timeline-dock, .vf-camera-pop, .moon-preview-bearing-tape'
    const measure = () => {
      const area = svg.getBoundingClientRect()
      if (!area.width || !area.height) return
      const sx = width / area.width, sy = height / area.height
      const next: Box[] = []
      for (const el of document.querySelectorAll(selector)) {
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height) continue
        next.push({ left: (r.left - area.left) * sx, right: (r.right - area.left) * sx,
          top: (r.top - area.top) * sy, bottom: (r.bottom - area.top) * sy })
      }
      setBoxes(next)
    }
    const observer = new ResizeObserver(measure)
    const observe = () => {
      observer.disconnect()
      for (const el of document.querySelectorAll(selector)) observer.observe(el)
      measure()
    }
    observe()
    const changes = new MutationObserver(observe)
    const capsule = document.querySelector('.vf-capture-capsule.is-expanded')
    if (capsule) changes.observe(capsule, { childList: true, subtree: true })
    return () => { observer.disconnect(); changes.disconnect() }
  }, [width, height, start])
  const p = motionLabelPosition(strokes, start, width, height, boxes)
  return <g ref={ref} transform={p ? `translate(${p.x} ${p.y})` : undefined}>
    {p && <>
      <rect x={-31} y={-10} width={62} height={20} rx={5} fill="#07101ee6" />
      <text textAnchor="middle" y={4} fill={color} fontSize={12} fontWeight={600}>{label}</text>
    </>}
  </g>
}
