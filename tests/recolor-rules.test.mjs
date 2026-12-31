// Tests for the split between scripts/recolor-rules.mjs and scripts/recolor-theme.mjs. Two run
// the script as a program: how it prints a refusal from the module, and that a file fault
// prints before a rule fault. Two call recolorTheme: it leaves its inputs unchanged, and an
// edit file that holds null is still an edit file.
// Run: node --test tests/recolor-rules.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { Refusal } from '../scripts/script-run.mjs'
import { donorOf, recolorWith, run } from './recolor-kit.mjs'
import { bundled, files, fixtureFile, jsonFile, readJson, temp } from './script-kit.mjs'

const EMBER = fixtureFile('night-coder-ember.json')

test('a refusal from the module prints on stderr as `recolor-theme: <message>`, with nothing on stdout, exit 1 and nothing written, on a real run and a dry run', () => {
  for (const extra of [[], ['--dry-run']]) {
    const out = join(temp(), 'themes')
    const result = run([EMBER, '--set', 'text-muted=red', '--id', 'refused', '--out', out, ...extra])

    assert.equal(result.err, 'recolor-theme: --set text-muted=red: text-muted is "red"; it has to be six-digit hex such as #1a2b3c.\n')
    assert.equal(result.out, '')
    assert.equal(result.status, 1)
    assert.equal(existsSync(out), false)
  }
})

test('a base theme that breaks the schema, with an output file that already exists: the "already exists" refusal, and the file is left alone', () => {
  const theme = readJson(EMBER)

  delete theme.computed['gray-50']
  const base = jsonFile(theme, 'broken.json')
  const out = temp()
  const path = join(out, 'taken.json')
  const args = [base, '--set', 'text-muted=#808080', '--out', out]

  writeFileSync(path, 'keep me')
  const result = run([...args, '--id', 'taken'])

  assert.equal(result.err, `recolor-theme: ${path} already exists; pass --force to replace it\n`)
  assert.equal(result.out, '')
  assert.equal(result.status, 1)
  assert.equal(readFileSync(path, 'utf8'), 'keep me')
  // With a free id the same base gets the schema refusal, so the run above had both faults.
  const free = run([...args, '--id', 'free'])

  assert.match(free.err, /broken\.json is not a valid theme file:\n.*gray-50/)
  assert.deepEqual(files(out), ['taken.json'])
})

test('recolorTheme leaves the base theme, the edits and the donor theme unchanged, in both forms', () => {
  const cases = [
    {
      form: 'computed',
      theme: readJson(EMBER),
      edits: {
        'surface-0': '#050505',
        'text-primary': '#fefefe',
        'git.added': '#22cc55',
        'gray-500': '#777777',
        accent: '#3b82f6',
        'role-accent-700': '#224488',
        danger: '#ee3355',
      },
      set: ['git.removed=#cc2244', 'gray-550=#666666'],
      donor: donorOf(fixtureFile('catppuccin-mocha.json')),
    },
    {
      form: 'colors',
      theme: readJson(fixtureFile('colors-kept-keys.json')),
      edits: { 'surface-0': '#050505', 'git.added': '#22cc55', accent: '#3b82f6' },
      set: ['git.removed=#cc2244'],
      donor: donorOf(fixtureFile('catppuccin-mocha.json')),
    },
  ]

  for (const { form, theme, edits, set, donor } of cases) {
    const before = structuredClone({ theme, edits, set, donor })
    const answer = recolorWith(theme, edits, { set, donor, label: 'New Label' })

    assert.ok(answer.theme[form] !== undefined && answer.changes.length > 0, form)
    assert.equal(answer.theme.label, 'New Label', form)
    assert.deepEqual({ theme, edits, set, donor }, before, form)
  }
})

test('an edit file that holds null refuses as "must be a JSON object", in both forms', () => {
  for (const theme of [readJson(EMBER), readJson(fixtureFile('colors-kept-keys.json'))]) {
    // The --set would make a good run if the null were taken for no edit file.
    assert.throws(
      () => recolorWith(theme, null, { set: ['text-muted=#808080'] }),
      error => error instanceof Refusal && error.message.startsWith('the edit file edits.json must be a JSON object with at least one key. It takes: '),
      theme.id,
    )
  }
})
