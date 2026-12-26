import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const local = 'https://planner.example/'
const remote = 'https://tiles.example/data'
const fetchMock = vi.fn<typeof fetch>()
type Entry = { initiatorType: string; name: string; transferSize: number }
let publish: (entries: Entry[]) => void

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  fetchMock.mockReset()
  vi.stubGlobal('location', new URL(local))
  vi.stubGlobal('window', { fetch: fetchMock })
  vi.stubGlobal('PerformanceObserver', class {
    constructor(callback: (list: { getEntries: () => Entry[] }) => void) {
      publish = entries => callback({ getEntries: () => entries })
    }
    observe() {}
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function response(url: string, text: string) {
  const result = new Response(text, { headers: { 'X-Source': 'mock' } })
  return Object.defineProperty(result, 'url', { value: url })
}

it('counts streamed UTF-8 bytes once without consuming or changing the response', async () => {
  const meter = await import('../networkBytesMeter')
  meter.installNetworkBytesMeter()
  meter.installNetworkBytesMeter()
  fetchMock.mockResolvedValueOnce(response(remote, 'été'))
  const res = await window.fetch(remote)
  expect(res.url).toBe(remote)
  expect(res.headers.get('X-Source')).toBe('mock')
  expect(await res.text()).toBe('été')
  publish([{ name: remote, initiatorType: 'fetch', transferSize: 500 }])
  expect(meter.getNetworkBytesTotal()).toBe(5)
})

it('uses transfer size for local resources, ignores cache hits and batches notifications', async () => {
  const meter = await import('../networkBytesMeter')
  meter.installNetworkBytesMeter()
  const listener = vi.fn()
  const stop = meter.subscribeNetworkBytes(listener)
  const original = response(local, 'data')
  fetchMock.mockResolvedValueOnce(original)
  expect(await window.fetch(local)).toBe(original)
  publish([
    { name: local, initiatorType: 'fetch', transferSize: 80 },
    { name: local, initiatorType: 'script', transferSize: 0 },
    { name: remote, initiatorType: 'img', transferSize: 40 },
  ])
  expect(meter.getNetworkBytesTotal()).toBe(120)
  expect(listener).not.toHaveBeenCalled()
  vi.advanceTimersByTime(250)
  expect(listener).toHaveBeenCalledExactlyOnceWith(120)
  stop()
  publish([{ name: local, initiatorType: 'script', transferSize: 1 }])
  vi.advanceTimersByTime(250)
  expect(listener).toHaveBeenCalledOnce()
})

it('preserves abort errors and does not count bodyless requests', async () => {
  const meter = await import('../networkBytesMeter')
  meter.installNetworkBytesMeter()
  const aborted = new DOMException('cancelled', 'AbortError')
  const empty = new Response(null, { status: 204 })
  fetchMock.mockRejectedValueOnce(aborted).mockResolvedValueOnce(empty)
  await expect(window.fetch(remote)).rejects.toBe(aborted)
  expect(await window.fetch(remote)).toBe(empty)
  expect(meter.getNetworkBytesTotal()).toBe(0)
})

it('formats small and large downloads with the selected unit', async () => {
  const { formatMegabytes } = await import('../networkBytesMeter')
  expect(formatMegabytes(512 * 1024)).toBe('0.5 Mo')
  expect(formatMegabytes(10.6 * 1024 ** 2, 'MB')).toBe('11 MB')
})
