import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const notesPath = 'src/releases/notes.json'
const groups = ['features', 'improvements', 'fixes']
const branches = ['develop', 'main']
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const read = (file, sha) => JSON.parse(sha ? git('show', sha + ':' + file) : readFileSync(file, 'utf8'))
const gitPath = file => git('rev-parse', '--git-path', file)
const approval = branch => gitPath('sphere-release-' + branch)
const hook = '#!/bin/sh\nexec node scripts/release-notes.mjs pre-push\n'

function versionNumber(version) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
    throw Error('Version attendue au format majeur.mineur.correctif')
  }
  return version.split('.').map(Number)
}

function newer(a, b) {
  const left = versionNumber(a)
  const right = versionNumber(b)
  return (left[0] - right[0] || left[1] - right[1] || left[2] - right[2]) > 0
}

export function validate(version, notes, previousMain) {
  versionNumber(version)
  if (!Array.isArray(notes) || !notes.length || notes[0]?.version !== version) {
    throw Error(`Ajouter la fiche v${version} en tête de ${notesPath}`)
  }
  if (previousMain && !newer(version, previousMain)) {
    throw Error(`Incrémenter la version de production (main est en v${previousMain})`)
  }
  for (const [index, entry] of notes.entries()) {
    const ref = entry.version
    versionNumber(ref)
    if (index && !newer(notes[index - 1].version, ref)) {
      throw Error(`Version en double ou mal ordonnée : ${ref}`)
    }
    if (typeof entry.announce !== 'boolean') throw Error(`v${ref} : préciser announce (true/false)`)
    let count = 0
    for (const group of groups) {
      if (!Array.isArray(entry[group])) throw Error(`v${ref} : rubrique ${group} absente`)
      for (const item of entry[group]) {
        for (const lang of ['fr', 'en']) {
          if (typeof item?.[lang] !== 'string' || !item[lang].trim()) {
            throw Error(`v${ref} : texte ${lang} manquant dans ${group}`)
          }
        }
        count++
      }
    }
    if (!count) throw Error(`v${ref} : fiche vide`)
  }
}

function check(sha, previousMain) {
  const { version } = read('package.json', sha)
  const notes = read(notesPath, sha)
  validate(version, notes, previousMain)
  return notes[0]
}

function install() {
  const target = gitPath('hooks/pre-push')
  if (existsSync(target)) {
    if (readFileSync(target, 'utf8') !== hook) throw Error(`Hook existant conservé : ${target}`)
    return
  }
  writeFileSync(target, hook, { mode: 0o755, flag: 'wx' })
  console.log('Contrôle pre-push installé dans ce dépôt.')
}

function prePush() {
  for (const line of readFileSync(0, 'utf8').trim().split(/\r?\n/)) {
    const [, sha, ref, remote] = line.split(/\s+/)
    const branch = branches.find(b => ref === 'refs/heads/' + b)
    if (!branch || /^0+$/.test(sha)) continue
    const previous = branch === 'main' && !/^0+$/.test(remote)
      ? read('package.json', remote).version : undefined
    check(sha, previous)
    const file = approval(branch)
    if (!existsSync(file) || readFileSync(file, 'utf8').trim() !== sha) {
      throw Error(`Validation requise pour ${branch}. Relire avec npm run release:check -- ${sha}. Après accord explicite : npm run release:approve -- ${branch} ${sha}`)
    }
  }
}

function main([command, arg, commit]) {
  if (command === 'install') return install()
  if (command === 'pre-push') return prePush()
  if (command === 'approve') {
    if (!branches.includes(arg) || !/^[a-f0-9]{7,64}$/i.test(commit ?? '')) {
      throw Error('Usage : npm run release:approve -- develop|main <SHA validé>')
    }
    const sha = git('rev-parse', '--verify', commit + '^{commit}')
    check(sha)
    writeFileSync(approval(arg), sha + '\n')
    console.log(`Accord local enregistré pour ${arg} au commit ${sha}.`)
    return
  }
  const entry = check(arg)
  console.log(`Sphere v${entry.version} · ${entry.announce ? 'annonce' : 'historique uniquement'}`)
  if (command === 'check') {
    for (const group of groups) for (const item of entry[group]) {
      console.log(`[${group}] ${item.fr}\n           ${item.en}`)
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)) } catch (error) {
    console.error('Sphere — ' + error.message)
    process.exitCode = 1
  }
}
