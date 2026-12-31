// The verdict table: tests for hooks/theme-verdict.js, driven with plain values.
// Run: node --test tests/theme-verdict.test.mjs
// The module reads no file; this table reads the fixtures and passes their text in.
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkColors } from '../hooks/make-colors.js'
import { buildColors } from '../hooks/theme-build.js'
import { faultReason, parseThemeText, textVerdict, themeVerdict, themeVerdictReport } from '../hooks/theme-verdict.js'

const fixtureText = name => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8')
const fixtureValue = name => JSON.parse(fixtureText(name))

const BOM_LINE = 'not valid JSON: the file starts with a byte order mark; save it as UTF-8 without BOM'
const WONT_PAINT = "Desktop won't paint"

test('a theme with a style key gets the same error from themeVerdict and textVerdict', () => {
  const refusal = 'style moved out of themes: put it in a style file'
  const styled = { ...fixtureValue('clean-dark.json'), style: { Text: { fontSize: 18 } } }

  assert.ok(themeVerdict(styled).errors.includes(refusal))
  assert.deepEqual(textVerdict(JSON.stringify(styled)).errors, themeVerdict(styled).errors)
})

test('parse step: valid text gives the value, with no schema check', () => {
  assert.deepEqual(parseThemeText('{"id":1}'), { value: { id: 1 } })
  assert.deepEqual(parseThemeText('null'), { value: null })
})

test('a byte order mark on text that does not parse: the fix line, in the parse step and both verdicts', () => {
  const text = `\uFEFF${fixtureText('clean-dark.json')}`

  assert.deepEqual(parseThemeText(text), { error: BOM_LINE })
  assert.deepEqual(textVerdict(text), { errors: [BOM_LINE], warnings: [] })
  assert.equal('colors' in textVerdict(text), false)
})

test('bad JSON: one "not valid JSON" line on one line, no warnings, no colors', () => {
  const verdict = textVerdict(fixtureText('bad-json.json'))

  assert.equal(verdict.errors.length, 1)
  assert.match(verdict.errors[0], /^not valid JSON: [^\n]+$/)
  assert.doesNotMatch(verdict.errors[0], /byte order mark/)
  assert.deepEqual(verdict.warnings, [])
  assert.equal('colors' in verdict, false)
})

test('faultReason: a text that starts with a byte order mark gives the advice, with or without a parse error', () => {
  const advice = 'the file starts with a byte order mark; save it as UTF-8 without BOM'

  assert.equal(faultReason('\uFEFF{}'), advice)
  assert.equal(faultReason('\uFEFF{}', new Error('Unexpected token')), advice)
  assert.equal(faultReason('\uFEFF'), advice)
})

test('faultReason: a parse error gives its message on one line, and one over 160 characters is cut to 157 and "..."', () => {
  assert.equal(faultReason('{ no', new Error('Unexpected\n  token\tn')), 'Unexpected token n')
  assert.equal(faultReason('{ no', new Error('x'.repeat(160))), 'x'.repeat(160))
  assert.equal(faultReason('{ no', new Error('x'.repeat(161))), `${'x'.repeat(157)}...`)
})

test('faultReason: a text with no mark and no parse error has no fault, a mark further in included', () => {
  assert.equal(faultReason('{}'), undefined)
  assert.equal(faultReason(''), undefined)
  assert.equal(faultReason('{}\uFEFF'), undefined)
})

test('a schema error: the schema lines word for word, no makeColors line, no warnings, no colors', () => {
  const verdict = textVerdict(fixtureText('missing-role.json'))

  assert.deepEqual(verdict.errors, ['colors.accent is required', 'colors.pro is required'])
  assert.deepEqual(verdict.warnings, [])
  assert.equal('colors' in verdict, false)
})

test('an id that does not match the given file name is an error; with no file name it passes', () => {
  const text = fixtureText('name-mismatch.json')

  assert.deepEqual(textVerdict(text, 'name-mismatch').errors, ['id "another-name" must match the file name "name-mismatch"'])
  assert.deepEqual(textVerdict(text).errors, [])
  assert.deepEqual(textVerdict(text, 'another-name').errors, [])
})

test('a makeColors refusal: its one line, no warnings, no colors', () => {
  const verdict = textVerdict(fixtureText('make-colors-throws.json'))

  assert.equal(verdict.errors.length, 1)
  assert.match(verdict.errors[0], /^makeColors refused the colors: .*surface-2 and surface-3/)
  assert.deepEqual(verdict.warnings, [])
  assert.equal('colors' in verdict, false)
})

test('two or more won\'t-paint lines: all errors, in the color check\'s order (wont-paint.json gives 25)', () => {
  const verdict = textVerdict(fixtureText('wont-paint.json'))

  const lines = checkColors(buildColors(fixtureValue('wont-paint.json')))
  const expected = lines.filter(line => line.startsWith(WONT_PAINT))

  assert.equal(verdict.errors.length, 25)
  assert.ok(verdict.errors.every(line => line.startsWith(WONT_PAINT)))
  assert.deepEqual(verdict.errors, expected)
  assert.deepEqual(verdict.warnings, [])
  assert.ok(verdict.colors)
})

test('contrast warnings only: no errors, warnings and colors present', () => {
  const verdict = textVerdict(fixtureText('warns-only.json'))

  assert.deepEqual(verdict.errors, [])
  assert.ok(verdict.warnings.length > 0)
  assert.ok(verdict.colors)
})

test('errors and warnings together at the color check: both present, colors present', () => {
  const verdict = textVerdict(fixtureText('computed-wont-paint.json'))

  assert.equal(verdict.errors.length, 31)
  assert.equal(verdict.warnings.length, 51)
  assert.ok(verdict.errors.every(line => line.startsWith(WONT_PAINT)))
  assert.ok(verdict.warnings.every(line => !line.startsWith(WONT_PAINT)))
  assert.ok(verdict.colors)
})

test('a theme with no problem: no errors, no warnings, colors present', () => {
  const verdict = textVerdict(fixtureText('clean-dark.json'))

  assert.deepEqual({ errors: verdict.errors, warnings: verdict.warnings }, { errors: [], warnings: [] })
  assert.ok(verdict.colors)
})

test('bubble pairs: a good pair gives no line', () => {
  assert.deepEqual(textVerdict(fixtureText('bubbles-ok.json')).warnings, [])
})

test('bubble pairs: a low pair gives one bubble warning', () => {
  const verdict = textVerdict(fixtureText('bubbles-low.json'))

  assert.deepEqual(verdict.errors, [])
  assert.equal(verdict.warnings.length, 1)
  assert.match(verdict.warnings[0], /^bubbles: text-user-message #383838 on bg-user-message #303030 is 1\.13:1, under 3:1, so the app draws that message in its own colors$/)
})

test('bubble pairs: one bubble color against the app default', () => {
  const background = textVerdict(fixtureText('bubbles-default-bg.json'))
  const text = textVerdict(fixtureText('bubbles-default-text.json'))

  assert.match(background.warnings.join('\n'), /text-assistant-message #141414 on bg-assistant-message \(default #0d0d0d\) is 1\.05:1, under 3:1/)
  assert.match(text.warnings.join('\n'), /text-user-message \(default #ffffff\) on bg-user-message #e8e8e8 is 1\.23:1, under 3:1/)
})

test('bubble pairs: the see-through user bubble counts at its lowest ratio over the four planes', () => {
  // clean-dark.json with text-user-message #0d0d0d and no bg-user-message. The dark default
  // is gray-0 at 5% over each plane; the lightest plane (gray-800) gives #191919, and
  // #0d0d0d on it is 1.11:1, the lowest of the four.
  const theme = fixtureValue('clean-dark.json')

  theme.bubbles = { 'text-user-message': '#0d0d0d' }
  const verdict = themeVerdict(theme)

  assert.deepEqual(verdict.errors, [])
  assert.deepEqual(verdict.warnings, [
    'bubbles: text-user-message #0d0d0d on bg-user-message (default #191919) is 1.11:1, under 3:1, so the app draws that message in its own colors',
  ])
})

test('the night-coder-ember and ember-light fixtures: no errors; 55 and 12 warnings', () => {
  const night = textVerdict(fixtureText('night-coder-ember.json'), 'night-coder-ember')
  const light = textVerdict(fixtureText('ember-light.json'), 'ember-light')

  assert.deepEqual(night.errors, [])
  assert.equal(night.warnings.length, 55)
  assert.deepEqual(light.errors, [])
  assert.equal(light.warnings.length, 12)
  assert.ok(night.colors && light.colors)
})

test('the text verdict and the value verdict agree on one theme', () => {
  const text = fixtureText('ember-light.json')

  assert.deepEqual(textVerdict(text, 'ember-light'), themeVerdict(JSON.parse(text), 'ember-light'))
})

// The Verdict report.

test('report: no errors and no warnings is one "ok" line, with the name as given', () => {
  assert.equal(themeVerdictReport('My Theme (user).json', { errors: [], warnings: [] }), 'My Theme (user).json: ok, 0 errors, 0 warnings')
})

test('report: warnings only says "ok with warnings", one line each in the order given', () => {
  const report = themeVerdictReport('low.json', { errors: [], warnings: ['second ratio', 'first ratio'] })

  assert.equal(report, 'low.json: ok with warnings, 0 errors, 2 warnings\n  warning: second ratio\n  warning: first ratio')
})

test('report: errors only says "invalid", one line each in the order given', () => {
  const report = themeVerdictReport('bad.json', { errors: ['z is required', 'a is required'], warnings: [] })

  assert.equal(report, 'bad.json: invalid, 2 errors, 0 warnings\n  error: z is required\n  error: a is required')
})

test('report: with errors and warnings, the error lines come first', () => {
  const report = themeVerdictReport('both.json', { errors: ['e one', 'e two'], warnings: ['w one', 'w two'] })

  assert.equal(report, 'both.json: invalid, 2 errors, 2 warnings\n  error: e one\n  error: e two\n  warning: w one\n  warning: w two')
})

test('report: a count of one is singular', () => {
  const report = themeVerdictReport('one.json', { errors: ['e'], warnings: ['w'] })

  assert.equal(report, 'one.json: invalid, 1 error, 1 warning\n  error: e\n  warning: w')
})

test('summary report: the warning lines go and their count stays', () => {
  const report = themeVerdictReport('low.json', { errors: [], warnings: ['w'] }, true)

  assert.equal(report, 'low.json: ok with warnings, 0 errors, 1 warning')
})

test('summary report: the error lines stay', () => {
  const report = themeVerdictReport('both.json', { errors: ['e one', 'e two'], warnings: ['w one', 'w two'] }, true)

  assert.equal(report, 'both.json: invalid, 2 errors, 2 warnings\n  error: e one\n  error: e two')
})
