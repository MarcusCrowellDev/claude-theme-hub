// Tests for scripts/color-map.mjs, run as a program: both commands, with and without a theme, the
// refusals and usage. The rules have their own tests in color-map-rules.test.mjs.
// Run: node --test tests/color-map.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { fixtureFile, jsonFile, newDataFolder, readJson, runScript, temp } from './script-kit.mjs'

const script = fileURLToPath(new URL('../scripts/color-map.mjs', import.meta.url))
const DARK = fixtureFile('computed-ok.json')

/** The printed text of a run that must succeed. */
function printed(...args) {
  const result = runScript(script, args)

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')

  return result.out
}

// ---- find ----

test('find prints the slots of both modes, the keys that set them, and what else each key changes', () => {
  const out = printed('find', 'side', 'bar', 'background')

  assert.ok(
    out.startsWith(
      [
        '1 match',
        '',
        'Side bar background [sidebar-ground]',
        '  dark: 80% gray-850 + 20% black',
        '    gray-850: set surface-1 or gray-850 alone',
        '  light: 50% gray-20 + 50% gray-10',
        '    gray-20: set surface-0 or gray-20 alone',
        '    gray-10: set surface-1 or gray-10 alone',
        '',
        'What else changes with each key:',
        '',
      ].join('\n'),
    ),
    out,
  )
  assert.match(out, /^ {2}surface-1 \(dark\), gray-850 alone \(dark\): \d+ more: Chat background; /m)
  assert.match(out, /^ {2}surface-0 \(light\), gray-20 alone \(light\): nothing else on the map$/m)
})

test('find takes its words in one argument too, and a color that is the same in both modes prints once', () => {
  assert.equal(printed('find', 'side bar background'), printed('find', 'side', 'bar', 'background'))
  assert.match(printed('find', 'usage ring'), /^ {2}dark and light: role-accent-fill\n {4}role-accent-fill: set accent or role-accent-fill alone$/m)
})

test('find names the keys that only move a slot along, whole or in part', () => {
  assert.match(printed('find', 'keyboard shortcut caps'), /gray-300: set gray-300 alone; moves in part with text-secondary, text-muted/)
  assert.match(printed('find', 'links in replies'), /role-accent-300: set role-accent-300 alone; moves with accent/)
})

test('find with a theme prints its mode only, and the hex of each element', () => {
  const theme = readJson(DARK)
  const out = printed('find', 'chat background', '--theme', DARK)

  assert.match(out, /^computed-ok: dark mode, computed form\n\n\d+ matches\n/)
  assert.ok(out.includes(`  dark: gray-850 ${theme.computed['gray-850']}\n    gray-850: set surface-1 or gray-850 alone\n`), out)
  assert.doesNotMatch(out, /light/)
})

test('find on a colors-form theme gives color roles only, and says when none sets the element alone', () => {
  const dark = fixtureFile('clean-dark.json')
  const link = printed('find', 'links in replies', '--theme', dark)

  assert.match(link, /colors form\nnote: this theme asks for more contrast/)
  assert.match(link, /role-accent-300: no key sets it alone; moves with accent$/m)
  assert.match(link, /^ {2}accent: \d+ more: /m, 'the key that moves it is the one to list')
  assert.match(printed('find', 'chat background', '--theme', dark), /gray-850: set surface-1$/m)
  assert.match(printed('find', 'tooltip text', '--theme', fixtureFile('ember-light.json')), /role-tooltip-fg: no key of this theme changes it/)
})

test('find on a light colors-form theme that gives surface-2 and surface-3 says to set both in one color', () => {
  const theme = readJson(fixtureFile('ember-light.json'))
  const path = jsonFile({ ...theme, colors: { ...theme.colors, 'surface-3': theme.colors['surface-2'] } }, 'both.json')

  assert.match(printed('find', 'message box background', '--theme', path), /gray-0: set surface-2 and surface-3 together, in one color/)
  assert.match(printed('find', 'message box background', '--theme', fixtureFile('ember-light.json')), /gray-0: set surface-2 or surface-3$/m)
})

test('find says why no key changes an element: the app, the codeTheme or the theme\'s own bubble color', () => {
  const themed = jsonFile({ ...readJson(DARK), codeTheme: 'github-dark' }, 'themed.json')

  assert.match(printed('find', 'send button'), /no key changes it: Claude's own orange/)
  assert.match(printed('find', 'side pane background', '--theme', themed), /not used in this theme: its codeTheme sets this color/)
  assert.match(printed('find', 'filter field background', '--theme', themed), / about #[0-9a-f]{6}$/m)
  assert.match(printed('find', 'your own messages bubble', '--theme', fixtureFile('ember-light.json')), /bubbles\.bg-user-message in the theme file sets it: #e1e8f2\. Recolor does not change that key\./)
  assert.match(printed('find', 'your own messages bubble'), /bubbles\.bg-user-message in the theme file changes it alone/)
})

test('find marks an element that no screenshot confirmed, and tells when a mod moved a color', () => {
  assert.match(printed('find', 'main button background'), /^Main button, its background \[main-button-ground\] - not confirmed on screen$/m)
  assert.doesNotMatch(printed('find', 'chat background'), /not confirmed/)
  const out = printed('find', 'bck cache reads', '--theme', fileURLToPath(new URL('../bundled-themes/github-light-default.json', import.meta.url)))

  assert.match(out, /applies while theme-hub publishes its colors/)
  assert.match(out, /note: bck moved accent from #0073ee toward text-primary, to reach 4\.5:1 on surface-0, surface-1, surface-2, surface-3/)
})

test('find with many matches leaves out what else changes, and with none lists the areas', () => {
  const many = printed('find', 'composer')

  assert.match(many, /To see what else a key changes, run: uses <key>\n$/)
  assert.doesNotMatch(many, /What else changes/)
  const none = printed('find', 'banana')

  assert.match(none, /^nothing on the map matches all of "banana"/)
  assert.match(none, /^ {2}holodeck: 10 elements$/m)
})

// ---- uses ----

test('uses prints the elements of a key by area, and marks what holds in one mode or in part', () => {
  const surface = printed('uses', 'surface-1')

  assert.match(surface, /^surface-1 sets gray-850 \(dark\) and gray-10 \(light\)\n\nsidebar:\n {2}Side bar background \[sidebar-ground\]\n/)
  assert.match(surface, /^ {2}Strip behind the pane tabs \[pane-tabs-ground\] \(dark\)$/m)
  assert.match(surface, /^See-through, with something behind them that changes: .*\bsidebar-row-hover\b/m)
  assert.match(surface, /^holodeck and bck can shift other colors too/m)
  const muted = printed('uses', 'text-muted')

  assert.match(muted, /\[shortcut-cap\] \(in part\)$/m)
  assert.match(printed('uses', 'surface-3'), /^bck can shift other colors too/m, 'holodeck does not check that surface')
  assert.doesNotMatch(muted, /can shift other colors/)
})

test('uses takes a role, a git color and a slot, and says when a slot changes nothing', () => {
  assert.match(printed('uses', 'git.added'), /^git\.added sets text-git-added\n[^]*\[diff-added\]/)
  assert.match(printed('uses', 'danger'), /\[danger-button-text\] - not confirmed on screen$/m)
  assert.equal(printed('uses', 'gray-820'), 'gray-820 sets that slot alone\nIt changes nothing on the map.\n')
})

test('uses with a theme prints the hex of each element', () => {
  const theme = readJson(DARK)

  assert.ok(printed('uses', 'surface-1', '--theme', DARK).includes(`  Chat background [chat-ground] ${theme.computed['gray-850']}\n`))
})

test('uses refuses a key that Recolor does not take, and a slot on a colors-form theme, with the keys it takes', () => {
  const unknown = runScript(script, ['uses', 'fill-accent'])
  const slot = runScript(script, ['uses', 'gray-200', '--theme', fixtureFile('clean-dark.json')])

  assert.deepEqual([unknown.status, unknown.out, slot.status, slot.out], [1, '', 1, ''])
  assert.match(unknown.err, /^color-map: "fill-accent" is not a key of Recolor\. The keys: surface-0, .*, or a slot by its name/)
  assert.match(slot.err, /^color-map: "gray-200" is not a key that this theme takes: it is in the colors form\. The keys: surface-0, .*git\.draft\.\n$/)
})

// ---- the theme argument and usage ----

test('an id is looked up in the data folder, and an unknown one is refused', () => {
  const data = newDataFolder()

  mkdirSync(join(data, 'themes'), { recursive: true })
  jsonFile({ ...readJson(DARK), id: 'mine' }, 'mine.json', join(data, 'themes'))
  assert.match(printed('find', 'chat background', '--theme', 'mine', '--data', data), /^mine: dark mode/)
  const unknown = runScript(script, ['find', 'chat background', '--theme', 'nobody', '--data', data])

  assert.deepEqual([unknown.status, unknown.out], [1, ''])
  assert.match(unknown.err, /^color-map: no theme "nobody"/)
})

test('a theme the app will not apply still prints, under a line that says so', () => {
  assert.match(printed('find', 'chat background', '--theme', fixtureFile('wont-paint.json')), /^errors: this theme has \d+ errors? and the app will not apply it$/m)
})

test('bad usage exits 64 with the usage text, and an id with no data folder is bad usage', () => {
  const cases = [
    [[], /^usage:/],
    [['paint', 'x'], /^unknown command "paint"\nusage:/],
    [['find'], /^give find one or more words/],
    [['find', ' '], /^give find one or more words/],
    [['uses'], /^give uses one key/],
    [['uses', 'accent', 'danger'], /^give uses one key/],
    [['find', 'x', '--mode', 'dark'], /^unknown option "--mode"/],
    [['find', 'chat', '--theme', 'mine'], /^give --data <folder>/],
  ]

  for (const [args, message] of cases) {
    const result = runScript(script, args)

    assert.equal(result.status, 64, args.join(' '))
    assert.equal(result.out, '')
    assert.match(result.err, message)
  }
})

test('the script writes no file', () => {
  const cwd = temp()

  for (const args of [['find', 'links'], ['uses', 'accent', '--theme', DARK]]) {
    assert.equal(runScript(script, args, { cwd }).status, 0)
  }
  assert.deepEqual(readdirSync(cwd), [])
})
