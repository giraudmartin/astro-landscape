import { afterEach, describe, expect, it } from 'vitest'
import {
  clearParkedLocalTerrain,
  createFlatLocalTerrainMesh,
  createLocalTerrainMesh,
  demZoomForDistance,
  elevationSamplersForTests,
  terrainZoomAtLatitude,
  enhanceOceanPixelData,
  farTerrainRings,
  FAR_TERRAIN_RADIUS_M,
  hasParkedLocalTerrainForTests,
  NEAR_TERRAIN_RADIUS_M,
  packTerrainElevations,
  sampleTerrarium,
  parkLocalTerrain,
  PLANET_DEM_MAX_ZOOM,
  pruneTileCachesToWorkingSet,
  resetParkedLocalTerrainForTests,
  resetTerrainTileCachesForTests,
  seedTerrainTileCachesForTests,
  takeParkedLocalTerrain,
  terrainTileCacheKeysForTests,
  type LocalTerrainHandle,
} from '../localTerrainMesh'

describe('demZoomForDistance', () => {
  it('keeps max DEM near the tripod', () => {
    expect(demZoomForDistance(0)).toBe(17)
    expect(demZoomForDistance(1_500)).toBe(17)
  })

  it('documents planet archive max (Namibia has no z13+)', () => {
    // Immersive must bilinear-sample z12 here — never nearest-overzoom to z17.
    expect(PLANET_DEM_MAX_ZOOM).toBe(12)
    expect(demZoomForDistance(0)).toBeGreaterThan(PLANET_DEM_MAX_ZOOM)
  })

  it('stays high through the mid-ground mountain band', () => {
    expect(demZoomForDistance(3_000)).toBe(16)
    expect(demZoomForDistance(6_000)).toBe(14)
    expect(demZoomForDistance(12_000)).toBe(13)
    expect(demZoomForDistance(24_000)).toBe(12)
  })

  it('coarsens past the near disc without collapsing early', () => {
    expect(demZoomForDistance(50_000)).toBe(11)
    expect(demZoomForDistance(100_000)).toBe(10)
    expect(demZoomForDistance(200_000)).toBe(8)
    expect(demZoomForDistance(280_000)).toBe(7)
  })
})

describe('far terrain coverage', () => {
  it.each(['coarse', 'reduced', 'full'] as const)('covers the horizon in %s mode', mode => {
    let coveredRadius = 32_000
    for (const ring of farTerrainRings(mode)) {
      expect(ring.innerM).toBeLessThan(coveredRadius)
      expect(ring.outerM).toBeGreaterThan(coveredRadius)
      coveredRadius = ring.outerM
    }
    expect(coveredRadius).toBe(FAR_TERRAIN_RADIUS_M)
  })
})

describe('terrain radii', () => {
  it('keeps a compact sharp near disc with far LOD beyond it', () => {
    // 12 km @ 4096 ≈ 6 m/px; 32 km×2048 crushed satellite to ~31 m/px.
    expect(NEAR_TERRAIN_RADIUS_M).toBe(6_000)
    expect(FAR_TERRAIN_RADIUS_M).toBeGreaterThan(NEAR_TERRAIN_RADIUS_M)
    expect(FAR_TERRAIN_RADIUS_M).toBe(300_000)
  })
})

describe('enhanceOceanPixelData', () => {
  it('uses the same exposure gain for every channel, even near clipping', () => {
    const data = new Uint8ClampedArray([6, 14, 36, 255, 0, 3, 210, 255])
    enhanceOceanPixelData(data)
    const gain = data[2]! / 36
    expect(gain).toBeGreaterThan(1)
    expect(Math.abs(data[0]! - 6 * gain)).toBeLessThan(1)
    expect(Math.abs(data[1]! - 14 * gain)).toBeLessThan(1)
    expect(data[4]).toBe(0)
    expect(data[6]).toBe(255)
  })

  it('lifts near-black blue sea pixels and leaves basalt alone', () => {
    const data = new Uint8ClampedArray([
      6, 14, 36, 255, // dark blue ocean
      18, 16, 14, 255, // dark basalt (must stay)
      140, 120, 90, 255, // bright land
    ])
    const basalt = [data[4]!, data[5]!, data[6]!] as const
    const land = [data[8]!, data[9]!, data[10]!] as const
    const oceanR0 = data[0]!

    enhanceOceanPixelData(data)

    expect(data[0]!).toBeGreaterThan(oceanR0)
    expect(data[2]!).toBeGreaterThan(data[0]!)
    expect(data[4]).toBe(basalt[0])
    expect(data[5]).toBe(basalt[1])
    expect(data[6]).toBe(basalt[2])
    expect(data[8]).toBe(land[0])
    expect(data[9]).toBe(land[1])
    expect(data[10]).toBe(land[2])
  })
})

describe('terrain tile working set', () => {
  afterEach(() => {
    resetTerrainTileCachesForTests()
  })

  it('evicts the previous spot and keeps only the new working set', () => {
    seedTerrainTileCachesForTests({
      dem: ['17/1/1', '17/2/2', '12/0/0'],
      esri: ['15/10/10', '14/3/3'],
    })

    pruneTileCachesToWorkingSet(['17/2/2', '12/0/0'], ['15/10/10'])

    expect(terrainTileCacheKeysForTests()).toEqual({
      dem: ['12/0/0', '17/2/2'],
      esri: ['15/10/10'],
      decoded: [],
    })
  })

  it('keeps overlapping keys when the new spot reuses the old footprint', () => {
    const shared = ['17/100/200', '14/50/50']
    seedTerrainTileCachesForTests({
      dem: [...shared, '17/999/999'],
      esri: [...shared, '13/1/1'],
    })

    pruneTileCachesToWorkingSet(shared, shared)

    expect(terrainTileCacheKeysForTests().dem).toEqual(shared.slice().sort())
    expect(terrainTileCacheKeysForTests().esri).toEqual(shared.slice().sort())
  })

  it('clears everything when the new working set is empty', () => {
    seedTerrainTileCachesForTests({
      dem: ['10/1/1'],
      esri: ['11/2/2'],
    })
    pruneTileCachesToWorkingSet([], [])
    expect(terrainTileCacheKeysForTests()).toEqual({
      dem: [],
      esri: [],
      decoded: [],
    })
  })

  it('keeps the previous spot tiles when a build is superseded (desktop)', async () => {
    seedTerrainTileCachesForTests({
      dem: ['17/1/1', '12/0/0'],
      esri: ['15/10/10'],
    })
    const abort = new AbortController()
    abort.abort()
    await expect(
      createLocalTerrainMesh({
        lat: 45.9,
        lon: 6.9,
        centerElevationM: 1000,
        resolution: 8,
        signal: abort.signal,
      }),
    ).rejects.toThrow()
    expect(terrainTileCacheKeysForTests()).toEqual({
      dem: ['12/0/0', '17/1/1'],
      esri: ['15/10/10'],
      decoded: [],
    })
  })
})

describe('parked local terrain', () => {
  afterEach(() => {
    resetParkedLocalTerrainForTests()
  })

  function stubHandle(ready: boolean): {
    handle: LocalTerrainHandle
    disposed: { value: boolean }
  } {
    const disposed = { value: false }
    const handle: LocalTerrainHandle = {
      mesh: {
        removeFromParent() {},
        traverse() {},
      } as unknown as LocalTerrainHandle['mesh'],
      farMesh: null,
      materials: [],
      adaptToEye: () => false,
      groundYAt: () => 0,
      groundElevationMslAt: () => 0,
      baseElevationM: 0,
      verticalExaggeration: 1,
      ready,
      stats: {
        minH: 0,
        maxH: 1,
        tiles: 1,
        demMaxZ: 17,
        farRadiusM: 0,
        phase: 'ready',
        progress: 1,
      },
      dispose: () => {
        disposed.value = true
      },
    }
    return { handle, disposed }
  }

  it('returns the parked handle for the same spot and forgets the slot', () => {
    const { handle } = stubHandle(true)
    parkLocalTerrain(45.1, 6.2, 1000, handle)
    expect(hasParkedLocalTerrainForTests()).toBe(true)
    const taken = takeParkedLocalTerrain(45.1, 6.2, 1000)
    expect(taken).toBe(handle)
    expect(hasParkedLocalTerrainForTests()).toBe(false)
  })

  it('does not return a parked handle for a different spot', () => {
    const { handle } = stubHandle(true)
    parkLocalTerrain(45.1, 6.2, 1000, handle)
    expect(takeParkedLocalTerrain(45.2, 6.2, 1000)).toBeNull()
    expect(hasParkedLocalTerrainForTests()).toBe(true)
    clearParkedLocalTerrain()
    expect(hasParkedLocalTerrainForTests()).toBe(false)
  })

  it('still hits park when only DEM height changed', () => {
    const { handle } = stubHandle(true)
    parkLocalTerrain(45.1, 6.2, 1000, handle)
    expect(takeParkedLocalTerrain(45.1, 6.2, 1125)).toBe(handle)
  })

  it('disposes incomplete (not ready) terrain instead of parking', () => {
    const { handle, disposed } = stubHandle(false)
    parkLocalTerrain(45.1, 6.2, 1000, handle)
    expect(hasParkedLocalTerrainForTests()).toBe(false)
    expect(disposed.value).toBe(true)
  })
})

describe('createFlatLocalTerrainMesh', () => {
  it('returns an instant ready black lower hemisphere with no DEM tiles', () => {
    const terrain = createFlatLocalTerrainMesh({
      centerElevationM: 1234,
      radiusM: 1_000,
    })
    expect(terrain.ready).toBe(true)
    expect(terrain.stats.phase).toBe('ready')
    expect(terrain.stats.tiles).toBe(0)
    expect(terrain.groundElevationMslAt(0, 0)).toBe(1234)
    expect(terrain.groundYAt(10, -20)).toBe(0)
    expect(terrain.farMesh).toBeNull()
    const mat = terrain.mesh.material as unknown as {
      color: { getHex: () => number }
    }
    expect(mat.color.getHex()).toBe(0x000000)
    expect(terrain.mesh.geometry.getAttribute('position').count).toBeGreaterThan(
      100,
    )
    terrain.dispose()
  })
})

describe('lossless DEM storage', () => {
  it.each([
    { raw: [0x800000, 0x800000], bytes: 0 },
    { raw: [0x800000, 0x800100, 0x80ff00], bytes: 3 },
    { raw: [0x7fffff, 0x800100, 0x800001], bytes: 6 },
    { raw: [0, 0x800001, 0xffffff], bytes: 12 },
  ])('preserves exact heights with $bytes sample bytes', ({ raw, bytes }) => {
    const rgba = Uint8ClampedArray.from(raw.flatMap(v => [v >>> 16, (v >>> 8) & 255, v & 255, 255]))
    const tile = packTerrainElevations(rgba)
    expect(tile.samples?.byteLength ?? 0).toBe(bytes)
    expect(raw.map((_, i) => tile.base + tile.step * (tile.samples?.[i] ?? 0)))
      .toEqual(raw.map(v => v / 256 - 32768))
  })
})

describe('terrain zoom at high latitudes', () => {
  it('keeps alpine detail and bounds polar tile density in both hemispheres', () => {
    expect(terrainZoomAtLatitude(17, 45.92)).toBe(17)
    expect(terrainZoomAtLatitude(17, 78)).toBe(15)
    for (const lat of [84.98, -84.98]) {
      expect(terrainZoomAtLatitude(17, lat)).toBe(13)
      expect(terrainZoomAtLatitude(7, lat)).toBe(3)
    }
  })
})

describe('sweep elevation sampler', () => {
  it('matches the plain cache lookup, parent fallbacks included', () => {
    const lat0 = 45.9813
    const lon0 = 6.8878
    const tileOf = (lat: number, lon: number, z: number) => {
      const n = 2 ** z
      const latRad = (lat * Math.PI) / 180
      const x = Math.floor(((lon + 180) / 360) * n)
      const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n)
      return `${z}/${x}/${y}`
    }
    let seed = 7
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed / 2 ** 31
    }
    const cache = new Map<string, { base: number; step: number; samples: Uint16Array | null }>()
    const pool = Array.from({ length: 3 }, () => {
      const samples = new Uint16Array(512 * 512)
      for (let i = 0; i < samples.length; i++) samples[i] = Math.floor(rand() * 4000)
      return samples
    })
    const tile = () => ({
      base: 1000 + rand() * 500,
      step: 0.25,
      samples: pool[Math.floor(rand() * pool.length)]!,
    })
    const toLatLon = (east: number, north: number) => ({
      lat: lat0 + north / 111_320,
      lon: lon0 + east / (111_320 * Math.cos((lat0 * Math.PI) / 180)),
    })
    for (let north = -6000; north <= 6000; north += 100) {
      for (let east = -6000; east <= 6000; east += 100) {
        const { lat, lon } = toLatLon(east, north)
        const z = demZoomForDistance(Math.hypot(east, north))
        for (const zoom of [z, 12, 10]) {
          const key = tileOf(lat, lon, zoom)
          if (cache.has(key)) continue
          const r = rand()
          if (zoom <= 12 || r < 0.6) cache.set(key, tile())
          else if (r < 0.7) cache.set(key, { base: 0, step: 0, samples: null })
        }
      }
    }
    const { plain, sweep } = elevationSamplersForTests(cache, 1234)
    let parents = 0
    let mismatches = 0
    for (let north = -6000; north <= 6000; north += 23) {
      for (let east = -6000; east <= 6000; east += 23) {
        const { lat, lon } = toLatLon(east, north)
        const dist = Math.hypot(east, north)
        const z = demZoomForDistance(dist)
        if (z > 12 && !cache.get(tileOf(lat, lon, z))) parents++
        if (sweep(lat, lon, dist) !== plain(lat, lon, dist)) mismatches++
      }
    }
    expect(mismatches).toBe(0)
    expect(parents).toBeGreaterThan(500)
  })
})

describe('sampleTerrarium tile-edge clamp', () => {
  const size = 512

  it('keeps coastal heights within the sampled range at tile borders', () => {
    const samples = new Uint16Array(size * size)
    const tile = { samples, base: -100, step: 1 }
    samples.fill(100)
    samples[4 * size + 510] = 0
    samples[5 * size + 510] = 0
    samples[510 * size + 4] = 0
    samples[510 * size + 5] = 0
    // Mid-cell lerp still works.
    expect(sampleTerrarium(tile, 510.5, 4.5)).toBe(-50)
    // Past the last pixel: must not extrapolate above the edge samples.
    expect(sampleTerrarium(tile, 511.9, 4.5)).toBe(0)
    expect(sampleTerrarium(tile, 4.5, 511.9)).toBe(0)
  })

  it('does not invent needles past a coastal cliff on the last column', () => {
    const samples = new Float32Array(size * size)
    const tile = { samples, base: 0, step: 1 }
    samples.fill(0)
    for (let y = 0; y < size; y++) samples[y * size + (size - 1)] = 200
    // Without the edge clamp this reads ~400 m (2× the cliff).
    expect(sampleTerrarium(tile, 511.999, 256)).toBe(200)
    expect(sampleTerrarium(tile, 511.5, 256)).toBe(200)
    expect(sampleTerrarium(tile, 510.5, 256)).toBe(100)
  })
})
