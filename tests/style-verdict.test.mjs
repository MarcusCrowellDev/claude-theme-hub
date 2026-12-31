// The style verdict: tests for hooks/style-verdict.js, driven with plain values.
// Run: node --test tests/style-verdict.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkStyleDocument, styleTextVerdict, styleVerdict, styleVerdictReport } from '../hooks/style-verdict.js'

const BOM_LINE = 'not valid JSON: the file starts with a byte order mark; save it as UTF-8 without BOM'

const VALID = {
  schema: 1,
  id: 'plain-serif',
  label: 'Plain Serif',
  description: 'A serif style.',
  author: 'Tester',
  parts: {
    Text: { fontFamily: ['serif'], fontSize: 16, italic: false },
    Heading: { fontWeight: 'bold' },
    UserMessage: [{ fontSize: 14 }, { italic: true }],
    AssistantMessage: { lineHeight: 24 },
    ToolUse: { fontFamily: ['mono'] },
  },
}
const withKey = (key, value) => ({ ...VALID, [key]: value })
const without = key => Object.fromEntries(Object.entries(VALID).filter(([name]) => name !== key))
const joined = problems => problems.join(' | ')

test('a valid style file passes with every header field, `source` included', () => {
  assert.deepEqual(checkStyleDocument(VALID, 'plain-serif'), [])
  assert.deepEqual(checkStyleDocument(withKey('source', 'https://example.com'), 'plain-serif'), [])
  assert.deepEqual(checkStyleDocument({ ...VALID, parts: {} }, 'plain-serif'), [])
  assert.deepEqual(checkStyleDocument(VALID), [])
})

test('a value that is not an object is refused', () => {
  for (const value of [null, [], 'x', 4, true]) {
    assert.deepEqual(checkStyleDocument(value), ['a style file must be a JSON object'])
  }
})

test('the header rules: schema, label, description, author and source', () => {
  assert.match(joined(checkStyleDocument(withKey('schema', 2))), /schema must be 1/)
  assert.match(joined(checkStyleDocument(without('schema'))), /schema must be 1/)
  assert.match(joined(checkStyleDocument(withKey('label', ''))), /label must be 1 to 64 characters/)
  assert.match(joined(checkStyleDocument(withKey('label', 'x'.repeat(65)))), /label must be 1 to 64 characters/)
  assert.match(joined(checkStyleDocument(withKey('description', 4))), /description must be a string/)
  assert.match(joined(checkStyleDocument(without('author'))), /author must be a string/)
  assert.match(joined(checkStyleDocument(withKey('source', 4))), /source must be a string/)
})

test('a fault in every header field gives one line each, in header order', () => {
  const faulty = { ...VALID, schema: 2, id: 'Bad Id', label: '', description: 4, author: 4, source: 4 }

  assert.deepEqual(checkStyleDocument(faulty), [
    'schema must be 1',
    'id must be lowercase letters, digits and hyphens, start with a letter, at most 32 characters',
    'label must be 1 to 64 characters',
    'description must be a string',
    'author must be a string',
    'source must be a string',
  ])
})

test('the id follows the theme id rule, matches the file name and may not be off or check', () => {
  assert.match(joined(checkStyleDocument(withKey('id', 'Bad Id'))), /id must be lowercase letters, digits and hyphens/)
  assert.match(joined(checkStyleDocument(without('id'))), /id must be lowercase letters/)
  assert.match(joined(checkStyleDocument(VALID, 'other-name')), /id "plain-serif" must match the file name "other-name"/)
  for (const id of ['off', 'check']) {
    assert.match(joined(checkStyleDocument(withKey('id', id), id)), new RegExp(`id "${id}" is reserved for a command`))
  }
  // The theme-only ids are free for a style.
  assert.deepEqual(checkStyleDocument(withKey('id', 'reload'), 'reload'), [])
})

test('a mode is refused, and so is any key outside the header and parts', () => {
  assert.match(joined(checkStyleDocument(withKey('mode', 'dark'))), /mode is not allowed: a style has no mode/)
  assert.match(joined(checkStyleDocument(withKey('colors', {}))), /colors is not a known key/)
  assert.match(joined(checkStyleDocument(withKey('style', {}))), /style is not a known key/)
  assert.match(joined(checkStyleDocument(withKey('computed', {}))), /computed is not a known key/)
})

test('parts is required and must be an object', () => {
  assert.match(joined(checkStyleDocument(without('parts'))), /parts is required/)
  assert.match(joined(checkStyleDocument(withKey('parts', []))), /parts must be an object/)
})

test('the part rules report from the file root', () => {
  const bad = { ...VALID, parts: { Text: { fontSize: 99 }, UserMessage: [{}, { color: '#fff' }], ToolUse: { italic: true } } }
  const problems = checkStyleDocument(bad, 'plain-serif')

  assert.equal(problems.length, 3)
  assert.match(problems[0], /^parts\.Text\.fontSize must be a number from 11 to 28$/)
  assert.match(problems[1], /^parts\.UserMessage\[1\]\.color is a color/)
  assert.match(problems[2], /^parts\.ToolUse\.italic is not allowed/)
})

test('the verdict answers errors only: never a warnings key', () => {
  assert.deepEqual(styleVerdict(VALID, 'plain-serif'), { errors: [] })
  assert.deepEqual(styleVerdict(withKey('mode', 'dark'), 'plain-serif'), { errors: ['mode is not allowed: a style has no mode'] })
  assert.equal('warnings' in styleVerdict(VALID), false)
  assert.equal('warnings' in styleVerdict(null), false)
})

test('the text verdict parses first: bad JSON and a byte order mark are one line each', () => {
  assert.deepEqual(styleTextVerdict(JSON.stringify(VALID), 'plain-serif'), { errors: [] })
  assert.deepEqual(styleTextVerdict(`﻿${JSON.stringify(VALID)}`), { errors: [BOM_LINE] })

  const bad = styleTextVerdict('{ nope')

  assert.equal(bad.errors.length, 1)
  assert.match(bad.errors[0], /^not valid JSON: [^\n]+$/)
  assert.equal('warnings' in bad, false)
})

// The Verdict report. A style's report never mentions warnings.

test('report: no errors is one "ok" line, with the name as given', () => {
  assert.equal(styleVerdictReport('My Style (user).json', { errors: [] }), 'My Style (user).json: ok, 0 errors')
})

test('report: one error is singular', () => {
  assert.equal(styleVerdictReport('one.json', { errors: ['e'] }), 'one.json: invalid, 1 error\n  error: e')
})

test('report: several errors give one line each, in the order given', () => {
  const report = styleVerdictReport('bad.json', { errors: ['z is required', 'a is required'] })

  assert.equal(report, 'bad.json: invalid, 2 errors\n  error: z is required\n  error: a is required')
})
