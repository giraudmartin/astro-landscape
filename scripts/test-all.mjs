import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { finished } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = 'artifacts/tests'
await mkdir(output, { recursive: true })
const checks = [
  ['lint', 'lint'],
  ['vitest', 'test', '--maxWorkers=4', '--minWorkers=1'],
  ['build', 'build'],
  ['playwright', 'test:e2e'],
]
const results = []
const startedAt = new Date().toISOString()

async function run([name, script, ...args]) {
  const started = Date.now()
  const file = output + '/' + name + '.log'
  const log = createWriteStream(file)
  const done = finished(log)
  let lintOutput = ''
  console.log('\n▶ npm run ' + script)
  const child = spawn(process.execPath, [process.env.npm_execpath, 'run', script, '--', ...args], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    // Never exercise stale dist files after a failed build.
    env: { ...process.env, E2E_PREVIEW: results.some(r => r.name === 'build' && r.code === 0) ? '1' : '0' },
  })
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', chunk => {
      log.write(chunk)
      if (name === 'lint') lintOutput += chunk
      else process.stdout.write(chunk)
    })
  }
  child.on('error', error => log.write(error.message + '\n'))
  const code = await new Promise(resolve => child.on('close', resolve))
  log.end()
  await done
  if (name === 'lint') {
    console.log((lintOutput.match(/: warning /g) ?? []).length + ' avertissements. Détails dans ' + file)
    if (code !== 0) console.error(lintOutput.split('\n').filter(line => !line.includes(': warning ')).join('\n'))
  }
  const seconds = Math.round((Date.now() - started) / 1000)
  return { name, code, seconds, file }
}

// Keep running after an ordinary failure, so independent regressions are visible together.
for (const check of checks) {
  if (check[0] === 'playwright' && results.find(r => r.name === 'build').code !== 0) {
    console.warn('Build en échec. Seuls les parcours sur le serveur de développement seront exécutés.')
  }
  results.push(await run(check))
  await writeFile(output + '/summary.json', JSON.stringify({ startedAt, results }, null, 2) + '\n')
}
console.log('\nBilan des vérifications')
for (const { name, code, seconds, file } of results) {
  console.log((code === 0 ? 'OK    ' : 'ÉCHEC ') + name.padEnd(12) + seconds + ' s   ' + file)
}
console.log('Rapport des parcours navigateur avec npm run test:report')
if (results.some(result => result.code !== 0)) process.exitCode = 1
