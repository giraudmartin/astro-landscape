// Shared by the UI and alignment worker. Keep this dependency graph free of React.
import { Body, Equator, Horizon, Observer } from 'astronomy-engine'

export function sunAltitudeDegAt(
  lat: number,
  lon: number,
  elevationM: number,
  utcMs: number,
): number {
  return sunPositionAt(lat, lon, elevationM, utcMs).altitudeDeg
}

export function sunPositionAt(
  lat: number,
  lon: number,
  elevationM: number,
  utcMs: number,
): { altitudeDeg: number; azimuthDeg: number } {
  const observer = new Observer(lat, lon, elevationM / 1000)
  const at = new Date(utcMs)
  const eq = Equator(Body.Sun, at, observer, true, true)
  const horiz = Horizon(at, observer, eq.ra, eq.dec)
  return { altitudeDeg: horiz.altitude, azimuthDeg: horiz.azimuth }
}
