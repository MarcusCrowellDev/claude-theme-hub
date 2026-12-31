// Tests for scripts/script-run.mjs: how a script ends. Each test of runMain writes a small
// script to a temp folder and starts it as a program, as no known input makes a real script
// crash in each of these ways. The last tests start the mod's own scripts.
// Run: node --test tests/script-run.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Refusal, UsageError, errorText, isRefusal } from '../scripts/script-run.mjs'
import { DENIED, NEEDS_DENY, withDenied } from './deny-kit.mjs'
import { bundled, files, fixtureFile, jsonFile, library, runScript, temp } from './script-kit.mjs'

const RUN_MODULE = new URL('../scripts/script-run.mjs', import.meta.url).href
const USAGE = 'usage: node small.mjs <word>'

const crashLine = script => `${script}: the script failed. This is a bug in theme-hub, not a fault in your theme or your command.`
const scriptPath = name => fileURLToPath(new URL(`../scripts/${name}.mjs`, import.meta.url))

/** Runs a small script named `small`, whose work is the function body `work`, and prints a last line after the run. */
function runWork(work) {
  const text = [
    "import { readdirSync } from 'node:fs'",
    `import * as run from ${JSON.stringify(RUN_MODULE)}`,
    `run.runMain('small', ${JSON.stringify(USAGE)}, () => {`,
    work,
    '})',
    "console.log('after the run')",
  ].join('\n')

  return runScript(jsonFile(text, 'small.mjs'), [])
}

/** The error `call` throws. */
function thrownBy(call) {
  try {
    call()
  } catch (error) {
    return error
  }
  assert.fail('the call did not throw')
}

// ---- runMain ----

// The last line shows that nothing stopped the process early, which can cut off printed lines.
test('work that finishes exits with the code it answers and adds nothing to stderr', () => {
  for (const [name, code] of [['EXIT_OK', 0], ['EXIT_REFUSED', 1], ['EXIT_WARNINGS', 2]]) {
    const { status, out, err } = runWork(`console.log('done'); return run.${name}`)

    assert.deepEqual({ status, out, err }, { status: code, out: 'done\nafter the run\n', err: '' }, name)
  }
})

test('a UsageError with a message prints the message, then the usage text, and exits 64', () => {
  const { status, out, err } = runWork("throw new run.UsageError('give one word')")

  assert.deepEqual({ status, out, err }, { status: 64, out: 'after the run\n', err: `give one word\n${USAGE}\n` })
})

test('a UsageError with no message prints only the usage text and exits 64', () => {
  const { status, out, err } = runWork('throw new run.UsageError()')

  assert.deepEqual({ status, out, err }, { status: 64, out: 'after the run\n', err: `${USAGE}\n` })
})

test('a Refusal prints the script and the message and exits 1', () => {
  const { status, out, err } = runWork("throw new run.Refusal('the word is taken')")

  assert.deepEqual({ status, out, err }, { status: 1, out: 'after the run\n', err: 'small: the word is taken\n' })
})

test("a system fault prints the script and the system's reason and exits 1", () => {
  const missing = join(temp(), 'not-there')
  const { status, out, err } = runWork(`readdirSync(${JSON.stringify(missing)})`)

  assert.deepEqual({ status, out, err }, { status: 1, out: 'after the run\n', err: `small: ${thrownBy(() => readdirSync(missing)).message}\n` })
})

test('any other error prints that the script failed, then its stack, keeps the lines printed before it and exits 70', () => {
  const { status, out, err } = runWork("console.log('wrote a file'); null.base")
  const [first, second, ...frames] = err.trimEnd().split('\n')

  assert.equal(status, 70)
  assert.equal(out, 'wrote a file\nafter the run\n')
  assert.equal(first, crashLine('small'))
  assert.equal(second, "TypeError: Cannot read properties of null (reading 'base')")
  assert.match(frames[0], /^ {4}at .*small\.mjs:\d+:\d+/)
})

test('a thrown value with no stack prints its text as the details and exits 70', () => {
  const thrown = [
    ["'just text'", 'just text'],
    ['null', 'null'],
    ['undefined', 'undefined'],
    ["Object.assign(new Error('no stack'), { stack: undefined })", 'no stack'],
  ]

  for (const [value, details] of thrown) {
    const { status, out, err } = runWork(`throw ${value}`)

    assert.deepEqual({ status, out, err }, { status: 70, out: 'after the run\n', err: `${crashLine('small')}\n${details}\n` }, value)
  }
})

// ---- isRefusal, errorText ----

test('isRefusal is true for a Refusal and for a system fault, and false for anything else', () => {
  assert.equal(isRefusal(new Refusal('no')), true)
  assert.equal(isRefusal(thrownBy(() => readdirSync(join(temp(), 'not-there')))), true)

  // Node refuses a path with a zero byte itself: that error has a code but names no system call.
  const refusedByNode = thrownBy(() => statSync('zero\0byte'))

  assert.equal(refusedByNode.code, 'ERR_INVALID_ARG_VALUE')
  for (const other of [refusedByNode, new Error('no'), new TypeError('no'), new UsageError('no'), 'no', null, undefined]) {
    assert.equal(isRefusal(other), false, String(other))
  }
})

test("errorText is an error's message, and any other value as text", () => {
  assert.equal(errorText(new Refusal('the reason')), 'the reason')
  assert.equal(errorText('text'), 'text')
  assert.equal(errorText(null), 'null')
})

// ---- the mod's scripts ----

/** Arguments that make each script print a report; the ones that write a theme write `x.json` to `out`. */
const reportArgs = out => ({
  'import-theme': ['import', 'catppuccin-latte', '--library', library, '--out', out, '--id', 'x'],
  'recolor-theme': [fixtureFile('ember-light.json'), '--set', 'accent=#4488ff', '--id', 'x', '--out', out],
  'inspect-theme': [fixtureFile('ember-light.json')],
  'color-map': ['find', 'links', '--theme', fixtureFile('ember-light.json')],
  'validate-theme': [fixtureFile('ember-light.json')],
  'validate-style': [fileURLToPath(new URL('./fixtures/styles/reading.json', import.meta.url))],
})

// No known input crashes a script, so this makes every console.log throw, then runs the script.
const CANNOT_PRINT = [
  "import { pathToFileURL } from 'node:url'",
  "console.log = () => { throw new TypeError('cannot print') }",
  'process.argv.splice(1, 1)',
  'await import(pathToFileURL(process.argv[1]).href)',
].join('\n')

test('each script that crashes names itself, prints the details and exits 70, after a write too', () => {
  const crasher = jsonFile(CANNOT_PRINT, 'crasher.mjs')

  for (const script of Object.keys(reportArgs(''))) {
    const out = temp()
    const { status, out: printed, err } = runScript(crasher, [scriptPath(script), ...reportArgs(out)[script]])

    assert.equal(status, 70, `${script}: ${err}`)
    assert.equal(printed, '', script)
    assert.ok(err.startsWith(`${crashLine(script)}\nTypeError: cannot print\n    at `), err)
    assert.deepEqual(files(out), ['import-theme', 'recolor-theme'].includes(script) ? ['x.json'] : [], script)
  }
})

test("a library folder that cannot be listed exits 1 with the system's reason, for list and for import", NEEDS_DENY, () => {
  const folder = temp()
  const themes = join(folder, 'themes')
  const out = temp()

  mkdirSync(themes)
  mkdirSync(join(folder, '.claude-plugin'))
  jsonFile({ metadata: { version: '1.0.0' } }, 'marketplace.json', join(folder, '.claude-plugin'))
  withDenied(themes, '(RD)', () => {
    const reason = thrownBy(() => readdirSync(themes)).message

    assert.match(reason, DENIED)
    for (const command of [['list'], ['import', 'catppuccin-latte']]) {
      const result = runScript(scriptPath('import-theme'), [...command, '--library', folder, '--out', out])

      assert.deepEqual({ status: result.status, out: result.out, err: result.err }, { status: 1, out: '', err: `import-theme: ${reason}\n` }, command[0])
    }
  })
  assert.deepEqual(files(out), [])
})
