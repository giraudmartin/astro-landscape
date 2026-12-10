/**
 * Opaque underlay under Esri imagery on the MapLibre globe.
 * While satellite tiles are still in flight (fast pan / zoom), MapLibre leaves
 * holes in the draped surface — without this layer the milky-way custom layer
 * shows through and Earth reads as a transparent shell.
 *
 * One solid z0 tile, overzoomed everywhere — sync protocol, always present.
 */
import * as maplibregl from 'maplibre-gl'

export const IMAGERY_BASE_SOURCE_ID = 'imagery-base'
export const IMAGERY_BASE_LAYER_ID = 'imagery-base'
export const IMAGERY_BASE_TILE_URL = 'solid-globe://tile'

/** Deep ocean / night-side Earth — close to Esri water, not a bright stub. */
export const IMAGERY_BASE_COLOR = '#0b2740'

/**
 * Prebaked 1×1 opaque PNG for IMAGERY_BASE_COLOR (RGBA 11,39,64,255).
 * Avoids canvas so the protocol works outside the document (tests / workers).
 */
const SOLID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49,
  0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06,
  0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44,
  0x41, 0x54, 0x78, 0x9c, 0x63, 0xe0, 0x56, 0x77, 0xf8, 0x0f, 0x00, 0x02, 0x25,
  0x01, 0x72, 0x07, 0x84, 0xd8, 0x09, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
])

let registered = false

function solidTileBuffer(): ArrayBuffer {
  // Slice so MapLibre owns an independent buffer (it may detach).
  return SOLID_PNG.buffer.slice(
    SOLID_PNG.byteOffset,
    SOLID_PNG.byteOffset + SOLID_PNG.byteLength,
  )
}

export function ensureGlobeImageryBaseProtocol(): void {
  if (registered) return
  registered = true
  maplibregl.addProtocol('solid-globe', async () => ({ data: solidTileBuffer() }))
}
