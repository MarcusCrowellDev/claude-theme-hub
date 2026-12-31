import { expect, test } from 'claude-code/testing'

import { checkEntry } from '../hooks/apply'
import type { ThemeEntry } from '../hooks/catalogue'
import { makeColors } from '../hooks/make-colors.js'
import type { ThemeFile } from '../hooks/theme-schema.js'

import { START, darkColors, mocha, mochaRoles, engine, lightColors } from './fixture'
import { argsOf, entryOf } from './session-kit'

const BUBBLES = { 'bg-user-message': '#112233', 'text-user-message': '#ddeeff' }

// What makeColors gives for the dark fixture, written out by hand: the check
// that theme-hub passes the roles, anchors, codeTheme and contrast through.
const expectedDark = (extra: Record<string, unknown> = {}) =>
  makeColors({
    label: 'Catppuccin Mocha',
    id: 'catppuccin-mocha',
    roles: mochaRoles,
    dark: {
      gray: {
        anchors: {
          'surface-0': '#030917',
          'surface-1': '#0b1220',
          'surface-2': '#141b29',
          'surface-3': '#1c2331',
          'text-primary': '#e4e5e8',
          'text-secondary': '#c1c2c6',
          'text-muted': '#9a9da4',
        },
      },
    },
    only: 'dark',
    ...extra,
  }).theme

const file = (theme: unknown) => ({ 'catppuccin-mocha.json': JSON.stringify(theme) })

test('colors form, dark: one theme.set with the slots makeColors builds', async ($, on) => {
  const seen = engine(on, { files: file(darkColors) })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  const call = seen.sets[0]
  expect(call.overrideColorScheme).toBe('dark')
  expect(Object.keys(call.colors.inputs)).toEqual(['dark'])
  expect(Object.keys(call.colors.inputs.dark).length).toBe(101)
  expect(call.colors.inputs.dark).toEqual(expectedDark().inputs.dark)
  expect(call.colors.id).toBe('catppuccin-mocha')
  expect(call.colors.label).toBe('Catppuccin Mocha')
  expect('codeTheme' in call.colors).toBe(false)
  expect('contrast' in call.colors).toBe(false)
  expect(seen.statuses).toEqual([undefined])
})

test('colors form, dark: the gray anchors can match the computed form of the same colors', async ($, on) => {
  const seen = engine(on, { files: file(darkColors) })

  await $.session.start(START)

  expect(seen.sets[0].colors.inputs.dark).toEqual(mocha.computed)
})

test('colors form, light: overrideColorScheme light, only the light half, git colors inside the mode', async ($, on) => {
  const seen = engine(on, { files: file(lightColors) })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  const call = seen.sets[0]
  const expected = makeColors({
    label: 'Ember Light',
    id: 'catppuccin-mocha',
    roles: { accent: '#4f7f3a', danger: '#c23b3b', success: '#2f7d4b', warning: '#9a6a14', pro: '#8e3f86' },
    light: {
      gray: {
        anchors: {
          'surface-0': '#f0f3f7',
          'surface-1': '#f5f7fa',
          'surface-2': '#fafbfd',
          'text-primary': '#0b1220',
          'text-secondary': '#34405a',
          'text-muted': '#535d72',
        },
      },
      git: { added: '#23703a', removed: '#a82d2d' },
    },
    only: 'light',
  }).theme

  expect(call.overrideColorScheme).toBe('light')
  expect(Object.keys(call.colors.inputs)).toEqual(['light'])
  expect(call.colors.inputs.light).toEqual(expected.inputs.light)
  expect(call.colors.inputs.light['text-git-added']).toBe('#23703a')
  expect(seen.statuses).toEqual([undefined])
})

test('colors form: codeTheme becomes { [mode]: name } and contrast passes through', async ($, on) => {
  const seen = engine(on, { files: file({ ...darkColors, codeTheme: 'nord', contrast: 'more' }) })

  await $.session.start(START)

  expect(seen.sets[0].colors.codeTheme).toEqual({ dark: 'nord' })
  expect(seen.sets[0].colors.contrast).toBe('more')
  expect(seen.sets[0].colors.inputs.dark).toEqual(expectedDark({ codeTheme: { dark: 'nord' }, contrast: 'more' }).inputs.dark)
})

test('colors form, light: codeTheme becomes { light: name }', async ($, on) => {
  const seen = engine(on, { files: file({ ...lightColors, codeTheme: 'github-light' }) })

  await $.session.start(START)

  expect(seen.sets[0].colors.codeTheme).toEqual({ light: 'github-light' })
  expect('contrast' in seen.sets[0].colors).toBe(false)
})

test('bubbles, colors form: added to the mode inputs after makeColors, only the keys given', async ($, on) => {
  const seen = engine(on, { files: file({ ...darkColors, bubbles: BUBBLES }) })

  await $.session.start(START)

  const inputs = seen.sets[0].colors.inputs.dark
  expect(Object.keys(inputs).length).toBe(103)
  expect(inputs['bg-user-message']).toBe('#112233')
  expect(inputs['text-user-message']).toBe('#ddeeff')
  expect('bg-assistant-message' in inputs).toBe(false)
  expect('text-assistant-message' in inputs).toBe(false)
  // The 101 slots are the same as without bubbles.
  expect(inputs['gray-0']).toBe(expectedDark().inputs.dark?.['gray-0'])
})

test('bubbles, computed form: added to the mode inputs', async ($, on) => {
  const seen = engine(on, { files: file({ ...mocha, bubbles: { 'bg-assistant-message': '#223344' } }) })

  await $.session.start(START)

  const inputs = seen.sets[0].colors.inputs.dark
  expect(Object.keys(inputs).length).toBe(102)
  expect(inputs['bg-assistant-message']).toBe('#223344')
  expect('bg-user-message' in inputs).toBe(false)
  for (const name of Object.keys(mocha.computed)) {
    expect(inputs[name]).toBe(mocha.computed[name])
  }

})

test('bubbles, colors form, light: added to the light half only', async ($, on) => {
  const seen = engine(on, { files: file({ ...lightColors, bubbles: BUBBLES }) })

  await $.session.start(START)

  expect(Object.keys(seen.sets[0].colors.inputs)).toEqual(['light'])
  expect(seen.sets[0].colors.inputs.light['bg-user-message']).toBe('#112233')
  expect(seen.sets[0].colors.inputs.light['text-user-message']).toBe('#ddeeff')
})

test('no bubbles: the computed mocha adds none', async ($, on) => {
  const seen = engine(on, { files: file(mocha) })

  await $.session.start(START)

  expect(Object.keys(seen.sets[0].colors.inputs.dark).length).toBe(101)
})

test('a theme with contrast warnings still applies, and the warnings reach ui.log', async ($, on) => {
  const seen = engine(on, { files: file(darkColors) })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.statuses).toEqual([undefined])
  const { warnings } = argsOf(entryOf(darkColors))
  expect(warnings.length).toBeGreaterThan(0)
  expect(warnings.some(line => line.startsWith("Desktop won't paint"))).toBe(false)
  // The transcript gets one summary line; the debug log gets every warning.
  expect(seen.logs.length).toBe(1)
  expect(seen.logs[0]).toMatch(new RegExp(`catppuccin-mocha applied with ${warnings.length} contrast warnings`))
  // The debug log also holds the terminal file's "skipped" line (this fixture's data folder has no config folder above it).
  const contrast = seen.debugLogs.filter(line => /contrast warnings:/.test(line))

  expect(contrast.length).toBe(1)
  for (const line of warnings) {
    expect(contrast[0]).toContain(line)
  }
})

test('a theme whose makeColors call throws is invalid: nothing applied, the status line names the error', async ($, on) => {
  // In light mode surface-2 and surface-3 must match when both are given.
  const throwing = { ...lightColors, colors: { ...lightColors.colors, 'surface-3': '#e0e4ea' } }
  const seen = engine(on, { files: file(throwing) })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)
  expect(seen.statuses[0]).toMatch(/catppuccin-mocha\.json invalid/)
  expect(seen.statuses[0]).toMatch(/makeColors refused the colors/)
  expect(seen.logs).toEqual([seen.statuses[0]])
  expect(seen.clears + seen.configSets).toBe(0)
})

test('a colors theme the host would refuse is invalid: text-muted under 3:1 "Desktop won\'t paint"', async ($, on) => {
  const faint = { ...darkColors, colors: { ...darkColors.colors, 'text-secondary': '#2a3242', 'text-muted': '#232a38' } }
  const seen = engine(on, { files: file(faint) })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)
  expect(seen.statuses[0]).toMatch(/Desktop won't paint/)
})

/** An entry that holds `theme` as a valid file's value, whatever the scan would say of it. */
const unscanned = (theme: ThemeFile): ThemeEntry => ({ id: theme.id, file: `${theme.id}.json`, origin: 'bundled', signature: '', value: theme, problems: [] })

test('checkEntry: a shape line is invalid, a contrast line is only a warning', async () => {
  // The scan refuses these first and gives the entry no value; checkEntry is the second guard.
  const badBubble = checkEntry(unscanned({ ...darkColors, bubbles: { 'bg-user-message': 'red' } as never }))

  expect(badBubble).toEqual({ isOk: false, reason: 'bubbles.bg-user-message must be six-digit hex such as #1a2b3c' })

  const unknown = checkEntry(unscanned({ ...darkColors, bubbles: { 'bg-bogus-message': '#112233' } as never }))

  expect(unknown).toEqual({ isOk: false, reason: 'bubbles.bg-bogus-message is not a known key' })

  const fine = checkEntry(unscanned({ ...darkColors, bubbles: BUBBLES }))

  if (!fine.isOk) {
    throw new Error(`the theme is invalid: ${fine.reason}`)
  }
  expect(fine.args.colors?.inputs.dark?.['bg-user-message']).toBe('#112233')
  expect(fine.warnings.length).toBeGreaterThan(0)
})
