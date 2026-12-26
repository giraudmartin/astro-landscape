import { createServer, preview } from 'vite'

export default async function setup(config) {
  const { hostname, port } = new URL(config.projects[0].use.baseURL)
  const server = await createServer({
    logLevel: 'silent', // Browser errors are attached to the relevant Playwright test.
    server: { host: hostname, port: Number(port), strictPort: true, hmr: false },
  })
  await server.listen()
  const production = config.projects.find(project => project.name === 'production')
  if (!production) return () => server.close()
  try {
    const url = new URL(production.use.baseURL)
    const built = await preview({
      preview: { host: url.hostname, port: Number(url.port), strictPort: true },
    })
    return async () => { await Promise.all([built.close(), server.close()]) }
  } catch (error) {
    await server.close()
    throw error
  }
}
