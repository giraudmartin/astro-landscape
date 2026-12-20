export const defaultAurora = {
  enabled: false, forecast: false, kp: 4,
  gain: 100, peaks: true,
}
export type AuroraSettings = typeof defaultAurora

// Only the spatial field and its timestamp come from NOAA. Keep the
// user's simulated settings intact for the return to manual mode.
export function effectiveAurora(settings: AuroraSettings): AuroraSettings {
  return settings.forecast
    ? { ...defaultAurora, enabled: settings.enabled, forecast: true }
    : settings
}

export function matchesForecast(utc: number, validAt: number) {
  return Math.floor(utc / 60000) === Math.floor(validAt / 60000)
}

export function encodeAurora(a: AuroraSettings) {
  if (!a.enabled) return ''
  const mode = a.forecast ? 'noaa' : a.peaks ? a.kp : 'steady'+a.kp
  return [mode, a.gain].join(',')
}

export function decodeAurora(raw: string | null): AuroraSettings | undefined {
  if (!raw || raw.length>80) return
  // Older links may contain simulated coordinates, inclination and colors.
  // Keep the original field positions, but always use the selected site.
  const fields = raw.split(',')
  if (![1,2,3,6,9].includes(fields.length)) return
  if (!fields.slice(6).every(c => /^[0-9a-f]{6}$/i.test(c))) return
  const [mode,lat,hour,gain,speed,tilt] = fields
  const manual = fields.length===2 && /^(storm|steady)([0-9])$/.exec(mode)
  if (!manual && !/^(noaa|[0-9])$/.test(mode)) return
  if (fields.length !== 2 && (lat || hour)) {
    if (!lat || !hour || !(Number(lat)>=35 && Number(lat)<=90 && Number(hour)>=0 && Number(hour)<24)) return
  }
  const a = { ...defaultAurora, enabled:true, forecast:mode==='noaa' }
  if (manual) {
    a.peaks = manual[1] !== 'steady'
    a.kp = Number(manual[2])
  } else if (!a.forecast) a.kp = Number(mode)
  if (fields.length === 2) {
    const intensity = Number(fields[1])
    if (!fields[1] || !Number.isInteger(intensity) || intensity<0 || intensity>100) return
    a.gain = intensity
  } else if (gain !== undefined) {
    if (!gain || !speed || !/^[01]$/.test(tilt)) return
    if (!(Number(gain)>=0 && Number(gain)<=250 && Number(speed)>=0 && Number(speed)<=300)) return
    a.gain = Math.min(100,Number(gain))
  }
  return a
}
