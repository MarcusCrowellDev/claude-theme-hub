// Tests for Recolor on a colors-form base: the edits it takes, the slots it refuses, the
// colors form it gives with the kept keys in order, and its report.
// Run: node --test tests/recolor-colors-form.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.
//
// The tests call recolorTheme (the kit's recolorWith and refusal) in this process. Five start
// the script, through recolor, because they check its own work: the file and the report of a
// --set run, the printed warnings and terminal block note, the copied line, --dry-run, and a
// base by id. The project path has a space, so every argument of a program run goes in an
// array.

import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { checkThemeFile } from '../hooks/theme-schema.js'
import { themeVerdict } from '../hooks/theme-verdict.js'
import { deepFreeze, donorOf, recolorWith, refusal, run } from './recolor-kit.mjs'
import { bundled, files, fixtureFile, newDataFolder, readJson, temp } from './script-kit.mjs'

const lines = out => out.split('\n').filter(line => line !== '')

/** A run of the script with the base, an id and the given arguments, in a fresh out folder. */
function recolor(base, id, args) {
  const dir = temp()
  const result = run([base, ...args, '--id', id, '--out', dir])

  return { ...result, dir, path: join(dir, `${id}.json`) }
}

/** The theme as its file holds it: a key set to `undefined` is gone, and the key order stays. */
const asWritten = theme => JSON.parse(JSON.stringify(theme))

// Each base theme as a path, for the script and donorOf, and parsed, for recolorTheme.
const KEPT = fixtureFile('colors-kept-keys.json')
const KEPT_THEME = deepFreeze(readJson(KEPT))
const CLEAN = fixtureFile('clean-dark.json')
const CLEAN_THEME = deepFreeze(readJson(CLEAN))
const NO_SECONDARY = fixtureFile('colors-dark-no-secondary.json')
const EMBER_LIGHT = fixtureFile('ember-light.json')
const EMBER_LIGHT_THEME = deepFreeze(readJson(EMBER_LIGHT))
const DRY = 'dry run: nothing was written'

// The written order: the head, source, colors, then the kept keys, each when the base has it.
const KEY_ORDER = ['schema', 'id', 'label', 'mode', 'description', 'author', 'source', 'colors', 'codeTheme', 'contrast', 'bubbles', 'terminal']
const COLOR_ORDER = ['surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted', 'accent', 'danger', 'success', 'warning', 'pro', 'git']

test('--set text-secondary on a colors-form base theme writes one file, the new theme, and prints wrote, the one changed color role and next:', () => {
  const result = recolor(KEPT, 'kept-out', ['--set', 'text-secondary=#d8d8d8'])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(files(result.dir), ['kept-out.json'])
  assert.equal(JSON.stringify(readJson(result.path)), JSON.stringify(recolorWith(KEPT_THEME, undefined, { id: 'kept-out', set: ['text-secondary=#d8d8d8'] }).theme))
  const printed = lines(result.out)

  assert.deepEqual(printed.slice(0, 3), [`wrote ${result.path}`, 'changed 1 color role:', '  text-secondary: #e6e6e6 -> #d8d8d8'])
  assert.match(printed[3], /^warnings: /)
  assert.ok(printed.includes('next: run /theme-hub reload, then /theme-hub kept-out'), result.out)
  assert.doesNotMatch(result.out, /slots?:/)
})

test('--set text-secondary on a colors-form base theme gives the colors form with that color role set and every other color kept', () => {
  const { theme, unit, changes } = recolorWith(KEPT_THEME, undefined, { id: 'kept-out', set: ['text-secondary=#d8d8d8'] })

  assert.equal(theme.computed, undefined)
  assert.deepEqual(asWritten(theme).colors, { ...KEPT_THEME.colors, 'text-secondary': '#d8d8d8' })
  assert.deepEqual(checkThemeFile(theme, 'kept-out'), [])
  assert.deepEqual(themeVerdict(theme, 'kept-out').errors, [])
  assert.equal(unit, 'color role')
  assert.deepEqual(changes, ['text-secondary: #e6e6e6 -> #d8d8d8'])
})

test('the new theme keeps every kept key of the base theme, in the written order, with the new id and label', () => {
  const theme = asWritten(recolorWith(KEPT_THEME, undefined, { id: 'kept-order', label: 'Kept Order', set: ['text-muted=#a0a0a0'] }).theme)

  assert.deepEqual(Object.keys(theme), KEY_ORDER)
  assert.equal(theme.id, 'kept-order')
  assert.equal(theme.label, 'Kept Order')
  for (const key of ['schema', 'mode', 'description', 'author', 'source', 'codeTheme', 'contrast', 'bubbles', 'terminal']) {
    assert.deepEqual(theme[key], KEPT_THEME[key], key)
  }
  // A base that leaves keys out gets none of them.
  const plain = asWritten(recolorWith(CLEAN_THEME, undefined, { set: ['text-muted=#a0a0a0'] }).theme)

  assert.deepEqual(Object.keys(plain), ['schema', 'id', 'label', 'mode', 'description', 'author', 'colors', 'contrast'])
})

test('the changes show (unset) for an optional key the base theme left out, and the new colors take their order with git last', () => {
  const { theme, unit, changes } = recolorWith(KEPT_THEME, undefined, { set: ['surface-3=#262626', 'git.added=#40c060', 'text-secondary=#d8d8d8'] })
  const { colors } = asWritten(theme)

  assert.deepEqual(changes, [
    'surface-3: (unset) -> #262626',
    'text-secondary: #e6e6e6 -> #d8d8d8',
    'git.added: (unset) -> #40c060',
  ])
  assert.equal(unit, 'color role')
  assert.deepEqual(Object.keys(colors), COLOR_ORDER)
  assert.deepEqual(colors.git, { added: '#40c060' })
})

test('a git key on a base with git sets that key and keeps the others', () => {
  const { theme, changes } = recolorWith(EMBER_LIGHT_THEME, undefined, { set: ['git.merged=#6a2f90'] })

  assert.deepEqual(asWritten(theme).colors.git, { ...EMBER_LIGHT_THEME.colors.git, merged: '#6a2f90' })
  assert.deepEqual(changes, ['git.merged: #7a3fa0 -> #6a2f90'])
  // ember-light has no surface-3, and the new theme leaves it out too.
  assert.equal(theme.colors['surface-3'], undefined)
})

test('a hex for a color role from --set or the edit file replaces the base theme\'s, and each --set gives what an edit file with that key gives', () => {
  const cases = [
    ['accent=#4080ff', { accent: '#4080ff' }],
    ['text-muted=#a0a0a0', { 'text-muted': '#a0a0a0' }],
    ['git.added=#40c060', { 'git.added': '#40c060' }],
  ]

  for (const [set, edits] of cases) {
    assert.equal(JSON.stringify(recolorWith(KEPT_THEME, undefined, { set: [set] }).theme), JSON.stringify(recolorWith(KEPT_THEME, edits).theme), set)
  }
  const { theme, changes } = recolorWith(KEPT_THEME, { accent: '#4080ff' })

  assert.deepEqual(asWritten(theme).colors, { ...KEPT_THEME.colors, accent: '#4080ff' })
  assert.deepEqual(changes, ['accent: #6bc8b6 -> #4080ff'])
})

test('a slot from --set or the edit file refuses, listing the color roles and offering no slot', () => {
  for (const [edits, set] of [[undefined, ['gray-200=#808080']], [{ 'role-accent-fill': '#808080' }], [{ 'text-muted': '#a0a0a0', 'gray-200': '#808080' }]]) {
    const message = refusal(KEPT_THEME, edits, { set })

    assert.match(message, /has "(gray-200|role-accent-fill)", which is not something it can set\. It takes: surface-0, .*, git\.draft\.$/, JSON.stringify({ edits, set }))
  }
})

test('an object for a color role refuses: a color role takes one hex', () => {
  assert.match(refusal(KEPT_THEME, { accent: { seed: '#4080ff' } }), /: accent is \{"seed":"#4080ff"\}; it has to be six-digit hex/)
})

test('a Recolor that changes nothing refuses with the changes-nothing message', () => {
  assert.match(refusal(KEPT_THEME, undefined, { set: ['text-secondary=#E6E6E6'] }), /the edit changes nothing: every color it names is already the theme's own\./)
})

test('a light base theme whose surface-3 would differ from surface-2 refuses with the could-not-be-built message', () => {
  assert.match(refusal(EMBER_LIGHT_THEME, undefined, { set: ['surface-3=#e8ecf2'] }), /the recolored theme could not be built:\n/)
})

test('a colors-form run prints the warning count, each new warning and the terminal block note, and no other note', () => {
  const terminal = recolor(EMBER_LIGHT, 'ember-out', ['--set', 'text-muted=#5a6478'])

  assert.equal(terminal.status, 0, terminal.err)
  assert.match(terminal.out, /^warnings: \d+ new, \d+ gone, \d+ kept$/m)
  assert.deepEqual(lines(terminal.out).filter(line => line.startsWith('note: ')), ['note: ember-out has a terminal block, and this recolor did not change it.'])
  // clean-dark has no warnings and no terminal block; a dim text-muted adds warnings.
  const dimmed = recolor(CLEAN, 'dimmed', ['--set', 'text-muted=#808080'])

  assert.equal(dimmed.status, 0, dimmed.err)
  const added = themeVerdict(readJson(dimmed.path)).warnings

  assert.ok(added.length > 0)
  assert.ok(lines(dimmed.out).includes(`warnings: ${added.length} new, 0 gone, 0 kept`), dimmed.out)
  assert.deepEqual(lines(dimmed.out).filter(line => line.startsWith('warning: ')), added.map(warning => `warning: ${warning}`))
  assert.deepEqual(lines(dimmed.out).filter(line => line.startsWith('note: ')), [])
})

test('a colors-form base theme gets the warning diff and the terminal block note, and no other note', () => {
  const terminal = recolorWith(EMBER_LIGHT_THEME, undefined, { id: 'ember-out', set: ['text-muted=#5a6478'] })
  const before = themeVerdict(EMBER_LIGHT_THEME).warnings
  const after = themeVerdict(terminal.theme).warnings
  const { added, gone, kept } = terminal.warningDiff

  assert.ok(before.length > 0 && after.length > 0)
  assert.equal(added.length + kept, after.length)
  assert.equal(gone.length + kept, before.length)
  assert.deepEqual(terminal.notes, ['ember-out has a terminal block, and this recolor did not change it.'])
  assert.equal(terminal.flatText, undefined)

  // clean-dark has no warnings; a dim text-muted adds some, each in full.
  const dimmed = recolorWith(CLEAN_THEME, undefined, { set: ['text-muted=#808080'] })
  const dimWarnings = themeVerdict(dimmed.theme).warnings

  assert.ok(dimWarnings.length > 0)
  assert.deepEqual(dimmed.warningDiff, { added: dimWarnings, gone: [], kept: 0 })
  assert.deepEqual(dimmed.notes, [])
  assert.equal(dimmed.flatText, undefined)
})

test('a base theme with Flat text gets the Flat text note on a Recolor that leaves it flat; a tiered one gets none', () => {
  const flatBase = { ...CLEAN_THEME, id: 'flat-base', colors: { ...CLEAN_THEME.colors, 'text-secondary': '#ffffff' } }
  const tiered = recolorWith(flatBase, undefined, { set: ['text-secondary=#d0d0d0'] })

  assert.match(recolorWith(flatBase, undefined, { set: ['accent=#4080ff'] }).flatText, /^Flat text: text-primary and text-secondary both paint #ffffff, /)
  assert.equal(tiered.flatText, undefined)
  assert.deepEqual(tiered.notes, [])
})

test('--from-theme on a colors-form base theme prints the copied line between wrote and the changed color roles', () => {
  const result = recolor(CLEAN, 'from-donor', ['--from-theme', NO_SECONDARY])

  assert.equal(result.status, 0, result.err)
  const printed = lines(result.out)

  assert.match(printed[0], /^wrote /)
  assert.match(printed[1], /^copied from colors-dark-no-secondary: text-secondary #[0-9a-f]{6}, text-muted #[0-9a-f]{6}$/)
  assert.equal(printed[2], 'changed 2 color roles:')
})

test('--from-theme on a colors-form base theme gives the colors form, the same theme as an edit file with the donor theme\'s values', () => {
  const from = recolorWith(CLEAN_THEME, undefined, { donor: donorOf(NO_SECONDARY) })
  const { id, pairs } = from.copied

  assert.equal(id, 'colors-dark-no-secondary')
  assert.deepEqual(pairs.map(([anchor]) => anchor), ['text-secondary', 'text-muted'])
  const [[, secondary], [, muted]] = pairs

  assert.match(secondary, /^#[0-9a-f]{6}$/)
  assert.match(muted, /^#[0-9a-f]{6}$/)
  assert.equal(from.theme.computed, undefined)
  assert.equal(JSON.stringify(from.theme), JSON.stringify(recolorWith(CLEAN_THEME, { 'text-secondary': secondary, 'text-muted': muted }).theme))
  assert.equal(from.unit, 'color role')
  assert.deepEqual(from.changes, [`text-secondary: #e6e6e6 -> ${secondary}`, `text-muted: #cccccc -> ${muted}`])
})

test('--dry-run on a colors-form base writes nothing and prints the real report under its first line', () => {
  const args = ['--set', 'text-secondary=#2a3550', '--set', 'git.added=#40c060']
  const real = recolor(EMBER_LIGHT, 'previewed', args)
  const dry = recolor(EMBER_LIGHT, 'previewed', [...args, '--dry-run'])

  assert.equal(real.status, 0, real.err)
  assert.equal(dry.status, 0, dry.err)
  assert.deepEqual(files(dry.dir), [])
  const printed = lines(dry.out)

  assert.equal(printed[0], DRY)
  assert.deepEqual(printed.slice(1), lines(real.out).filter(line => !line.startsWith('wrote ') && !line.startsWith('next: ')))
})

test('a colors-form base named by id is found in the user themes folder', () => {
  const data = newDataFolder()

  mkdirSync(join(data, 'themes'), { recursive: true })
  copyFileSync(EMBER_LIGHT, join(data, 'themes', 'ember-light.json'))
  const byId = recolor('ember-light', 'by-id', ['--set', 'text-muted=#5a6478', '--data', data])
  const byPath = recolor(EMBER_LIGHT, 'by-id', ['--set', 'text-muted=#5a6478'])

  assert.equal(byId.status, 0, byId.err)
  assert.equal(readFileSync(byId.path, 'utf8'), readFileSync(byPath.path, 'utf8'))
})
