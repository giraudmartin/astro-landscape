import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { videoSize } from '../simulationExport'
import { encodeSequence } from '../encodeSequence'

const encoder = vi.hoisted(() => ({
  canEncodeVideo: vi.fn(), start: vi.fn(), finalize: vi.fn(), cancel: vi.fn(async () => {}),
  add: vi.fn(), addVideoTrack: vi.fn(), setMetadataTags: vi.fn(), stamp: vi.fn(),
}))

vi.mock('../simulationExport', async importOriginal => ({
  ...await importOriginal<typeof import('../simulationExport')>(), stampSimulation: encoder.stamp,
}))
vi.mock('mediabunny', () => ({
  QUALITY_HIGH: 1, canEncodeVideo: encoder.canEncodeVideo,
  BufferTarget: class {}, Mp4OutputFormat: class {},
  CanvasSource: class { add = encoder.add },
  Output: class {
    target = { buffer: new ArrayBuffer(4) }
    start = encoder.start
    finalize = encoder.finalize
    cancel = encoder.cancel
    addVideoTrack = encoder.addVideoTrack
    setMetadataTags = encoder.setMetadataTags
  },
}))

describe('export dimensions', () => {
  it.each([
    [16 / 9, 1920, 1080], [1, 1080, 1080], [3 / 2, 1620, 1080], [4, 1920, 480],
  ])('fits both orientations at aspect %f', (aspect, width, height) => {
    expect(videoSize(aspect, 1080)).toEqual({ width, height })
    expect(videoSize(1 / aspect, 1080)).toEqual({ width: height, height: width })
  })
})

describe('sequence encoder lifecycle', () => {
  const size = { width: 1920, height: 1080 }
  let canvas: { width: number, height: number }
  beforeEach(() => {
    vi.clearAllMocks()
    canvas = { width: 0, height: 0 }
    vi.stubGlobal('document', { createElement: () => canvas })
    encoder.canEncodeVideo.mockResolvedValue(true)
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('falls back to VP9, stamps each frame, reports progress and releases the canvas', async () => {
    encoder.canEncodeVideo.mockResolvedValueOnce(false)
    const render = vi.fn(async () => {})
    const progress = vi.fn()
    const result = await encodeSequence(size, 25, 3, render, new AbortController().signal, progress)
    expect(encoder.canEncodeVideo.mock.calls.map(args => args[0])).toEqual(['avc', 'vp9'])
    expect(encoder.setMetadataTags).toHaveBeenCalledWith(expect.objectContaining({ title: 'SPHERE | SIMULATION' }))
    expect(encoder.add.mock.calls).toEqual([[0, 0.04], [0.04, 0.04], [0.08, 0.04]])
    expect(encoder.stamp).toHaveBeenCalledTimes(3)
    expect(progress.mock.calls).toEqual([[1], [2], [3]])
    expect(result.type).toBe('video/mp4')
    expect(encoder.finalize).toHaveBeenCalledOnce()
    expect(encoder.cancel).not.toHaveBeenCalled()
    expect(canvas).toEqual({ width: 0, height: 0 })
  })

  it('stops before encoding a frame if the user cancels during rendering', async () => {
    const controller = new AbortController()
    const progress = vi.fn()
    const render = async () => controller.abort()
    await expect(encodeSequence(size, 30, 2, render, controller.signal, progress))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(encoder.add).not.toHaveBeenCalled()
    expect(progress).not.toHaveBeenCalled()
    expect(encoder.cancel).toHaveBeenCalledOnce()
    expect(encoder.finalize).not.toHaveBeenCalled()
    expect(canvas).toEqual({ width: 0, height: 0 })
  })

  it('keeps the original error even if encoder cleanup also fails', async () => {
    encoder.cancel.mockRejectedValueOnce(new Error('cleanup'))
    encoder.add.mockRejectedValueOnce(new Error('codec failed'))
    await expect(encodeSequence(size, 24, 1, vi.fn(), new AbortController().signal, vi.fn()))
      .rejects.toThrow('codec failed')
    expect(encoder.cancel).toHaveBeenCalledOnce()
    expect(canvas).toEqual({ width: 0, height: 0 })
  })

  it('fails before starting the output when no codec is available', async () => {
    encoder.canEncodeVideo.mockResolvedValue(false)
    await expect(encodeSequence(size, 30, 5, vi.fn(), new AbortController().signal, vi.fn()))
      .rejects.toMatchObject({ name: 'NotSupportedError' })
    expect(encoder.start).not.toHaveBeenCalled()
  })
})
