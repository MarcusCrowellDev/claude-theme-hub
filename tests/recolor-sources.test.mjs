// Tests for Recolor's edit sources and its base by id: --set, --set with an edit file, the
// overlap refusals, the usage errors, and a base named by id.
// Run: node --test tests/recolor-sources.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.
//
// The tests call recolorTheme (the kit's recolorWith and refusal) in this process. Six start
// the script, through run or recolor, because they check its own work: --edits and --set
// reaching the new theme in one run, the usage errors, which of two faults it names, a run
// with --set alone, and the two lookups by id. The project path has a space, so every argument
// of a program run goes in an array.

import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { deepFreeze, recolorWith, refusal, run } from './recolor-kit.mjs'
import { bundled, bundledDir, files, fixtureFile, jsonFile, newDataFolder, readJson, temp } from './script-kit.mjs'

/** A run of the script with an edit file: the base, the edit object, an id and any extra arguments, in a fresh out folder. */
function recolor(base, edits, id, extra = []) {
  const dir = temp()
  const editsPath = jsonFile(edits, 'edits.json')
  const result = run([base, '--edits', editsPath, '--id', id, '--out', dir, ...extra])

  return { ...result, path: join(dir, `${id}.json`) }
}

const OK = fixtureFile('computed-ok.json')
const EMBER = fixtureFile('night-coder-ember.json')
const EMBER_THEME = deepFreeze(readJson(EMBER))

// Six edits in one object, and the same six split between an edit file and --set texts.
const ALL = { 'text-muted': '#7a7d85', accent: '#3b82f6', 'git.added': '#112233', 'git.removed': '#aa2233', 'gray-500': '#606366', 'gray-820': '#0d1522' }
const FILE_PART = { 'git.added': '#112233', 'gray-500': '#606366' }
const SET_PART = ['git.removed=#aa2233', 'gray-820=#0d1522', 'text-muted=#7a7d85', 'accent=#3b82f6']

test('--set with an anchor, a seed, git.added and gray-200 each gives the same answer as an edit file holding that key', () => {
  const cases = [
    ['surface-0', '#01040c'],
    ['text-muted', '#7a7d85'],
    ['accent', '#3b82f6'],
    ['git.added', '#112233'],
    ['gray-200', EMBER_THEME.computed['gray-250']],
  ]

  for (const [key, value] of cases) {
    const byFile = recolorWith(EMBER_THEME, { [key]: value })
    const bySet = recolorWith(EMBER_THEME, undefined, { set: [`${key}=${value}`] })

    // The whole answer: the new theme, the changes, the warning diff and the notes.
    assert.equal(JSON.stringify(bySet), JSON.stringify(byFile), key)
  }
})

test('one run with --edits and several --set arguments writes the theme that one edit file holding every key gives', () => {
  const result = recolor(EMBER, FILE_PART, 'combined', SET_PART.flatMap(set => ['--set', set]))

  assert.equal(result.status, 0, result.err)
  assert.equal(JSON.stringify(readJson(result.path)), JSON.stringify(recolorWith(EMBER_THEME, ALL, { id: 'combined' }).theme))
})

test('several --set texts combine with each other and with an edit file', () => {
  const byFile = JSON.stringify(recolorWith(EMBER_THEME, ALL).theme)
  const setsOnly = recolorWith(EMBER_THEME, undefined, { set: ['text-muted=#7a7d85', 'accent=#3b82f6', 'git.added=#112233', 'git.removed=#aa2233', 'gray-500=#606366', 'gray-820=#0d1522'] })
  const mixed = recolorWith(EMBER_THEME, FILE_PART, { set: SET_PART })

  assert.equal(JSON.stringify(setsOnly.theme), byFile)
  assert.equal(JSON.stringify(mixed.theme), byFile)
})

test('the same key in --set and the edit file, or twice in --set, refuses, naming the key and both places that give it', () => {
  const cases = [
    [{ 'text-muted': '#7a7d85' }, 'text-muted=#7a7d86', 'text-muted'],
    [{ accent: '#3b82f6' }, 'accent=#3b82f7', 'accent'],
    [{ 'git.added': '#112233' }, 'git.added=#112234', 'git.added'],
    [{ 'gray-200': '#a0a0a0' }, 'gray-200=#a0a0a1', 'gray-200'],
  ]

  for (const [edits, set, key] of cases) {
    const message = refusal(EMBER_THEME, edits, { set: [set], editPath: 'my-edits.json' })

    assert.equal(message, `${key} is given twice, by the edit file my-edits.json and by --set ${set}. Give each key once.`)
  }
  for (const set of [['text-muted=#7a7d85', 'text-muted=#7a7d86'], ['git.added=#112233', 'git.added=#112233'], ['gray-200=#a0a0a0', 'gray-200=#a0a0a1']]) {
    const key = set[0].split('=')[0]

    assert.equal(refusal(EMBER_THEME, undefined, { set }), `${key} is given twice, by --set ${set[0]} and by --set ${set[1]}. Give each key once.`)
  }
})

test('two git colors and two gray slots, one of each from --edits and --set, do not overlap: they combine', () => {
  const slots = recolorWith(EMBER_THEME, FILE_PART, { set: ['git.removed=#aa2233', 'gray-820=#0d1522'] }).theme.computed

  assert.equal(slots['text-git-added'], '#112233')
  assert.equal(slots['text-git-removed'], '#aa2233')
  assert.equal(slots['gray-500'], '#606366')
  assert.equal(slots['gray-820'], '#0d1522')
})

/** Asserts that `--set <key>=<value>` gets the refusal the edit file value `edits` gets, but for the name of its source; answers its message. */
function sameRefusal(key, value, edits) {
  const set = `--set ${key}=${value}`
  const byFile = refusal(EMBER_THEME, edits)
  const bySet = refusal(EMBER_THEME, undefined, { set: [`${key}=${value}`] })

  assert.ok(bySet.startsWith(set), bySet)
  assert.equal(bySet.replace(set, '<source>'), byFile.replace('the edit file edits.json', '<source>'), key)

  return bySet
}

test('a bad hex or an unknown key in --set gets the edit file refusal, with --set <key>=<value> as its source', () => {
  const badHexes = [['surface-0', '#12345'], ['text-muted', 'blue'], ['accent', '#12345g'], ['git.added', '#123'], ['git.added', '112233'], ['gray-860', '#11223']]
  const unknownKeys = ['fill', 'git', 'git.glow', 'git.added.x', 'gray', 'gray-905', 'gray.stops.200', 'accent.seed', 'role-accent-500']

  for (const [key, value] of badHexes) {
    assert.match(sameRefusal(key, value, { [key]: value }), /it has to be six-digit hex/, key)
  }
  for (const key of unknownKeys) {
    assert.match(sameRefusal(key, '#112233', { [key]: '#112233' }), /which is not something it can set\. It takes: surface-0, .*, or a slot by its name, such as gray-200\.$/, key)
  }
})

test('__proto__, constructor or prototype as a key refuses, from --set and from an edit file', () => {
  for (const key of ['__proto__', 'constructor', 'prototype', 'git.__proto__', '__proto__.x']) {
    // Parsed from JSON text, as the script parses an edit file: an object literal would drop a `__proto__` key.
    assert.match(sameRefusal(key, '#112233', JSON.parse(`{${JSON.stringify(key)}:"#112233"}`)), /which is not something it can set/, key)
  }
})

test('no --edits and no --set, or a --set with no =, or with no value: usage on stderr, exit 64, nothing written', () => {
  const out = temp()
  const cases = [
    [OK, '--id', 'x'],
    [OK, '--set', 'text-muted', '--id', 'x'],
    [OK, '--set', 'text-muted=#7a7d85', '--set', 'git.added', '--id', 'x'],
    [OK, '--id', 'x', '--set'],
    [OK, '--set', '--id', 'x'],
  ]

  for (const args of cases) {
    const result = run([...args, '--out', out])

    assert.equal(result.status, 64, JSON.stringify(args))
    assert.match(result.err, /usage:\n {2}node recolor-theme\.mjs <base> \[--edits <edit file>\] \[--set <key>=<value>\]\.\.\. .*--id <new-id>/, JSON.stringify(args))
    assert.equal(result.out, '')
  }
  assert.match(run([OK, '--id', 'x', '--out', out]).err, /--edits.*--set/)
  assert.match(run([OK, '--set', 'text-muted', '--id', 'x', '--out', out]).err, /--set text-muted has no =/)
  assert.deepEqual(files(out), [])
})

test('a command line with two faults names the first from the left', () => {
  const out = temp()
  const cases = [
    [['--set', 'text-muted', '--nope'], '--set text-muted has no =; give --set <key>=<value>'],
    [['--nope', '--set', 'text-muted'], 'unknown option "--nope"'],
  ]

  for (const [args, message] of cases) {
    const result = run([OK, ...args, '--id', 'x', '--out', out])

    assert.equal(result.status, 64, JSON.stringify(args))
    assert.equal(result.err.split('\n')[0], message, JSON.stringify(args))
  }
  assert.deepEqual(files(out), [])
})

test('a --set run needs no --edits', () => {
  const dir = temp()
  const result = run([OK, '--set', 'git.added=#112233', '--id', 'set-only', '--out', dir])

  assert.equal(result.status, 0, result.err)
  assert.equal(readJson(join(dir, 'set-only.json')).computed['text-git-added'], '#112233')
})

test('a --set value takes everything after the first =', () => {
  assert.match(refusal(EMBER_THEME, undefined, { set: ['git.added=#112233=x'] }), /git\.added is "#112233=x"; it has to be six-digit hex/)
})

test('a base named by id is found in the user themes folder before the bundled themes', () => {
  const data = newDataFolder()
  const userThemes = join(data, 'themes')
  const bundledMocha = bundled('catppuccin-mocha.json')
  const userMocha = readJson(bundledMocha)

  userMocha.label = 'User Mocha'
  userMocha.computed['text-git-removed'] = '#cc3344'
  mkdirSync(userThemes, { recursive: true })
  writeFileSync(join(userThemes, 'catppuccin-mocha.json'), JSON.stringify(userMocha, null, 2))
  const out = temp()
  const fromUser = run(['catppuccin-mocha', '--set', 'git.added=#112233', '--id', 'from-user', '--out', out, '--data', data])

  assert.equal(fromUser.status, 0, fromUser.err)
  const written = readJson(join(out, 'from-user.json'))

  assert.equal(written.label, 'User Mocha')
  assert.equal(written.computed['text-git-removed'], '#cc3344')
  assert.equal(written.computed['text-git-added'], '#112233')
  // A data folder with no user copy: the same id finds the bundled theme.
  const fromBundled = run(['catppuccin-mocha', '--set', 'git.added=#112233', '--id', 'from-bundled', '--out', out, '--data', newDataFolder()])
  const byPath = recolor(bundledMocha, { 'git.added': '#112233' }, 'from-bundled')

  assert.equal(fromBundled.status, 0, fromBundled.err)
  assert.equal(byPath.status, 0, byPath.err)
  assert.equal(readFileSync(join(out, 'from-bundled.json'), 'utf8'), readFileSync(byPath.path, 'utf8'))
})

test('an unknown base id exits 1 naming both folders, and the lookup never reads --out', () => {
  const data = newDataFolder()
  const out = temp()

  copyFileSync(OK, join(out, 'only-in-out.json'))
  const before = files(out)

  for (const id of ['no-such-theme', 'only-in-out']) {
    const result = run([id, '--set', 'git.added=#112233', '--id', 'unknown-base', '--out', out, '--data', data])

    assert.equal(result.status, 1, id)
    assert.ok(result.err.includes(join(data, 'themes')), result.err)
    assert.ok(result.err.includes(bundledDir.replace(/[\\/]$/, '')), result.err)
    assert.match(result.err, new RegExp(`${id}\\.json`), result.err)
    assert.deepEqual(files(out), before, id)
  }
})
