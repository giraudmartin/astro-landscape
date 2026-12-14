import { PerspectiveCamera } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createSkyGrid, gridSteps, gridText } from '../skyGrid'
import { skyTileRenderOrder } from '../nasaSkyTiles'

describe('sky grid', () => {
  it('keeps equatorial labels finite through a full zoom-out and back', () => {
    const camera = new PerspectiveCamera()
    camera.rotation.set(9 * Math.PI / 180, 5.7 * Math.PI / 180, 0, 'YXZ')
    const grid = createSkyGrid(100, true)
    const host = { appendChild: vi.fn() } as unknown as HTMLElement
    vi.stubGlobal('document', { createElement: () => ({ style: {}, remove() {} }) })
    try {
      grid.lines.visible = true
      for (const fov of [40, 155.83903970187922, 174.53972446610473, 270, 243]) {
        const occupied: { x: number; y: number }[] = []
        grid.update({ camera, width: 1710, height: 1420, fov, host, strip: false, occupied })
        expect(occupied.length).toBeGreaterThan(0)
        expect(occupied.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
      }
    } finally {
      grid.dispose()
      vi.unstubAllGlobals()
    }
  })

  it.each([true, false])('keeps every tile behind the grid (equatorial %s)', eq => {
    const grid = createSkyGrid(100, eq)
    const orders = Array.from({ length: 7 }, (_, z) => skyTileRenderOrder(20, z, 6))
    for (let z = 1; z < orders.length; z++) {
      expect(orders[z]).toBeGreaterThan(orders[z - 1])
      expect(orders[z]).toBeLessThan(grid.lines.renderOrder)
    }
    expect(grid.lines.renderOrder).toBeLessThan(23)
    expect(grid.lines.material.depthTest).toBe(true)
    grid.dispose()
  })

  it.each([[3000, 1440, 85], [390, 700, 89]])('aligns both scales near zenith at %i px', (width, height, pitch) => {
    const camera = new PerspectiveCamera()
    camera.rotation.x = pitch * Math.PI / 180
    const grid = createSkyGrid(100, false)
    const host = { appendChild: vi.fn() } as unknown as HTMLElement
    vi.stubGlobal('document', { createElement: () => ({ style: {}, remove() {} }) })
    try {
      grid.lines.visible = true
      const occupied: { x: number; y: number }[] = []
      grid.update({ camera, width, height, fov: 10, host, strip: false, occupied })
      const row = occupied.filter(p => p.y === occupied[0].y)
      const column = occupied.filter(p => p.y !== occupied[0].y)
      expect(row.length).toBeGreaterThan(1)
      expect(new Set(column.map(p => p.x)).size).toBe(1)
      for (let i = 1; i < row.length; i++) expect(row[i].x - row[i - 1].x).toBeGreaterThanOrEqual(88)
    } finally {
      grid.dispose()
      vi.unstubAllGlobals()
    }
  })

  it('uses time for RA and signed angles for latitude', () => {
    expect(gridText(-0.25, true, true)).toBe('23h59m')
    expect(gridText(360, true, true)).toBe('00h')
    expect(gridText(1 / 12, true, true)).toBe('00h00m20s')
    expect(gridText(-0.5, false, true)).toBe('−0°30′')
    expect(gridText(-0.5, true, false)).toBe('359°30′')
  })

  it.each([true, false])('refines both axes and limits pole crowding (equatorial %s)', eq => {
    const wide = gridSteps(70, 900, 41, eq)
    const zoom = gridSteps(3, 900, 41, eq)
    expect(zoom.lat).toBeLessThan(wide.lat)
    expect(zoom.lon).toBeLessThan(wide.lon)
    expect(gridSteps(3, 900, 90, eq).lon).toBe(15)

    const grid = createSkyGrid(100, eq)
    grid.lines.visible = true
    const camera = new PerspectiveCamera()
    const view = { camera, width: 900, height: 600, fov: 1, strip: false, occupied: [] }
    grid.update(view)
    const geometry = grid.lines.geometry
    expect(geometry.getAttribute('position').count).toBeGreaterThan(0)
    grid.update(view)
    expect(grid.lines.geometry).toBe(geometry)
    grid.update({ ...view, strip: true })
    expect(grid.lines.geometry).not.toBe(geometry)
    grid.dispose()
  })
})
