import { expect, test } from 'claude-code/testing'

import { checkEntry } from '../hooks/apply'
import { scanCatalogue } from '../hooks/catalogue'
import { makeColors } from '../hooks/make-colors.js'
import { ANCHORS, ANCHOR_STOPS, GIT_KEYS, ID_PATTERN, ROLE_NAMES, SLOT_NAMES, THEME_KEYS, checkThemeFile, paintedColors } from '../hooks/theme-schema.js'

import { memoryFs } from './fake-fs'
import { mocha } from './fixture'
import { entryOf } from './session-kit'

// A minimal valid colors-form theme.
const COLORS = {
  schema: 1,
  id: 'plain',
  label: 'Plain',
  mode: 'dark',
  description: 'A plain test theme.',
  author: 'Tester',
  colors: {
    'surface-0': '#101014',
    'text-primary': '#f0f0f4',
    accent: '#7aa2f7',
    danger: '#f7768e',
    success: '#9ece6a',
    warning: '#e0af68',
    pro: '#bb9af7',
  },
}

const bad = (patch: Record<string, unknown>, base: Record<string, unknown> = COLORS) =>
  checkThemeFile({ ...base, ...patch }, 'plain')

test('an ember-like computed theme passes the schema check', async () => {
  expect(checkThemeFile(mocha, 'catppuccin-mocha')).toEqual([])
})

test('the schema module holds the same 101 slot names as make-colors.js', async () => {
  const { theme } = makeColors({
    label: 'Probe',
    roles: { accent: '#ff3fd2', danger: '#ff5a5a', success: '#3fd28a', warning: '#ffb83f', pro: '#9f7bff' },
    dark: { gray: { anchors: { 'surface-0': '#1a0f1f', 'text-primary': '#f5e9f7' } } },
    only: 'dark',
  })
  const fromHost = Object.keys(theme.inputs.dark ?? {})

  expect(fromHost.length).toBe(101)
  expect([...SLOT_NAMES]).toEqual(fromHost)
})

// The seven anchors, written out, so a name dropped from the table fails here.
const ANCHOR_NAMES = ['surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted'] as const

// A different gray for every anchor, so each is found only at its own stop. In light mode
// surface-2 and surface-3 share a stop, so makeColors takes only one color for the two.
const ANCHOR_HEXES = {
  light: {
    'surface-0': '#f0f0f4', 'surface-1': '#f8f8fa', 'surface-2': '#fefefe', 'surface-3': '#fefefe',
    'text-primary': '#141418', 'text-secondary': '#55555f', 'text-muted': '#8a8a94',
  },
  dark: {
    'surface-0': '#141418', 'surface-1': '#202028', 'surface-2': '#2a2a32', 'surface-3': '#34343c',
    'text-primary': '#f2f2f6', 'text-secondary': '#c4c4cc', 'text-muted': '#85858f',
  },
}

test('the anchor stops are the ones make-colors.js paints the anchors at, in both modes', async () => {
  expect([...ANCHORS]).toEqual([...ANCHOR_NAMES])
  for (const mode of ['light', 'dark'] as const) {
    expect(Object.keys(ANCHOR_STOPS[mode])).toEqual([...ANCHOR_NAMES])
    const { theme } = makeColors({
      label: 'Probe',
      roles: { accent: '#ff3fd2', danger: '#ff5a5a', success: '#3fd28a', warning: '#ffb83f', pro: '#9f7bff' },
      [mode]: { gray: { anchors: ANCHOR_HEXES[mode] } },
      only: mode,
    })

    for (const anchor of ANCHOR_NAMES) {
      expect([anchor, theme.inputs[mode]?.[`gray-${ANCHOR_STOPS[mode][anchor]}`]]).toEqual([anchor, ANCHOR_HEXES[mode][anchor]])
    }
  }
})

test('the seed roles and git keys are the ones the slot names hold, in their order', async () => {
  const named = (pattern: RegExp) => SLOT_NAMES.flatMap(slot => pattern.exec(slot)?.[1] ?? [])

  expect([...ROLE_NAMES]).toEqual(named(/^role-(.+)-fill$/))
  expect([...GIT_KEYS]).toEqual(named(/^text-git-(.+)$/))
})

test('the shared names and the anchor stops are frozen', async () => {
  const shared = { ROLE_NAMES, GIT_KEYS, ANCHORS, ANCHOR_STOPS, light: ANCHOR_STOPS.light, dark: ANCHOR_STOPS.dark }

  for (const [name, value] of Object.entries(shared)) {
    expect([name, Object.isFrozen(value)]).toEqual([name, true])
  }
})

test('the list of a theme file\'s keys is frozen', async () => {
  expect(Object.isFrozen(THEME_KEYS)).toBe(true)
})

// The slot that shows each color role, written out, so a wrong stop, name or order fails here.
// In light mode surface-2 and surface-3 share gray-0.
const ANCHOR_SLOTS = {
  light: [
    ['surface-0', 'gray-20'], ['surface-1', 'gray-10'], ['surface-2', 'gray-0'], ['surface-3', 'gray-0'],
    ['text-primary', 'gray-900'], ['text-secondary', 'gray-600'], ['text-muted', 'gray-400'],
  ],
  dark: [
    ['surface-0', 'gray-900'], ['surface-1', 'gray-850'], ['surface-2', 'gray-830'], ['surface-3', 'gray-800'],
    ['text-primary', 'gray-50'], ['text-secondary', 'gray-200'], ['text-muted', 'gray-400'],
  ],
} as const
const ROLE_SLOTS = [
  ['accent', 'role-accent-fill'], ['danger', 'role-danger-fill'], ['success', 'role-success-fill'],
  ['warning', 'role-warning-fill'], ['pro', 'role-pro-fill'],
] as const
const GIT_SLOTS = [
  ['added', 'text-git-added'], ['removed', 'text-git-removed'], ['modified', 'text-git-modified'],
  ['merged', 'text-git-merged'], ['closed', 'text-git-closed'], ['conflicting', 'text-git-conflicting'],
  ['draft', 'text-git-draft'],
] as const

test('paintedColors gives each color role its own slot and hex, in list order and with the case kept, in both modes', async () => {
  // A different hex in every slot, in mixed case.
  const slots = Object.fromEntries(SLOT_NAMES.map((slot, at) => [slot, `#aBcD${at.toString(16).padStart(2, '0')}`]))
  const expected = (pairs: readonly (readonly [string, string])[]) => pairs.map(([name, slot]) => [name, { slot, hex: slots[slot] }])

  expect(new Set(Object.values(slots)).size).toBe(101)
  for (const mode of ['light', 'dark'] as const) {
    const painted = paintedColors(slots, mode)

    expect(Object.keys(painted)).toEqual(['anchors', 'roles', 'git'])
    expect(Object.entries(painted.anchors)).toEqual(expected(ANCHOR_SLOTS[mode]))
    expect(Object.entries(painted.roles)).toEqual(expected(ROLE_SLOTS))
    expect(Object.entries(painted.git)).toEqual(expected(GIT_SLOTS))
  }
})

test('paintedColors gives undefined, with the slot, for a slot that is missing or holds no text', async () => {
  const unread = (pairs: readonly (readonly [string, string])[]) => pairs.map(([name, slot]) => [name, slot, undefined])
  const read = (group: Record<string, { slot: string; hex: string | undefined }>) => Object.entries(group).map(([name, { slot, hex }]) => [name, slot, hex])

  for (const mode of ['light', 'dark'] as const) {
    for (const slots of [{}, Object.fromEntries(SLOT_NAMES.map(slot => [slot, 0xabcdef]))]) {
      const painted = paintedColors(slots, mode)

      expect(read(painted.anchors)).toEqual(unread(ANCHOR_SLOTS[mode]))
      expect(read(painted.roles)).toEqual(unread(ROLE_SLOTS))
      expect(read(painted.git)).toEqual(unread(GIT_SLOTS))
    }
  }
})

test('the id follows the host rule and avoids the reserved words', async () => {
  expect(ID_PATTERN.test('a')).toBe(true)
  expect(bad({ id: '1plain' }).length).toBeGreaterThan(0)
  expect(bad({ id: 'Plain' }).length).toBeGreaterThan(0)
  expect(bad({ id: 'a'.repeat(33) }).length).toBeGreaterThan(0)
  expect(checkThemeFile({ ...COLORS, id: 'a'.repeat(32) }, 'a'.repeat(32))).toEqual([])
  expect(checkThemeFile({ ...COLORS, id: 'check' }, 'check').join(' ')).toMatch(/reserved/)
  expect(checkThemeFile({ ...COLORS, id: 'reload' }, 'reload').join(' ')).toMatch(/reserved/)
  expect(checkThemeFile({ ...COLORS, id: 'style' }, 'style').join(' ')).toMatch(/reserved/)
  expect(bad({ id: 'other' }).join(' ')).toMatch(/file name/)
})

test('the colors form is valid with its required keys and no others missing', async () => {
  expect(checkThemeFile(COLORS, 'plain')).toEqual([])
  const { 'surface-0': _drop, ...noSurface } = COLORS.colors

  expect(bad({ colors: noSurface }).join(' ')).toMatch(/surface-0 is required/)
  expect(bad({ colors: { ...COLORS.colors, 'surface-9': '#000000' } }).join(' ')).toMatch(/surface-9/)
  expect(bad({ colors: { ...COLORS.colors, accent: '#fff' } }).join(' ')).toMatch(/six-digit hex/)
  expect(bad({ colors: { ...COLORS.colors, git: { added: '#2d8a4e', bogus: '#000000' } } }).join(' ')).toMatch(/git\.bogus/)
  expect(bad({ colors: { ...COLORS.colors, git: { added: '#2d8a4e' } } })).toEqual([])
})

test('exactly one of colors and computed', async () => {
  expect(bad({ computed: mocha.computed }).join(' ')).toMatch(/exactly one/)
  const { colors: _colors, ...none } = COLORS

  expect(checkThemeFile(none, 'plain').join(' ')).toMatch(/exactly one/)
})

test('the computed form holds exactly the 101 slots', async () => {
  const { 'gray-0': _drop, ...short } = mocha.computed

  expect(checkThemeFile({ ...mocha, computed: short }, 'catppuccin-mocha').join(' ')).toMatch(/gray-0 is missing/)
  expect(checkThemeFile({ ...mocha, computed: { ...mocha.computed, background: '#000000' } }, 'catppuccin-mocha').join(' ')).toMatch(/background/)
  expect(checkThemeFile({ ...mocha, computed: { ...mocha.computed, 'gray-0': '#12' } }, 'catppuccin-mocha').join(' ')).toMatch(/six-digit hex/)
})

test('top-level fields: schema, label, mode, description, author, unknown keys', async () => {
  expect(bad({ schema: 2 }).join(' ')).toMatch(/schema/)
  expect(bad({ label: '' }).join(' ')).toMatch(/label/)
  expect(bad({ label: 'x'.repeat(65) }).join(' ')).toMatch(/label/)
  expect(bad({ mode: 'dim' }).join(' ')).toMatch(/mode/)
  expect(bad({ description: 5 }).join(' ')).toMatch(/description/)
  expect(bad({ author: undefined }).join(' ')).toMatch(/author/)
  expect(bad({ backdrop: { color: '#000000' } }).join(' ')).toMatch(/backdrop/)
  expect(bad({ sound: {} }).join(' ')).toMatch(/sound/)
  expect(checkThemeFile('nope')).toEqual(['a theme file must be a JSON object'])
  expect(checkThemeFile([])).toEqual(['a theme file must be a JSON object'])
})

test('a mode fault is listed after the header lines', async () => {
  expect(bad({ mode: 'dim', description: 5 })).toEqual(['description must be a string', 'mode must be "dark" or "light"'])
})

test('a theme may have the id off, which only the style commands use as a word', async () => {
  expect(checkThemeFile({ ...COLORS, id: 'off' }, 'off')).toEqual([])
})

test('a style key is refused with one text, whatever it holds', async () => {
  const refusal = 'style moved out of themes: put it in a style file'

  expect(bad({ style: { Text: { fontFamily: ['serif'] } } })).toEqual([refusal])
  expect(bad({ style: {} })).toEqual([refusal])
  expect(bad({ style: 'serif' })).toEqual([refusal])
})

test('codeTheme, contrast, bubbles and terminal rules', async () => {
  expect(bad({ codeTheme: 'nord', contrast: 'more' })).toEqual([])
  expect(bad({ codeTheme: 3 }).join(' ')).toMatch(/codeTheme/)
  expect(bad({ contrast: 'less' }).join(' ')).toMatch(/contrast/)
  expect(bad({ bubbles: { 'bg-user-message': '#112233' } })).toEqual([])
  expect(bad({ bubbles: { 'bg-user-message': 'red' } }).join(' ')).toMatch(/bubbles/)
  expect(bad({ bubbles: { other: '#112233' } }).join(' ')).toMatch(/bubbles\.other/)
  expect(bad({ terminal: { base: 'dark', overrides: { claude: '#89b971' } } })).toEqual([])
  expect(bad({ terminal: { base: '', overrides: {} } }).join(' ')).toMatch(/terminal\.base/)
  expect(bad({ terminal: { base: 'dark', overrides: { claude: 'green' } } }).join(' ')).toMatch(/terminal\.overrides\.claude/)
})

test('checkEntry builds the call for the computed form and keeps absent keys out', async () => {
  const checked = checkEntry(entryOf(mocha))

  if (!checked.isOk) {
    throw new Error(`mocha is invalid: ${checked.reason}`)
  }
  expect(checked.args.overrideColorScheme).toBe('dark')
  expect(checked.args.colors?.id).toBe('catppuccin-mocha')
  expect('codeTheme' in (checked.args.colors ?? {})).toBe(false)
  expect('style' in checked.args).toBe(false)
})

test('the catalogue lists bundled files, parses each and keeps the problems of a bad one', async () => {
  const files: Record<string, string> = {
    'catppuccin-mocha.json': JSON.stringify(mocha),
    'broken.json': '{ nope',
    'wrong-id.json': JSON.stringify({ ...mocha, id: 'other' }),
    'readme.txt': 'not a theme',
  }
  const { fs } = memoryFs({ '/plugin/bundled-themes': files })
  const entries = (await scanCatalogue(fs, '/plugin', async () => undefined)).themes

  expect(entries.map(entry => entry.id)).toEqual(['broken', 'catppuccin-mocha', 'wrong-id'])
  expect(entries.every(entry => entry.origin === 'bundled')).toBe(true)
  expect(entries.find(entry => entry.id === 'catppuccin-mocha')?.value?.label).toBe('Catppuccin Mocha')
  expect(entries.find(entry => entry.id === 'broken')?.problems[0]).toMatch(/JSON/)
  expect(entries.find(entry => entry.id === 'wrong-id')?.problems.join(' ')).toMatch(/file name/)
})
