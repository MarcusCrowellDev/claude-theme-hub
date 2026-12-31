// Tests for Import and Convert: their rules in scripts/import-rules.mjs, and the command line,
// files and report of scripts/import-theme.mjs, on the library themes of the fixtures.
// Run: node --test tests/import-theme.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.
//
// A test of a rule calls importTheme or convertTheme in this process, through importOf, imported
// or convertOf, and checks the theme, the data beside it or the Refusal. A test starts the
// script, through run, only when it checks the script's own work: arguments and usage, the
// library search, the check of a library name as an id, file faults and byte order marks, when
// the output path is checked, --force, the bundled themes folder, the default folders, the
// report's lines, all of list, one run of each command that writes, and the real Validator on
// files the script wrote. import-rules.test.mjs tests the split between the two.

import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildColors } from '../hooks/theme-build.js'
import { ANCHOR_STOPS, checkThemeFile } from '../hooks/theme-schema.js'
import { themeVerdict } from '../hooks/theme-verdict.js'
import { convertTheme, importTheme } from '../scripts/import-rules.mjs'
import { importInput } from './import-kit.mjs'
import { bundled, files, fixtureFile, jsonFile, library, newDataFolder, readJson, refusal, runScript, temp, validator } from './script-kit.mjs'

const script = fileURLToPath(new URL('../scripts/import-theme.mjs', import.meta.url))

const BOM_ADVICE = 'the file starts with a byte order mark; save it as UTF-8 without BOM'

/** A run of the importer; `options` are those of `runScript`. */
const run = (args, options) => runScript(script, args, options)

/** What `importTheme` answers for a theme of the fixture library; `changes` are those of `importInput`. */
const importOf = (name, changes) => importTheme(importInput(name, changes))

/** The computed-form theme an Import of a fixture library theme gives, new on each call, as `patch` changes it. */
const imported = (name, patch = theme => theme) => patch(importOf(name).theme)

/** What `convertTheme` answers for a parsed theme; with no `label` it makes its own. */
const convertOf = (theme, id, label) => convertTheme({ path: 'given.json', theme, id, label })

const familyPath = (root, family, name) => join(root, 'themes', family, name)

/** The slots, `codeTheme` and `contrast` of a fixture theme, parsed by the test itself. */
function lookOf(family, name) {
  const text = readFileSync(join(familyPath(library, family, name), 'hooks', 'register.ts'), 'utf8').replace(/\r\n/g, '\n')
  const cut = text.slice(text.indexOf('const LOOK: ThemeSetArgs = ') + 'const LOOK: ThemeSetArgs = '.length, text.indexOf('\n\nexport const register'))

  return JSON.parse(cut.replace('{ colors:', '{ "colors":')).colors
}

const pluginOf = (family, name) => readJson(join(familyPath(library, family, name), '.claude-plugin', 'plugin.json'))
const terminalOf = (family, name) => readJson(join(familyPath(library, family, name), 'themes', `${name}.json`))

// The single-mode library themes that import cleanly (github-auto has two modes and is refused).
const SINGLE_MODE = [
  { family: 'community', name: 'night-coder-ember', mode: 'dark', codeTheme: undefined, base: 'dark' },
  { family: 'catppuccin', name: 'catppuccin-latte', mode: 'light', codeTheme: 'catppuccin-latte', base: 'light' },
  { family: 'github', name: 'github-light-colorblind', mode: 'light', codeTheme: 'github-light-colorblind', base: 'light-daltonized' },
]

// The ones of those that convert cleanly (night-coder-ember is refused).
const CONVERTIBLE = ['catppuccin-latte', 'github-light-colorblind']

test('no command, an unknown command or option, a missing id or value: usage on stderr, exit 64, nothing written', () => {
  const out = temp()
  const cases = [
    [],
    ['frobnicate'],
    ['import'],
    ['import', 'a', 'b'],
    ['import', 'night-coder-ember', '--fix'],
    ['import', 'night-coder-ember', '--id'],
    ['import', 'night-coder-ember', '--out'],
    ['import', 'night-coder-ember', '--out', '--force'],
    ['convert', fixtureFile('computed-ok.json')],
    ['convert', fixtureFile('computed-ok.json'), '--id', 'x', '--library', library],
    ['convert', fixtureFile('computed-ok.json'), '--id', 'x', '--label'],
    ['list', 'a', 'b'],
    ['list', '--fix'],
    ['list', '--id', 'x'],
    ['list', '--force'],
    ['list', '--library'],
  ]

  for (const args of cases) {
    const result = run([...args, ...(args.includes('--out') ? [] : ['--out', out])])

    assert.equal(result.status, 64, JSON.stringify(args))
    assert.match(result.err, /usage:\n {2}node import-theme\.mjs import/, JSON.stringify(args))
    assert.match(result.err, /\n {2}node import-theme\.mjs convert [^\n]*\n {2}node import-theme\.mjs list \[filter\] --data <folder> \[--library <folder>\] \[--out <folder>\]\n$/, JSON.stringify(args))
    assert.equal(result.out, '')
  }
  assert.deepEqual(files(out), [])
})

for (const { family, name, mode, codeTheme, base } of SINGLE_MODE) {
  test(`an Import of ${name} gives a computed-form ${mode} theme with its slots, terminal block and source`, () => {
    const { theme } = importOf(name)
    const look = lookOf(family, name)
    const plugin = pluginOf(family, name)
    const terminal = terminalOf(family, name)

    assert.equal(theme.schema, 1)
    assert.equal(theme.id, name)
    assert.equal(theme.label, look.label)
    assert.equal(theme.mode, mode)
    assert.equal(theme.description, plugin.description)
    assert.equal(theme.author, plugin.author.name)
    assert.equal(theme.source, `claude-themes-library/${name}@${plugin.version}`)
    assert.equal(Object.keys(theme.computed).length, 101)
    assert.deepEqual(theme.computed, look.inputs[mode])
    assert.equal(theme.codeTheme, codeTheme)
    assert.equal(theme.contrast, undefined)
    assert.equal(theme.colors, undefined)
    assert.equal(theme.terminal.base, base)
    assert.equal(Object.keys(theme.terminal.overrides).length, 47)
    assert.deepEqual(theme.terminal, { base: terminal.base, overrides: terminal.overrides })
    assert.equal('name' in theme.terminal, false)
    assert.deepEqual(Object.keys(theme), ['schema', 'id', 'label', 'mode', 'description', 'author', 'source', 'computed', ...(codeTheme === undefined ? [] : ['codeTheme']), 'terminal'])
    assert.deepEqual(checkThemeFile(theme, name), [])
  })
}

test('an Import that writes exits 0 with nothing on stderr: one file with the new theme, and the wrote line', () => {
  const out = temp()
  const result = run(['import', 'catppuccin-latte', '--id', 'latte-copy', '--library', library, '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')
  assert.deepEqual(files(out), ['latte-copy.json'])
  assert.equal(result.out.split('\n')[0], `wrote ${join(out, 'latte-copy.json')}`)
  assert.deepEqual(readJson(join(out, 'latte-copy.json')), importOf('catppuccin-latte', { id: 'latte-copy' }).theme)
})

test('the Validator accepts what Import and Convert wrote: exit 0 or 2, never 1', () => {
  const out = temp()

  for (const { name } of SINGLE_MODE) {
    assert.equal(run(['import', name, '--library', library, '--out', out]).status, 0, name)
  }
  for (const name of CONVERTIBLE) {
    assert.equal(run(['convert', join(out, `${name}.json`), '--id', `${name}-edit`, '--out', out]).status, 0, name)
  }
  const result = runScript(validator, [out, '--check-name'])

  assert.ok(result.status === 0 || result.status === 2, result.out)
  assert.match(result.out, /Checked 5 files: 0 invalid/)
})

test('an Import of night-coder-ember gives the same theme as the bundled copy', () => {
  assert.deepEqual(imported('night-coder-ember'), readJson(fixtureFile('night-coder-ember.json')))
})

test('an Import of a CRLF register.ts with a contrast key in LOOK: contrast is copied, line endings do not matter', () => {
  const { path, text } = importInput('night-coder-ember').register

  assert.ok(text.includes('\n  }\n} }'), 'the fixture ends its LOOK as expected')
  const edited = text.replace('\n  }\n} }', '\n  },\n  "contrast": "more"\n} }').replace(/\n/g, '\r\n')
  const { theme } = importOf('night-coder-ember', { register: { path, text: edited } })

  assert.equal(theme.contrast, 'more')
  assert.deepEqual(theme.computed, lookOf('community', 'night-coder-ember').inputs.dark)
})

test('an Import of a dark theme takes the code theme of its dark mode', () => {
  const { path, text } = importInput('night-coder-ember').register
  const edited = text.replace('{ colors: {', '{ colors: { "codeTheme": { "light": "day-code", "dark": "night-code" },')

  assert.notEqual(edited, text)
  assert.equal(importOf('night-coder-ember', { register: { path, text: edited } }).theme.codeTheme, 'night-code')
})

test('a theme with no terminal file imports without a terminal block, and the notes say so', () => {
  const { theme, notes } = importOf('night-coder-ember', { terminal: undefined })

  assert.equal(notes.length, 1)
  assert.match(notes[0], /^night-coder-ember has no terminal theme file/)
  assert.equal('terminal' in theme, false)
})

test('an Import of a theme with no terminal file prints the note that says so', () => {
  const root = temp()
  const out = temp()
  const folder = familyPath(root, 'community', 'night-coder-ember')

  cpSync(familyPath(library, 'community', 'night-coder-ember'), folder, { recursive: true })
  rmSync(join(folder, 'themes'), { recursive: true })
  const result = run(['import', 'night-coder-ember', '--library', root, '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.match(result.out, /note: night-coder-ember has no terminal theme file/)
})

test('a terminal file that is not JSON is refused and nothing is written', () => {
  const root = temp()
  const out = temp()
  const folder = familyPath(root, 'community', 'night-coder-ember')

  cpSync(familyPath(library, 'community', 'night-coder-ember'), folder, { recursive: true })
  writeFileSync(join(folder, 'themes', 'night-coder-ember.json'), '{ nope')
  const result = run(['import', 'night-coder-ember', '--library', root, '--out', out])

  assert.equal(result.status, 1)
  assert.match(result.err, /the terminal theme .*is not valid JSON/)
  assert.deepEqual(files(out), [])
})

test('a register.ts that starts with a byte order mark is refused as a file import cannot read, and nothing is written', () => {
  const root = temp()
  const out = temp()
  const folder = familyPath(root, 'community', 'night-coder-ember')

  cpSync(familyPath(library, 'community', 'night-coder-ember'), folder, { recursive: true })
  const registerPath = join(folder, 'hooks', 'register.ts')

  writeFileSync(registerPath, `\uFEFF${readFileSync(registerPath, 'utf8')}`)
  const result = run(['import', 'night-coder-ember', '--library', root, '--out', out])

  assert.equal(result.status, 1)
  assert.equal(result.err, `import-theme: cannot read the theme file ${registerPath}: ${BOM_ADVICE}\n`)
  assert.equal(result.out, '')
  assert.deepEqual(files(out), [])
})

test('a plugin manifest that is missing or is not JSON is refused under that name, and nothing is written', () => {
  const cases = [
    [path => rmSync(path), path => `import-theme: the plugin manifest ${path} does not exist\n`],
    [path => writeFileSync(path, '{ nope'), path => `import-theme: the plugin manifest ${path} is not valid JSON: `],
  ]

  for (const [edit, opening] of cases) {
    const root = temp()
    const out = temp()
    const folder = familyPath(root, 'community', 'night-coder-ember')

    cpSync(familyPath(library, 'community', 'night-coder-ember'), folder, { recursive: true })
    const path = join(folder, '.claude-plugin', 'plugin.json')

    edit(path)
    const result = run(['import', 'night-coder-ember', '--library', root, '--out', out])

    assert.equal(result.status, 1)
    assert.ok(result.err.startsWith(opening(path)), result.err)
    assert.equal(result.out, '')
    assert.deepEqual(files(out), [])
  }
})

test('a plugin manifest or a terminal theme that starts with a byte order mark is refused with the advice, and nothing is written', () => {
  const cases = [
    ['the plugin manifest', ['.claude-plugin', 'plugin.json']],
    ['the terminal theme', ['themes', 'night-coder-ember.json']],
  ]

  for (const [what, parts] of cases) {
    const root = temp()
    const out = temp()
    const folder = familyPath(root, 'community', 'night-coder-ember')

    cpSync(familyPath(library, 'community', 'night-coder-ember'), folder, { recursive: true })
    const path = join(folder, ...parts)

    writeFileSync(path, `\uFEFF${readFileSync(path, 'utf8')}`)
    const result = run(['import', 'night-coder-ember', '--library', root, '--out', out])

    assert.equal(result.status, 1, what)
    assert.equal(result.err, `import-theme: ${what} ${path} is not valid JSON: ${BOM_ADVICE}\n`)
    assert.equal(result.out, '')
    assert.deepEqual(files(out), [])
  }
})

test('a library name that is not a theme id needs --id', () => {
  const root = temp()
  const folder = familyPath(root, 'community', '3024-night')

  cpSync(familyPath(library, 'catppuccin', 'catppuccin-latte'), folder, { recursive: true })
  cpSync(join(folder, 'themes', 'catppuccin-latte.json'), join(folder, 'themes', '3024-night.json'))
  rmSync(join(folder, 'themes', 'catppuccin-latte.json'))
  const out = temp()
  const refused = run(['import', '3024-night', '--library', root, '--out', out])

  assert.equal(refused.status, 1)
  assert.match(refused.err, /"3024-night" is not a valid theme id .*pass --id <id>/)
  assert.deepEqual(files(out), [])
  const result = run(['import', '3024-night', '--id', 'night-3024', '--library', root, '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(files(out), ['night-3024.json'])
})

test('an Import under another id keeps the library name in the source, and refuses an id the schema rejects', () => {
  const { theme } = importOf('catppuccin-latte', { name: '3024-night', id: 'night-3024' })

  assert.equal(theme.id, 'night-3024')
  assert.match(theme.source, /^claude-themes-library\/3024-night@/)
  assert.deepEqual(checkThemeFile(theme, 'night-3024'), [])
  assert.match(refusal(() => importOf('night-coder-ember', { id: 'Bad Id' })), /^the imported theme could not be built:\n {2}id /)
})

test('github-auto, with two modes, is refused', () => {
  assert.match(refusal(() => importOf('github-auto')), /github-auto has a light and a dark mode/)
})

test('the refusal of a two-mode theme names only the single-mode sibling whose folder exists', () => {
  const root = temp()

  cpSync(familyPath(library, 'github', 'github-auto'), familyPath(root, 'github', 'github-auto'), { recursive: true })
  mkdirSync(familyPath(root, 'github', 'github-light-default'), { recursive: true })
  const out = temp()
  const one = run(['import', 'github-auto', '--library', root, '--out', out])

  assert.equal(one.status, 1)
  assert.match(one.err, /instead: github-light-default \(light\)\./)
  assert.doesNotMatch(one.err, /github-dark-default/)
  assert.deepEqual(files(out), [])
})

test('the refusal names the single-mode siblings of codeTheme, but only those the library holds', () => {
  const refusalWith = held => refusal(() => importOf('github-auto', { isInLibrary: name => held.includes(name) }))
  const alone = refusalWith([])

  assert.match(alone, /no single-mode theme to import/)
  assert.doesNotMatch(alone, /github-light-default|github-dark-default/)
  assert.match(refusalWith(['github-light-default', 'github-dark-default']), /instead: github-light-default \(light\) or github-dark-default \(dark\)\./)
})

test('an unknown name, a name that is not an id, and a library with no themes folder: exit 1, nothing written', () => {
  const out = temp()

  for (const [name, lib, message] of [
    ['no-such-theme', library, /no theme named "no-such-theme"/],
    ['..', library, /no theme named "\.\."/],
    ['Night-Coder-Ember', library, /no theme named/],
    ['night-coder-ember', temp(), /no themes folder/],
  ]) {
    const result = run(['import', name, '--library', lib, '--out', out])

    assert.equal(result.status, 1, name)
    assert.match(result.err, message)
    assert.equal(result.out, '')
  }
  assert.deepEqual(files(out), [])
})

test('the same name in two families is refused, naming both folders', () => {
  const root = temp()

  for (const family of ['community', 'other']) {
    cpSync(familyPath(library, 'community', 'night-coder-ember'), familyPath(root, family, 'night-coder-ember'), { recursive: true })
  }
  const result = run(['import', 'night-coder-ember', '--library', root, '--out', temp()])

  assert.equal(result.status, 1)
  assert.match(result.err, /more than one theme is named "night-coder-ember"/)
  assert.match(result.err, /community/)
  assert.match(result.err, /other/)
})

test('a register.ts with no LOOK object, a LOOK that is not JSON, and a manifest with no version are refused', () => {
  const { path, text } = importInput('night-coder-ember').register
  const cases = [
    [{ register: { path, text: 'export const register = () => {}\n' } }, /no "const LOOK/],
    [{ register: { path, text: text.replace('"v": 1,', '"v": 1 "oops"') } }, /is not JSON once "colors" is quoted/],
    [{ manifest: { name: 'night-coder-ember' } }, /has no version/],
  ]

  for (const [changes, message] of cases) {
    assert.match(refusal(() => importOf('night-coder-ember', changes)), message)
  }
})

test('an existing file is not replaced without --force, and --force replaces it', () => {
  const out = temp()
  const target = join(out, 'night-coder-ember.json')

  writeFileSync(target, '{"mine":true}\n')
  const refused = run(['import', 'night-coder-ember', '--library', library, '--out', out])

  assert.equal(refused.status, 1)
  assert.match(refused.err, /already exists; pass --force/)
  assert.equal(readFileSync(target, 'utf8'), '{"mine":true}\n')
  const forced = run(['import', 'night-coder-ember', '--library', library, '--out', out, '--force'])

  assert.equal(forced.status, 0, forced.err)
  assert.equal(readJson(target).id, 'night-coder-ember')
})

test('with --data alone, library and output come from its config folder, and the output folder is made', () => {
  const data = newDataFolder()
  const marketplace = join(data, '..', '..', 'marketplaces', 'claude-themes-library')

  mkdirSync(join(marketplace, 'themes'), { recursive: true })
  cpSync(join(library, 'themes'), join(marketplace, 'themes'), { recursive: true })
  const result = run(['import', 'catppuccin-latte', '--data', data])
  const written = join(data, 'themes')

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(files(written), ['catppuccin-latte.json'])
  assert.equal(readJson(join(written, 'catppuccin-latte.json')).mode, 'light')
})

test('a run that needs the data folder and gets none, an empty one or a relative one: exit 64, nothing written', () => {
  const source = jsonFile(imported('catppuccin-latte'))
  const runs = [
    ['import', 'catppuccin-latte', '--library', library],
    ['import', 'catppuccin-latte', '--out', temp()],
    ['convert', source, '--id', 'latte-edit'],
    ['list', '--library', library],
    ['list', '--out', temp()],
  ]
  const faults = [
    [[], "give --data <folder>, theme-hub's data folder\n"],
    [['--data', ''], "--data takes the full path of theme-hub's data folder, not \"\"\n"],
    [['--data', 'some-folder'], "--data takes the full path of theme-hub's data folder, not \"some-folder\"\n"],
  ]

  for (const args of runs) {
    for (const [extra, message] of faults) {
      const home = temp()
      const cwd = temp()
      const result = run([...args, ...extra], { home, cwd })

      assert.equal(result.status, 64, `${args} ${extra}`)
      assert.ok(result.err.startsWith(`${message}usage:\n`), result.err)
      assert.equal(result.out, '')
      assert.deepEqual([files(home), files(cwd)], [[], []])
    }
  }
})

// --- convert ---

const GIT = ['added', 'removed', 'modified', 'merged', 'closed', 'conflicting', 'draft']

/** Checks that surfaces, text and git colors of `colorsTheme` come back exactly through makeColors. */
function assertExact(colorsTheme, computed) {
  const built = buildColors(colorsTheme).inputs[colorsTheme.mode]

  for (const [anchor, stop] of Object.entries(ANCHOR_STOPS[colorsTheme.mode])) {
    assert.equal(built[`gray-${stop}`], computed[`gray-${stop}`].toLowerCase(), anchor)
    assert.equal(colorsTheme.colors[anchor], computed[`gray-${stop}`], anchor)
  }
  for (const key of GIT) {
    assert.equal(built[`text-git-${key}`], computed[`text-git-${key}`].toLowerCase(), key)
  }
}

for (const name of CONVERTIBLE) {
  test(`a Convert of ${name} gives a colors-form copy under a new id, with exact surfaces, text and git colors`, () => {
    const original = imported(name)
    const { theme, notes } = convertOf(structuredClone(original), `${name}-edit`)

    assert.equal(notes.length, 1)
    assert.match(notes[0], /^surfaces, text and git colors are exact; accent, danger, success, warning, pro are estimates/)
    assert.equal(theme.id, `${name}-edit`)
    assert.equal(theme.computed, undefined)
    assert.equal(theme.mode, original.mode)
    assert.equal(theme.label, `Converted from ${original.label}`)
    assert.equal(theme.description, original.description)
    assert.equal(theme.author, original.author)
    assert.equal(theme.source, original.source)
    assert.equal(theme.codeTheme, original.codeTheme)
    assert.deepEqual(theme.terminal, original.terminal)
    assert.deepEqual(checkThemeFile(theme, `${name}-edit`), [])
    assertExact(theme, original.computed)
    for (const role of ['accent', 'danger', 'success', 'warning', 'pro']) {
      assert.equal(theme.colors[role], original.computed[`role-${role}-fill`], role)
    }
    assert.deepEqual(Object.keys(theme.colors.git), GIT)
  })
}

test('a Convert that writes exits 0 with nothing on stderr: one file with the new theme, and the wrote line', () => {
  const given = imported('catppuccin-latte')
  const out = temp()
  const result = run(['convert', jsonFile(given), '--id', 'latte-edit', '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')
  assert.deepEqual(files(out), ['latte-edit.json'])
  assert.equal(result.out.split('\n')[0], `wrote ${join(out, 'latte-edit.json')}`)
  assert.deepEqual(readJson(join(out, 'latte-edit.json')), convertOf(given, 'latte-edit').theme)
})

test('convert --label sets the new theme\'s label', () => {
  const out = temp()
  const result = run(['convert', jsonFile(imported('catppuccin-latte')), '--id', 'latte-edit', '--label', 'Latte Edit', '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.equal(readJson(join(out, 'latte-edit.json')).label, 'Latte Edit')
})

test('a Convert refuses a label the schema rejects, given or made', () => {
  const given = imported('catppuccin-latte')
  const long = { ...given, label: 'a'.repeat(64) }

  for (const [theme, label] of [[given, ''], [given, 'a'.repeat(65)], [long, undefined]]) {
    assert.match(refusal(() => convertOf(theme, 'latte-edit', label)), /^the converted theme is not valid:\n {2}label must be 1 to 64 characters$/)
  }
  assert.equal(convertOf(long, 'latte-edit', 'Latte Edit').theme.label, 'Latte Edit')
})

test('convert with no --out writes to the user themes folder in the data folder', () => {
  const data = newDataFolder()
  const result = run(['convert', jsonFile(imported('catppuccin-latte')), '--id', 'latte-edit', '--data', data])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(files(join(data, 'themes')), ['latte-edit.json'])
})

test('convert lists the verdict\'s warnings when it writes: after the wrote line, before the notes; import prints the count line instead', () => {
  const source = jsonFile(imported('catppuccin-latte'))
  const out = temp()
  const result = run(['convert', source, '--id', 'latte-warned', '--out', out])

  assert.equal(result.status, 0, result.err)
  const written = readJson(join(out, 'latte-warned.json'))
  const { warnings, errors } = themeVerdict(written)
  const rows = result.out.split('\n')
  const printed = rows.filter(line => line.startsWith('warning: ')).map(line => line.slice('warning: '.length))

  assert.deepEqual(errors, [])
  assert.ok(warnings.length > 0)
  assert.deepEqual(printed, warnings)
  assert.match(rows[0], /^wrote /)
  assert.ok(rows.findIndex(line => line.startsWith('warning: ')) === 1)
  assert.ok(rows.findIndex(line => line.startsWith('note: ')) > rows.findLastIndex(line => line.startsWith('warning: ')))
  const plain = run(['import', 'catppuccin-latte', '--library', library, '--out', temp()])

  assert.equal(plain.status, 0)
  assert.doesNotMatch(plain.out, /^warning: /m)
  assert.match(plain.out.split('\n')[1], /^\d+ warnings$/)
})

test('a Convert keeps source, terminal, codeTheme, contrast and bubbles', () => {
  const original = imported('catppuccin-latte', theme => ({
    ...theme,
    contrast: 'more',
    bubbles: { 'bg-user-message': '#dce0e8', 'text-user-message': '#4c4f69' },
  }))
  const { theme } = convertOf(structuredClone(original), 'latte-edit')

  for (const key of ['source', 'codeTheme', 'contrast', 'bubbles', 'terminal']) {
    assert.deepEqual(theme[key], original[key], key)
  }
  assert.deepEqual(Object.keys(theme), ['schema', 'id', 'label', 'mode', 'description', 'author', 'source', 'colors', 'codeTheme', 'contrast', 'bubbles', 'terminal'])
  assert.deepEqual(checkThemeFile(theme, 'latte-edit'), [])
})

test('convert refuses a computed-form theme with a style key', () => {
  const given = imported('catppuccin-latte', theme => ({ ...theme, style: { Text: { fontFamily: ['serif'], fontSize: 15 } } }))

  assert.match(refusal(() => convertOf(given, 'latte-edit')), /style moved out of themes: put it in a style file/)
})

test('a Convert of a dark theme gives exact anchors, so the dark stops of the mapping match makeColors', () => {
  // A dark computed theme made by makeColors from the clean-dark fixture, so it converts back.
  const colors = readJson(fixtureFile('clean-dark.json'))
  const built = buildColors(colors).inputs.dark
  const computed = { schema: 1, id: 'made-dark', label: 'Made Dark', mode: 'dark', description: 'd', author: 'a', contrast: 'more', computed: built }
  const { theme } = convertOf(computed, 'made-dark-edit')

  assertExact(theme, built)
  assert.equal(theme.contrast, 'more')
  assert.equal(theme.colors['surface-0'], built['gray-900'])
  assert.equal(theme.colors['text-primary'], built['gray-50'])
})

test('a Convert holds only the anchor stops of the theme\'s own mode to the exact colors: another gray may differ', () => {
  // gray-850 is a dark anchor's stop and no light one's.
  const given = imported('catppuccin-latte', theme => ({ ...theme, computed: { ...theme.computed, 'gray-850': '#123456' } }))

  assert.equal(convertOf(given, 'latte-off').theme.id, 'latte-off')
})

test('convert refuses night-coder-ember: the converted warning role would not paint', () => {
  const message = refusal(() => convertOf(readJson(fixtureFile('night-coder-ember.json')), 'ember-edit'))

  assert.match(message, /the converted colors would not paint/)
  assert.match(message, /Desktop won't paint/)
})

test('a Convert refused because it would not paint lists every error line', () => {
  const ember = readJson(fixtureFile('night-coder-ember.json'))
  // Dimmer body text than its own, so that more than one pair fails.
  const dim = { ...ember, computed: { ...ember.computed, 'gray-50': '#aaabaf' } }
  const [first, ...errors] = refusal(() => convertOf(dim, 'dim-edit')).split('\n')

  assert.match(first, /^the converted colors would not paint, so given\.json cannot be converted\./)
  assert.deepEqual(
    errors.map(line => /^ {2}Desktop won't paint this theme, .*: (text-primary on \S+) over surface-3 is /.exec(line)?.[1]),
    ['text-primary on bg-highlight', 'text-primary on bg-editor-comment-active', 'text-primary on bg-editor-highlight-yellow'],
  )
})

test('convert refuses a theme whose gray ramp makeColors cannot take', () => {
  const bad = readJson(fixtureFile('computed-ok.json'))

  bad.computed['gray-830'] = '#ffffff'

  assert.equal(bad.mode, 'dark')
  assert.match(refusal(() => convertOf(bad, 'bad-edit')), /makeColors refused the converted colors/)
})

test('convert refuses a colors-form theme and an invalid theme', () => {
  const cases = [
    ['clean-dark.json', /is not in the computed form/],
    ['computed-bad-value.json', /is not a valid theme file/],
    ['computed-missing-slot.json', /is not a valid theme file/],
  ]

  for (const [name, message] of cases) {
    assert.match(refusal(() => convertOf(readJson(fixtureFile(name)), 'edit-copy')), message, name)
  }
})

test('convert refuses bad JSON and a missing file: exit 1, nothing written', () => {
  const out = temp()
  const cases = [
    [fixtureFile('bad-json.json'), /is not valid JSON/],
    [fixtureFile('no-such-file.json'), /the theme file .*no-such-file\.json does not exist/],
  ]

  for (const [path, message] of cases) {
    const result = run(['convert', path, '--id', 'edit-copy', '--out', out])

    assert.equal(result.status, 1, path)
    assert.match(result.err, message)
    assert.equal(result.out, '')
  }
  assert.deepEqual(files(out), [])
})

test('convert refuses a theme file that starts with a byte order mark, with the advice, and writes nothing', () => {
  const out = temp()
  const path = join(temp(), 'marked.json')

  writeFileSync(path, `\uFEFF${JSON.stringify(imported('github-light-colorblind'))}`)
  const result = run(['convert', path, '--id', 'edit-copy', '--out', out])

  assert.equal(result.status, 1)
  assert.equal(result.err, `import-theme: the theme file ${path} is not valid JSON: ${BOM_ADVICE}\n`)
  assert.equal(result.out, '')
  assert.deepEqual(files(out), [])
})

test('convert refuses an id the schema rejects', () => {
  const given = imported('github-light-colorblind')

  for (const id of ['Bad Id', 'check', '1abc', 'a'.repeat(33)]) {
    assert.match(refusal(() => convertOf(given, id)), /the converted theme is not valid/, id)
  }
})

test('convert refuses an id already taken unless --force', () => {
  const source = jsonFile(imported('github-light-colorblind'))
  const out = temp()

  assert.equal(run(['convert', source, '--id', 'gh-edit', '--out', out]).status, 0)
  const again = run(['convert', source, '--id', 'gh-edit', '--out', out])

  assert.equal(again.status, 1)
  assert.match(again.err, /already exists; pass --force/)
  assert.equal(run(['convert', source, '--id', 'gh-edit', '--out', out, '--force']).status, 0)
})

test('import and convert refuse the bundled themes folder with --force, and the folder is unchanged', () => {
  const folder = bundled('')
  const snapshot = () => files(folder).map(name => [name, readFileSync(join(folder, name), 'utf8')])
  const before = snapshot()
  const source = jsonFile(imported('github-light-colorblind'))
  // A new id, so that a run the check let through would add a file and replace none.
  const runs = [
    ['import', 'catppuccin-latte', '--id', 'bundled-try', '--library', library],
    ['convert', source, '--id', 'bundled-try'],
  ]

  for (const args of runs) {
    const result = run([...args, '--out', folder, '--force'])

    assert.equal(result.status, 1, args[0])
    assert.equal(result.err, `import-theme: ${folder} is inside the mod's bundled-themes folder, which theme-hub's scripts never write to\n`)
    assert.equal(result.out, '')
  }
  assert.deepEqual(snapshot(), before)
})

test('import and convert report an existing file before a color fault, and leave the file alone', () => {
  const runs = [
    { args: ['import', 'wont-paint', '--library', library], id: 'wont-paint', fault: /the imported theme would not paint/ },
    { args: ['convert', fixtureFile('night-coder-ember.json'), '--id', 'ember-edit'], id: 'ember-edit', fault: /the converted colors would not paint/ },
  ]

  for (const { args, id, fault } of runs) {
    const out = temp()
    const target = join(out, `${id}.json`)

    writeFileSync(target, '{"mine":true}\n')
    const refused = run([...args, '--out', out])

    assert.equal(refused.status, 1, id)
    assert.equal(refused.err, `import-theme: ${target} already exists; pass --force to replace it\n`)
    assert.equal(refused.out, '')
    // The color fault is there: with --force the run reaches it, and writes nothing.
    const forced = run([...args, '--out', out, '--force'])

    assert.equal(forced.status, 1, id)
    assert.match(forced.err, fault)
    assert.equal(readFileSync(target, 'utf8'), '{"mine":true}\n')
  }
})

/** A new output folder that holds `<id>.json`, and the message a run that reports that file prints. */
function takenFolder(id) {
  const out = temp()
  const target = join(out, `${id}.json`)

  writeFileSync(target, '{"mine":true}\n')

  return { out, target, exists: `import-theme: ${target} already exists; pass --force to replace it\n` }
}

test('import checks the output path after the library folder and the id, and before it reads the library theme', () => {
  const root = temp()
  const folder = familyPath(root, 'community', 'night-coder-ember')

  cpSync(familyPath(library, 'community', 'night-coder-ember'), folder, { recursive: true })
  rmSync(join(folder, '.claude-plugin', 'plugin.json'))
  const { out, exists } = takenFolder('night-coder-ember')

  assert.equal(run(['import', 'night-coder-ember', '--library', root, '--out', out]).err, exists)
  // The library folder and the id come first: their refusals win over the existing file.
  for (const name of ['no-such-theme', 'Bad Name']) {
    const result = run(['import', name, '--library', root, '--out', takenFolder(name).out])

    assert.equal(result.status, 1, name)
    assert.ok(result.err.includes(`no theme named "${name}"`), result.err)
  }
  const named = temp()

  cpSync(familyPath(library, 'catppuccin', 'catppuccin-latte'), familyPath(named, 'community', '3024-night'), { recursive: true })
  const invalid = run(['import', '3024-night', '--library', named, '--out', takenFolder('3024-night').out])

  assert.equal(invalid.status, 1)
  assert.match(invalid.err, /"3024-night" is not a valid theme id/)
})

test('convert checks the output path after it reads the theme file, and before it checks what the file holds', () => {
  const { out, exists } = takenFolder('edit-copy')
  const convert = path => run(['convert', path, '--id', 'edit-copy', '--out', out])

  // A file that breaks the schema, and one that is not in the computed form.
  for (const name of ['computed-bad-value.json', 'clean-dark.json']) {
    assert.equal(convert(fixtureFile(name)).err, exists, name)
  }
  assert.match(convert(fixtureFile('no-such-file.json')).err, /the theme file .*no-such-file\.json does not exist/)
})

test('an id the schema rejects that names an existing file reports the file, and with --force gets the schema\'s refusal', () => {
  const source = jsonFile(imported('github-light-colorblind'))

  for (const [args, message] of [
    [['import', 'catppuccin-latte', '--library', library], /the imported theme could not be built/],
    [['convert', source], /the converted theme is not valid/],
  ]) {
    // `Taken.json` and `taken.json` are one file where case does not count.
    const { out, target } = takenFolder('Taken')
    const refused = run([...args, '--id', 'Taken', '--out', out])

    assert.equal(refused.err, `import-theme: ${target} already exists; pass --force to replace it\n`)
    const forced = run([...args, '--id', 'Taken', '--out', out, '--force'])

    assert.equal(forced.status, 1, args[0])
    assert.match(forced.err, message)
    assert.equal(readFileSync(target, 'utf8'), '{"mine":true}\n')
  }
})

test('a converted theme keeps the hand-written key order and builds all 101 slots', () => {
  const { theme } = convertOf(imported('catppuccin-latte'), 'latte-edit')

  assert.deepEqual(Object.keys(theme).slice(0, 8), ['schema', 'id', 'label', 'mode', 'description', 'author', 'source', 'colors'])
  assert.equal(Object.keys(buildColors(theme).inputs.light).length, 101)
})

// --- the import verdict ---

/** A library holding one theme, `name`, in the family `made`, whose LOOK is `look`. */
function libraryOf(name, look, version = '0.7.0') {
  const root = temp()
  const folder = familyPath(root, 'made', name)

  mkdirSync(join(folder, '.claude-plugin'), { recursive: true })
  mkdirSync(join(folder, 'hooks'), { recursive: true })
  writeFileSync(join(folder, '.claude-plugin', 'plugin.json'), JSON.stringify({ name, version, description: 'A test theme.', author: { name: 'Tests' } }))
  writeFileSync(join(folder, 'hooks', 'register.ts'), `const LOOK: ThemeSetArgs = { colors: ${JSON.stringify(look, null, 2)} }\n\nexport const register = () => {}\n`)

  return root
}

test('a library theme that would not paint is refused with every error line', () => {
  const look = lookOf('broken', 'wont-paint')
  const plugin = pluginOf('broken', 'wont-paint')
  const { errors, colors } = themeVerdict(
    {
      schema: 1,
      id: 'wont-paint',
      label: look.label,
      mode: 'dark',
      description: plugin.description,
      author: plugin.author.name,
      source: `claude-themes-library/wont-paint@${plugin.version}`,
      computed: look.inputs.dark,
    },
    'wont-paint',
  )

  assert.notEqual(colors, undefined)
  assert.ok(errors.length > 1)
  assert.deepEqual(
    refusal(() => importOf('wont-paint')).split('\n'),
    ['the imported theme would not paint:', ...errors.map(line => `  ${line}`)],
  )
})

test('--force does not import a library theme that would not paint: exit 1 with every error line, nothing written', () => {
  const out = temp()
  const result = run(['import', 'wont-paint', '--library', library, '--out', out, '--force'])

  assert.equal(result.status, 1)
  assert.equal(result.out, '')
  assert.equal(result.err, `import-theme: ${refusal(() => importOf('wont-paint'))}\n`)
  assert.deepEqual(files(out), [])
})

test('a library theme whose colors cannot be built is refused under the could-not-be-built wording', () => {
  const { path, text } = importInput('night-coder-ember').register
  const register = { path, text: text.replace('"gray-50": "#c1c2c6"', '"gray-50": "nope"') }
  const message = refusal(() => importOf('night-coder-ember', { register }))

  assert.match(message, /^the imported theme could not be built:\n {2}\S/)
  assert.match(message, /gray-50/)
})

test('an import that writes prints N warnings after the wrote line and before the closing line, and no warning lines', () => {
  for (const { name } of SINGLE_MODE) {
    const out = temp()
    const result = run(['import', name, '--library', library, '--out', out])

    assert.equal(result.status, 0, result.err)
    const { warnings } = themeVerdict(readJson(join(out, `${name}.json`)), name)
    const rows = result.out.split('\n')

    assert.ok(warnings.length > 0, name)
    assert.match(rows[0], /^wrote /)
    assert.equal(rows[1], `${warnings.length} warnings`, name)
    assert.doesNotMatch(result.out, /^warning: /m)
    assert.ok(rows.findIndex(line => line.startsWith('next: ')) > 1, name)
  }
})

test('an import with no warnings prints 0 warnings', () => {
  const clean = readJson(fixtureFile('clean-dark.json'))
  const root = libraryOf('clean-made', buildColors(clean))
  const out = temp()
  const result = run(['import', 'clean-made', '--library', root, '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(themeVerdict(readJson(join(out, 'clean-made.json')), 'clean-made').warnings, [])
  assert.equal(result.out.split('\n')[1], '0 warnings')
  assert.doesNotMatch(result.out, /^warning: /m)
})

test('an Import of a theme with Flat text answers the note, outside the other notes; tiered text gets none', () => {
  const look = lookOf('catppuccin', 'catppuccin-latte').inputs.light

  assert.equal(look['gray-600'], '#4c4f69')
  assert.equal(look['gray-900'], '#4c4f69')
  const { flatText, notes } = importOf('catppuccin-latte')

  assert.match(flatText, /^Flat text: text-primary and text-secondary both paint #4c4f69,/)
  assert.deepEqual(notes, [])
  for (const name of ['night-coder-ember', 'github-light-colorblind']) {
    assert.equal(importOf(name).flatText, undefined, name)
  }
})

test('an import prints the Flat text note once, after the closing line, and ends at the closing line when there is none', () => {
  const flat = run(['import', 'catppuccin-latte', '--library', library, '--out', temp()])

  assert.equal(flat.status, 0, flat.err)
  const rows = flat.out.trimEnd().split('\n')
  const notes = rows.filter(line => line.startsWith('note: Flat text: '))

  assert.equal(notes.length, 1)
  assert.match(notes[0], /^note: Flat text: text-primary and text-secondary both paint #4c4f69,/)
  assert.equal(rows.at(-1), notes[0])
  assert.ok(rows.findIndex(line => line.startsWith('next: ')) < rows.length - 1)
  const tiered = run(['import', 'night-coder-ember', '--library', library, '--out', temp()])

  assert.equal(tiered.status, 0, tiered.err)
  assert.match(tiered.out.trimEnd().split('\n').at(-1), /^next: /)
})

test('an import refused for an existing file prints no Flat text note', () => {
  const out = temp()

  writeFileSync(join(out, 'catppuccin-latte.json'), '{"mine":true}\n')
  const refused = run(['import', 'catppuccin-latte', '--library', library, '--out', out])

  assert.equal(refused.status, 1)
  assert.equal(refused.out, '')
  assert.doesNotMatch(refused.err, /Flat text/)
})

// --- list ---

const rowsOf = text => text.trimEnd().split('\n').slice(1).filter(line => line !== '').map(line => line.split(/ {2,}/))

/** A user themes folder holding files written by the test: `{ file: text }`. */
function userThemes(entries) {
  const out = temp()

  for (const [file, text] of Object.entries(entries)) {
    jsonFile(text, file, out)
  }

  return out
}

const FROM = (name, version = '0.7.0') => `claude-themes-library/${name}@${version}`

test('list prints the manifest\'s version and the theme count, then one row per theme sorted by name, writing nothing', () => {
  const out = userThemes({})
  const result = run(['list', '--library', library, '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')
  const rows = result.out.trimEnd().split('\n')

  // The manifest's metadata.version is 0.7.1; its one plugin entry says 0.7.0.
  assert.equal(rows[0], 'claude-themes-library 0.7.1: 5 themes')
  assert.deepEqual(
    rowsOf(result.out).map(([name]) => name),
    ['catppuccin-latte', 'github-auto*', 'github-light-colorblind', 'night-coder-ember', 'wont-paint'],
  )
  assert.deepEqual(files(out), [])
})

test('a row has the name, the mode, and a dash when no user theme names the theme; a two-mode theme has * and both modes', () => {
  const result = run(['list', '--library', library, '--out', userThemes({})])

  assert.deepEqual(rowsOf(result.out), [
    ['catppuccin-latte', 'light', '-'],
    ['github-auto*', 'light, dark', '-'],
    ['github-light-colorblind', 'light', '-'],
    ['night-coder-ember', 'dark', '-'],
    ['wont-paint', 'dark', '-'],
  ])
})

test('a row shows the id of each user theme whose source names it, comma-separated; files that are not themes are skipped', () => {
  const out = userThemes({
    'my-latte.json': { id: 'my-latte', source: FROM('catppuccin-latte') },
    'latte-two.json': { id: 'latte-two', source: FROM('catppuccin-latte', '0.6.0') },
    'ember-mine.json': { id: 'ember-mine', source: FROM('night-coder-ember') },
    'no-source.json': { id: 'no-source' },
    'elsewhere.json': { id: 'elsewhere', source: FROM('not-in-this-library') },
    'not-json.json': 'this is {not json',
    'no-id.json': { source: FROM('github-light-colorblind') },
    'notes.txt': 'catppuccin-latte',
  })
  const result = run(['list', '--library', library, '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(rowsOf(result.out), [
    ['catppuccin-latte', 'light', 'latte-two, my-latte'],
    ['github-auto*', 'light, dark', '-'],
    ['github-light-colorblind', 'light', '-'],
    ['night-coder-ember', 'dark', 'ember-mine'],
    ['wont-paint', 'dark', '-'],
  ])
})

test('list skips a user theme that starts with a byte order mark, and still exits 0', () => {
  const theme = id => JSON.stringify({ id, source: FROM('catppuccin-latte') })
  const out = userThemes({ 'marked.json': `\uFEFF${theme('marked')}`, 'plain.json': theme('plain') })
  const result = run(['list', 'latte', '--library', library, '--out', out])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')
  assert.deepEqual(rowsOf(result.out), [['catppuccin-latte', 'light', 'plain']])
})

test('list shows ? for a library theme whose register.ts starts with a byte order mark, and still exits 0', () => {
  const root = temp()

  cpSync(library, root, { recursive: true })
  const registerPath = join(familyPath(root, 'catppuccin', 'catppuccin-latte'), 'hooks', 'register.ts')

  writeFileSync(registerPath, `\uFEFF${readFileSync(registerPath, 'utf8')}`)
  const result = run(['list', 'latte', '--library', root, '--out', userThemes({})])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')
  assert.deepEqual(rowsOf(result.out), [['catppuccin-latte', '?', '-']])
})

test('an imported theme shows its own id in list, and a second user theme with the same source adds its id', () => {
  const out = temp()

  assert.equal(run(['import', 'catppuccin-latte', '--library', library, '--out', out]).status, 0)
  assert.equal(rowsOf(run(['list', 'latte', '--library', library, '--out', out]).out)[0][2], 'catppuccin-latte')
  const imported = readJson(join(out, 'catppuccin-latte.json'))

  writeFileSync(join(out, 'latte-alt.json'), JSON.stringify({ ...imported, id: 'latte-alt' }))
  assert.equal(rowsOf(run(['list', 'latte', '--library', library, '--out', out]).out)[0][2], 'catppuccin-latte, latte-alt')
})

test('the filter matches any part of the name, case aside; the family and user ids are not searched', () => {
  const out = userThemes({ 'mine.json': { id: 'ember-mine', source: FROM('catppuccin-latte') } })
  const names = filter => {
    const result = run(['list', filter, '--library', library, '--out', out])

    assert.equal(result.status, 0, result.err)

    return { header: result.out.split('\n')[0], names: rowsOf(result.out).map(([name]) => name) }
  }

  assert.deepEqual(names('LATTE'), { header: 'claude-themes-library 0.7.1: 1 theme matching "LATTE"', names: ['catppuccin-latte'] })
  assert.deepEqual(names('tppuc').names, ['catppuccin-latte'])
  assert.deepEqual(names('github').names, ['github-auto*', 'github-light-colorblind'])
  assert.equal(names('-').names.length, 5)
  assert.deepEqual(names('community').names, [])
  assert.deepEqual(names('ember-mine').names, [])
})

test('a filter that matches nothing exits 0 with a zero count and no rows', () => {
  const result = run(['list', 'zzz', '--library', library, '--out', userThemes({})])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.out, 'claude-themes-library 0.7.1: 0 themes matching "zzz"\n')
  assert.equal(result.err, '')
})

test('a theme folder list cannot read shows ? as its mode, and list still exits 0', () => {
  const root = temp()

  cpSync(library, root, { recursive: true })
  writeFileSync(join(familyPath(root, 'community', 'night-coder-ember'), 'hooks', 'register.ts'), 'export const register = () => {}\n')
  rmSync(join(familyPath(root, 'broken', 'wont-paint'), 'hooks'), { recursive: true })
  const result = run(['list', '--library', root, '--out', userThemes({})])

  assert.equal(result.status, 0, result.err)
  assert.equal(result.err, '')
  assert.deepEqual(rowsOf(result.out), [
    ['catppuccin-latte', 'light', '-'],
    ['github-auto*', 'light, dark', '-'],
    ['github-light-colorblind', 'light', '-'],
    ['night-coder-ember', '?', '-'],
    ['wont-paint', '?', '-'],
  ])
})

test('list shows a theme that would not paint, and a user themes folder that does not exist', () => {
  const missing = join(temp(), 'no-such-folder')
  const result = run(['list', 'wont', '--library', library, '--out', missing])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(rowsOf(result.out), [['wont-paint', 'dark', '-']])
  assert.equal(existsSync(missing), false)
})

test('list names a library manifest that is missing or is not JSON as the library manifest', () => {
  const cases = [
    [undefined, path => `import-theme: the library manifest ${path} does not exist\n`],
    ['{ not json', path => `import-theme: the library manifest ${path} is not valid JSON: `],
  ]

  for (const [text, opening] of cases) {
    const root = temp()
    const path = join(root, '.claude-plugin', 'marketplace.json')

    mkdirSync(join(root, 'themes'))
    if (text !== undefined) {
      mkdirSync(dirname(path))
      writeFileSync(path, text)
    }
    const result = run(['list', '--library', root, '--out', userThemes({})])

    assert.equal(result.status, 1)
    assert.ok(result.err.startsWith(opening(path)), result.err)
    assert.equal(result.out, '')
  }
})

test('list refuses a library manifest that starts with a byte order mark with the advice', () => {
  const root = temp()

  cpSync(library, root, { recursive: true })
  const path = join(root, '.claude-plugin', 'marketplace.json')

  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `\uFEFF${JSON.stringify({ metadata: { version: '1.0.0' } })}`)
  const result = run(['list', '--library', root, '--out', userThemes({})])

  assert.equal(result.status, 1)
  assert.equal(result.err, `import-theme: the library manifest ${path} is not valid JSON: ${BOM_ADVICE}\n`)
  assert.equal(result.out, '')
})

test('a missing library folder, a library with no themes folder, no manifest, a manifest that is not JSON or has no version: exit 1, stdout empty', () => {
  const noManifest = temp()
  const notJson = temp()
  const noVersion = temp()
  const emptyLibrary = temp()

  for (const root of [noManifest, notJson, noVersion]) {
    mkdirSync(join(root, 'themes'), { recursive: true })
  }
  mkdirSync(join(notJson, '.claude-plugin'))
  writeFileSync(join(notJson, '.claude-plugin', 'marketplace.json'), '{ not json')
  mkdirSync(join(noVersion, '.claude-plugin'))
  writeFileSync(join(noVersion, '.claude-plugin', 'marketplace.json'), JSON.stringify({ name: 'x', metadata: {}, plugins: [{ name: 'p', version: '1.0.0' }] }))
  const cases = [
    [join(temp(), 'no-such-library'), /no themes folder/],
    [emptyLibrary, /no themes folder/],
    [noManifest, /marketplace\.json/],
    [notJson, /marketplace\.json.*not valid JSON/],
    [noVersion, /metadata\.version/],
  ]

  for (const [root, message] of cases) {
    for (const args of [['list'], ['list', 'latte']]) {
      const result = run([...args, '--library', root, '--out', userThemes({})])

      assert.equal(result.status, 1, `${root} ${args}`)
      assert.equal(result.out, '')
      assert.match(result.err, /^import-theme: /)
      assert.match(result.err, message)
    }
  }
})

test('with --data alone, list reads the library and the user themes from its config folder', () => {
  const data = newDataFolder()
  const marketplace = join(data, '..', '..', 'marketplaces', 'claude-themes-library')
  const written = join(data, 'themes')

  cpSync(library, marketplace, { recursive: true })
  mkdirSync(written, { recursive: true })
  writeFileSync(join(written, 'home-latte.json'), JSON.stringify({ id: 'home-latte', source: FROM('catppuccin-latte') }))
  const result = run(['list', 'latte', '--data', data])

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(rowsOf(result.out), [['catppuccin-latte', 'light', 'home-latte']])
})
