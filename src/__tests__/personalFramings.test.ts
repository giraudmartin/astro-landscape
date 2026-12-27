import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_TIMELAPSE_PLAN } from '../timelapse'
import {emission,placement,normalizeForeground} from '../foreground'
import { filterLibrary, framingField, initialFilters, upcomingGroups } from '../framingLibrary'
import {
  framingNightGroupDay,
  savePersonalFramings,
  loadPersonalFramings,
  framingNightLabel,
  framingTypeBadgeLabel,
  framingTypeKind,
  framingTypeLabel,
  groupFramingsByNight,
  createPersonalFraming,
  framingHasChanges,
  updateFramingCapture,
  framingGeoSpotId,
  framingPanelSpot,
  framingAttachment,
  renamePersonalFraming,
  resolveFramingSpots,
  suggestFramingName,
} from '../personalFramings'

const view = {
  frameMode: 'dslr' as const,
  focalMm: 35,
  orientation: 'landscape' as const,
  sensorFormat: 'ff' as const,
  frameRollDeg: 0,
  bearingDeg: 180,
  pitchDeg: 10,
  eyeHeightM: 1.7,
  panorama: null,
  timelapse: null,
}

describe('framing library', () => {
  const spot = { id: 'b', name: 'Andenes', lat: 28.7, lon: -17.8 }
  it('restores a local model by its library id without serialising the GLB',()=>{
    const item={...placement('local:2f039ea8-68d7-4791-902f-20e86f13c239',spot),yaw:47,scale:1.75}
    const saved=updateFramingCapture(row,{...view,foreground:[item]},Date.parse(row.peakUtc),null)
    const storage=new Map<string,string>()
    vi.stubGlobal('localStorage',{getItem:storage.get.bind(storage),setItem:storage.set.bind(storage)})
    try{
      expect(savePersonalFramings([saved])).toBe(true)
      expect(loadPersonalFramings()[0].view.foreground).toEqual([item])
    }finally{vi.unstubAllGlobals()}
  })
  it('round-trips foreground transforms and detects light edits without changing old framings',()=>{
    const tent={...placement('bivouac',spot),yaw:85,scale:1.13,lift:.15,power:120,kelvin:4100}
    const time=Date.parse(row.peakUtc)
    expect(framingHasChanges(row,{...view,foreground:[]},time)).toBe(false)
    const edited={...view,foreground:[tent]}
    expect(framingHasChanges(row,edited,time)).toBe(true)
    const saved=updateFramingCapture(row,edited,time,null)
    expect(saved.view.foreground).toEqual([tent])
    expect(framingHasChanges(saved,edited,time)).toBe(false)
    expect(framingHasChanges(saved,{...view,foreground:[{...tent,kelvin:2200}]},time)).toBe(true)
    expect(normalizeForeground([tent,tent,null,{...tent,id:'x',model:'unknown'}])).toEqual([tent])
    expect(emission(tent,3)).toBe(0)
    expect(emission(tent,-3)).toBe(.6)
    expect(emission(tent,-9)).toBe(1.2)
  })
  const row = createPersonalFraming({
    name: 'Photo', lat: spot.lat, lon: spot.lon, heightM: 2100,
    peakUtc: '2026-12-11T22:40:47.123Z', peakLocal: '2026-12-11T22:40:47',
    localDate: '2026-12-11', spotId: spot.id, spotName: 'Ancien nom',
    note: 'Repérage', source: 'migrated', thumbId: 'thumb', view,
  })

  it('reloads a motorized timelapse even without a thumbnail', () => {
    const motion = {
      start: { yaw: 270, pitch: 10 }, end: { yaw: 15, pitch: -5 },
      longPan: true, railCm: 120, railRiseCm: -12, railAz: 80,
    }
    const saved = createPersonalFraming({
      ...row, thumbId: null,
      view: { ...view, frameMode: 'timelapse', timelapse: {
        ...DEFAULT_TIMELAPSE_PLAN, support: 'motorized', motion,
      } },
    })
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) })
    try {
      expect(savePersonalFramings([saved])).toBe(true)
      expect(loadPersonalFramings()[0].view).toMatchObject({
        frameMode: 'timelapse', timelapse: { support: 'motorized', motion },
      })
    } finally { vi.unstubAllGlobals() }
  })

  it('reports failure when browser storage is unavailable', () => {
    vi.stubGlobal('localStorage', undefined)
    try {
      expect(savePersonalFramings([row])).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('keeps both linked shots visible when the tripod also has an unrelated shot', () => {
    const position = { lat: 28.7611, lon: -17.8673 }
    const place = { id: framingGeoSpotId(position.lat, position.lon), name: 'GPS' }
    const rows = resolveFramingSpots([
      { ...row, ...position },
      { ...row, id: 'pano', name: 'Pano' },
      { ...row, ...position, id: 'other', spotId: place.id },
    ], [spot])
    const current = framingPanelSpot(place, rows[0])
    expect(current).toEqual({ id: spot.id, name: spot.name })
    expect(filterLibrary(rows, current!.id, initialFilters, 0)).toEqual(rows.slice(0, 2))
    expect(framingPanelSpot(place, undefined)).toBe(place)
    expect(framingPanelSpot(place, rows[1])).toEqual(current)
  })

  it('detaches even at the exact pin, then reclassifies without moving the shot', () => {
    const detached = { ...row, ...framingAttachment(row) }
    expect(resolveFramingSpots([detached], [spot])[0].spotId).toBe(framingGeoSpotId(row.lat, row.lon))
    const other = { ...spot, id: 'other', name: 'Col', lat: 47 }
    const linked = { ...detached, ...framingAttachment(detached, other) }
    expect(resolveFramingSpots([linked], [spot, other])[0]).toMatchObject({
      spotId: other.id, spotName: other.name, lat: row.lat, lon: row.lon, view: row.view,
    })
  })

  it('renames only the requested row and preserves its entire capture', () => {
    const other = { ...row, id: 'a', lat: 48, lon: 2, spotId: 'a' }
    const before = structuredClone(row)
    const result = renamePersonalFraming([other, row], row.id, '  Lune  ')
    expect(result[0]).toBe(other)
    expect(result[1]).toEqual({ ...before, name: 'Lune' })
    expect(row).toEqual(before)
  })

  it('distinguishes real camera or time changes from a full turn', () => {
    const instant = Date.parse(row.peakUtc)
    expect(framingHasChanges(row, { ...view, bearingDeg: -180 }, instant)).toBe(false)
    expect(framingHasChanges(row, { ...view, focalMm: 85 }, instant)).toBe(true)
    expect(framingHasChanges(row, { ...view, frameRollDeg: 8 }, instant)).toBe(true)
    expect(framingHasChanges(row, view, instant + 1000)).toBe(true)
  })

  it('tracks a 10 m walk with the frame locked and keeps the linked spot', () => {
    const utc = Date.parse(row.peakUtc)
    const tripod = { lat: row.lat + 0.00009, lon: row.lon, groundElevM: 2103 }
    expect(framingHasChanges(row, view, utc, tripod)).toBe(true)
    expect(framingHasChanges(row, view, utc, { ...tripod, lat: row.lat })).toBe(false)
    const saved = updateFramingCapture(row, view, utc, 'new', tripod)
    expect(saved).toMatchObject({ id: row.id, spotId: spot.id, lat: tripod.lat, heightM: 2103 })
    expect(framingHasChanges(saved, view, utc, tripod)).toBe(false)
    const pin = { ...row, spotId: framingGeoSpotId(row.lat, row.lon) }
    expect(updateFramingCapture(pin, view, utc, null, tripod).spotId)
      .toBe(framingGeoSpotId(tripod.lat, tripod.lon))
  })

  it('combines location and search with each capture mode', () => {
    const shots = (['dslr', 'pano', 'timelapse'] as const).map(frameMode => ({
      ...row, spotId: 'geo:1,2', view: { ...view, frameMode },
    }))
    for (const shot of shots) {
      const filters = { ...initialFilters, query: ' ANCIEN ', type: shot.view.frameMode }
      expect(filterLibrary([...shots, row], 'unlinked', filters, 0)).toEqual([shot])
    }
    expect(filterLibrary(shots, 'all', initialFilters, 0)).toEqual(shots)
  })

  it('orders upcoming shots by instant even across the date line and skips past and completed shots', () => {
    const first = { ...row, peakUtc: '2027-01-01T11:00:00Z', peakLocal: '2027-01-02T00:00:00' }
    const next = { ...row, peakUtc: '2027-01-01T12:00:00Z', peakLocal: '2027-01-01T01:00:00' }
    const filtered = filterLibrary([next, row, { ...next, status: 'done' }, first], 'all',
      { ...initialFilters, upcoming: true }, Date.parse('2027-01-01T00:00:00Z'))
    expect(upcomingGroups(filtered).flatMap(group => group.items)).toEqual([first, next])
  })

  it('estimates the map field from focal length, orientation and sensor', () => {
    expect(framingField(row)).toBeCloseTo(54.43, 1)
    expect(framingField({ ...row, view: { ...view, orientation: 'portrait' } })).toBeLessThan(framingField(row))
    expect(framingField({ ...row, view: { ...view, sensorFormat: 'apsc15' } })).toBeLessThan(framingField(row))
  })

  it('updates the composition without replacing the original site, identity or notes', () => {
    const next = { ...view, bearingDeg: 125, focalMm: 85 }
    const utc = Date.parse('2027-01-03T02:03:04.000Z')
    const updated = updateFramingCapture(row, next, utc, 'replacement')
    expect(updated).toEqual({
      ...row, view: next, thumbId: 'replacement', peakUtc: new Date(utc).toISOString(),
      peakLocal: '2027-01-03T02:03:04', localDate: '2027-01-03',
    })
    expect(framingHasChanges(updated, next, utc)).toBe(false)
    expect(row.thumbId).toBe('thumb')
  })

  it('keeps the capture visible after deleting then saving the same location', () => {
    const geo = framingGeoSpotId(row.lat, row.lon)
    const [orphan] = resolveFramingSpots([row], [])
    expect(orphan).toEqual({ ...row, spotId: geo })
    const saved = { ...spot, id: 'new' }
    const neighbor = { ...spot, id: 'near', lat: spot.lat + 0.0001 }
    const anonymous = { ...row, spotId: geo }
    expect(resolveFramingSpots([row, anonymous], [neighbor, saved]).map(f => f.spotId))
      .toEqual(['new', 'new'])
    expect(resolveFramingSpots([row], [neighbor])[0]?.spotId).toBe(geo)
  })

  it('keeps the original tripod coordinates and elevation after a linked spot moves', () => {
    const moved = { ...spot, lat: 28.76111, lon: -17.86741, heightM: 2277 }
    const [visible] = resolveFramingSpots([row], [{ ...spot, id: 'other' }, moved])
    expect(visible).toEqual({
      ...row, spotName: spot.name, lat: spot.lat, lon: spot.lon, heightM: 2100,
    })
    expect(row).toMatchObject({ lat: spot.lat, lon: spot.lon, heightM: 2100 })
    expect(resolveFramingSpots([row], [])[0]).toMatchObject({ lat: spot.lat, lon: spot.lon })
    expect(row.spotName).toBe('Ancien nom')
  })
})

describe('personalFramings eye height', () => {
  it('floors stored eye heights below 1 m and keeps null as null', () => {
    const low = createPersonalFraming({
      name: 'Bas',
      lat: 28.7,
      lon: -17.8,
      peakUtc: '2026-12-11T22:40:00.000Z',
      peakLocal: '2026-12-11T22:40:00',
      localDate: '2026-12-11',
      spotId: 's1',
      spotName: 'Andenes',
      view: { ...view, eyeHeightM: 0 },
    })
    expect(low.view.eyeHeightM).toBe(0.1)

    const missing = createPersonalFraming({
      name: 'Null',
      lat: 28.7,
      lon: -17.8,
      peakUtc: '2026-12-11T22:40:00.000Z',
      peakLocal: '2026-12-11T22:40:00',
      localDate: '2026-12-11',
      spotId: 's1',
      spotName: 'Andenes',
      view: { ...view, eyeHeightM: null },
    })
    expect(missing.view.eyeHeightM).toBeNull()
  })
})

describe('personalFramings naming', () => {
  it('suggests type + increment names per existing list', () => {
    expect(suggestFramingName(view)).toBe('Photo 1')
    expect(suggestFramingName(view, ['Photo 1', 'Photo'])).toBe('Photo 2')
    expect(suggestFramingName({ ...view, frameMode: 'pano' }, ['Pano 1'])).toBe(
      'Pano 2',
    )
    expect(
      suggestFramingName({ ...view, frameMode: 'timelapse' }, [
        'Timelapse 3',
        'Other',
      ]),
    ).toBe('Timelapse 4')
    expect(framingTypeLabel('dslr')).toBe('Photo')
    expect(framingTypeKind('pano')).toBe('pano')
    expect(framingTypeKind('timelapse')).toBe('timelapse')
    expect(
      framingTypeBadgeLabel({
        ...view,
        frameMode: 'pano',
        panorama: {
          enabled: true,
          columns: 5,
          rows: 2,
          overlapPercent: 30,
          showOverlap: true,
          showFrames: true,
          showNumbers: true,
          projectionMode: 'optical',
        },
      }),
    ).toBe('Pano 5×2')
    expect(
      framingTypeBadgeLabel({ ...view, frameMode: 'pano', panorama: null }),
    ).toBe('Pano')
  })

  it('stores a legacy spherical panorama as optical', () => {
    const saved = createPersonalFraming({
      name: 'Mosaïque',
      lat: 28.7,
      lon: -17.8,
      peakUtc: '2026-12-11T22:40:00.000Z',
      peakLocal: '2026-12-11T22:40:00',
      localDate: '2026-12-11',
      spotId: 's1',
      spotName: 'Andenes',
      view: {
        ...view,
        frameMode: 'pano',
        panorama: {
          enabled: true,
          columns: 4,
          rows: 2,
          overlapPercent: 30,
          showOverlap: true,
          showFrames: true,
          showNumbers: true,
          projectionMode: 'spherical' as unknown as 'optical',
        },
      },
    })
    expect(saved.view.panorama?.projectionMode).toBe('optical')
    expect(saved.view.panorama?.columns).toBe(4)
  })
})

describe('personalFramings night grouping', () => {
  it('assigns pre-6h shots to the previous civil night', () => {
    expect(framingNightGroupDay('2026-12-12T02:15:00')).toBe('2026-12-11')
    expect(framingNightGroupDay('2026-12-11T22:40:00')).toBe('2026-12-11')
    expect(framingNightGroupDay('2026-12-11T06:00:00')).toBe('2026-12-11')
  })

  it('groups 02:15 with the previous evening under the same night', () => {
    const evening = createPersonalFraming({
      name: 'Orion',
      lat: 28.7,
      lon: -17.8,
      peakUtc: '2026-12-11T22:40:00.000Z',
      peakLocal: '2026-12-11T22:40:00',
      localDate: '2026-12-11',
      spotId: 's1',
      spotName: 'Andenes',
      view,
    })
    const afterMidnight = createPersonalFraming({
      name: 'Vallée',
      lat: 28.7,
      lon: -17.8,
      peakUtc: '2026-12-12T02:15:00.000Z',
      peakLocal: '2026-12-12T02:15:00',
      localDate: '2026-12-12',
      spotId: 's1',
      spotName: 'Andenes',
      view,
    })
    const groups = groupFramingsByNight([evening, afterMidnight])
    expect(groups).toHaveLength(1)
    expect(groups[0]?.day).toBe('2026-12-11')
    expect(groups[0]?.items).toHaveLength(2)
    expect(framingNightLabel('2026-12-11', groups[0]!.items)).toBe(
      'Nuit du 11 au 12 décembre 2026',
    )
  })

  it('includes both years when a night crosses New Year', () => {
    const view = createPersonalFraming({
      name: 'Réveillon',
      lat: 45,
      lon: 6,
      peakUtc: '2025-12-31T23:30:00.000Z',
      peakLocal: '2025-12-31T23:30:00',
      localDate: '2025-12-31',
      spotId: 's1',
      spotName: 'Alpes',
      view: {
        frameMode: 'dslr',
        focalMm: 24,
        orientation: 'landscape',
        sensorFormat: 'ff',
        frameRollDeg: 0,
        bearingDeg: 0,
        pitchDeg: 0,
        eyeHeightM: null,
        panorama: null,
        timelapse: null,
      },
    })
    expect(framingNightLabel('2025-12-31', [view])).toBe(
      'Nuit du 31 décembre 2025 au 1 janvier 2026',
    )
  })
})
