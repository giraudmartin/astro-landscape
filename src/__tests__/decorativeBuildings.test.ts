import { afterEach, expect, it, vi } from 'vitest'
import { PbfWriter } from 'pbf'
import { Mesh, Scene, Vector2 } from 'three'
import { buildingGeometry, createDecorativeBuildings, nearbyBuildingTiles } from '../decorativeBuildings'

const origin = { lat: 0, lon: 0 }
const tile = { x: 8192, y: 8192 }

// A square 20 tile units wide, just southeast of the tile origin.
function fixture(min = 0, hidden = false, colour = '', height = 15,
  outline = [9, 20, 20, 26, 40, 0, 0, 40, 39, 0, 15], podium?: number) {
  const writer = new PbfWriter()
  writer.writeMessage(3, (_, layer) => {
    layer.writeVarintField(15, 2)
    layer.writeStringField(1, 'building')
    layer.writeMessage(2, (_, feature) => {
      feature.writeVarintField(3, 3)
      feature.writePackedVarint(2, [0, 0, 1, 1, 2, 2, 3, 3])
      feature.writePackedVarint(4, outline)
    }, null)
    if (podium !== undefined) layer.writeMessage(2, (_, feature) => {
      feature.writeVarintField(3, 3)
      feature.writePackedVarint(2, [0, 4])
      feature.writePackedVarint(4, outline)
    }, null)
    for (const key of ['render_height', 'render_min_height', 'hide_3d', 'colour']) layer.writeStringField(3, key)
    for (const h of [height, min]) layer.writeMessage(4, (_, v) => v.writeVarintField(5, h), null)
    layer.writeMessage(4, (_, v) => v.writeBooleanField(7, hidden), null)
    layer.writeMessage(4, (_, v) => v.writeStringField(1, colour), null)
    if (podium !== undefined) layer.writeMessage(4, (_, v) => v.writeVarintField(5, podium), null)
  }, null)
  return new Uint8Array(writer.finish()).buffer
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('skips the indicator for fast loads and hides it after the last slow tile', async () => {
  vi.useFakeTimers()
  const status = vi.fn()
  const layer = createDecorativeBuildings(new Scene(), () => {}, status)
  let delay = 20
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/planet')) return Response.json({ tiles: [url + '/{z}/{x}/{y}.pbf'] })
    await new Promise(resolve => setTimeout(resolve, url.endsWith('/8192/8192.pbf') ? delay : 1))
    return new Response(null, { status: 404 })
  })
  layer.update(origin, 0, 0, () => 0)
  await vi.advanceTimersByTimeAsync(600)
  expect(status).not.toHaveBeenCalled()
  delay = 750
  layer.update(origin, 0, 0, () => 0)
  await vi.advanceTimersByTimeAsync(499)
  expect(status).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(status.mock.calls).toEqual([[true]])
  await vi.advanceTimersByTimeAsync(300)
  layer.dispose()
  expect(status.mock.calls).toEqual([[true], [false]])
})

it('keeps the indicator across recentering and clears it on failure or disposal', async () => {
  vi.useFakeTimers()
  const status = vi.fn()
  const layer = createDecorativeBuildings(new Scene(), () => {}, status)
  vi.stubGlobal('fetch', async () => {
    await new Promise(resolve => setTimeout(resolve, 700))
    throw new Error('offline')
  })
  const ground = () => 0
  layer.update(origin, 0, 0, ground)
  await vi.advanceTimersByTimeAsync(400)
  layer.update(origin, 200, 0, ground)
  await vi.advanceTimersByTimeAsync(350)
  expect(status.mock.calls).toEqual([[true]])
  await vi.advanceTimersByTimeAsync(350)
  expect(status.mock.calls).toEqual([[true], [false]])
  layer.update(origin, 400, 0, ground)
  await vi.advanceTimersByTimeAsync(501)
  layer.dispose()
  await vi.advanceTimersByTimeAsync(700)
  expect(status.mock.calls).toEqual([[true], [false], [true], [false]])
})

it('packs stable colours without splitting the mesh and falls back on invalid OSM tags', async () => {
  const tint = async (colour: string, east = 0, height = 15) => {
    const mesh = await buildingGeometry(fixture(0, false, colour, height), tile, origin,
      new Vector2(east, 0), () => 10, new AbortController().signal)
    expect(mesh!.groups).toHaveLength(0)
    const buffer = mesh!.getAttribute('buildingTint')
    expect(buffer.array).toBeInstanceOf(Uint8Array)
    expect(buffer.array.byteLength).toBe(mesh!.getAttribute('position').count * 4)
    for (let i = 1; i < buffer.count && (buffer.getW(i) & 7) < 6; i++) {
      expect(buffer.array.slice(i * 4, i * 4 + 4)).toEqual(buffer.array.slice(0, 4))
    }
    return buffer.array.slice(0, 4)
  }
  const fallback = await tint('')
  expect(await tint('not a colour', 300)).toEqual(fallback)
  const red = await tint('#ff0000')
  expect(await tint('Red')).toEqual(red)
  expect(red[0]).toBeGreaterThan(red[1]!)
  expect(red[3]).toBe(fallback[3])
  const house = (await tint('', 0, 8))[3]!
  const apartment = (await tint('', 0, 16))[3]!
  const modern = (await tint('', 0, 30))[3]!
  const tower = (await tint('', 0, 60))[3]!
  expect([house, apartment, modern].map(code => (code >> 4) & 3)).toEqual([0, 1, 2])
  expect([2, 3]).toContain((tower >> 4) & 3)
  expect(tower & 7).toBeLessThan(4)
  expect([house, apartment, modern, tower].map(code => code & 8)).toEqual([0, 0, 0, 8])
})

it('prioritises the local disc and bounds the Mercator tile count', () => {
  const phone = nearbyBuildingTiles(origin, 0, 0, true)
  expect(phone).toHaveLength(4)
  expect(phone).toContainEqual({ ...tile, distance: 0 })
  const desktop = nearbyBuildingTiles(origin, 0, 0)
  expect(desktop.slice(0, 4)).toEqual(phone)
  expect(desktop.some(t => t.distance > 4500)).toBe(true)
  expect(desktop.every(t => t.distance <= 5150)).toBe(true)
  expect(nearbyBuildingTiles({ lat: 84, lon: 179.99 }, 0, 0)).toHaveLength(64)
  expect(nearbyBuildingTiles({ lat: 84, lon: 179.99 }, 0, 0, true)).toHaveLength(20)
})

it('retains the city at 1.8 km but only desktop landmarks in the skyline', async () => {
  const at = (east: number, height: number, mobile: boolean) => buildingGeometry(
    fixture(0, false, '', height), tile, origin, new Vector2(east, 0), () => 0,
    new AbortController().signal, mobile,
  )
  expect(await at(1800, 10, true)).not.toBeNull()
  expect(await at(3400, 10, false)).toBeNull()
  expect(await at(3400, 80, true)).toBeNull()
  expect((await at(3400, 80, false))!.getAttribute('buildingTint').getW(0) & 8).toBe(8)
  expect((await at(100, 80, true))!.getAttribute('buildingTint').getW(0) & 8).toBe(0)
})

it('simplifies distant outlines and retains broad low landmarks', async () => {
  // 120 m square with a redundant point halfway along its first wall.
  const data = fixture(0, false, '', 20, [9, 20, 20, 34, 200, 0, 200, 0, 0, 400, 399, 0, 15])
  const at = (x: number) => buildingGeometry(data, tile, origin, new Vector2(x, 0),
    () => 10, new AbortController().signal)
  expect((await at(300))!.getAttribute('position').count).toBe(10)
  const far = await at(4000)
  expect(far!.getAttribute('position').count).toBe(8)
  expect(far!.getAttribute('buildingTint').getW(0) & 8).toBe(8)
})

it('does not refetch skyline tiles on a short move, then restores local houses on approach', async () => {
  const url = '/8193/8192.pbf'
  let downloads = 0
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/planet')) return Response.json({ tiles: [path + '/{z}/{x}/{y}.pbf'] })
    if (path.endsWith(url)) { downloads++; return new Response(fixture()) }
    return new Response(null, { status: 404 })
  })
  const ground = () => 0
  const scene = new Scene()
  const layer = createDecorativeBuildings(scene, () => {})
  vi.useFakeTimers()
  for (const x of [0, 180, 700]) {
    layer.update(origin, x, 0, ground)
    await vi.runAllTimersAsync()
    expect(downloads).toBe(x === 700 ? 2 : 1)
    expect(scene.children[0]!.children).toHaveLength(x === 700 ? 1 : 0)
  }
  layer.dispose()
})

it('keeps architectural details in the existing tile and reduces their range on mobile', async () => {
  const at = (x: number, mobile = false) => buildingGeometry(fixture(), tile, origin,
    new Vector2(x, 0), () => 10, new AbortController().signal, mobile)
  const close = (await at(0))!
  expect(close.groups).toHaveLength(0)
  const colours = close.getAttribute('buildingTint')
  expect(colours.count).toBeGreaterThan(10)
  expect((colours.count - 10) % 8).toBe(0)
  const kinds = new Set<number>()
  for (let i = 10; i < colours.count; i++) kinds.add(colours.getW(i) & 7)
  expect(kinds).toEqual(new Set([6, 7]))
  expect(Math.max(...close.index!.array)).toBe(colours.count - 1)
  expect((await at(155))!.index!.count).toBeGreaterThan(42)
  expect((await at(155, true))!.index!.count).toBe(42)
  expect((await at(300))!.index!.count).toBe(42)
})

it('varies grouped houses independently and preserves paired vertices after each ridge', async () => {
  const data = fixture(0, false, '', 8, [
    9, 20, 20, 26, 40, 0, 0, 40, 39, 0, 15,
    9, 80, 39, 26, 40, 0, 0, 40, 39, 0, 15,
  ])
  const geometry = await buildingGeometry(data, tile, origin, new Vector2(300, 0), () => 10, new AbortController().signal)
  expect(geometry!.getAttribute('position').count).toBe(20)
  const colours = geometry!.getAttribute('buildingTint').array
  expect(colours.slice(0, 4)).not.toEqual(colours.slice(40, 44))
  expect(geometry!.index!.getX(42 + 2)).toBe(10)
  expect(geometry!.getAttribute('position').getY(18)).toBe(18)
})

it('anchors walls below ground, honours elevated parts and ignores hidden or distant footprints', async () => {
  const geometry = (min: number, hidden = false, x = 0) => buildingGeometry(
    fixture(min, hidden), tile, origin, new Vector2(x, 0), () => 10, new AbortController().signal,
  )
  const walls = await geometry(0, false, 300)
  walls!.computeBoundingBox()
  expect(walls!.boundingBox!.min.y).toBe(9.5)
  expect(walls!.boundingBox!.max.y).toBe(25)
  expect(walls!.index!.count).toBe(42)
  const sizes = walls!.getAttribute('wallSize')
  const points = walls!.getAttribute('position')
  expect(sizes.array.byteLength).toBe(10 * 2)
  expect(points.getY(8)).toBe(25)
  expect(points.getY(9)).toBe(25)
  expect(points.getY(0)).toBeLessThan(25)
  for (let i = 0; i < 8; i += 2) {
    const next = (i + 2) % 8
    const length = Math.hypot(points.getX(i) - points.getX(next), points.getZ(i) - points.getZ(next))
    expect(sizes.getX(i)).toBe(Math.round(length * 32))
    expect(sizes.getX(i + 1)).toBe(Math.round((points.getY(i) - 9.5) * 32))
    // Both wall triangles use the same origin for their window pattern.
    expect(walls!.index!.getX(i * 3 + 2)).toBe(i)
    expect(walls!.index!.getX(i * 3 + 5)).toBe(i)
  }
  expect((await geometry(0, false, 800))!.index!.count).toBe(30)
  const raised = await geometry(5)
  raised!.computeBoundingBox()
  expect(raised!.boundingBox!.min.y).toBe(15)
  expect(raised!.boundingBox!.max.y).toBe(25)
  expect(raised!.getAttribute('wallSize').getX(1)).toBe(10 * 32)
  expect(await geometry(0, true)).toBeNull()
  expect(await geometry(0, false, 2300)).toBeNull()
})

// The fixture spans roughly 6–18 m east and 6–18 m south of the origin.
async function boundsOn(ground: (x: number, y: number) => number, min = 0) {
  const result = await buildingGeometry(
    fixture(min), tile, origin, new Vector2(300, 0), ground, new AbortController().signal,
  )
  expect(result!.getAttribute('position').count).toBe(8)
  result!.computeBoundingBox()
  return result!.boundingBox!
}

it('covers a hollow and clears a ridge between wall corners without extra geometry', async () => {
  const bounds = await boundsOn((x, y) => Math.abs(x - 12) < 1 ? (y < -12 ? 4 : 28) : 10)
  expect(bounds.min.y).toBe(3.5)
  expect(bounds.max.y).toBe(31)
})

it('leaves room over an interior bump without adding the full building height to it', async () => {
  const bounds = await boundsOn((x, y) => x > 8 && x < 16 && y < -8 && y > -16 ? 27 : 10)
  expect(bounds.min.y).toBe(9.5)
  expect(bounds.max.y).toBe(27.5)
})

it('keeps the original clearance for an elevated part spanning a depression', async () => {
  const bounds = await boundsOn(x => Math.abs(x - 12) < 1 ? -5 : 10, 5)
  expect(bounds.min.y).toBe(15)
  expect(bounds.max.y).toBe(25)
})

it.each(['low', 'high'] as const)('joins a raised tower to its visible support in %s quality', async quality => {
  const tower = async (min: number, height: number, podium?: number) => {
    const data = fixture(min, false, '', height, undefined, podium)
    const g = await buildingGeometry(data, tile, origin, new Vector2(700, 0), () => 10,
      new AbortController().signal, false, quality)
    const points = g!.getAttribute('position')
    return [points.getY(1), points.getY(0), g!.getAttribute('wallSize').getX(1) / 32]
  }
  expect(await tower(24, 50)).toEqual([9.5, 60, 50.5])
  expect(await tower(24, 50, 20)).toEqual([30, 60, 30])
  expect(await tower(24, 50, 24)).toEqual([34, 60, 26])
  expect(await tower(24, 27)).toEqual([34, 37, 3])
})

it('handles missing tiles, reuses loaded geometry and detaches on disposal', async () => {
  const fetchTile = vi.fn(async (url: string) => {
    if (url.endsWith('/planet')) return Response.json({ tiles: [url + '/{z}/{x}/{y}.pbf'] })
    if (url.endsWith('/8192/8192.pbf')) return new Response(fixture())
    return new Response(null, { status: 404 })
  })
  vi.stubGlobal('fetch', fetchTile)
  const scene = new Scene()
  const changed = vi.fn()
  const layer = createDecorativeBuildings(scene, changed, undefined, true)
  const ground = () => 0
  expect(fetchTile).not.toHaveBeenCalled()
  layer.update(origin, 0, 0, ground)
  await vi.waitFor(() => expect(changed).toHaveBeenCalledOnce())
  expect(scene.children[0]!.children).toHaveLength(1)
  layer.update(origin, 1, 0, ground)
  expect(fetchTile).toHaveBeenCalledTimes(5)
  layer.dispose()
  expect(scene.children).toHaveLength(0)
})

it('switches quality on the same terrain and reuses the downloaded tile', async () => {
  const tileData = vi.fn(() => new Response(fixture()))
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/planet')) return Response.json({ tiles: [url + '/{z}/{x}/{y}.pbf'] })
    return url.endsWith('/8192/8192.pbf') ? tileData() : new Response(null, { status: 404 })
  })
  const scene = new Scene()
  const layer = createDecorativeBuildings(scene, () => {}, undefined, true)
  const ground = () => 10
  const mesh = () => scene.children[0]?.children[0] as Mesh | undefined
  layer.update(origin, 0, 0, ground)
  await vi.waitFor(() => expect(mesh()?.geometry.index?.count).toBeGreaterThan(42))
  const detailed = mesh()!.geometry.index!.count
  layer.update(origin, 0, 0, ground, 90, 'low')
  await vi.waitFor(() => expect(mesh()?.geometry.index?.count).toBe(30))
  expect(mesh()!.geometry.getAttribute('position').count).toBe(8)
  layer.update(origin, 0, 0, ground, 90, 'high')
  await vi.waitFor(() => expect(mesh()?.geometry.index?.count).toBe(detailed))
  expect(tileData).toHaveBeenCalledOnce()
  layer.dispose()
})

it('does not request tiles after cancellation during TileJSON loading', async () => {
  const fetchTile = vi.fn(async (url: string) => Response.json({ tiles: [url + '/{z}/{x}/{y}.pbf'] }))
  vi.stubGlobal('fetch', fetchTile)
  const layer = createDecorativeBuildings(new Scene(), () => {})
  layer.update(origin, 0, 0, () => 0)
  layer.dispose()
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(fetchTile).toHaveBeenCalledTimes(1)
})
