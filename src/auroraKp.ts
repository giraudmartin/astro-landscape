export const kpURL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json'

export type KpReading = {
  start: number
  end: number
  value: number
  status: 'observed' | 'estimated' | 'predicted'
  scale?: string
}

// SWPC time_tag is the UTC start of a three-hour interval, without a zone suffix.
export function kpAt(data: unknown, utc: number): KpReading | null {
  if (!Array.isArray(data)) return null
  for (const row of data) {
    if (typeof row?.time_tag !== 'string' || typeof row.kp !== 'number' ||
        !(row.kp >= 0 && row.kp <= 9) ||
        !['observed','estimated','predicted'].includes(row.observed)) continue
    const start = Date.parse(row.time_tag.replace(/Z?$/, 'Z'))
    const end = start + 3*3600000
    if (start <= utc && utc < end) {
      return {start,end,value:row.kp,status:row.observed,
        scale:/^G[1-5]$/.test(row.noaa_scale) ? row.noaa_scale : undefined}
    }
  }
  return null
}
