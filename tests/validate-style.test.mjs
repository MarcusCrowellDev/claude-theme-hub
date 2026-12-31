// Tests for scripts/validate-style.mjs, run as programs against style files in a temp folder.
// Run: node --test tests/validate-style.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { styleVerdict } from '../hooks/style-verdict.js'
import { NEEDS_DENY, withDenied } from './deny-kit.mjs'
import { jsonFile, runScript, temp } from './script-kit.mjs'

const script = fileURLToPath(new URL('../scripts/validate-style.mjs', import.meta.url))

const style = (id, overrides = {}) => ({
  schema: 1,
  id,
  label: 'A style',
  description: 'A test style.',
  author: 'Tester',
  parts: { Text: { fontFamily: ['serif'], fontSize: 16, italic: true } },
  ...overrides,
})

/** Writes a style file named `name` in a new temp folder; answers the path. */
const save = (name, value) => jsonFile(value, name)

/** A run of the style Validator. */
const run = (...args) => runScript(script, args)

const errorLines = out => out.split('\n').filter(line => line.startsWith('  error: ')).map(line => line.slice('  error: '.length))

test('no path, two paths or an unknown option: usage on stderr, exit 64, no report', () => {
  const good = save('plain.json', style('plain'))

  for (const args of [[], [good, good], [good, '--fix']]) {
    const result = run(...args)

    assert.equal(result.status, 64)
    assert.match(result.err, /^usage: node validate-style\.mjs/)
    assert.equal(result.out, '')
  }
})

test('a path that does not exist gives no verdict: exit 1', () => {
  const result = run(join(temp(), 'no-such-file.json'))

  assert.equal(result.status, 1)
  assert.match(result.out, /no verdict, 1 error/)
  assert.match(result.out, /the path does not exist/)
})

test('a valid style file: exit 0, ok, nothing on stderr', () => {
  const result = run(save('plain.json', style('plain')))

  assert.equal(result.status, 0)
  assert.match(result.out, /plain\.json: ok, 0 errors/)
  assert.match(result.out, /Checked 1 file: 0 invalid, 1 ok\./)
  assert.doesNotMatch(result.out, /warning/)
  assert.equal(result.err, '')
})

test('an invalid file: exit 1, each error printed, the same lines the verdict gives', () => {
  const value = style('wrong', { mode: 'dark', parts: { Text: { fontSize: 99 }, ToolUse: { italic: true } } })
  const result = run(save('wrong.json', value))

  assert.equal(result.status, 1)
  assert.match(result.out, /wrong\.json: invalid, 3 errors/)
  assert.deepEqual(errorLines(result.out), styleVerdict(value).errors)
  assert.equal(errorLines(result.out).length, 3)
})

test('the id must match the file name in a folder, and for one file only with --check-name', () => {
  const path = save('named.json', style('other'))

  assert.equal(run(path).status, 0)
  assert.equal(run(path, '--check-name').status, 1)
  assert.match(errorLines(run(path, '--check-name').out).join('\n'), /id "other" must match the file name "named"/)
})

test('a folder: every .json file is checked, the report is sorted, one bad file makes exit 1', () => {
  const folder = temp()

  writeFileSync(join(folder, 'b-good.json'), JSON.stringify(style('b-good')))
  writeFileSync(join(folder, 'a-bad.json'), JSON.stringify(style('a-bad', { mode: 'light' })))
  writeFileSync(join(folder, 'notes.txt'), 'ignored')
  const result = run(folder)

  assert.equal(result.status, 1)
  assert.ok(result.out.indexOf('a-bad.json') < result.out.indexOf('b-good.json'))
  assert.match(result.out, /Checked 2 files: 1 invalid, 1 ok\./)
  assert.doesNotMatch(result.out, /notes\.txt/)
})

test('a folder: a blank line parts each block from the next and from the count line', () => {
  const folder = temp()

  writeFileSync(join(folder, 'a.json'), JSON.stringify(style('a')))
  writeFileSync(join(folder, 'b.json'), JSON.stringify(style('b')))

  assert.equal(run(folder).out.trimEnd(), 'a.json: ok, 0 errors\n\nb.json: ok, 0 errors\n\nChecked 2 files: 0 invalid, 2 ok.')
})

test('a file in a folder is checked against its own name', () => {
  const folder = temp()

  writeFileSync(join(folder, 'one.json'), JSON.stringify(style('two')))
  const result = run(folder)

  assert.equal(result.status, 1)
  assert.match(errorLines(result.out)[0], /id "two" must match the file name "one"/)
})

test('a folder with no .json files gives no verdict: exit 1', () => {
  const result = run(temp())

  assert.equal(result.status, 1)
  assert.match(result.out, /the folder holds no \.json files/)
})

test('a file or a folder that cannot be read is an error line, and the files beside it are still checked: exit 1', NEEDS_DENY, () => {
  const folder = temp()
  const locked = join(folder, 'locked.json')

  writeFileSync(locked, '{}')
  writeFileSync(join(folder, 'open.json'), JSON.stringify(style('open')))
  withDenied(locked, '(R)', () => {
    const result = run(folder)

    assert.equal(result.status, 1)
    assert.match(result.out, /^locked\.json: invalid, 1 error\n {2}error: cannot read the file: (EPERM|EACCES)/m)
    assert.match(result.out, /^open\.json: ok, 0 errors/m)
    assert.match(result.out, /Checked 2 files: 1 invalid, 1 ok\./)
  })
  withDenied(folder, '(RD)', () => {
    const result = run(folder)

    assert.equal(result.status, 1)
    assert.equal(errorLines(result.out).length, 1)
    assert.match(errorLines(result.out)[0], /^cannot read the file: (EPERM|EACCES)/)
    assert.ok(result.out.startsWith(`${folder}: invalid, 1 error\n`), result.out)
    assert.match(result.out, /Checked 1 file: 1 invalid, 0 ok\./)
    assert.equal(result.err, '')
  })
})

test('bad JSON and a byte order mark are one error each, exit 1', () => {
  const bad = run(save('broken.json', '{ nope'))
  const bom = run(save('bom.json', `﻿${JSON.stringify(style('bom'))}`))

  assert.equal(bad.status, 1)
  assert.match(errorLines(bad.out)[0], /^not valid JSON/)
  assert.equal(bom.status, 1)
  assert.match(errorLines(bom.out)[0], /byte order mark/)
})
