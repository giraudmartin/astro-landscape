import { describe, expect, it, vi } from 'vitest'
import { catalogue, emission, normalizeForeground, placement } from '../foreground'
import { ForegroundStore } from '../foregroundStore'
import { onRenderRequest } from '../renderInvalidation'

const point = { lat: 45, lon: 6 }
const lamp = placement('bivouac', point)

describe('3D objects', () => {
  it('round-trips every model with its initial parameters and unique id', () => {
    const objects = catalogue.map(model => placement(model, point))
    expect(new Set(objects.map(item => item.id)).size).toBe(objects.length)
    expect(normalizeForeground(JSON.parse(JSON.stringify(objects)))).toEqual(objects)
  })

  it('preserves valid fabric colours only on tents', () => {
    const fabric='#eb7041'
    const tents=[lamp,placement('ringstind',point)].map(item=>({...item,fabric}))
    const tree=placement('sapin',point)
    expect(normalizeForeground([...tents,{...tree,fabric}])).toEqual([...tents,tree])
    expect(normalizeForeground([{...lamp,fabric:'invalid'}])).toEqual([lamp])
  })

  it('rejects unknown models, invalid locations and duplicates before limiting to 24', () => {
    const valid = Array.from({ length: 30 }, (_, i) => ({ ...lamp, id: String(i) }))
    expect(normalizeForeground([
      null, {}, { ...lamp, id: '' }, { ...lamp, lat: NaN }, { ...lamp, lon: 181 },
      { ...lamp, model: 'unknown' }, valid[0], { ...valid[0], scale: 2 }, ...valid,
    ])).toEqual(valid.slice(0, 24))
    expect(normalizeForeground({})).toEqual([])
  })

  it('keeps the other objects when restoring a framing with retired models', () => {
    const retired = ['refuge','chapelle','granite','observateur','van','expedition']
    const old = retired.map(model => ({ ...lamp, model, id: model }))
    const tree = placement('namib06', point)
    expect(normalizeForeground([lamp, ...old, tree])).toEqual([lamp, tree])
  })

  it('restores deeply embedded local GLBs with centimetre precision', () => {
    const castle = placement(`local:${crypto.randomUUID()}`, point)
    for (const lift of [-5.01, -12.34, -30]) {
      expect(normalizeForeground([{ ...castle, lift }])[0].lift).toBe(lift)
    }
    expect(normalizeForeground([{ ...castle, lift: -31 }])[0].lift).toBe(-30)
  })

  it('bounds imported transforms, power and color temperature', () => {
    expect(normalizeForeground([{ ...lamp, scale: -1, yaw: 360, lift: -100,
      power: 250, kelvin: 80, light: 'bogus' }])[0]).toMatchObject({
      scale: 0.2, yaw: 180, lift: -5, power: 200, kelvin: 1800, light: 'auto',
    })
  })

  it.each([[30, 0], [0, 0], [-3, 0.5], [-6, 1], [-20, 1]])('auto lighting at %i°', (alt, expected) => {
    expect(emission(lamp, alt)).toBe(expected)
    expect(emission({ ...lamp, light: 'on', power: 150 }, alt)).toBe(1.5)
    expect(emission({ ...lamp, light: 'off' }, alt)).toBe(0)
  })

  it('duplicates a tuned object, moves the copy and edits it independently', () => {
    const store = new ForegroundStore()
    store.add(point)
    expect(store.read().items).toEqual([])
    store.update({ pending: 'bivouac' })
    store.add(point)
    const id = store.read().selected!
    store.edit(id, { kelvin: 4300, light: 'on' })
    store.update({ pending: 'bivouac' })
    store.add({ lat: 46, lon: 5 })
    const copy = store.read().selected!
    expect(copy).not.toBe(id)
    expect(store.read().items[1]).toEqual({ ...store.read().items[0], id: copy, lat: 46, lon: 5 })
    store.edit(copy, { kelvin: 6000 })
    store.remove(copy)
    expect(store.read().items).toMatchObject([{ id, kelvin: 4300 }])
    expect(store.read().selected).toBeNull()
  })

  it('clears temporary state on restore, invalidates the renderer and unsubscribes', () => {
    const store = new ForegroundStore()
    const ui = vi.fn()
    const render = vi.fn()
    const stop = store.subscribe(ui)
    const dispose = onRenderRequest(render)
    try {
      store.update({ pending: 'banc', error: 'ground' })
      store.restore([lamp])
      expect(store.read()).toMatchObject({ items: [lamp], pending: null, error: null, panel: null })
      expect(render).toHaveBeenCalledTimes(2)
    } finally {
      stop()
      dispose()
    }
    store.close()
    expect(ui).toHaveBeenCalledTimes(2)
    expect(render).toHaveBeenCalledTimes(2)
  })
})
