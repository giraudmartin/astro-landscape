/**
 * The immersive view renders on demand. Scene changes that land outside its
 * own input/state flow (late textures, streamed sky tiles) ask for a frame here.
 */
type RenderRequestListener = () => void

const listeners = new Set<RenderRequestListener>()

export function requestRender(): void {
  for (const listener of listeners) listener()
}

export function onRenderRequest(listener: RenderRequestListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
