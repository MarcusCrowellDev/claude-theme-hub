// Tests for the split between scripts/import-rules.mjs and scripts/import-theme.mjs. Most call
// importTheme, convertTheme and libraryModes: the refusals and the order of the rules, what
// isInLibrary is asked, letter case, and inputs left unchanged. The last ones run the script as
// a program: how a refusal from the module prints, the order of its reads, the `?` of `list`, and
// the notes it prints. The rest of Import and Convert is in import-theme.test.mjs.
// Run: node --test tests/import-rules.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { convertTheme, importTheme, libraryModes } from '../scripts/import-rules.mjs'
import { importInput } from './import-kit.mjs'
import { bundled, files, fixtureFile, jsonFile, library, readJson, refusal, runScript, temp } from './script-kit.mjs'

const LATTE = 'catppuccin-latte'

/** The two schema lines about `terminal` that a terminal file with no base and no overrides gets. */
const NO_TERMINAL_PARTS = [
  'the imported theme could not be built:',
  '  terminal.base must be one of dark, light, dark-daltonized, light-daltonized, dark-ansi, light-ansi',
  '  terminal.overrides must be an object',
].join('\n')

const EXACT_NOTE =
  "surfaces, text and git colors are exact; accent, danger, success, warning, pro are estimates read from each role's fill shade, so they may shift a little."

/** A code file whose `colors` object is `colors`, as `importTheme` and `libraryModes` take it. */
const registerOf = colors => ({
  path: 'register.ts',
  text: `const LOOK: ThemeSetArgs = { colors: ${JSON.stringify(colors)} }\n\nexport const register = () => {}\n`,
})

/** The computed-form theme that an Import of the fixture library's `name` makes. */
const importedTheme = name => importTheme(importInput(name)).theme

// ---- the module ----

test('a code file with neither a light nor a dark mode is refused', () => {
  for (const inputs of [{}, { sepia: {} }]) {
    const register = registerOf({ label: 'No mode', inputs })

    assert.equal(refusal(() => importTheme(importInput(LATTE, { register }))), 'catppuccin-latte has neither a light nor a dark mode in its colors.inputs')
  }
})

test('a manifest that holds null is refused as one with no version', () => {
  for (const manifest of [null, {}, { version: '' }]) {
    assert.equal(refusal(() => importTheme(importInput(LATTE, { manifest }))), 'the plugin manifest of catppuccin-latte has no version')
  }
})

test('a manifest whose version is a number is refused as one with no version', () => {
  const manifest = { ...importInput(LATTE).manifest, version: 2 }

  assert.equal(refusal(() => importTheme(importInput(LATTE, { manifest }))), 'the plugin manifest of catppuccin-latte has no version')
})

test('a code file whose colors.inputs is a list is refused as one with no colors.inputs', () => {
  const register = registerOf({ inputs: [] })

  assert.equal(refusal(() => importTheme(importInput(LATTE, { register }))), 'the LOOK object in register.ts has no colors.inputs')
})

test('a refusal of an Import under another id names the library theme, not the id', () => {
  const cases = [
    [LATTE, { manifest: {} }, /^the plugin manifest of catppuccin-latte has no version$/],
    ['github-auto', {}, /^github-auto has a light and a dark mode/],
    [LATTE, { register: registerOf({ inputs: {} }) }, /^catppuccin-latte has neither a light nor a dark mode/],
  ]

  for (const [name, changes, message] of cases) {
    assert.match(refusal(() => importTheme(importInput(name, { ...changes, id: 'other-id' }))), message)
  }
})

test('a terminal file that holds null is a given file, refused as an empty object is; undefined is no terminal file', () => {
  for (const terminal of [null, {}]) {
    assert.equal(refusal(() => importTheme(importInput(LATTE, { terminal }))), NO_TERMINAL_PARTS)
  }
  const { theme, notes } = importTheme(importInput(LATTE, { terminal: undefined }))

  assert.equal('terminal' in theme, false)
  assert.deepEqual(notes, ['catppuccin-latte has no terminal theme file, so the theme has no terminal block.'])
})

test('a LOOK whose contrast is null is refused: the theme keeps the null, and the schema rejects it', () => {
  const { path, text } = importInput(LATTE).register
  const edited = text.replace('{ colors: {', '{ colors: { "contrast": null,')

  assert.notEqual(edited, text)
  assert.equal(
    refusal(() => importTheme(importInput(LATTE, { register: { path, text: edited } }))),
    'the imported theme could not be built:\n  contrast must be "more"',
  )
})

test('isInLibrary is asked only about the names in a two-mode theme\'s code themes, and only those it holds are named', () => {
  const refused = 'github-auto has a light and a dark mode, and a theme-hub theme has one.'
  const none = 'The library has no single-mode theme to import in its place.'
  const cases = [
    [['github-light-default', 'github-dark-default'], 'Import one of its single-mode themes instead: github-light-default (light) or github-dark-default (dark).'],
    [['github-dark-default'], 'Import one of its single-mode themes instead: github-dark-default (dark).'],
    [[], none],
  ]

  for (const [held, advice] of cases) {
    const asked = []
    const isInLibrary = name => {
      asked.push(name)

      return held.includes(name)
    }

    assert.equal(refusal(() => importTheme(importInput('github-auto', { isInLibrary }))), `${refused} ${advice}`)
    assert.deepEqual(asked, ['github-light-default', 'github-dark-default'])
  }
  // A code theme that is missing or is no text names no theme, so there is nothing to ask.
  for (const codeTheme of [undefined, null, { light: 5 }]) {
    const register = registerOf({ label: 'Two modes', inputs: { light: {}, dark: {} }, codeTheme })
    const isInLibrary = name => assert.fail(`asked about ${name}`)

    assert.equal(refusal(() => importTheme(importInput('github-auto', { register, isInLibrary }))), `${refused} ${none}`)
  }
})

test('isInLibrary is never asked for a single-mode theme', () => {
  const isInLibrary = name => assert.fail(`asked about ${name}`)

  for (const name of [LATTE, 'github-light-colorblind']) {
    const input = importInput(name, { isInLibrary })

    assert.match(input.register.text, /"codeTheme"/, name)
    assert.equal(importTheme(input).theme.id, name)
  }
})

test('an Import checks the version, then the code file, then its modes, then the new theme', () => {
  const noLook = { path: 'register.ts', text: 'export const register = () => {}\n' }
  const twoModes = registerOf({ inputs: { light: {}, dark: {} } })
  const steps = [
    [{ manifest: {}, register: noLook, terminal: null }, /^the plugin manifest of catppuccin-latte has no version$/],
    [{ register: noLook, terminal: null }, /^register\.ts has no "const LOOK: ThemeSetArgs = " object/],
    [{ register: twoModes, terminal: null }, /^catppuccin-latte has a light and a dark mode/],
    [{ register: registerOf({ inputs: {} }), terminal: null }, /^catppuccin-latte has neither a light nor a dark mode/],
    [{ terminal: null }, /^the imported theme could not be built:/],
  ]

  for (const [changes, message] of steps) {
    assert.match(refusal(() => importTheme(importInput(LATTE, changes))), message)
  }
})

test('a Convert checks the given theme, then its form, then the new theme, then the color build', () => {
  const ramp = readJson(fixtureFile('computed-ok.json'))

  ramp.computed['gray-830'] = '#ffffff'
  // The first two also have an id the schema refuses, and the third a gray ramp makeColors cannot take.
  const steps = [
    [readJson(fixtureFile('computed-bad-value.json')), 'Bad Id', /^given\.json is not a valid theme file:\n {2}\S/],
    [readJson(fixtureFile('clean-dark.json')), 'Bad Id', /^given\.json is not in the computed form, so there is nothing to convert$/],
    [ramp, 'Bad Id', /^the converted theme is not valid:\n {2}id /],
    [ramp, 'ramp-edit', /^makeColors refused the converted colors:\n {2}\S/],
  ]

  for (const [theme, id, message] of steps) {
    assert.match(refusal(() => convertTheme({ path: 'given.json', theme, id })), message)
  }
})

test('a Convert of an invalid theme lists every problem', () => {
  const theme = { ...importedTheme(LATTE), schema: 2, label: '' }

  assert.equal(
    refusal(() => convertTheme({ path: 'given.json', theme, id: 'latte-edit' })),
    'given.json is not a valid theme file:\n  schema must be 1\n  label must be 1 to 64 characters',
  )
})

test('Convert of a theme with upper-case hexes succeeds, and its colors hold the hexes as given', () => {
  const lower = importedTheme(LATTE)
  const upper = { ...lower, computed: Object.fromEntries(Object.entries(lower.computed).map(([slot, hex]) => [slot, hex.toUpperCase()])) }
  const { theme } = convertTheme({ path: 'upper.json', theme: upper, id: 'latte-edit' })

  assert.notDeepEqual(upper.computed, lower.computed)
  // A few by hand: an anchor, a role's fill and a git color.
  assert.equal(theme.colors['surface-0'], '#E6E9EF')
  assert.equal(theme.colors.accent, '#246CFB')
  assert.equal(theme.colors.git.draft, '#9CA0B0')
  const { git, ...rest } = theme.colors
  const hexes = [...Object.values(rest), ...Object.values(git)]

  assert.equal(hexes.length, 19)
  assert.deepEqual(hexes, hexes.map(hex => hex.toUpperCase()))
})

test('libraryModes answers a code file\'s modes, light before dark, or an empty list, and throws for one it cannot parse', () => {
  const modes = inputs => libraryModes(registerOf({ inputs }))

  assert.deepEqual(modes({ dark: {}, light: {} }), ['light', 'dark'])
  assert.deepEqual(modes({ light: {} }), ['light'])
  assert.deepEqual(modes({ dark: {} }), ['dark'])
  assert.deepEqual(modes({ sepia: {} }), [])
  assert.deepEqual(libraryModes(importInput('github-auto').register), ['light', 'dark'])
  assert.equal(
    refusal(() => libraryModes({ path: 'some/register.ts', text: 'nothing here' })),
    'some/register.ts has no "const LOOK: ThemeSetArgs = " object before "export const register"',
  )
  assert.equal(refusal(() => libraryModes({ ...registerOf({}), path: 'some/register.ts' })), 'the LOOK object in some/register.ts has no colors.inputs')
})

test('libraryModes refuses a LOOK or a colors that is no object, and a LOOK that export const register does not follow', () => {
  const path = 'some/register.ts'
  const declared = look => `const LOOK: ThemeSetArgs = ${look}\n`
  const exported = 'export const register = () => {}\n'
  const noInputs = `the LOOK object in ${path} has no colors.inputs`
  const noLook = `${path} has no "const LOOK: ThemeSetArgs = " object before "export const register"`
  const cases = [
    [`${declared('null')}\n${exported}`, noInputs],
    [`${declared('{}')}\n${exported}`, noInputs],
    [`${declared('{ colors: null }')}\n${exported}`, noInputs],
    [declared('{ colors: { "inputs": {} } }'), noLook],
    [`\n\n${exported}\n${declared('{ colors: { "inputs": {} } }')}`, noLook],
  ]

  for (const [text, message] of cases) {
    assert.equal(refusal(() => libraryModes({ path, text })), message, text)
  }
})

test('libraryModes refuses a LOOK that is not JSON, and names the code file', () => {
  const text = 'const LOOK: ThemeSetArgs = { colors: { nope } }\n\nexport const register = () => {}\n'

  assert.match(
    refusal(() => libraryModes({ path: 'some/register.ts', text })),
    /^the LOOK object in some\/register\.ts is not JSON once "colors" is quoted: \S/,
  )
})

test('a manifest that names no author is refused, as the schema requires one', () => {
  const manifest = { version: '1.0.0', description: 'A theme' }

  assert.equal(refusal(() => importTheme(importInput(LATTE, { manifest }))), 'the imported theme could not be built:\n  author must be a string')
})

test('an Import and a Convert leave their inputs unchanged', () => {
  for (const name of [LATTE, 'night-coder-ember', 'github-light-colorblind']) {
    const { isInLibrary, ...input } = importInput(name, { id: 'other-id' })
    const before = structuredClone(input)
    const { theme } = importTheme({ ...input, isInLibrary })

    assert.equal(theme.id, 'other-id')
    assert.deepEqual(input, before, name)
  }
  const given = { path: 'given.json', theme: importedTheme(LATTE), id: 'latte-edit' }
  const before = structuredClone(given)

  assert.ok(convertTheme(given).theme.colors !== undefined)
  assert.deepEqual(given, before)
})

// ---- the script as a program ----

const script = fileURLToPath(new URL('../scripts/import-theme.mjs', import.meta.url))
const run = args => runScript(script, args)

/** A new library that holds a copy of catppuccin-latte. Answers its root and the theme's folder. */
function latteLibrary() {
  const root = temp()
  const folder = join(root, 'themes', 'catppuccin', LATTE)

  cpSync(join(library, 'themes', 'catppuccin', LATTE), folder, { recursive: true })

  return { root, folder }
}

test('a refusal from the module prints on stderr as `import-theme: <message>`, with nothing on stdout, exit 1 and nothing written, for an Import and a Convert', () => {
  const ember = fixtureFile('night-coder-ember.json')
  const cases = [
    {
      args: ['import', 'wont-paint', '--library', library],
      message: refusal(() => importTheme(importInput('wont-paint'))),
      first: 'the imported theme would not paint:',
    },
    {
      args: ['convert', ember, '--id', 'ember-edit'],
      message: refusal(() => convertTheme({ path: ember, theme: readJson(ember), id: 'ember-edit' })),
      first: `the converted colors would not paint, so ${ember} cannot be converted.`,
    },
  ]

  for (const { args, message, first } of cases) {
    const out = join(temp(), 'themes')
    const result = run([...args, '--out', out])

    assert.ok(message.startsWith(first), message)
    assert.equal(result.err, `import-theme: ${message}\n`)
    assert.equal(result.out, '')
    assert.equal(result.status, 1)
    assert.equal(existsSync(out), false)
  }
})

test('a plugin manifest and a terminal file that hold null each exit 1 with the refusal, and nothing is written', () => {
  const cases = [
    [['.claude-plugin', 'plugin.json'], 'the plugin manifest of catppuccin-latte has no version'],
    [['themes', `${LATTE}.json`], NO_TERMINAL_PARTS],
  ]

  for (const [file, message] of cases) {
    const { root, folder } = latteLibrary()
    const out = temp()

    writeFileSync(join(folder, ...file), 'null')
    const result = run(['import', LATTE, '--library', root, '--out', out])

    assert.equal(result.err, `import-theme: ${message}\n`)
    assert.equal(result.out, '')
    assert.equal(result.status, 1)
    assert.deepEqual(files(out), [])
  }
})

test('Import reads the manifest, the code file and the terminal file before it checks any rule', () => {
  const { root, folder } = latteLibrary()
  const manifest = join(folder, '.claude-plugin', 'plugin.json')
  const register = join(folder, 'hooks', 'register.ts')
  const terminal = join(folder, 'themes', `${LATTE}.json`)
  const out = temp()
  const steps = [
    [() => [manifest, terminal].forEach(path => writeFileSync(path, '{ nope')), `the plugin manifest ${manifest} is not valid JSON: `],
    [() => writeFileSync(manifest, '{}'), `the theme file ${register} does not exist`],
    // The manifest has no version now, and the code file no LOOK: two rule faults behind a file fault.
    [() => writeFileSync(register, 'nothing here'), `the terminal theme ${terminal} is not valid JSON: `],
    [() => writeFileSync(terminal, 'null'), 'the plugin manifest of catppuccin-latte has no version'],
    [() => writeFileSync(manifest, '{"version":"1.0.0"}'), `${register} has no "const LOOK: ThemeSetArgs = " object`],
  ]

  rmSync(register)
  for (const [edit, message] of steps) {
    edit()
    const result = run(['import', LATTE, '--library', root, '--out', out])

    assert.ok(result.err.startsWith(`import-theme: ${message}`), result.err)
    assert.equal(result.out, '')
    assert.equal(result.status, 1)
  }
  assert.deepEqual(files(out), [])
})

test('a single-mode theme that two families hold is not named in the two-mode refusal', () => {
  const root = temp()

  cpSync(join(library, 'themes', 'github', 'github-auto'), join(root, 'themes', 'github', 'github-auto'), { recursive: true })
  for (const [family, name] of [['github', 'github-light-default'], ['other', 'github-light-default'], ['github', 'github-dark-default']]) {
    mkdirSync(join(root, 'themes', family, name), { recursive: true })
  }
  const result = run(['import', 'github-auto', '--library', root, '--out', temp()])

  assert.match(result.err, /instead: github-dark-default \(dark\)\.\n$/)
  assert.equal(result.status, 1)
})

test('list shows ? for a library theme whose code file holds neither mode, and still exits 0', () => {
  const { root, folder } = latteLibrary()

  mkdirSync(join(root, '.claude-plugin'))
  writeFileSync(join(root, '.claude-plugin', 'marketplace.json'), '{"metadata":{"version":"1.0.0"}}')
  writeFileSync(join(folder, 'hooks', 'register.ts'), registerOf({ inputs: {} }).text)
  const result = run(['list', '--library', root, '--out', temp()])

  assert.equal(result.out, 'claude-themes-library 1.0.0: 1 theme\ncatppuccin-latte  ?  -\n')
  assert.equal(result.status, 0, result.err)
})

test('Convert prints its note about exact and estimated colors as the last line, after the warnings, with one `note: `', () => {
  const given = importedTheme(LATTE)
  const path = jsonFile(given)
  const out = temp()
  const { warnings, notes } = convertTheme({ path, theme: given, id: 'latte-edit' })
  const result = run(['convert', path, '--id', 'latte-edit', '--out', out])

  assert.deepEqual(notes, [EXACT_NOTE])
  assert.ok(warnings.length > 0)
  assert.equal(result.out, [`wrote ${join(out, 'latte-edit.json')}`, ...warnings.map(line => `warning: ${line}`), `note: ${EXACT_NOTE}`, ''].join('\n'))
  assert.equal(result.status, 0, result.err)
})

test('Import prints its notes, then the `next:` line, then the Flat text note', () => {
  const { root, folder } = latteLibrary()
  const out = temp()

  rmSync(join(folder, 'themes'), { recursive: true })
  const { warnings, flatText } = importTheme(importInput(LATTE, { id: 'flat', terminal: undefined }))
  const result = run(['import', LATTE, '--id', 'flat', '--library', root, '--out', out])

  assert.match(flatText, /^Flat text: text-primary and text-secondary both paint #4c4f69, /)
  assert.deepEqual(result.out.split('\n'), [
    `wrote ${join(out, 'flat.json')}`,
    `${warnings.length} warnings`,
    'note: catppuccin-latte has no terminal theme file, so the theme has no terminal block.',
    'next: run /theme-hub reload, then /theme-hub flat',
    `note: ${flatText}`,
    '',
  ])
  assert.equal(result.status, 0, result.err)
})
