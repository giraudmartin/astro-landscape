import { PerspectiveCamera } from 'three'
import { expect, it, vi } from 'vitest'
import { createNightSky } from '../nightSky'

vi.mock('../nasaSkyTiles', () => ({ loadNasaSkyTilesManifest: async () => null }))

it('reveals only point sources at totality and restores the normal day/night cycle', () => {
  const sky = createNightSky()
  const camera = new PerspectiveCamera(60, 1, 0.5, 500000)
  const planets = sky.root.getObjectByName('eclipsePlanets')!
  const veil = sky.root.getObjectByName('nightSkyVeil')!
  const frame = (solarLight: number, sunAltitudeDeg = 8) => {
    sky.update({
      utcMs: Date.parse('2026-08-12T18:29:08Z'), lat: 42.343, lon: -3.697, elevationM: 860,
      solarLight, sunAltitudeDeg, camera, showMilkyWay: true, showConstellations: true,
    })
    return [sky.vectors.points.visible, planets.visible, veil.visible, sky.vectors.figures.visible]
  }
  try {
    expect(frame(0.1)).toEqual([false, false, false, false])
    expect(frame(0)).toEqual([true, true, false, false])
    expect(frame(1)).toEqual([false, false, false, false])
    expect(frame(1, -20)).toEqual([true, false, true, true])
  } finally {
    sky.dispose()
  }
})
