// The style rules: tests for hooks/style-schema.js, driven with plain values.
// Run: node --test tests/style-schema.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { RESERVED_STYLE_IDS, checkStyle } from '../hooks/style-schema.js'

// The problems for a parts object at the path a style file gives it.
const parts = value => {
  const problems = []

  checkStyle(value, 'parts', problems)

  return problems
}
const joined = problems => problems.join(' | ')

test('typography for the four text parts and font family alone for ToolUse is accepted', () => {
  assert.deepEqual(
    parts({
      Text: { fontFamily: ['serif'], fontSize: 16, fontWeight: 'medium', italic: false, letterSpacing: 0.5, lineHeight: 24 },
      Heading: { fontFamily: ['sans'], fontSize: 28, fontWeight: 'bold', letterSpacing: -1, lineHeight: 48 },
      UserMessage: { fontFamily: ['cursive'], fontSize: 11, lineHeight: 12 },
      AssistantMessage: [{ fontFamily: ['code'] }, { fontWeight: 'semibold' }, { fontSize: 20 }, { letterSpacing: 4 }],
      ToolUse: { fontFamily: ['mono'] },
    }),
    [],
  )
  assert.deepEqual(parts({}), [])
  assert.deepEqual(parts({ Text: {} }), [])
})

test('italic is a boolean on the four text parts and is refused on ToolUse', () => {
  for (const part of ['Text', 'Heading', 'UserMessage', 'AssistantMessage']) {
    assert.deepEqual(parts({ [part]: { italic: true } }), [])
    assert.deepEqual(parts({ [part]: { italic: false } }), [])
  }
  assert.deepEqual(parts({ UserMessage: [{ italic: true }, { fontSize: 14 }] }), [])
  assert.match(joined(parts({ Text: { italic: 'yes' } })), /parts\.Text\.italic must be true or false/)
  assert.match(joined(parts({ Text: { italic: 1 } })), /parts\.Text\.italic must be true or false/)
  assert.match(joined(parts({ ToolUse: { italic: true } })), /parts\.ToolUse\.italic is not allowed: ToolUse takes fontFamily alone/)
})

test('every generic font is accepted and any other family is refused with the list', () => {
  for (const font of ['sans', 'serif', 'mono', 'code', 'cursive']) {
    assert.deepEqual(parts({ Text: { fontFamily: [font] } }), [])
  }
  assert.match(joined(parts({ Text: { fontFamily: ['Comic Sans'] } })), /parts\.Text\.fontFamily must be a list of one generic font: sans, serif, mono, code, cursive/)
  assert.match(joined(parts({ Text: { fontFamily: 'serif' } })), /fontFamily/)
  assert.match(joined(parts({ Text: { fontFamily: ['serif', 'mono'] } })), /fontFamily/)
  assert.match(joined(parts({ ToolUse: { fontFamily: ['Arial'] } })), /parts\.ToolUse\.fontFamily/)
})

test('colors, boxes and rotation are refused, each with a reason naming the field', () => {
  for (const key of ['color', 'backgroundColor', 'borderColor', 'fill']) {
    assert.match(joined(parts({ Text: { [key]: '#ffffff' } })), new RegExp(`parts\\.Text\\.${key} is a color`))
  }
  for (const key of ['radius', 'borderWidth', 'shadow', 'padding', 'paddingX', 'paddingY', 'paddingTop', 'paddingLeft']) {
    assert.match(joined(parts({ UserMessage: { [key]: 4 } })), new RegExp(`parts\\.UserMessage\\.${key} is a box property`))
  }
  assert.match(joined(parts({ AssistantMessage: { rotate: 1 } })), /parts\.AssistantMessage\.rotate is a rotation/)
  assert.match(joined(parts({ UserMessage: [{ fontSize: 14 }, { backgroundColor: '#fde68a' }] })), /parts\.UserMessage\[1\]\.backgroundColor/)
})

test('anything else is refused as an unknown key or an unknown part', () => {
  assert.match(joined(parts({ Text: { textDecoration: 'underline' } })), /parts\.Text\.textDecoration is not a known key/)
  assert.match(joined(parts({ Footer: {} })), /parts\.Footer is not a known part/)
})

test('ToolUse takes font family alone: the other type fields are refused', () => {
  for (const [key, value] of [['fontSize', 14], ['fontWeight', 'bold'], ['letterSpacing', 1], ['lineHeight', 20]]) {
    assert.match(joined(parts({ ToolUse: { [key]: value } })), new RegExp(`parts\\.ToolUse\\.${key} is not allowed: ToolUse takes fontFamily alone`))
  }
})

test('numbers and weights are held to the host ranges', () => {
  assert.match(joined(parts({ Text: { fontSize: 10 } })), /parts\.Text\.fontSize must be a number from 11 to 28/)
  assert.match(joined(parts({ Text: { fontSize: 29 } })), /fontSize/)
  assert.match(joined(parts({ Text: { fontSize: '16' } })), /fontSize/)
  assert.match(joined(parts({ Text: { letterSpacing: -1.5 } })), /parts\.Text\.letterSpacing must be a number from -1 to 4/)
  assert.match(joined(parts({ Text: { letterSpacing: 5 } })), /letterSpacing/)
  assert.match(joined(parts({ Text: { lineHeight: 11 } })), /parts\.Text\.lineHeight must be a number from 12 to 48/)
  assert.match(joined(parts({ Text: { lineHeight: 49 } })), /lineHeight/)
  assert.match(joined(parts({ Text: { fontWeight: 'heavy' } })), /parts\.Text\.fontWeight must be one of regular, medium, semibold, bold/)
  assert.match(joined(parts({ Text: { fontSize: Number.NaN } })), /fontSize/)
})

test('line height may not sit below the font size in the same rule', () => {
  assert.deepEqual(parts({ Text: { fontSize: 20, lineHeight: 20 } }), [])
  assert.match(joined(parts({ Text: { fontSize: 20, lineHeight: 19 } })), /parts\.Text\.lineHeight must not be less than fontSize \(20\)/)
})

test('lists: UserMessage and AssistantMessage take 1 to 4 rules, the other parts take one', () => {
  assert.deepEqual(parts({ UserMessage: [{ fontSize: 14 }] }), [])
  assert.match(joined(parts({ UserMessage: [] })), /parts\.UserMessage/)
  assert.match(joined(parts({ UserMessage: [{}, {}, {}, {}, {}] })), /parts\.UserMessage/)
  assert.match(joined(parts({ Text: [{}] })), /parts\.Text takes a list only/)
  assert.match(joined(parts({ Heading: [{}] })), /parts\.Heading/)
  assert.match(joined(parts({ ToolUse: [{}] })), /parts\.ToolUse/)
  assert.match(joined(parts({ Text: 'serif' })), /parts\.Text must be an object/)
  assert.match(joined(parts([])), /parts must be an object/)
  assert.match(joined(parts({ UserMessage: ['serif'] })), /parts\.UserMessage\[0\] must be an object/)
})

test('the reserved style ids are off and check', () => {
  assert.deepEqual([...RESERVED_STYLE_IDS], ['off', 'check'])
})
