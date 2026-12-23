export const simulationLabel = 'SPHERE | SIMULATION'

export function stampSimulation(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  // Match the 1440 × 960 mockup, capping the size on panoramic crops.
  const scale = Math.min(width / 1440, height / 810)
  ctx.save()
  ctx.resetTransform()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = 'bold ' + width / 15 + 'px Arial, sans-serif'
  ctx.letterSpacing = width / 240 + 'px'
  ctx.fillStyle = '#fff'
  ctx.globalAlpha = .08
  ctx.fillText('sphere.sadr3D.com', width / 2, height / 2 + width / 48, width * .74)

  ctx.translate(width * .966, height / 2)
  ctx.rotate(-Math.PI / 2)
  ctx.scale(scale, scale)
  ctx.globalAlpha = .85
  ctx.font = 'bold 24px Arial, sans-serif'
  ctx.letterSpacing = '7.68px'
  ctx.shadowColor = '#000a'
  ctx.shadowBlur = 4 * scale
  ctx.shadowOffsetY = scale
  const label = 'SIMULATION'
  ctx.fillText(label, 17, 8)
  ctx.fillStyle = '#85e6b0'
  ctx.beginPath()
  ctx.arc(-ctx.measureText(label).width / 2 - 10, 0, 7, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  ctx.save()
  const unit = scale * 230.4 / 293
  ctx.setTransform(unit, 0, 0, unit, width * .029, height * .962 - 100 * unit)
  ctx.globalAlpha = .95
  ctx.shadowColor = '#000b'
  ctx.shadowBlur = 4 * scale
  ctx.shadowOffsetY = scale
  ctx.fillStyle = '#35424C'
  ctx.beginPath()
  ctx.arc(50, 50, 50, 0, Math.PI * 2)
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.shadowColor = 'transparent'
  // Vector geometry from public/favicon.svg, available even on the first frame.
  ctx.scale(100 / 512, 100 / 512)
  ctx.fillStyle = '#7CE3AA'
  ctx.beginPath()
  ctx.arc(256, 167, 102, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#20272D'
  ctx.fill(new Path2D('M508.5 393.5L410.5 256L354.5 319L255 170.5L0 482.5V512H508.5Z'))
  ctx.fillStyle = '#42574D'
  ctx.fill(new Path2D('M234.5 512L255 170.5L354.5 319L390 355.5L410.5 256L508.5 393.5V512Z'))
  ctx.restore()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.letterSpacing = '0px'
  ctx.fillStyle = '#fff'
  ctx.font = 'bold 52px Arial, sans-serif'
  ctx.fillText('Sphere', 116, 54)
  ctx.fillStyle = '#d5dde0'
  ctx.font = '21px Arial, sans-serif'
  ctx.fillText('by Sadr3D', 120, 89)
  ctx.restore()
}

export function downloadSimulation(blob: Blob, filename: string) {
  const link = document.createElement('a')
  link.download = filename
  link.href = URL.createObjectURL(blob)
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

// PNG tEXt chunk, inserted immediately after the fixed-size IHDR.
function pngDescription() {
  const data = new TextEncoder().encode('tEXtDescription\0' + simulationLabel)
  let crc = 0xffffffff
  for (const byte of data) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  const chunk = new Uint8Array(data.length + 8)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length - 4)
  chunk.set(data, 4)
  view.setUint32(data.length + 4, crc ^ 0xffffffff)
  return chunk
}

export function downloadPhoto(source: HTMLCanvasElement, filename: string) {
  const copy = document.createElement('canvas')
  copy.width = source.width
  copy.height = source.height
  copy.getContext('2d')!.drawImage(source, 0, 0)
  stampSimulation(copy)
  copy.toBlob(png => {
    if (!png) return
    const tagged = new Blob([png.slice(0, 33), pngDescription(), png.slice(33)], {type:'image/png'})
    downloadSimulation(tagged, filename)
  }, 'image/png')
}

export type RenderSequenceFrame = (canvas: HTMLCanvasElement, index: number | null, signal: AbortSignal) => Promise<void>

// Fit the entire sensor inside the chosen video size, including portrait shots.
export function videoSize(aspect: number, height: number) {
  const ratio = Math.max(aspect, 1 / aspect)
  const even = (n: number) => 2 * Math.round(n / 2)
  const short = even(Math.min(height, height * 16 / 9 / ratio))
  const long = even(short * ratio)
  return aspect >= 1 ? {width:long, height:short} : {width:short, height:long}
}
