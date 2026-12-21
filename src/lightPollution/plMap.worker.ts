import { renderPlPixels } from './plMapRender'
import type { NativeRasterWindow } from './sampleFromCog'

self.onmessage = async ({ data }: MessageEvent<{
  z: number; x: number; y: number; win: NativeRasterWindow
}>) => {
  try {
    const { z, x, y, win } = data
    const canvas = new OffscreenCanvas(256, 256)
    const ctx = canvas.getContext('2d')!
    ctx.putImageData(new ImageData(renderPlPixels(z, x, y, win), 256), 0, 0)
    const png = await (await canvas.convertToBlob()).arrayBuffer()
    self.postMessage(png, { transfer: [png] })
  } catch {
    self.postMessage(null)
  }
}
