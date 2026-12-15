import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'
import type { DataTextureLoaderTexData } from 'three'

export type SkyTileResult =
  | { url: string; tile: DataTextureLoaderTexData }
  | { url: string; error: string }

const loader = new EXRLoader()
self.onmessage = async ({ data: url }: MessageEvent<string>) => {
  try {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const { data, width, height, format, type } = loader.parse(await response.arrayBuffer())
    if (!data) throw new Error('Empty EXR tile')
    const tile = { data, width, height, format, type }
    self.postMessage({ url, tile } satisfies SkyTileResult, { transfer: [data.buffer] })
  } catch (error) {
    self.postMessage({ url, error: String(error) } satisfies SkyTileResult)
  }
}
