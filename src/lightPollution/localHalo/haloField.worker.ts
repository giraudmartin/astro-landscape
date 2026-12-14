/// <reference lib="webworker" />
import { computeHaloField, type HaloFieldInput } from './haloFieldCore'

type Request = { id: number; input: HaloFieldInput; slice: { start: number; end: number } }

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, input, slice } = event.data
  try {
    let last = 0
    const field = computeHaloField(input, (done) => {
      if (done - last >= 0.05 || done === 1) {
        last = done
        self.postMessage({ id, progress: done })
      }
    }, slice)
    self.postMessage({ id, field }, [field.buffer])
  } catch (error) {
    self.postMessage({ id, error: String(error) })
  }
}
