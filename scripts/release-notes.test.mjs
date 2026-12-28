import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { validate } from './release-notes.mjs'

const note = {
  version: '0.10.0', announce: false, features: [], improvements: [],
  fixes: [{ fr: 'Correctif', en: 'Fix' }],
}

test('fiche bilingue, ordre numérique et nouvelle version de production', () => {
  const check = (entries, previous) => validate(note.version, entries, previous)
  check([note], '0.9.0')
  assert.throws(() => check([]), /fiche/)
  assert.throws(() => check([note, note]), /double/)
  assert.throws(() => check([note], note.version), /production/)
  assert.throws(() => check([{ ...note, fixes: [] }]), /vide/)
  assert.throws(() => check([{ ...note, fixes: [{ fr: 'OK' }] }]), /texte en/)
})

test('le contrôle local exige un accord pour le commit et la branche visés', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'sphere-release-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const options = { cwd, encoding: 'utf8' }
  const git = (...args) => execFileSync('git', args, options).trim()
  git('init', '-q')
  git('config', 'core.hooksPath', '.git/hooks')
  mkdirSync(join(cwd, 'scripts'))
  mkdirSync(join(cwd, 'src/releases'), { recursive: true })
  const script = 'scripts/release-notes.mjs'
  copyFileSync(new URL('./release-notes.mjs', import.meta.url), join(cwd, script))
  const run = (...args) => execFileSync(process.execPath, [script, ...args], options)
  run('install')
  run('install')
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ version: note.version }))
  writeFileSync(join(cwd, 'src/releases/notes.json'), JSON.stringify([note]))
  git('add', '.')
  const commit = () => {
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      'commit', '-q', '--no-gpg-sign', '--allow-empty', '-m', 'test')
    return git('rev-parse', 'HEAD')
  }
  const first = commit()
  const pushCheck = (branch, sha, previous = '0'.repeat(first.length)) => {
    writeFileSync(join(cwd, 'refs.txt'), 'HEAD ' + sha + ' refs/heads/' + branch + ' ' + previous + '\n')
    const result = spawnSync('git', ['hook', 'run', '--to-stdin=refs.txt', 'pre-push'], options)
    if (result.status !== 0) throw Error(result.stderr)
  }
  pushCheck('feature', first)
  assert.throws(() => pushCheck('develop', first), /Validation requise/)
  run('approve', 'develop', first)
  pushCheck('develop', first)
  assert.throws(() => pushCheck('main', first), /Validation requise/)
  const second = commit()
  assert.throws(() => pushCheck('develop', second), /Validation requise/)
  run('approve', 'main', second)
  assert.throws(() => pushCheck('main', second, first), /production/)
})
