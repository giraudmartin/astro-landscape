import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('maplibre-gl', () => ({
  addProtocol: vi.fn(),
}))

describe('globeImageryBase', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('registers a sync solid-globe protocol that returns opaque PNG bytes', async () => {
    const { addProtocol } = await import('maplibre-gl')
    const {
      ensureGlobeImageryBaseProtocol,
      IMAGERY_BASE_TILE_URL,
    } = await import('../globeImageryBase')

    ensureGlobeImageryBaseProtocol()
    ensureGlobeImageryBaseProtocol()

    expect(addProtocol).toHaveBeenCalledTimes(1)
    expect(IMAGERY_BASE_TILE_URL).toBe('solid-globe://tile')

    const handler = vi.mocked(addProtocol).mock.calls[0]![1]
    const result = await handler(
      { url: 'solid-globe://tile' } as never,
      new AbortController(),
    )
    const data = result.data
    expect(data).toBeInstanceOf(ArrayBuffer)
    const bytes = new Uint8Array(data as ArrayBuffer)
    // PNG signature
    expect([...bytes.slice(0, 8)]).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ])
  })
})
