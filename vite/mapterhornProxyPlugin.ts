import type { Connect, Plugin } from 'vite'

/** Keep inline — do not import src/ (would pull app files into tsconfig.node). */
const MAPTERHORN_UPSTREAM_ORIGIN = 'https://tiles.mapterhorn.com'
const TILE_PATH = /^\/__mapterhorn\/(\d+)\/(\d+)\/(\d+)\.webp$/

/**
 * Dev / preview: same-origin DEM proxy.
 * Upstream 404 → 204 (no Chrome console error). Real tiles pass through as 200.
 */
function mountMapterhornProxy(middlewares: Connect.Server): void {
  middlewares.use(async (req, res, next) => {
    const raw = req.url?.split('?')[0] ?? ''
    const match = TILE_PATH.exec(raw)
    if (!match) {
      next()
      return
    }
    const [, z, x, y] = match
    const upstreamUrl = `${MAPTERHORN_UPSTREAM_ORIGIN}/${z}/${x}/${y}.webp`
    try {
      const upstream = await fetch(upstreamUrl, {
        signal: AbortSignal.timeout(20_000),
      })
      if (upstream.status === 404) {
        res.statusCode = 204
        res.end()
        return
      }
      if (!upstream.ok) {
        res.statusCode = upstream.status
        res.end()
        return
      }
      const buf = Buffer.from(await upstream.arrayBuffer())
      res.statusCode = 200
      res.setHeader('Content-Type', 'image/webp')
      res.setHeader('Cache-Control', 'public, max-age=86400')
      res.end(buf)
    } catch {
      res.statusCode = 502
      res.end()
    }
  })
}

export function mapterhornProxyPlugin(): Plugin {
  return {
    name: 'mapterhorn-proxy',
    configureServer(server) {
      mountMapterhornProxy(server.middlewares)
    },
    configurePreviewServer(server) {
      mountMapterhornProxy(server.middlewares)
    },
  }
}
