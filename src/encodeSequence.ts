import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, canEncodeVideo } from 'mediabunny'
import { simulationLabel, stampSimulation, type RenderSequenceFrame } from './simulationExport'

export async function encodeSequence(
  size: { width: number, height: number }, fps: number, count: number,
  render: RenderSequenceFrame, signal: AbortSignal, progress: (frames: number) => void,
) {
  const config = { ...size, quality: QUALITY_HIGH }
  const codec = await canEncodeVideo('avc', config) ? 'avc'
    : await canEncodeVideo('vp9', config) ? 'vp9' : null
  signal.throwIfAborted()
  if (!codec) throw new DOMException('MP4 encoding unavailable', 'NotSupportedError')
  const canvas = Object.assign(document.createElement('canvas'), size)
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() })
  const source = new CanvasSource(canvas, { codec, quality: QUALITY_HIGH })
  output.addVideoTrack(source, {frameRate:fps})
  output.setMetadataTags({ title: simulationLabel, artist: 'SPHERE', description: simulationLabel })
  try {
    await output.start()
    for (let index = 0; index < count; index++) {
      signal.throwIfAborted()
      await render(canvas, index, signal)
      signal.throwIfAborted()
      stampSimulation(canvas)
      await source.add(index / fps, 1 / fps)
      progress(index + 1)
    }
    signal.throwIfAborted()
    await output.finalize()
    return new Blob([output.target.buffer!], { type:'video/mp4' })
  } catch (error) {
    await output.cancel().catch(() => {})
    throw error
  } finally {
    canvas.width = canvas.height = 0
  }
}
