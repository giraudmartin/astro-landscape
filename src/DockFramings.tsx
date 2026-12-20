import { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { PersonalFraming } from './personalFramings'
import { FramingsFocusIcon } from './psIcons'
import { useT } from './i18n'

type Pin = { x: number; y: number; anchor?: { x: number; y: number }; shot: PersonalFraming }
type Group = Pin & { ids: string[] }

/** Keep the selected shot as the anchor. Compare in pixels so zoom separates nearby tripods. */
export function groupDockPins(pins: Pin[], activeId: string | null): Group[] {
  const groups: Group[] = []
  const ordered = [...pins].sort((a,b) => Number(b.shot.id === activeId) - Number(a.shot.id === activeId))
  for (const pin of ordered) {
    const group = groups.find(g => Math.hypot(g.x - pin.x, g.y - pin.y) < 44)
    if (group) group.ids.push(pin.shot.id)
    else groups.push({ ...pin, ids: [pin.shot.id] })
  }
  return groups
}

export function DockFramings({ map, shots, activeId, onPick }: {
  map: MapLibreMap
  shots: PersonalFraming[]
  activeId: string | null
  onPick: (ids: string[]) => void
}) {
  const t = useT()
  const [groups, setGroups] = useState<Group[]>([])
  const container = map.getContainer()
  useLayoutEffect(() => {
    const sync = () => {
      const w = container.clientWidth, h = container.clientHeight
      const center = map.getCenter().lng
      const pins: Pin[] = []
      for (const shot of shots) {
        const lon = shot.lon + 360 * Math.round((center - shot.lon) / 360)
        const { x, y } = map.project([lon, shot.lat])
        if (x < 0 || x > w || y < 0 || y > h) continue
        // Group the actual badges, including those shifted inward at the edges.
        pins.push({
          shot, anchor: { x, y },
          x: Math.max(24, Math.min(w - 24, x)),
          y: y < 67 ? y + 43 : y - 43,
        })
      }
      setGroups(groupDockPins(pins, activeId))
    }
    sync()
    map.on('move', sync)
    map.on('resize', sync)
    return () => {
      map.off('move', sync)
      map.off('resize', sync)
    }
  }, [container, map, shots, activeId])
  return createPortal(groups.map(({ shot, x, y, ids, anchor }) => {
    const active = shot.id === activeId
    const label = ids.length > 1 ? t('framings.countOther', { n: ids.length }) : shot.name
    return <button type="button" className={'dock-framing' + (active ? ' is-selected' : '')}
      key={shot.id} title={label} aria-label={label}
      style={{ left: x, top: y }}
      onClick={event => { event.stopPropagation(); onPick(ids) }}>
      {anchor && <svg className="dock-framing__stem" width="42" height="42" aria-hidden="true">
        <line x1="21" y1="21" x2={21 + anchor.x - x} y2={21 + anchor.y - y} stroke="currentColor" strokeWidth="2" />
      </svg>}
      <span className="dock-framing__badge">
        {ids.length > 1 ? ids.length : <FramingsFocusIcon />}
        {(active || ids.length === 1) && <i style={{ transform: 'rotate(' + (shot.view.bearingDeg - map.getBearing()) + 'deg)' }} />}
      </span>
    </button>
  }), container)
}
