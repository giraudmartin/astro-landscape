import type { AlignmentSite, AlignmentWindow } from './alignmentSearch'
import type { HorizontalPosition } from './celestialObjects/types'

export type AlignmentGuideState = AlignmentWindow & {
  edit?: (next: AlignmentWindow) => void
  profile: AlignmentSite | null
}
type Angles = { az: number; alt: number }
let guideId = 0

/** Test the centre against the same ±5° horizon used by the hatch. */
export function spotMatches(az: number, alt: number, box: AlignmentGuideState, sky: HorizontalPosition) {
  const p = box.profile
  if (!p || p.foregroundBlocked || Math.abs(p.az - az) >= 0.001 || Math.abs(p.alt - alt) >= 0.001) return false
  const dx = ((sky.azimuthDeg - az + 540) % 360) - 180
  if (Math.abs(dx) > box.tolerance + 1e-9 ||
      Math.abs(sky.altitudeDeg - alt - box.offset) > box.vertical + 1e-9) return false
  const last = p.horizons.length - 1
  if (last < 1) return false
  const x = Math.max(0, Math.min(last, (dx + 5) / 10 * last))
  const i = Math.min(last - 1, Math.floor(x))
  const horizon = p.horizons[i]! + (p.horizons[i + 1]! - p.horizons[i]!) * (x - i)
  return sky.altitudeDeg >= horizon
}

export function resizeAlignment(box: AlignmentWindow, u: number, v: number, start: Angles, end: Angles): AlignmentWindow {
  const dx = ((end.az - start.az + 540) % 360) - 180
  const dy = end.alt - start.alt
  const limit = (value: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Math.round(value * 100) / 100))
  return {
    tolerance: limit(box.tolerance + u * dx, 0.05, 5),
    vertical: limit(box.vertical + v * dy, 0.05, 5),
    offset: !u && !v ? limit(box.offset + dy, 0, 30) : box.offset,
  }
}

type Point = { x: number; y: number }
type Project = (az: number, alt: number) => Point | null

// Sample constant azimuth/altitude edges, which can curve in wide projections.
export function createAlignmentGuide(layer: HTMLElement, anglesAt: (x: number, y: number) => Angles | null) {
  const pattern = 'alignment-hatch-' + ++guideId
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  svg.style.cssText = 'position:absolute;inset:0;z-index:5;pointer-events:none;display:none;filter:drop-shadow(0 1px 2px #000b)'
  svg.innerHTML = `
    <path fill="#7ddea8" fill-opacity=".12" />
    <path fill="none" stroke="#fff" stroke-opacity=".65" stroke-dasharray="4 4" />
    <path fill="none" stroke="#7ddea8" stroke-width="2" />
    <path fill="none" stroke="#ffca83" stroke-width="2" />
    <path fill="url(#${pattern})" />
    <g><rect x="-37" y="-10" width="74" height="20" rx="6" fill="#10151eed"/>
      <text fill="#9af3bf" y="4" text-anchor="middle" font-size="12"/></g>
    <g><rect x="-37" y="-10" width="74" height="20" rx="6" fill="#10151eed"/>
      <text fill="#ffca83" y="4" text-anchor="middle" font-size="12"/></g>
    <defs><pattern id="${pattern}" width="9" height="9" patternUnits="userSpaceOnUse">
      <rect width="9" height="9" fill="#121622" opacity=".3"/>
      <path d="M0 9L9 0" stroke="#ffdbad" stroke-width="1.5" opacity=".6"/>
    </pattern></defs>`
  layer.append(svg)
  const [fill, axes, horizontal, vertical, hatch, azLabel, altLabel] = Array.from(svg.children)
  let current: AlignmentGuideState | null = null
  let drag: { id: number; start: Angles; box: AlignmentWindow } | null = null
  const handles = [[-1, 1], [1, 1], [1, -1], [-1, -1], [0, 1], [0, -1], [-1, 0], [1, 0], [0, 0]].map(([u, v]) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    const center = !u && !v
    const cursor = u && v ? (u === v ? 'nesw' : 'nwse') : u ? 'ew' : 'ns'
    node.style.cssText = `cursor:${cursor}-resize;touch-action:none`
    node.innerHTML = '<circle r="15" fill="transparent"/>' + (center
      ? '<circle r="5" fill="white" stroke="#101720" stroke-width="2"/>'
      : `<rect x="-4.5" y="-4.5" width="9" height="9" rx="2.5" fill="${u && v ? 'white' : u ? '#7ddea8' : '#ffca83'}" stroke="#101720" stroke-width="1.5"/>`)
    node.onpointerdown = event => {
      event.stopPropagation()
      if (drag || !current?.edit || event.button !== 0) return
      const start = anglesAt(event.clientX, event.clientY)
      if (!start) return
      event.preventDefault()
      node.setPointerCapture(event.pointerId)
      drag = { id: event.pointerId, start, box: current }
    }
    const move = (event: PointerEvent) => {
      if (drag?.id !== event.pointerId) return
      event.stopPropagation()
      const end = anglesAt(event.clientX, event.clientY)
      if (end) current?.edit?.(resizeAlignment(drag.box, u, v, drag.start, end))
    }
    node.onpointermove = move
    node.onlostpointercapture = node.onpointercancel = node.onpointerup = event => {
      if (event.type === 'pointerup') move(event)
      if (drag?.id === event.pointerId) drag = null
      event.stopPropagation()
    }
    for (const type of ['touchstart', 'touchmove', 'touchend', 'click', 'dblclick', 'contextmenu']) {
      node.addEventListener(type, event => {
        event.stopPropagation()
        if (type === 'contextmenu') event.preventDefault()
      })
    }
    svg.append(node)
    return { node, u, v }
  })
  let matched = false
  let signal: SVGGElement | null = null
  function stopSignal() {
    matched = false
    fill.classList.remove('spot-aligned')
    signal?.remove()
    signal = null
  }
  function startSignal() {
    matched = true
    fill.classList.add('spot-aligned')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const group = document.createElementNS(svg.namespaceURI!, 'g') as SVGGElement
    group.classList.add('spot-signal')
    group.innerHTML = '<path pathLength="100" /><path pathLength="100" />'
    group.lastElementChild!.addEventListener('animationend', () => {
      group.remove()
      if (signal === group) signal = null
    }, { once: true })
    svg.append(group)
    signal = group
  }
  const hide = () => {
    if (matched) stopSignal()
    current = null
    drag = null
    svg.style.display = 'none'
  }
  function draw(az: number, alt: number, box: AlignmentGuideState, project: Project,
    width: number, height: number, sky: HorizontalPosition | null = null) {
    const center = alt + box.offset
    const at = (u: number, v: number) => project(az + u * box.tolerance, Math.min(90, Math.max(-90, center + v * box.vertical)))
    const mid = at(0, 0)
    if (!mid || center - box.vertical > 90) return hide()
    function line(x: number, y: number, dx: number, dy: number) {
      let path = ''
      let last: Point | null = null
      for (let i = 0; i <= 8; i++) {
        const p = at(x + dx * i / 8, y + dy * i / 8)
        if (!p || !Number.isFinite(p.x + p.y) || (last && Math.abs(last.x - p.x) > width / 2)) return ''
        path += (i ? 'L' : 'M') + p.x.toFixed(2) + ' ' + p.y.toFixed(2)
        last = p
      }
      return path
    }
    const edges = [line(-1, 1, 2, 0), line(1, 1, 0, -2), line(1, -1, -2, 0), line(-1, -1, 0, 2)]
    if (edges.some(edge => !edge)) return hide()
    fill.setAttribute('d', edges.map((edge, i) => i ? edge.replace('M', 'L') : edge).join('') + 'Z')
    horizontal.setAttribute('d', edges[0] + edges[2])
    vertical.setAttribute('d', edges[1] + edges[3])
    axes.setAttribute('d', line(-1, 0, 2, 0) + line(0, -1, 0, 2))
    current = box
    // Keep neighbouring handles reachable when the camera is zoomed out.
    const right = at(1, 0)!
    const top = at(0, 1)!
    const gap = Math.min(Math.hypot(right.x - mid.x, right.y - mid.y), Math.hypot(top.x - mid.x, top.y - mid.y))
    const radius = String(Math.max(5, Math.min(15, gap / 2)))
    for (const { node, u, v } of handles) {
      const p = at(u, v)!
      node.setAttribute('transform', `translate(${p.x} ${p.y})`)
      node.style.pointerEvents = box.edit ? 'all' : 'none'
      node.firstElementChild!.setAttribute('r', radius)
    }
    const profile = box.profile
    let mask = ''
    if (profile && Math.abs(profile.az - az) < 0.001 && Math.abs(profile.alt - alt) < 0.001) {
      const samples = profile.horizons
      const steps = Math.max(8, 2 * Math.ceil(box.tolerance / 0.05))
      for (let i = 0; i <= steps; i++) {
        const u = 2 * i / steps - 1
        const index = (1 + u * box.tolerance / 5) * (samples.length - 1) / 2
        const j = Math.floor(index)
        const horizon = samples[j] + ((samples[j + 1] ?? samples[j]) - samples[j]) * (index - j)
        const p = at(u, Math.min(1, Math.max(-1, (horizon - center) / box.vertical)))
        if (!p) { mask = ''; break }
        mask += (i ? 'L' : 'M') + p.x.toFixed(2) + ' ' + p.y.toFixed(2)
      }
    }
    hatch.setAttribute('d', mask ? mask + edges[2].replace('M', 'L') + 'Z' : '')
    const label = (node: Element, p: Point, distance: number, text: string) => {
      const length = Math.max(0.001, Math.hypot(p.x - mid.x, p.y - mid.y))
      const dx = (p.x - mid.x) * distance / length
      const dy = (p.y - mid.y) * distance / length
      const inside = p.x + dx < 40 || p.x + dx > width - 40 || p.y + dy < 14 || p.y + dy > height - 14
      const x = p.x + (inside ? -dx : dx)
      const y = p.y + (inside ? -dy : dy)
      node.setAttribute('transform', `translate(${x} ${y})`)
      if (node.lastElementChild!.textContent !== text) node.lastElementChild!.textContent = text
    }
    label(azLabel, top, 22, '↔ ±' + box.tolerance + '°')
    label(altLabel, right, 50, '↕ ±' + box.vertical + '°')
    const inside = sky && spotMatches(az, alt, box, sky)
    if (!inside && matched) stopSignal()
    if (inside && !matched && mid.x >= 0 && mid.x <= width && mid.y >= 0 && mid.y <= height) startSignal()
    if (signal) {
      for (const side of [-1, 1]) {
        const path = line(0, 1, side, 0) + line(side, 1, 0, -2).replace('M', 'L') +
          line(side, -1, -side, 0).replace('M', 'L')
        signal.children[side < 0 ? 0 : 1]!.setAttribute('d', path)
      }
    }
    svg.style.display = 'block'
  }
  return { draw, hide }
}
