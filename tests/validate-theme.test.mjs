// Tests for scripts/validate-theme.mjs, run as programs against the fixture files.
// Run: node --test tests/validate-theme.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file, and
// Node's runner skips the .ts tests. Each test checks the report and the exit code.

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkThemeFile } from '../hooks/theme-schema.js'
import { NEEDS_DENY, withDenied } from './deny-kit.mjs'
import { bundled, fixtureFile, readJson, runScript, temp, validator } from './script-kit.mjs'

/** A run of the theme Validator. */
const run = (...args) => runScript(validator, args)

const errorLines = out => out.split('\n').filter(line => line.startsWith('  error: ')).map(line => line.slice('  error: '.length))
const warningLines = out => out.split('\n').filter(line => line.startsWith('  warning: '))

test('no path, two paths or an unknown option: usage on stderr, exit 64, no report', () => {
  const cases = [
    [],
    [fixtureFile('clean-dark.json'), fixtureFile('warns-only.json')],
    [fixtureFile('clean-dark.json'), '--fix'],
    ['--summary'],
    ['--summary', '--fix'],
    [fixtureFile('clean-dark.json'), fixtureFile('warns-only.json'), '--summary'],
    [fixtureFile('clean-dark.json'), '--summary', '--fix'],
  ]

  for (const args of cases) {
    const result = run(...args)

    assert.equal(result.status, 64)
    assert.match(result.err, /^usage: node validate-theme\.mjs/)
    assert.equal(result.out, '')
  }
})

test('a path that does not exist gives no verdict: exit 1', () => {
  const result = run(fixtureFile('no-such-file.json'))

  assert.equal(result.status, 1)
  assert.match(result.out, /no verdict, 1 error/)
  assert.match(result.out, /the path does not exist/)
})

test('a valid theme with no warnings: exit 0 and nothing on stderr', () => {
  const result = run(fixtureFile('clean-dark.json'))

  assert.equal(result.status, 0)
  assert.match(result.out, /clean-dark\.json: ok, 0 errors, 0 warnings/)
  assert.match(result.out, /Checked 1 file: 0 invalid, 0 with warnings only, 1 ok\./)
  assert.equal(result.err, '')
})

test('contrast warnings only, colors form: exit 2, each warning listed, no errors', () => {
  const result = run(fixtureFile('warns-only.json'))

  assert.equal(result.status, 2)
  assert.match(result.out, /warns-only\.json: ok with warnings, 0 errors, \d+ warnings/)
  assert.ok(warningLines(result.out).length > 0)
  assert.deepEqual(errorLines(result.out), [])
})

test('computed form passes through: warnings only, exit 2', () => {
  const result = run(fixtureFile('computed-ok.json'))

  assert.equal(result.status, 2)
  assert.match(result.out, /computed-ok\.json: ok with warnings, 0 errors, \d+ warnings/)
})

test('a non-hex value and a short hex are errors: exit 1', () => {
  const result = run(fixtureFile('bad-hex.json'))

  assert.equal(result.status, 1)
  assert.match(result.out, /bad-hex\.json: invalid, 2 errors/)
  assert.deepEqual(errorLines(result.out), ['colors.surface-1 must be six-digit hex such as #1a2b3c', 'colors.accent must be six-digit hex such as #1a2b3c'])
})

test('missing color roles are errors: exit 1', () => {
  const result = run(fixtureFile('missing-role.json'))

  assert.equal(result.status, 1)
  assert.deepEqual(errorLines(result.out), ['colors.accent is required', 'colors.pro is required'])
})

test('computed form: a missing slot, an unknown slot and a bad value are each an error', () => {
  const cases = [
    ['computed-missing-slot.json', /computed\.gray-100 is missing/],
    ['computed-unknown-slot.json', /computed\.surface-9 is not a host slot name/],
    ['computed-bad-value.json', /computed\.gray-100 must be six-digit hex/],
  ]

  for (const [name, expected] of cases) {
    const result = run(fixtureFile(name))

    assert.equal(result.status, 1, name)
    assert.match(result.out, /: invalid, 1 error/, name)
    assert.match(errorLines(result.out).join('\n'), expected, name)
  }
})

test('a host color problem is an error: text under 3:1 "Desktop won\'t paint"', () => {
  const result = run(fixtureFile('wont-paint.json'))

  assert.equal(result.status, 1)
  assert.match(result.out, /wont-paint\.json: invalid, [1-9]\d* errors?, 0 warnings/)
  assert.ok(errorLines(result.out).every(line => line.startsWith("Desktop won't paint")))
})

// The table in theme-verdict.test.mjs covers the byte order mark, bad JSON, the
// makeColors throw and every bubble pair; this test shows a bubble warning reaches the report.
test('a bubble warning reaches the report: exit 2, the line listed as a warning', () => {
  const result = run(fixtureFile('bubbles-low.json'))

  assert.equal(result.status, 2)
  assert.deepEqual(errorLines(result.out), [])
  assert.equal(warningLines(result.out).length, 1)
  assert.match(warningLines(result.out)[0], /text-user-message #383838 on bg-user-message #303030 is 1\.13:1, under 3:1/)
})

test('a byte order mark is one error: exit 1', () => {
  const file = join(temp(), 'clean-dark.json')

  writeFileSync(file, `\uFEFF${readFileSync(fixtureFile('clean-dark.json'), 'utf8')}`)
  const result = run(file)

  assert.equal(result.status, 1)
  assert.deepEqual(errorLines(result.out), ['not valid JSON: the file starts with a byte order mark; save it as UTF-8 without BOM'])
})

test('a file or a folder that cannot be read is an error line, and the files beside it are still checked: exit 1', NEEDS_DENY, () => {
  const dir = temp()
  const locked = join(dir, 'locked.json')

  writeFileSync(locked, '{}')
  writeFileSync(join(dir, 'clean-dark.json'), readFileSync(fixtureFile('clean-dark.json'), 'utf8'))
  withDenied(locked, '(R)', () => {
    const result = run(dir)

    assert.equal(result.status, 1)
    assert.match(result.out, /^clean-dark\.json: ok, 0 errors/m)
    assert.match(result.out, /^locked\.json: invalid, 1 error, 0 warnings\n {2}error: cannot read the file: (EPERM|EACCES)/m)
    assert.match(result.out, /Checked 2 files: 1 invalid, 0 with warnings only, 1 ok\./)
  })
  withDenied(dir, '(RD)', () => {
    const result = run(dir)

    assert.equal(result.status, 1)
    assert.equal(errorLines(result.out).length, 1)
    assert.match(errorLines(result.out)[0], /^cannot read the file: (EPERM|EACCES)/)
    assert.ok(result.out.startsWith(`${dir}: invalid, 1 error, 0 warnings\n`), result.out)
    assert.match(result.out, /Checked 1 file: 1 invalid, 0 with warnings only, 0 ok\./)
    assert.equal(result.err, '')
  })
})

test('one file: the id is checked against the file name only with --check-name', () => {
  const plain = run(fixtureFile('name-mismatch.json'))
  const named = run(fixtureFile('name-mismatch.json'), '--check-name')

  assert.equal(plain.status, 0)
  assert.equal(named.status, 1)
  assert.deepEqual(errorLines(named.out), ['id "another-name" must match the file name "name-mismatch"'])
})

test('--summary on one file: the head line stays and the warning lines go', () => {
  const full = run(fixtureFile('warns-only.json'))
  const summary = run(fixtureFile('warns-only.json'), '--summary')
  const head = full.out.split('\n')[0]

  assert.match(head, /warns-only\.json: ok with warnings, 0 errors, [1-9]\d* warnings$/)
  assert.ok(warningLines(full.out).length > 0)
  assert.equal(summary.out.split('\n')[0], head)
  assert.deepEqual(warningLines(summary.out), [])
  assert.deepEqual(errorLines(summary.out), [])
  assert.equal(summary.err, '')
})

test('--summary on an invalid file: the head line and every error line', () => {
  const full = run(fixtureFile('bad-hex.json'))
  const summary = run(fixtureFile('bad-hex.json'), '--summary')

  assert.match(summary.out, /bad-hex\.json: invalid, 2 errors, 0 warnings$/m)
  assert.deepEqual(errorLines(summary.out), errorLines(full.out))
  assert.deepEqual(errorLines(summary.out), ['colors.surface-1 must be six-digit hex such as #1a2b3c', 'colors.accent must be six-digit hex such as #1a2b3c'])
})

test('--summary on a folder: head lines and error lines per file, warnings dropped, the Checked line kept', () => {
  const full = run(fixtureFile('folder-mixed'))
  const summary = run(fixtureFile('folder-mixed'), '--summary')
  const heads = out => out.split('\n').filter(line => /^[\w.-]+\.json: /.test(line))

  assert.deepEqual(heads(summary.out), heads(full.out))
  assert.equal(heads(summary.out).length, 4)
  assert.deepEqual(errorLines(summary.out), errorLines(full.out))
  assert.ok(errorLines(summary.out).length > 0)
  assert.ok(warningLines(full.out).length > 0)
  assert.deepEqual(warningLines(summary.out), [])
  assert.match(summary.out, /Checked 4 files: 2 invalid, 1 with warnings only, 1 ok\./)
})

test('--summary leaves the exit codes alone', () => {
  const cases = [
    [[fixtureFile('clean-dark.json')], 0],
    [[fixtureFile('warns-only.json')], 2],
    [[fixtureFile('bad-hex.json')], 1],
    [[fixtureFile('folder-ok')], 0],
    [[fixtureFile('folder-warn')], 2],
    [[fixtureFile('folder-mixed')], 1],
    [[fixtureFile('no-such-file.json')], 1],
    [[fixtureFile('bad-json.json')], 1],
    [[temp()], 1],
  ]

  for (const [args, status] of cases) {
    assert.equal(run(...args).status, status, args[0])
    assert.equal(run(...args, '--summary').status, status, args[0])
  }
})

test('--summary combines with --check-name; --summary alone does not check the id', () => {
  const alone = run(fixtureFile('name-mismatch.json'), '--summary')
  const both = run(fixtureFile('name-mismatch.json'), '--summary', '--check-name')
  const reversed = run(fixtureFile('name-mismatch.json'), '--check-name', '--summary')

  assert.equal(alone.status, 0)
  assert.deepEqual(errorLines(alone.out), [])
  for (const result of [both, reversed]) {
    assert.equal(result.status, 1)
    assert.deepEqual(errorLines(result.out), ['id "another-name" must match the file name "name-mismatch"'])
  }
})

test('a folder: every .json file is checked, ids against names, other files skipped', () => {
  const result = run(fixtureFile('folder-mixed'))

  assert.equal(result.status, 1)
  for (const name of ['bad-hex', 'clean-dark', 'name-mismatch', 'warns-only']) {
    assert.match(result.out, new RegExp(`^${name}\\.json: `, 'm'))
  }
  assert.doesNotMatch(result.out, /notes\.txt/)
  assert.match(result.out, /^clean-dark\.json: ok, 0 errors, 0 warnings/m)
  assert.match(result.out, /^name-mismatch\.json: invalid, 1 error/m)
  assert.match(result.out, /id "another-name" must match the file name "name-mismatch"/)
  assert.match(result.out, /Checked 4 files: 2 invalid, 1 with warnings only, 1 ok\./)
})

test('a folder: exit 0 when every file is clean, 2 when only warnings, 1 when any error', () => {
  assert.equal(run(fixtureFile('folder-ok')).status, 0)
  assert.equal(run(fixtureFile('folder-warn')).status, 2)
  assert.equal(run(fixtureFile('folder-mixed')).status, 1)
})

test('a folder: a blank line parts each block from the next and from the count line', () => {
  const blocks = run(fixtureFile('folder-mixed')).out.trimEnd().split('\n\n')

  assert.deepEqual(
    blocks.map(block => block.split(':')[0]),
    ['bad-hex.json', 'clean-dark.json', 'name-mismatch.json', 'warns-only.json', 'Checked 4 files'],
  )
})

test('an empty folder, and a folder with no .json file, give no verdict: exit 1', () => {
  const dir = temp()

  for (const label of ['empty', 'text-only']) {
    const folder = join(dir, label)

    mkdirSync(folder)
    if (label === 'text-only') {
      writeFileSync(join(folder, 'notes.txt'), 'x')
    }
    const result = run(folder)

    assert.equal(result.status, 1, label)
    assert.match(result.out, /the folder holds no \.json files/, label)
  }
})

test('a theme file with a style key: exit 1 with the refusal text as an error', () => {
  const file = join(temp(), 'clean-dark.json')

  writeFileSync(file, JSON.stringify({ ...readJson(fixtureFile('clean-dark.json')), style: { Text: { fontSize: 18 } } }))
  const result = run(file)

  assert.equal(result.status, 1)
  assert.ok(errorLines(result.out).includes('style moved out of themes: put it in a style file'))
})

test('every bundled theme passes with no errors, as a folder and as one file, from any working folder', () => {
  for (const args of [[bundled('.')], [bundled('catppuccin-mocha.json'), '--check-name']]) {
    const result = run(...args)

    assert.ok([0, 2].includes(result.status), `${args}: exit ${result.status}`)
    assert.deepEqual(errorLines(result.out), [], args[0])
    assert.equal(result.err, '', args[0])
  }
})

test('schema errors are the shared schema module\'s lines, word for word', () => {
  for (const name of readdirSync(fixtureFile('.')).filter(file => file.startsWith('computed-') || ['bad-hex.json', 'missing-role.json'].includes(file))) {
    const problems = checkThemeFile(readJson(fixtureFile(name)), name.replace(/\.json$/, ''))
    const result = run(fixtureFile(name), '--check-name')

    if (problems.length > 0) {
      assert.deepEqual(errorLines(result.out), problems, name)
    }
  }
})

test('the script imports the mod\'s own modules by relative path, with no install path in it', () => {
  const source = readFileSync(validator, 'utf8')

  assert.match(source, /from '\.\.\/hooks\/theme-verdict\.js'/)
  assert.doesNotMatch(source, /[A-Za-z]:[\\/]/)
})

test('the bubble defaults in the verdict module match the vendored make-colors.js slot table', () => {
  const colors = readFileSync(fileURLToPath(new URL('../hooks/make-colors.js', import.meta.url)), 'utf8')
  const source = readFileSync(fileURLToPath(new URL('../hooks/theme-verdict.js', import.meta.url)), 'utf8')
  const pair = slot => {
    const found = colors.match(new RegExp(`^  "${slot}": \\["([^"]+)", "([^"]+)"\\]`, 'm'))

    assert.ok(found, `${slot} is a light and dark pair in make-colors.js`)

    return { light: found[1], dark: found[2] }
  }
  const defaults = mode => {
    const found = source.match(new RegExp(`${mode}: \\{ text: '([^']+)', planes: \\[([^\\]]+)\\], ink: '([^']+)' \\}`))

    assert.ok(found, `DEFAULTS.${mode} is in the verdict module`)

    return { text: found[1], planes: found[2].split(',').map(plane => plane.trim().slice(1, -1)), ink: found[3] }
  }
  const planes = [0, 1, 2, 3].map(at => pair(`surface-${at}`))
  const ink = pair('neutral-900')
  const text = pair('text-primary')

  assert.deepEqual(defaults('light'), { text: ink.light, planes: planes.map(plane => plane.light), ink: ink.light })
  assert.deepEqual(defaults('dark'), { text: text.dark, planes: planes.map(plane => plane.dark), ink: ink.dark })
  assert.equal(text.light, 'neutral-900')
  assert.match(colors, /^ {2}"alpha-1": "@neutral-900\/5",$/m)
  assert.match(source, /^const ALPHA_1 = 0\.05$/m)
})
