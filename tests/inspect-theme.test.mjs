// Tests for scripts/inspect-theme.mjs, run as a program with a temp data folder and a temp
// working folder. Run: node --test tests/inspect-theme.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file. Each test
// checks the report, the exit code and that nothing was written. The project path has a
// space, so every argument goes in an array.

import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildColors } from '../hooks/theme-build.js'
import { ratio } from '../hooks/theme-verdict.js'
import { bundled as bundledFile, bundledDir, fixtureFile, jsonFile, newDataFolder, readJson, runScript, temp } from './script-kit.mjs'

const script = fileURLToPath(new URL('../scripts/inspect-theme.mjs', import.meta.url))

// The gray stop each anchor paints, per mode (ANCHOR_STOPS in make-colors.js; written out here, not read from the script).
const STOPS = {
  dark: { 'surface-0': 900, 'surface-1': 850, 'surface-2': 830, 'surface-3': 800, 'text-primary': 50, 'text-secondary': 200, 'text-muted': 400 },
  light: { 'surface-0': 20, 'surface-1': 10, 'surface-2': 0, 'surface-3': 0, 'text-primary': 900, 'text-secondary': 600, 'text-muted': 400 },
}
const ROLES = ['accent', 'danger', 'success', 'warning', 'pro']
const GIT = ['added', 'removed', 'modified', 'merged', 'closed', 'conflicting', 'draft']
const BOM_ADVICE = 'the file starts with a byte order mark; save it as UTF-8 without BOM'

/** A fresh data folder whose user themes folder exists; answers `{ data, themes }`. */
function newData() {
  const data = newDataFolder()
  const themes = join(data, 'themes')

  mkdirSync(themes, { recursive: true })

  return { data, themes }
}

/** Every file path under `dir`, sorted. */
function tree(dir) {
  return readdirSync(dir, { recursive: true }).map(String).sort()
}

/** A run of `inspect` in a fresh working folder, with a data folder that holds nothing, unless they are given. */
const run = (args, { data = newDataFolder(), cwd = temp() } = {}) => runScript(script, [...args, '--data', data], { cwd })

const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
const contrast = (a, b) => `${ratio(rgb(a), rgb(b)).toFixed(2)}:1`

/** Writes `value` as JSON to `folder/name`; answers the path. */
const put = (folder, name, value) => jsonFile(value, name, folder)

/** The lines of one section: the titled block after `title`, up to the next unindented line. */
function section(out, title) {
  const lines = out.split('\n')
  const at = lines.findIndex(line => line === title)

  assert.ok(at >= 0, `a "${title}" line in:\n${out}`)
  const rest = lines.slice(at + 1)
  const end = rest.findIndex(line => !/^[* ] /.test(line))

  return end < 0 ? rest : rest.slice(0, end)
}

/** The header rows (id, label, mode, form), before the first section title. */
function header(out) {
  return out.split('\n').filter(line => /^[* ] (id|label|mode|form) /.test(line))
}

/** The row named `name` in `lines`, as `{ marked, cells }`; cells split on two or more spaces. */
function rowOf(lines, name) {
  const line = lines.find(item => item.slice(2).split(/ {2,}/)[0] === name)

  assert.ok(line, `a "${name}" row in:\n${lines.join('\n')}`)

  return { marked: line.startsWith('*'), cells: line.slice(2).trim().split(/ {2,}/).slice(1), line }
}

const TITLES = { anchors: 'anchors (stop, painted hex):', roles: 'roles (painted fill):', git: 'git (painted text):', contrast: 'contrast on surface-0:' }

// ---- both forms print every row ----

test('a computed-form theme prints its id, label, mode, form, anchors, roles, git colors and contrasts', () => {
  const path = fixtureFile('computed-ok.json')
  const theme = readJson(path)
  const painted = buildColors(theme).inputs[theme.mode]
  const result = run([path])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')
  const top = header(result.out).map(line => line.slice(2).split(/ {2,}/))

  assert.deepEqual(top, [['id', 'computed-ok'], ['label', 'Computed Copy'], ['mode', 'dark'], ['form', 'computed']])
  const anchors = section(result.out, TITLES.anchors)

  assert.equal(anchors.length, 7)
  for (const [anchor, stop] of Object.entries(STOPS.dark)) {
    assert.equal(rowOf(anchors, anchor).cells[0], `gray-${stop} ${theme.computed[`gray-${stop}`].toLowerCase()}`, anchor)
  }
  const roles = section(result.out, TITLES.roles)

  assert.equal(roles.length, 5)
  for (const role of ROLES) {
    assert.equal(rowOf(roles, role).cells[0], painted[`role-${role}-fill`].toLowerCase(), role)
  }
  const git = section(result.out, TITLES.git)

  assert.equal(git.length, 7)
  for (const name of GIT) {
    assert.equal(rowOf(git, name).cells[0], painted[`text-git-${name}`].toLowerCase(), name)
  }
  const ratios = section(result.out, TITLES.contrast)

  assert.equal(ratios.length, 3)
  for (const text of ['text-primary', 'text-secondary', 'text-muted']) {
    assert.equal(rowOf(ratios, text).cells[0], contrast(painted[`gray-${STOPS.dark[text]}`], painted['gray-900']), text)
  }
})

test('a colors-form theme prints every row with the painted values, and a light theme its own stops', () => {
  for (const [path, mode] of [[fixtureFile('clean-dark.json'), 'dark'], [fixtureFile('ember-light.json'), 'light']]) {
    const theme = readJson(path)
    const painted = buildColors(theme).inputs[mode]
    const result = run([path])

    assert.equal(result.status, 0, result.err)
    assert.deepEqual(header(result.out).map(line => line.slice(2).split(/ {2,}/)), [['id', theme.id], ['label', theme.label], ['mode', mode], ['form', 'colors']])
    const anchors = section(result.out, TITLES.anchors)

    for (const [anchor, stop] of Object.entries(STOPS[mode])) {
      assert.equal(rowOf(anchors, anchor).cells[0], `gray-${stop} ${painted[`gray-${stop}`].toLowerCase()}`, anchor)
    }
    for (const anchor of ['surface-0', 'text-primary', 'text-secondary', 'text-muted']) {
      assert.equal(rowOf(anchors, anchor).cells[0].split(' ')[1], theme.colors[anchor].toLowerCase(), `${anchor} paints the color the file gives`)
    }
    const roles = section(result.out, TITLES.roles)

    for (const role of ROLES) {
      assert.equal(rowOf(roles, role).cells[0], painted[`role-${role}-fill`].toLowerCase(), role)
    }
    const git = section(result.out, TITLES.git)

    for (const name of GIT) {
      assert.equal(rowOf(git, name).cells[0], painted[`text-git-${name}`].toLowerCase(), name)
    }
    const ratios = section(result.out, TITLES.contrast)

    for (const text of ['text-primary', 'text-secondary', 'text-muted']) {
      assert.equal(rowOf(ratios, text).cells[0], contrast(painted[`gray-${STOPS[mode][text]}`], painted[`gray-${STOPS[mode]['surface-0']}`]), `${mode} ${text}`)
    }
  }
})

test('a theme with upper-case hexes prints its anchors, role fills and git colors in lower case, and compares equal to its lower-case twin', () => {
  // A different hex in every slot, each with letters, so a wrong slot or a kept capital shows.
  const theme = readJson(fixtureFile('computed-ok.json'))
  const lower = Object.fromEntries(Object.keys(theme.computed).map((slot, at) => [slot, `#abcd${at.toString(16).padStart(2, '0')}`]))
  const upper = Object.fromEntries(Object.entries(lower).map(([slot, hex]) => [slot, `#${hex.slice(1).toUpperCase()}`]))
  const folder = temp()
  const shouted = put(folder, 'shouted.json', { ...theme, computed: upper })
  const result = run([shouted])
  const rows = title => section(result.out, title).map(line => line.trim().split(/ {2,}/))

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(rows(TITLES.anchors), Object.entries(STOPS.dark).map(([anchor, stop]) => [anchor, `gray-${stop} ${lower[`gray-${stop}`]}`]))
  assert.deepEqual(rows(TITLES.roles), ROLES.map(role => [role, lower[`role-${role}-fill`]]))
  assert.deepEqual(rows(TITLES.git), GIT.map(name => [name, lower[`text-git-${name}`]]))
  const pair = run([shouted, put(folder, 'quiet.json', { ...theme, computed: lower })])

  assert.equal(pair.status, 0, pair.err)
  assert.doesNotMatch(pair.out, /^\*/m)
})

test('the git rows follow the order of the schema\'s git keys, whatever order the theme file holds its slots in', () => {
  const theme = readJson(fixtureFile('computed-ok.json'))
  const reversed = Object.fromEntries(Object.entries(theme.computed).reverse())
  const result = run([put(temp(), 'reversed.json', { ...theme, computed: reversed })])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(section(result.out, TITLES.git).map(line => line.trim().split(/ {2,}/)[0]), GIT)
})

// ---- Flat text ----

test('inspect catppuccin-mocha, with the Mocha fixture in the user themes folder, shows its text anchors as #cdd6f4 and the Flat text note', () => {
  const { data, themes } = newData()

  put(themes, 'catppuccin-mocha.json', readJson(fixtureFile('catppuccin-mocha.json')))
  const result = run(['catppuccin-mocha'], { data })

  assert.equal(result.status, 0, result.err)
  const anchors = section(result.out, TITLES.anchors)

  for (const text of ['text-primary', 'text-secondary', 'text-muted']) {
    assert.match(rowOf(anchors, text).cells[0], / #cdd6f4$/, text)
  }
  const notes = result.out.split('\n').filter(line => line.startsWith('note: '))

  assert.equal(notes.length, 1)
  assert.match(notes[0], /Flat text/)
  assert.match(notes[0], /#cdd6f4/)
  assert.match(notes[0], /Dim thinking text/)
  assert.match(notes[0], /theme-maker/)
})

test('a theme with tiered text prints no Flat text note, and a Flat text note ignores the case of the hex', () => {
  const tiered = run([fixtureFile('clean-dark.json')])

  assert.equal(tiered.status, 0, tiered.err)
  assert.doesNotMatch(tiered.out, /Flat text/)
  assert.doesNotMatch(tiered.out, /^note:/m)
  const mocha = readJson(fixtureFile('catppuccin-mocha.json'))
  const folder = temp()

  // text-secondary (gray-200) in capitals, text-primary (gray-50) as it is: still flat.
  mocha.computed['gray-200'] = mocha.computed['gray-50'].toUpperCase()
  const shouted = run([put(folder, 'shouted.json', mocha)])

  assert.equal(shouted.status, 0, shouted.err)
  assert.match(shouted.out, /Flat text/)
})

test('the Flat text note names a text-primary given in capitals in lower case, and text-muted does not matter', () => {
  const folder = temp()
  const mocha = readJson(fixtureFile('catppuccin-mocha.json'))

  // text-primary (gray-50) in capitals, text-secondary (gray-200) as it is.
  mocha.computed['gray-50'] = '#CDD6F4'
  const flat = run([put(folder, 'flat.json', mocha)])

  assert.equal(flat.status, 0, flat.err)
  assert.match(flat.out, /^note: Flat text: text-primary and text-secondary both paint #cdd6f4,/m)
  const tiered = readJson(fixtureFile('computed-ok.json'))

  // text-muted (gray-400) paints text-primary's color; text-secondary keeps its own.
  tiered.computed['gray-400'] = tiered.computed['gray-50']
  const result = run([put(folder, 'tiered.json', tiered)])

  assert.equal(result.status, 0, result.err)
  assert.doesNotMatch(result.out, /Flat text/)
})

// ---- two themes ----

test('two themes print side by side: a differing row is marked, an equal row is not', () => {
  const clean = readJson(fixtureFile('clean-dark.json'))
  const folder = temp()
  const other = { ...clean, id: 'clean-dark-teal', label: 'Clean Dark Teal', colors: { ...clean.colors, accent: '#2a9d8f' } }
  const result = run([fixtureFile('clean-dark.json'), put(folder, 'clean-dark-teal.json', other)])

  assert.equal(result.status, 0, result.err)
  const marked = result.out.split('\n').filter(line => line.startsWith('* '))

  assert.equal(marked.length, 1, result.out)
  const roles = section(result.out, TITLES.roles)
  const accent = rowOf(roles, 'accent')

  assert.equal(accent.marked, true)
  assert.equal(accent.cells.length, 2)
  assert.notEqual(accent.cells[0], accent.cells[1])
  assert.equal(rowOf(roles, 'danger').marked, false)
  assert.equal(rowOf(roles, 'danger').cells.length, 2)
  assert.equal(rowOf(section(result.out, TITLES.anchors), 'surface-0').marked, false)
  assert.equal(rowOf(section(result.out, TITLES.contrast), 'text-muted').marked, false)
  assert.deepEqual(rowOf(header(result.out), 'id').cells, ['clean-dark', 'clean-dark-teal'])
})

test('the same theme twice marks no row', () => {
  const result = run([fixtureFile('clean-dark.json'), fixtureFile('clean-dark.json')])

  assert.equal(result.status, 0, result.err)
  assert.doesNotMatch(result.out, /^\* /m)
})

test('two themes of different modes print, each column with its own stops', () => {
  const result = run([fixtureFile('clean-dark.json'), fixtureFile('ember-light.json')])

  assert.equal(result.status, 0, result.err)
  const anchors = section(result.out, TITLES.anchors)
  const first = rowOf(anchors, 'surface-0')

  assert.match(first.cells[0], /^gray-900 #/)
  assert.match(first.cells[1], /^gray-20 #/)
  assert.equal(first.marked, true)
  assert.match(rowOf(anchors, 'text-primary').cells[0], /^gray-50 #/)
  assert.match(rowOf(anchors, 'text-primary').cells[1], /^gray-900 #/)
  assert.deepEqual(rowOf(header(result.out), 'mode').cells, ['dark', 'light'])
})

test('two themes print the Flat text note of the theme that has it, once, naming it', () => {
  const { data, themes } = newData()

  put(themes, 'catppuccin-mocha.json', readJson(fixtureFile('catppuccin-mocha.json')))
  const result = run(['catppuccin-mocha', fixtureFile('clean-dark.json')], { data })

  assert.equal(result.status, 0, result.err)
  const notes = result.out.split('\n').filter(line => line.startsWith('note: '))

  assert.equal(notes.length, 1)
  assert.match(notes[0], /catppuccin-mocha/)
  assert.match(notes[0], /Flat text/)
})

// ---- lookup: path or id ----

test('an id in the user themes folder wins over the same bundled id', () => {
  const { data, themes } = newData()
  const bundled = readJson(bundledFile('catppuccin-latte.json'))

  put(themes, 'catppuccin-latte.json', { ...bundled, label: 'User Latte' })
  const mine = run(['catppuccin-latte'], { data })

  assert.equal(mine.status, 0, mine.err)
  assert.deepEqual(rowOf(header(mine.out), 'label').cells, ['User Latte'])
  const plain = run(['catppuccin-latte'])

  assert.equal(plain.status, 0, plain.err)
  assert.deepEqual(rowOf(header(plain.out), 'label').cells, [bundled.label])
  assert.equal(run(['catppuccin-mocha']).status, 0, 'a bundled id with no user copy')
})

test('an unknown id exits 1 naming the user folder and the bundled folder, and prints no report', () => {
  const { data, themes } = newData()
  const result = run(['no-such-theme'], { data })

  assert.equal(result.status, 1)
  assert.equal(result.out, '')
  assert.ok(result.err.includes('no-such-theme'), result.err)
  assert.ok(result.err.includes(themes), result.err)
  assert.ok(result.err.replace(/\//g, '\\').toLowerCase().includes(bundledDir.replace(/\//g, '\\').toLowerCase().replace(/\\$/, '')), result.err)
})

test('a path with no file exits 1 naming the path, and a .json name with no separator counts as a path', () => {
  const missing = join(temp(), 'nothing-here.json')
  const result = run([missing])

  assert.equal(result.status, 1)
  assert.equal(result.out, '')
  assert.ok(result.err.includes(missing), result.err)
  const bare = run(['nothing-here.json'])

  assert.equal(bare.status, 1)
  assert.ok(bare.err.includes('nothing-here.json'), bare.err)
  assert.doesNotMatch(bare.err, /themes folder/)
  const second = run([fixtureFile('clean-dark.json'), missing])

  assert.equal(second.status, 1, 'the second theme is checked too')
  assert.ok(second.err.includes(missing), second.err)
})

test('an id is looked up as <id>.json, so a theme file whose name differs from its id is found by its file name', () => {
  const { data, themes } = newData()

  put(themes, 'renamed.json', readJson(fixtureFile('clean-dark.json')))
  const result = run(['renamed'], { data })

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(rowOf(header(result.out), 'id').cells, ['clean-dark'])
})

// ---- broken themes ----

test('a theme with Verdict errors whose colors build prints, exit 0, with a line that says it has errors', () => {
  const result = run([fixtureFile('wont-paint.json')])

  assert.equal(result.status, 0, result.err)
  assert.match(result.out, /^errors: this theme has \d+ errors?/m)
  const lines = section(result.out, TITLES.anchors)

  assert.equal(lines.length, 7)
  assert.equal(section(result.out, TITLES.git).length, 7)
  assert.equal(run([fixtureFile('clean-dark.json')]).out.includes('this theme has'), false, 'a clean theme has no such line')
})

test('bad JSON, a schema error and colors that cannot be built exit 1, with the path and the reason on stderr and no report', () => {
  const cases = [
    ['bad-json.json', /not valid JSON/],
    ['computed-bad-value.json', /computed-bad-value\.json cannot be painted:\n {2}computed\.gray-100 must be six-digit hex/],
    ['make-colors-throws.json', /make-colors-throws\.json cannot be painted:\n {2}makeColors refused the colors/],
  ]

  for (const [name, reason] of cases) {
    const result = run([fixtureFile(name)])

    assert.equal(result.status, 1, name)
    assert.equal(result.out, '', name)
    assert.ok(result.err.includes(name), `${name}: ${result.err}`)
    assert.match(result.err, reason, name)
  }
})

test('a missing theme file, and a folder given as one, exit 1 with the message of the read and no report', () => {
  const folder = temp()
  const missing = join(folder, 'no-such-file.json')
  const cases = [
    [missing, `inspect-theme: the theme file ${missing} does not exist\n`],
    [folder, `inspect-theme: cannot read the theme file ${folder}: EISDIR: illegal operation on a directory, read\n`],
  ]

  for (const [path, message] of cases) {
    const result = run([path])

    assert.equal(result.status, 1, path)
    assert.equal(result.err, message)
    assert.equal(result.out, '', path)
  }
})

test('a theme file that starts with a byte order mark exits 1 with the advice on stderr, no report and nothing written', () => {
  const folder = temp()
  const path = join(folder, 'marked.json')

  writeFileSync(path, `\uFEFF${readFileSync(fixtureFile('clean-dark.json'), 'utf8')}`)
  const result = run([path])

  assert.equal(result.status, 1)
  assert.equal(result.err, `inspect-theme: the theme file ${path} is not valid JSON: ${BOM_ADVICE}\n`)
  assert.equal(result.out, '')
  assert.deepEqual([tree(folder), tree(result.cwd)], [['marked.json'], []])
})

// ---- usage ----

test('no argument, three arguments and an unknown option: usage on stderr, exit 64, no report', () => {
  const file = fixtureFile('clean-dark.json')

  for (const args of [[], [file, file, file], [file, '--verbose'], ['--dry-run']]) {
    const result = run(args)

    assert.equal(result.status, 64, args.join(' '))
    assert.equal(result.out, '')
    assert.match(result.err, /usage: node inspect-theme\.mjs <theme> \[<other theme>\] --data <folder>/)
  }
})

test('an id with no --data, an empty one or a relative one exits 64, and a path needs no --data', () => {
  const cases = [
    [[], /^give --data <folder>, theme-hub's data folder\nusage: /],
    [['--data', ''], /^--data takes the full path of theme-hub's data folder, not ""\nusage: /],
    [['--data', 'some-folder'], /^--data takes the full path of theme-hub's data folder, not "some-folder"\nusage: /],
  ]

  for (const [extra, message] of cases) {
    const result = runScript(script, ['catppuccin-latte', ...extra])

    assert.equal(result.status, 64, extra.join(' '))
    assert.equal(result.out, '')
    assert.match(result.err, message)
  }
  assert.equal(runScript(script, [fixtureFile('clean-dark.json')]).status, 0)
})

// ---- read-only ----

test('the script writes no file: the data folder and the working folder hold what they held', () => {
  const { data, themes } = newData()

  put(themes, 'catppuccin-mocha.json', readJson(fixtureFile('catppuccin-mocha.json')))
  const cwd = temp()
  const before = [tree(data), tree(cwd)]

  for (const args of [['catppuccin-mocha'], [fixtureFile('clean-dark.json'), 'catppuccin-mocha'], ['no-such-theme'], [fixtureFile('wont-paint.json')], []]) {
    run(args, { data, cwd })
  }
  assert.deepEqual([tree(data), tree(cwd)], before)
})
