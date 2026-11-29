import { afterEach, expect, it, vi } from 'vitest'
import { addProtocol } from 'maplibre-gl'
import { ensureMapterhornSafeDemProtocol } from '../mapterhornSafeDem'

vi.mock('maplibre-gl', () => ({ addProtocol: vi.fn() }))
ensureMapterhornSafeDemProtocol()
const handler = vi.mocked(addProtocol).mock.calls[0]![1]
const read = (controller = new AbortController()) =>
  handler({ url: 'mapterhorn-dem://12/2030/1450' }, controller)

afterEach(() => vi.unstubAllGlobals())

it('shares a download and gives each DEM source transferable bytes', async () => {
  const fetchTile = vi.fn(async () => new Response(new Uint8Array([42])))
  vi.stubGlobal('fetch', fetchTile)
  const [terrain, shade] = await Promise.all([read(), read()])
  expect(fetchTile).toHaveBeenCalledTimes(1)
  expect(terrain.data).not.toBe(shade.data)
  expect(terrain.data).toEqual(shade.data)
})

it('keeps the request alive for the remaining source', async () => {
  const first = new AbortController()
  let finish!: (response: Response) => void
  const fetchTile = vi.fn((_url: string, _options: RequestInit) =>
    new Promise<Response>((resolve) => { finish = resolve }))
  vi.stubGlobal('fetch', fetchTile)
  const cancelled = read(first)
  const remaining = read()
  first.abort()
  await expect(cancelled).rejects.toHaveProperty('name', 'AbortError')
  expect(fetchTile.mock.calls[0]![1].signal?.aborted).toBe(false)
  finish(new Response(new Uint8Array([42])))
  await expect(remaining).resolves.toHaveProperty('data')
  expect(fetchTile).toHaveBeenCalledTimes(1)
})
