import { horizontalFovDegFromFocalMm, SENSOR_CROP_FACTOR } from './lensFov'
import { panoramaCoverageDeg } from './panorama'
import { framingNightGroupDay, type PersonalFraming, type FramingNightGroup } from './personalFramings'

export const initialFilters = {
  query: '', type: '', upcoming: false,
}

export function filterLibrary<T extends PersonalFraming>(
  rows: T[], spotId: string | null, filters: typeof initialFilters, now: number,
) {
  const query = filters.query.trim().toLocaleLowerCase()
  return rows.filter(row =>
    (spotId === 'all' || (spotId === 'unlinked' ? row.spotId.startsWith('geo:') : row.spotId === spotId)) &&
    (!query || (row.name + ' ' + row.spotName).toLocaleLowerCase().includes(query)) &&
    (!filters.upcoming || (Date.parse(row.peakUtc) >= now && row.status !== 'done')) &&
    (!filters.type || row.view.frameMode === filters.type))
}

/** Group only adjacent nights so local dates across time zones never reorder shots. */
export function upcomingGroups<T extends PersonalFraming>(rows: T[]) {
  const groups: FramingNightGroup<T>[] = []
  for (const row of [...rows].sort((a,b) => Date.parse(a.peakUtc) - Date.parse(b.peakUtc))) {
    const day = framingNightGroupDay(row.peakLocal)
    const last = groups.at(-1)
    if (last?.day === day) last.items.push(row)
    else groups.push({ day, items: [row] })
  }
  return groups
}

export function framingField({view}: PersonalFraming) {
  const width = horizontalFovDegFromFocalMm(view.focalMm, view.orientation, SENSOR_CROP_FACTOR[view.sensorFormat])
  const plan = view.frameMode === 'pano' && view.panorama
  return plan ? Math.min(360, panoramaCoverageDeg(width, plan.columns, plan.overlapPercent)) : width
}
