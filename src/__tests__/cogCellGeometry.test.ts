import { describe, expect, it } from 'vitest'
import {
  bearingDegCwFromNorth,
  cellGeometry,
  haversineKm,
} from '../lightPollution/sampleFromCog'

describe('cellGeometry', () => {
  it('matches per-cell haversine and bearing bit-for-bit', () => {
    // VIIRS-like 15" global grid, 300 km window around Chamonix.
    const grid = { west: -180, east: 180, south: -65, north: 75, width: 86_400, height: 33_600 }
    const lat = 45.9813
    const lon = 6.8878
    const winX0 = 44_000
    const winY0 = 6_900
    const winW = 380
    const winH = 260
    const cells = cellGeometry(grid, lat, lon, winX0, winY0, winW, winH)
    let mismatches = 0
    for (let row = 0; row < winH; row += 3) {
      for (let col = 0; col < winW; col += 3) {
        const px = winX0 + col
        const py = winY0 + row
        const cLon = grid.west + ((px + 0.5) / grid.width) * (grid.east - grid.west)
        const cLat = grid.north - ((py + 0.5) / grid.height) * (grid.north - grid.south)
        if (cells.rowLat[row] !== cLat) mismatches++
        if (cells.distanceKm(row, col) !== haversineKm(lat, lon, cLat, cLon)) mismatches++
        if (cells.bearingDeg(row, col) !== bearingDegCwFromNorth(lat, lon, cLat, cLon)) mismatches++
      }
    }
    expect(mismatches).toBe(0)
  })
})
