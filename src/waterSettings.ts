export const WATER_TYPES = ['auto', 'lake', 'bay', 'sea', 'river'] as const
export type WaterType = typeof WATER_TYPES[number]
export type WaterSettings = {
  enabled: boolean
  type: WaterType
  wind: number
  direction: number
  roughness: number
  reflection: number
  satellite: number
  wet: number
  quality: 25 | 50 | 100
}

export const DEFAULT_WATER: WaterSettings = {
  enabled: true, type: 'auto', wind: 3, direction: 110,
  roughness: 35, reflection: 85, satellite: 100, wet: 0, quality: 25,
}

export function normalizeWater(value: unknown): WaterSettings {
  if (!value || typeof value !== 'object') return DEFAULT_WATER
  const row = value as Partial<WaterSettings>
  const number = (key: 'wind'|'direction'|'roughness'|'reflection'|'satellite'|'wet', max: number) => {
    const n = row[key]
    return n != null && Number.isInteger(n) && n >= 0 && n <= max ? n : DEFAULT_WATER[key]
  }
  return {
    enabled: row.enabled !== false,
    type: row.type && WATER_TYPES.includes(row.type) ? row.type : 'auto',
    wind: number('wind',20), direction: number('direction',360),
    roughness: number('roughness',100), reflection: number('reflection',150),
    satellite: number('satellite',100), wet: number('wet',100),
    quality: row.quality === 50 || row.quality === 100 ? row.quality : 25,
  }
}

export function encodeWater(w: WaterSettings) {
  const fields = [Number(w.enabled),w.type,w.wind,w.direction,w.roughness,w.reflection,w.wet,w.quality]
  if (w.satellite !== DEFAULT_WATER.satellite) fields.push(w.satellite)
  return fields.join('.')
}

export function decodeWater(raw: string | null) {
  if (!raw || raw.length > 40) return undefined
  const [enabled,type,wind,direction,roughness,reflection,wet,quality,satellite] = raw.split('.')
  const result = normalizeWater({enabled:enabled==='1', type, wind:Number(wind),
    direction:Number(direction),roughness:Number(roughness),reflection:Number(reflection),
    wet:Number(wet),quality:Number(quality),satellite:Number(satellite)})
  const encoded = encodeWater(result)
  // Earlier versions explicitly appended 100 when full influence was selected.
  return encoded === raw || (result.satellite === DEFAULT_WATER.satellite &&
    raw === encoded+'.'+DEFAULT_WATER.satellite) ? result : undefined
}

export type WaterStatus = WaterType | 'loading' | 'none' | 'unavailable'
