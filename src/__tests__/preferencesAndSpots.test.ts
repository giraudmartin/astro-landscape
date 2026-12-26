import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  APP_SETTINGS_STORAGE_KEY, DEFAULT_APP_SETTINGS, loadAppSettings, patchAppSettings,
} from '../appSettings'
import {
  PERSONAL_SPOTS_STORAGE_KEY, createPersonalSpot, createPersonalSpotFolder,
  filterMapVisiblePersonalSpots, loadPersonalSpotsState, movePersonalSpotToFolder,
  removePersonalSpotFolder, savePersonalSpotsState, setPersonalSpotFolderVisible,
  setPersonalSpotVisible, upsertPersonalSpot, upsertPersonalSpotFolder,
} from '../personalSpots'

beforeEach(() => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  })
})
afterEach(() => { vi.unstubAllGlobals() })

describe('browser storage recovery', () => {
  it.each(['{broken', 'null', 'true', '"abc"'])('recovers from %s', raw => {
    localStorage.setItem(APP_SETTINGS_STORAGE_KEY, raw)
    localStorage.setItem(PERSONAL_SPOTS_STORAGE_KEY, raw)
    expect(loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS)
    expect(loadPersonalSpotsState()).toEqual({ folders: [], spots: [] })
  })

  it('lets the user keep working when private browsing blocks storage', () => {
    vi.stubGlobal('localStorage', {
      getItem() { throw new Error('blocked') },
      setItem() { throw new Error('quota') },
    })
    expect(loadPersonalSpotsState().spots).toEqual([])
    expect(patchAppSettings({ locale: 'fr' }).locale).toBe('fr')
    expect(loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS)
  })

  it('isolates nested defaults between sessions', () => {
    const settings = loadAppSettings()
    settings.immersive.panorama.rows = 31
    expect(loadAppSettings().immersive.panorama.rows).not.toBe(31)
  })

  it.each([[undefined, true], [false, false], [true, true]])('migrates plan heatmap (%s)', (flag, expected) => {
    localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify({
      map: { basemapMode: 'plan', plHeatmapEnabled: flag, plHeatmapOpacity: 50 },
      timeline: { zoomIndex: -5 }, immersive: { weatherLowClouds: 140, weatherHighClouds: -8 },
    }))
    expect(loadAppSettings()).toMatchObject({
      map: { plHeatmapEnabled: expected, plHeatmapOpacity: 1 },
      timeline: { zoomIndex: 0 }, immersive: { weatherLowClouds: 100, weatherHighClouds: 0 },
    })
  })

  it('keeps independent edits when several panels write settings', () => {
    patchAppSettings({ locale: 'fr', immersive: { focalMm: 85 }, timeline: { collapsed: true } })
    patchAppSettings({ map: { plHeatmapOpacity: 0.3 }, timeline: { advanced: true } })
    expect(loadAppSettings()).toMatchObject({
      locale: 'fr', immersive: { focalMm: 85 }, timeline: { collapsed: true, advanced: true },
      map: { plHeatmapOpacity: 0.3 },
    })
  })
})

describe('personal library', () => {
  const spot = createPersonalSpot({ name: ' North ', lat: 45, lon: -1 })
  const folder = createPersonalSpotFolder({ name: 'Coast' })

  it('ignores legacy global ground settings', () => {
    localStorage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify({
      immersive: { groundNightBrightness: 0, groundNightTint: 2 },
    }))
    expect(loadAppSettings().immersive).not.toHaveProperty('groundNightBrightness')
    expect(loadAppSettings().immersive).not.toHaveProperty('groundNightTint')
  })

  it('restores and resets night ground independently for each spot', () => {
    const groundNight = { saturation: 0.8, brightness: 0, contrast: 1.2, temperature: -1, tint: 0.5 }
    const other = createPersonalSpot({ name: 'South', lat: -20, lon: 45 })
    savePersonalSpotsState({ folders: [], spots: [{ ...spot, groundNight }, other] })
    const { spots } = loadPersonalSpotsState()
    expect(spots.find(s => s.id === spot.id)?.groundNight).toEqual(groundNight)
    expect(spots.find(s => s.id === other.id)?.groundNight).toBeUndefined()
    savePersonalSpotsState({ folders: [], spots: spots.map(s => ({
      ...s, groundNight: s.id === spot.id ? undefined : groundNight,
    })) })
    const restored = loadPersonalSpotsState().spots
    expect(restored.find(s => s.id === spot.id)?.groundNight).toBeUndefined()
    expect(restored.find(s => s.id === other.id)?.groundNight).toEqual(groundNight)
  })

  it('preserves unknown altitude across a save and reload', () => {
    savePersonalSpotsState({ folders: [folder], spots: [spot] })
    expect(loadPersonalSpotsState()).toEqual({ folders: [folder], spots: [spot] })
  })

  it('migrates a legacy list and detaches orphaned spots', () => {
    localStorage.setItem(PERSONAL_SPOTS_STORAGE_KEY, JSON.stringify([
      null, { lat: 91, lon: 1 }, { lat: 10, lon: -181 }, { lat: 'oops', lon: 1 },
      { lat: '0', lon: '180', heightM: 0, name: ' Port ', folderId: 'gone' },
    ]))
    expect(loadPersonalSpotsState().spots).toEqual([
      expect.objectContaining({ lat: 0, lon: 180, heightM: 0, name: 'Port', folderId: null, visible: true }),
    ])
  })

  it.each([null, '', '  ', false])('does not move a malformed location to the equator (%j)', lat => {
    localStorage.setItem(PERSONAL_SPOTS_STORAGE_KEY, JSON.stringify([{ lat, lon: 2 }]))
    expect(loadPersonalSpotsState().spots).toEqual([])
  })

  it('keeps individual visibility when hiding and removing a folder', () => {
    const second = createPersonalSpot({ name: 'South', lat: -20, lon: 45, folderId: folder.id })
    const moved = movePersonalSpotToFolder([spot, second], spot.id, folder.id)
    expect(spot.folderId).toBeNull()
    const hidden = setPersonalSpotVisible(moved, second.id, false)
    const folders = setPersonalSpotFolderVisible([folder], folder.id, false)
    expect(filterMapVisiblePersonalSpots(hidden, folders)).toEqual([])
    expect(filterMapVisiblePersonalSpots(hidden, [folder])).toEqual([moved[0]])
    const next = removePersonalSpotFolder(hidden, folders, folder.id)
    expect(next.folders).toEqual([])
    expect(next.spots.map(s => s.folderId)).toEqual([null, null])
    expect(filterMapVisiblePersonalSpots(next.spots, [])).toEqual([spot])
  })

  it('updates by id without duplicates and sorts by recency and folder name', () => {
    const newer = { ...spot, id: 'new', createdAtIso: '2099-01-01' }
    const original = [spot, newer]
    const renamed = { ...spot, name: 'East' }
    expect(upsertPersonalSpot(original, renamed)).toEqual([newer, renamed])
    expect(original[0].name).toBe('North')
    const alpine = createPersonalSpotFolder({ name: 'Alps' })
    expect(upsertPersonalSpotFolder([folder], alpine)).toEqual([alpine, folder])
  })
})
