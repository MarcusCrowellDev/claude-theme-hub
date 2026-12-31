// Tests for Recolor: the color rules and edit checks of scripts/recolor-rules.mjs, and the
// command line, files and report of scripts/recolor-theme.mjs.
// Run: node --test tests/recolor-theme.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.
//
// The tests call recolorTheme (the kit's recolorWith) in this process and check the theme, the
// data beside it or the Refusal. A test starts the script, through run or recolor, only when it
// checks the script's own work: arguments and usage, reading files, the folder and overwrite
// rules, the bytes written, the printed report, and the real Validator on files the script
// wrote.
// The project path has a space, so every argument of a program run goes in an array.

import assert from 'node:assert/strict'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { makeColors } from '../hooks/make-colors.js'
import { SLOT_NAMES, checkThemeFile } from '../hooks/theme-schema.js'
import { ratio, themeVerdict } from '../hooks/theme-verdict.js'
import { Refusal } from '../scripts/script-run.mjs'
import { deepFreeze, latte, recolorWith, refusal, run } from './recolor-kit.mjs'
import { bundled, bundledDir, files, fixtureFile, jsonFile, newDataFolder, readJson, runScript, temp, validator } from './script-kit.mjs'

const BOM_ADVICE = 'the file starts with a byte order mark; save it as UTF-8 without BOM'

/** A run of the script: the source, the edit object, an id and any extra arguments, in a fresh out folder. */
function recolor(source, edits, id, extra = []) {
  const out = temp()
  const editsPath = jsonFile(edits, 'edits.json')
  const result = run([source, '--edits', editsPath, '--id', id, '--out', out, ...extra])

  return { ...result, out: result.out, dir: out, path: join(out, `${id}.json`) }
}

/** Asserts that a new theme passes the schema check under its id and has no error in its Verdict. */
function assertValid(theme, id, label = id) {
  assert.deepEqual(checkThemeFile(theme, id), [], label)
  assert.deepEqual(themeVerdict(theme, id).errors, [], label)
}

// Each base theme as a path, for the script, and parsed, for recolorTheme.
const OK = fixtureFile('computed-ok.json')
const OK_THEME = deepFreeze(readJson(OK))
const WONT_PAINT_THEME = deepFreeze(readJson(fixtureFile('computed-wont-paint.json')))
const slotsOf = path => readJson(path).computed

// A light computed theme, built by makeColors itself so the tests have an independent oracle.
const GIT_LIGHT = { added: '#aa2222', modified: '#2222aa' }

function lightTheme(git = GIT_LIGHT) {
  const made = makeColors({ id: 'light-src', label: 'Light Source', roles: { accent: '#3b82f6' }, light: { git }, only: 'light' })

  return { schema: 1, id: 'light-src', label: 'Light Source', mode: 'light', description: 'A light theme for the Recolor tests.', author: 'Tests', computed: made.theme.inputs.light }
}

test('a missing or unknown argument, a missing value, no theme file or no --id: usage on stderr, exit 64, nothing written', () => {
  const out = temp()
  const edits = jsonFile({ 'git.added': '#112233' }, 'edits.json')
  const cases = [
    [],
    ['--edits', edits, '--id', 'x'],
    [OK, '--id', 'x'],
    [OK, '--edits', edits],
    [OK, 'two.json', '--edits', edits, '--id', 'x'],
    [OK, '--edits', edits, '--id', 'x', '--fix'],
    [OK, '--edits', edits, '--id'],
    [OK, '--edits', '--id', 'x'],
    [OK, '--edits', edits, '--id', 'x', '--label'],
    [OK, '--edits', edits, '--id', 'x', '--out'],
    [OK, '--edits', edits, '--id', 'x', '--out', '--force'],
  ]

  for (const args of cases) {
    const result = run([...args, ...(args.includes('--out') ? [] : ['--out', out])])

    assert.equal(result.status, 64, JSON.stringify(args))
    assert.match(result.err, /usage:\n {2}node recolor-theme\.mjs <base> \[--edits <edit file>\] \[--set <key>=<value>\]\.\.\. /, JSON.stringify(args))
    assert.equal(result.out, '')
  }
  assert.deepEqual(files(out), [])
})

test('an --id that breaks the schema id rules refuses with the schema message', () => {
  const edits = { 'git.added': '#112233' }
  const cases = [
    ['Bad-Id', /id must be lowercase letters, digits and hyphens/],
    ['1abc', /id must be lowercase letters/],
    ['a'.repeat(33), /at most 32 characters/],
    ['check', /id "check" is reserved for a command/],
    ['reload', /id "reload" is reserved for a command/],
    ['style', /id "style" is reserved for a command/],
  ]

  for (const [id, message] of cases) {
    assert.match(refusal(OK_THEME, edits, { id }), message, id)
  }
})

test('a base that breaks the schema refuses', () => {
  const invalid = readJson(OK)

  delete invalid.computed['gray-50']
  assert.match(refusal(invalid, { 'git.added': '#112233' }), /is not a valid theme file/)
})

test('a base file with bad JSON, or a missing one: exit 1, nothing written', () => {
  const edits = { 'git.added': '#112233' }
  const cases = [
    [fixtureFile('bad-json.json'), /is not valid JSON/],
    [join(tmpdir(), 'recolor-no-such-file.json'), /the theme file .*recolor-no-such-file\.json does not exist/],
  ]

  for (const [source, message] of cases) {
    const result = recolor(source, edits, 'out-theme')

    assert.equal(result.status, 1, source)
    assert.match(result.err, message, source)
    assert.deepEqual(files(result.dir), [], source)
  }
})

test('a base theme that starts with a byte order mark: exit 1 with the advice, nothing written', () => {
  const source = jsonFile(`\uFEFF${readFileSync(OK, 'utf8')}`)
  const result = recolor(source, { 'git.added': '#112233' }, 'out-theme')

  assert.equal(result.status, 1)
  assert.equal(result.err, `recolor-theme: the theme file ${source} is not valid JSON: ${BOM_ADVICE}\n`)
  assert.equal(result.out, '')
  assert.deepEqual(files(result.dir), [])
})

test('the base file is written only when --id is its id and --force is given', () => {
  const dir = temp()
  const source = join(dir, 'computed-ok.json')

  copyFileSync(OK, source)
  const before = readFileSync(source, 'utf8')
  const editsPath = jsonFile({ 'git.added': '#112233' }, 'edits.json')
  const out = run([source, '--edits', editsPath, '--id', 'computed-ok', '--out', dir])

  assert.equal(out.status, 1)
  assert.match(out.err, /already exists; pass --force to replace it/)
  assert.equal(readFileSync(source, 'utf8'), before)
  const other = run([source, '--edits', editsPath, '--id', 'other-id', '--out', temp()])

  assert.equal(other.status, 0, other.err)
  assert.equal(readFileSync(source, 'utf8'), before)
  const forced = run([source, '--edits', editsPath, '--id', 'computed-ok', '--out', dir, '--force'])

  assert.equal(forced.status, 0, forced.err)
  assert.equal(readJson(source).computed['text-git-added'], '#112233')
})

test('--out defaults to the user themes folder in the data folder, made when missing', () => {
  const data = newDataFolder()
  const editsPath = jsonFile({ 'git.added': '#112233' }, 'edits.json')
  const result = run([OK, '--edits', editsPath, '--id', 'data-theme', '--data', data])
  const expected = join(data, 'themes', 'data-theme.json')

  assert.equal(result.status, 0, result.err)
  assert.ok(existsSync(expected), expected)
  assert.match(result.out, /^wrote /)
  assert.equal(readJson(expected).id, 'data-theme')
})

test('no --out, or a base or a donor by id, with no --data, an empty one or a relative one: exit 64, nothing written', () => {
  const edit = ['--set', 'git.added=#112233', '--id', 'no-data']
  const out = temp()
  const runs = [
    [OK, ...edit],
    ['catppuccin-mocha', ...edit, '--out', out],
    [OK, ...edit, '--from-theme', 'catppuccin-mocha', '--out', out],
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
      assert.deepEqual([files(home), files(cwd), files(out)], [[], [], []])
    }
  }
})

test('--out inside the mod bundled-themes folder: exit 1, nothing written', () => {
  const before = files(bundledDir)
  const editsPath = jsonFile({ 'git.added': '#112233' }, 'edits.json')

  for (const out of [bundledDir, join(bundledDir, 'sub'), join(bundledDir, '..', 'bundled-themes')]) {
    const result = run([OK, '--edits', editsPath, '--id', 'bundled-try', '--out', out])

    assert.equal(result.status, 1, out)
    assert.match(result.err, /bundled-themes/, out)
  }
  assert.deepEqual(files(bundledDir), before)
  assert.equal(existsSync(join(bundledDir, 'sub')), false)
})

test('an existing output file is kept without --force and replaced with it', () => {
  const first = recolor(OK, { 'git.added': '#112233' }, 'twice')

  assert.equal(first.status, 0, first.err)
  const editsPath = jsonFile({ 'git.added': '#445566' }, 'edits.json')
  const args = [OK, '--edits', editsPath, '--id', 'twice', '--out', first.dir]
  const refused = run(args)

  assert.equal(refused.status, 1)
  assert.match(refused.err, /already exists; pass --force to replace it/)
  assert.equal(slotsOf(first.path)['text-git-added'], '#112233')
  const forced = run([...args, '--force'])

  assert.equal(forced.status, 0, forced.err)
  assert.equal(slotsOf(first.path)['text-git-added'], '#445566')
})

test('the output path is checked after the base read, and before the donor and edit file reads', () => {
  const dir = temp()
  const target = join(dir, 'taken.json')
  const missing = join(temp(), 'no-such-file.json')

  writeFileSync(target, 'keep me')
  const args = ['--id', 'taken', '--out', dir]
  const badBase = run([jsonFile('{ not json'), '--set', 'git.added=#112233', ...args])

  assert.equal(badBase.status, 1)
  assert.match(badBase.err, /the theme file .* is not valid JSON/)
  for (const source of [['--from-theme', missing], ['--edits', missing]]) {
    const result = run([OK, ...source, ...args])

    assert.equal(result.status, 1, source[0])
    assert.equal(result.err, `recolor-theme: ${target} already exists; pass --force to replace it\n`, source[0])
  }
  assert.equal(readFileSync(target, 'utf8'), 'keep me')
})

test('the edit file must be a non-empty object of known keys with six-digit hex values: refuses, key named', () => {
  const cases = [
    [[], /must be a JSON object with at least one key/],
    ['x', /must be a JSON object with at least one key/],
    [{}, /must be a JSON object with at least one key\. It takes: surface-0, surface-1, surface-2, surface-3, text-primary, text-secondary, text-muted, accent, danger, success, warning, pro, git\.added, .*, git\.draft, or a slot by its name, such as gray-200\.$/],
    [{ fill: '#112233' }, /has "fill", which is not something it can set\. It takes: surface-0, /],
    [{ 'git.added': '#112233', extra: 1 }, /has "extra"/],
    [{ git: { added: '#112233' } }, /has "git", which is not something it can set/],
    [{ gray: { stops: { 200: '#112233' } } }, /has "gray", which is not something it can set/],
    [{ 'git.added': '112233' }, /: git\.added is "112233"; it has to be six-digit hex/],
    [{ 'git.added': '#123' }, /git\.added is "#123"/],
    [{ 'git.added': '#12345g' }, /git\.added is "#12345g"/],
    [{ 'git.added': 5 }, /git\.added is 5/],
    [{ 'surface-0': '#12345' }, /: surface-0 is "#12345"; it has to be six-digit hex/],
    [{ 'text-muted': null }, /: text-muted is null; it has to be six-digit hex/],
    [{ accent: { seed: '#112233' } }, /: accent is \{"seed":"#112233"\}; it has to be six-digit hex/],
    [{ 'gray-860': '#11223' }, /: gray-860 is "#11223"; it has to be six-digit hex/],
  ]

  for (const [edits, message] of cases) {
    assert.match(refusal(OK_THEME, edits), message, JSON.stringify(edits))
  }
})

test('an edit file with bad JSON, or a missing one: exit 1, nothing written', () => {
  const cases = [
    [jsonFile('{ not json', 'edits.json'), /is not valid JSON/],
    [join(tmpdir(), 'recolor-no-edits.json'), /the edit file .*recolor-no-edits\.json does not exist/],
  ]

  for (const [path, message] of cases) {
    const out = temp()
    const result = run([OK, '--edits', path, '--id', 'refused', '--out', out])

    assert.equal(result.status, 1, path)
    assert.match(result.err, message, path)
    assert.deepEqual(files(out), [], path)
  }
})

test('an edit file that starts with a byte order mark: exit 1 with the advice, nothing written', () => {
  const out = temp()
  const path = jsonFile('\uFEFF{ "git": { "added": "#112233" } }', 'edits.json')
  const result = run([OK, '--edits', path, '--id', 'refused', '--out', out])

  assert.equal(result.status, 1)
  assert.equal(result.err, `recolor-theme: the edit file ${path} is not valid JSON: ${BOM_ADVICE}\n`)
  assert.equal(result.out, '')
  assert.deepEqual(files(out), [])
})

test('an edit that gives every slot its own color refuses, whatever the hex case', () => {
  const source = OK_THEME.computed
  const same = { 'git.added': source['text-git-added'], 'git.removed': source['text-git-removed'].toUpperCase() }

  assert.match(refusal(OK_THEME, same), /the edit changes nothing/)
})

test('a dark git edit sets the text as given and the fill equal to it; the hex case does not matter', () => {
  const { theme, changes, unit } = recolorWith(OK_THEME, { 'git.added': '#3FB950', 'git.removed': '#FF5555', 'git.modified': '#E3B341' })
  const source = OK_THEME.computed
  const written = theme.computed
  const changed = { 'text-git-added': '#3fb950', 'fill-git-added': '#3fb950', 'text-git-removed': '#ff5555', 'text-git-modified': '#e3b341', 'fill-git-modified': '#e3b341' }

  for (const slot of SLOT_NAMES) {
    assert.equal(written[slot], changed[slot] ?? source[slot], slot)
  }
  assert.deepEqual([...changes].sort(), Object.entries(changed).map(([slot, hex]) => `${slot}: ${source[slot]} -> ${hex}`).sort())
  assert.equal(changes.length, 5)
  assert.equal(unit, 'slot')
})

test('a git text with no fill leaves the fills alone', () => {
  const source = OK_THEME.computed
  const written = recolorWith(OK_THEME, { 'git.merged': '#aabbcc', 'git.draft': '#112233' }).theme.computed

  assert.equal(written['fill-git-added'], source['fill-git-added'])
  assert.equal(written['fill-git-modified'], source['fill-git-modified'])
  assert.equal(written['text-git-merged'], '#aabbcc')
  assert.equal(written['text-git-draft'], '#112233')
})

test('a light git edit gives the fills makeColors gives, shifted from the text', () => {
  const given = { added: '#2d9d4f', modified: '#a38a20' }
  const written = recolorWith(lightTheme(), { 'git.added': given.added, 'git.modified': given.modified }).theme.computed
  const oracle = makeColors({ id: 'oracle', label: 'Oracle', roles: { accent: '#3b82f6' }, light: { git: given }, only: 'light' }).theme.inputs.light

  for (const slot of ['text-git-added', 'fill-git-added', 'text-git-modified', 'fill-git-modified']) {
    assert.equal(written[slot], oracle[slot], slot)
  }
  assert.notEqual(written['fill-git-added'], written['text-git-added'])
})

test('a git text equal to the mode stock text takes the stock fill', () => {
  const stock = makeColors({ id: 'stock', label: 'Stock', roles: { accent: '#3b82f6' }, only: 'light' }).theme.inputs.light
  const written = recolorWith(lightTheme(), { 'git.added': stock['text-git-added'].toUpperCase(), 'git.modified': stock['text-git-modified'] }).theme.computed

  for (const slot of ['text-git-added', 'fill-git-added', 'text-git-modified', 'fill-git-modified']) {
    assert.equal(written[slot], stock[slot], slot)
  }
  const dark = makeColors({ id: 'stock', label: 'Stock', roles: { accent: '#3b82f6' }, only: 'dark' }).theme.inputs.dark
  const darkWritten = recolorWith(OK_THEME, { 'git.added': dark['text-git-added'] }).theme.computed

  assert.equal(darkWritten['fill-git-added'], dark['fill-git-added'])
  assert.notEqual(OK_THEME.computed['text-git-added'], dark['text-git-added'])
})

test('the written file is the new theme as JSON text, with no byte order mark and a closing newline', () => {
  const edits = { 'git.added': '#112233' }
  const result = recolor(OK, edits, 'carried', ['--label', 'Carried Label'])

  assert.equal(result.status, 0, result.err)
  const raw = readFileSync(result.path)
  const { theme } = recolorWith(OK_THEME, edits, { id: 'carried', label: 'Carried Label' })

  assert.notEqual(raw[0], 0xef)
  assert.equal(raw.toString('utf8').endsWith('}\n'), true)
  assert.equal(raw.toString('utf8'), `${JSON.stringify(theme, null, 2)}\n`)
})

test('the new theme keeps the carried fields in THEME_KEYS order, and all 101 slots in SLOT_NAMES order', () => {
  const full = {
    ...OK_THEME,
    codeTheme: 'github-dark',
    contrast: 'more',
    bubbles: { 'bg-user-message': '#202830' },
    terminal: { base: 'dark', overrides: {} },
  }
  const written = recolorWith(full, { 'git.added': '#112233' }, { id: 'carried', label: 'Carried Label' }).theme

  assert.deepEqual(Object.keys(written), ['schema', 'id', 'label', 'mode', 'description', 'author', 'source', 'computed', 'codeTheme', 'contrast', 'bubbles', 'terminal'])
  assert.equal(written.id, 'carried')
  assert.equal(written.label, 'Carried Label')
  assert.deepEqual(Object.keys(written.computed), [...SLOT_NAMES])
  assert.equal(Object.keys(written.computed).length, 101)
  for (const key of ['mode', 'description', 'author', 'source', 'codeTheme', 'contrast', 'bubbles', 'terminal']) {
    assert.deepEqual(written[key], full[key], key)
  }
  const plain = recolorWith(OK_THEME, { 'git.added': '#112233' }).theme

  assert.equal(plain.label, OK_THEME.label)
  assert.deepEqual(Object.keys(plain), ['schema', 'id', 'label', 'mode', 'description', 'author', 'source', 'computed'])
})

test('a base theme with a style key refuses', () => {
  const source = { ...OK_THEME, style: { UserMessage: [{ fontSize: 15 }] } }

  assert.match(refusal(source, { 'git.added': '#112233' }), /style moved out of themes: put it in a style file/)
})

test('every other slot is unchanged, byte for byte', () => {
  const source = readJson(OK)

  source.computed['gray-0'] = '#CBCCCF'
  source.computed['role-accent-fill'] = '#ABCDEF'
  deepFreeze(source)
  const written = recolorWith(source, { 'git.added': '#112233' }).theme.computed

  for (const slot of SLOT_NAMES) {
    if (slot !== 'text-git-added' && slot !== 'fill-git-added') {
      assert.equal(written[slot], source.computed[slot], slot)
    }
  }
})

test('a label outside 1 to 64 characters is refused', () => {
  assert.match(refusal(OK_THEME, { 'git.added': '#112233' }, { label: 'x'.repeat(65) }), /label must be 1 to 64 characters/)
  assert.match(refusal(OK_THEME, { 'git.added': '#112233' }, { label: '' }), /label must be 1 to 64 characters/)
})

test('a result that Desktop would not paint refuses with the line', () => {
  assert.match(refusal(WONT_PAINT_THEME, { 'git.added': '#112233' }), /Desktop won't paint this theme/)
})

test('a result with two won\'t-paint lines refuses and lists both under its heading', () => {
  const message = refusal(WONT_PAINT_THEME, { 'git.added': '#112233' })
  const listed = message.split('\n').filter(line => line.trim().startsWith("Desktop won't paint"))

  assert.match(message, /the recolored theme would not paint:\n/)
  assert.ok(listed.length >= 2, `${listed.length} won't-paint lines listed`)
  assert.equal(new Set(listed).size, listed.length)
})

// A warning's slot pair: its text before " is ", with each hex and its `(default ...)` wrapper dropped.
const pairOf = warning => warning.split(' is ')[0].replace(/ \(default #[0-9a-fA-F]{6}\)/g, '').replace(/ #[0-9a-fA-F]{6}/g, '')

// The warnings of `list` with no match left in `other`, pairs counted as a multiset: each
// warning of `other` clears at most one of `list`.
function unmatched(list, other) {
  const left = other.map(pairOf)

  return list.filter(warning => {
    const at = left.indexOf(pairOf(warning))

    if (at === -1) {
      return true
    }
    left.splice(at, 1)

    return false
  })
}

test('a low bubble pair the base already has is kept: it shows only in the warning count', () => {
  const source = { ...OK_THEME, bubbles: { 'text-user-message': '#777777', 'bg-user-message': '#7a7a7a' } }
  const { theme, changes, warningDiff, notes, flatText } = recolorWith(source, { 'git.added': '#112233' })
  const { warnings } = themeVerdict(theme)
  const bubbles = warnings.filter(warning => warning.startsWith('bubbles: '))

  assert.equal(bubbles.length, 1)
  assert.match(bubbles[0], /text-user-message #777777 on bg-user-message #7a7a7a is 1\.\d\d:1, under 3:1/)
  assert.equal(warningDiff.kept, warnings.length - warningDiff.added.length)
  assert.doesNotMatch(JSON.stringify({ changes, warningDiff, notes, flatText }), /bubbles: /)
})

test('warnings do not block: the diff against the base gives the new warnings, the gone ones and the count kept', () => {
  const { theme, warningDiff } = recolorWith(OK_THEME, { 'git.added': '#112233' })
  const { warnings, errors } = themeVerdict(theme)
  const before = themeVerdict(OK_THEME).warnings

  assert.deepEqual(errors, [])
  assert.ok(warnings.length > 0)
  const added = unmatched(warnings, before)
  const gone = unmatched(before, warnings)

  assert.ok(added.length + gone.length > 0, 'the edit moves at least one warning pair')
  assert.deepEqual(warningDiff, { added, gone, kept: warnings.length - added.length })
})

test('warnings print and do not block: the count line, then the new and gone warnings', () => {
  const edits = { 'git.added': '#112233' }
  const result = recolor(OK, edits, 'warned')

  assert.equal(result.status, 0, result.err)
  const { added, gone, kept } = recolorWith(OK_THEME, edits, { id: 'warned' }).warningDiff
  const printed = result.out.split('\n').filter(line => /^(warnings|warning|gone): /.test(line))

  assert.ok(added.length + gone.length > 0, 'the edit moves at least one warning pair')
  assert.deepEqual(printed, [
    `warnings: ${added.length} new, ${gone.length} gone, ${kept} kept`,
    ...added.map(warning => `warning: ${warning}`),
    ...gone.map(warning => `gone: ${warning}`),
  ])
})

test('a terminal block is kept, with a note that this recolor did not change it; a base with none gets no note', () => {
  const source = deepFreeze(readJson(fixtureFile('night-coder-ember.json')))
  const withTerminal = recolorWith(source, { 'git.added': '#112233' }, { id: 'with-terminal' })

  assert.deepEqual(withTerminal.notes, ['with-terminal has a terminal block, and this recolor did not change it.'])
  assert.deepEqual(withTerminal.theme.terminal, source.terminal)
  const without = recolorWith(OK_THEME, { 'git.added': '#112233' })

  assert.deepEqual(without.notes, [])
  assert.equal(without.flatText, undefined)
})

test('stdout gives the path, the changes and the terminal note, and no note line when there is no note', () => {
  const source = slotsOf(fixtureFile('night-coder-ember.json'))
  const withTerminal = recolor(fixtureFile('night-coder-ember.json'), { 'git.added': '#112233' }, 'with-terminal')

  assert.equal(withTerminal.status, 0, withTerminal.err)
  assert.deepEqual(withTerminal.out.split('\n').slice(0, 4), [
    `wrote ${withTerminal.path}`,
    'changed 2 slots:',
    `  fill-git-added: ${source['fill-git-added']} -> #112233`,
    `  text-git-added: ${source['text-git-added']} -> #112233`,
  ])
  assert.match(withTerminal.out, /^note: with-terminal has a terminal block, and this recolor did not change it\.$/m)
  const without = recolor(OK, { 'git.added': '#112233' }, 'no-terminal')

  assert.equal(without.status, 0, without.err)
  assert.doesNotMatch(without.out, /^note: /m)
})

test('the same edits in another key order give the identical theme', () => {
  const first = recolorWith(OK_THEME, { 'git.added': '#112233', 'git.modified': '#445566' })
  const second = recolorWith(OK_THEME, { 'git.modified': '#445566', 'git.added': '#112233' })

  assert.equal(JSON.stringify(first.theme), JSON.stringify(second.theme))
})

test('every theme a git edit gives passes the schema check under its id and has no error in its Verdict', () => {
  const sources = [OK_THEME, readJson(fixtureFile('night-coder-ember.json')), lightTheme()]

  sources.forEach((source, at) => {
    const id = `valid-${at}`

    assertValid(recolorWith(source, { 'git.added': '#2d9d4f', 'git.merged': '#aabbcc' }, { id }).theme, id)
  })
})

test('the real Validator accepts files the script wrote, one per form: exit 0 or 2, never 1', () => {
  const out = temp()
  const bases = [['night-coder-ember', 'computed'], ['ember-light', 'colors']]

  for (const [base, form] of bases) {
    const id = `written-${form}`
    const result = run([fixtureFile(`${base}.json`), '--set', 'git.added=#2d9d4f', '--id', id, '--out', out])

    assert.equal(result.status, 0, result.err)
    assert.ok(form in readJson(join(out, `${id}.json`)), `${base} is in the ${form} form`)
  }
  const result = runScript(validator, [out, '--check-name'])

  assert.ok(result.status === 0 || result.status === 2, result.out)
  assert.match(result.out, /Checked 2 files: 0 invalid/)
})

// ---- the color rules of a computed-form base ----

const EMBER_THEME = deepFreeze(readJson(fixtureFile('night-coder-ember.json')))
const GRAY_STOPS = SLOT_NAMES.filter(slot => slot.startsWith('gray-')).map(slot => Number(slot.slice(5)))
const slotsOfRole = role => SLOT_NAMES.filter(slot => slot.startsWith(`role-${role}-`))
const channels = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))
const contrast = (a, b) => ratio(channels(a), channels(b))
/** `hex` with `by` added to each channel. */
const shifted = (hex, by) => `#${channels(hex).map(value => (value + by).toString(16).padStart(2, '0')).join('')}`
/** The slots `edits` gives on `theme`. */
const recolored = (theme, edits) => recolorWith(theme, edits).theme.computed

/** Asserts that every slot not in `changed` is the base theme's own string. */
function onlyChanged(written, source, changed) {
  for (const slot of SLOT_NAMES) {
    if (!changed.includes(slot)) {
      assert.equal(written[slot], source[slot], slot)
    }
  }
}

test('an anchor given at its current color, in any case, counts as unmoved', () => {
  const source = EMBER_THEME.computed

  assert.match(refusal(EMBER_THEME, { 'surface-0': source['gray-900'].toUpperCase(), 'text-primary': source['gray-50'] }), /the edit changes nothing/)
})

test('an anchor\'s change fades out by stop number up to the next anchor on each side, and every other slot stays', () => {
  const source = EMBER_THEME.computed
  const written = recolored(EMBER_THEME, { 'text-muted': shifted(source['gray-400'], 20) })
  // text-muted is gray-400; the dark anchors beside it are gray-200 and gray-800.
  const changes = { 250: 5, 300: 10, 350: 15, 400: 20, 500: 15, 600: 10, 700: 5 }

  for (const [stop, by] of Object.entries(changes)) {
    assert.equal(written[`gray-${stop}`], shifted(source[`gray-${stop}`], by), `gray-${stop}`)
  }
  onlyChanged(written, source, GRAY_STOPS.filter(stop => stop > 200 && stop < 800).map(stop => `gray-${stop}`))
})

test('between two moved anchors a stop moves by a mix of both changes, so equal changes keep the gray curve', () => {
  const source = EMBER_THEME.computed
  const even = recolored(EMBER_THEME, { 'text-secondary': shifted(source['gray-200'], -10), 'text-muted': shifted(source['gray-400'], -10) })
  const uneven = recolored(EMBER_THEME, { 'text-secondary': shifted(source['gray-200'], 10), 'text-muted': shifted(source['gray-400'], -10) })

  for (const stop of [200, 250, 300, 350, 400]) {
    assert.equal(even[`gray-${stop}`], shifted(source[`gray-${stop}`], -10), `gray-${stop}`)
  }
  assert.equal(uneven['gray-250'], shifted(source['gray-250'], 5))
  assert.equal(uneven['gray-300'], source['gray-300'])
})

test('the stops past an end anchor move by its whole change, held to a real color', () => {
  const source = EMBER_THEME.computed
  const written = recolored(EMBER_THEME, { 'text-primary': shifted(source['gray-50'], 10) })
  const bright = recolored(EMBER_THEME, { 'text-primary': '#ffffff' })

  for (const stop of [0, 10, 20, 30, 40, 50]) {
    assert.equal(written[`gray-${stop}`], shifted(source[`gray-${stop}`], 10), `gray-${stop}`)
    assert.equal(bright[`gray-${stop}`], '#ffffff', `gray-${stop}`)
  }
})

test('an anchor may be lighter than the one above it: text-secondary moves alone on a theme with Flat text', () => {
  const mocha = deepFreeze(readJson(fixtureFile('catppuccin-mocha.json')))
  const written = recolored(mocha, { 'text-secondary': '#a6adc8' })

  assert.equal(written['gray-50'], '#cdd6f4')
  assert.equal(written['gray-200'], '#a6adc8')
  assert.equal(written['gray-400'], '#cdd6f4')
})

test('in a light theme surface-2 or surface-3 alone sets gray-0; both with different colors refuse', () => {
  const { theme } = latte()

  for (const anchor of ['surface-2', 'surface-3']) {
    const written = recolored(theme, { [anchor]: '#f5f6f9' })

    assert.equal(written['gray-0'], '#f5f6f9', anchor)
    onlyChanged(written, theme.computed, ['gray-0'])
  }
  assert.equal(recolored(theme, { 'surface-2': '#F5F6F9', 'surface-3': '#f5f6f9' })['gray-0'], '#f5f6f9')
  assert.match(refusal(theme, { 'surface-2': '#f5f6f9', 'surface-3': '#fafafa' }), /In light mode the design system paints surface-2 and surface-3 with the same gray \(gray-0\), so they need the same color; got #f5f6f9 and #fafafa\. Give them one color, or leave one out\./)
})

test('a slot is set as given, over an anchor, a seed or a git color, and alone changes only itself', () => {
  const source = EMBER_THEME.computed
  const over = recolored(EMBER_THEME, {
    'surface-0': '#01040c', 'gray-870': '#0A0B0C',
    accent: '#3b82f6', 'role-accent-300': '#7fb868',
    'git.added': '#22cc55', 'fill-git-added': '#118833',
  })

  assert.equal(over['gray-870'], '#0a0b0c')
  assert.notEqual(over['gray-860'], source['gray-860'])
  assert.equal(over['role-accent-300'], '#7fb868')
  assert.equal(over['role-accent-fill'], '#3b82f6')
  assert.equal(over['fill-git-added'], '#118833')
  assert.equal(over['text-git-added'], '#22cc55')
  const alone = recolored(EMBER_THEME, { 'gray-500': '#606366', 'role-tooltip-bg': '#0d1522' })

  onlyChanged(alone, source, ['gray-500', 'role-tooltip-bg'])
  assert.equal(alone['gray-500'], '#606366')
  assert.equal(alone['role-tooltip-bg'], '#0d1522')
})

test('a seed is the fill, readable under its ink, and moves its own role\'s slots only', () => {
  const cases = [
    [EMBER_THEME, { accent: '#3b82f6', danger: '#ff7a00', success: '#00c853', warning: '#8f6a3a', pro: '#b05cff' }],
    // A light pink and a near-black: far from any lightness the base's own accent has.
    [EMBER_THEME, { accent: '#f5c2e7' }],
    [EMBER_THEME, { accent: '#101418' }],
    [latte().theme, { accent: '#d20f39', danger: '#8839ef', success: '#179299', warning: '#40a02b', pro: '#1e66f5' }],
  ]

  for (const [theme, seeds] of cases) {
    for (const [role, seed] of Object.entries(seeds)) {
      const { theme: made, notes } = recolorWith(theme, { [role]: seed.toUpperCase() })
      const written = made.computed
      const label = `${theme.id} ${role} ${seed}`

      assert.equal(written[`role-${role}-fill`], seed, label)
      assert.notEqual(written[`role-${role}-fill-hover`], seed, label)
      assert.ok(contrast(written[`role-${role}-on`], seed) >= 4.5, `${label} ink ${written[`role-${role}-on`]}`)
      assert.ok(!notes.some(note => note.includes('-fill')), label)
      onlyChanged(written, theme.computed, slotsOfRole(role))
    }
  }
})

test('the other shades of a seeded role are the ones makeColors gives that seed', () => {
  const seed = '#3b82f6'
  const written = recolored(EMBER_THEME, { accent: seed })
  const oracle = makeColors({ label: 'Oracle', roles: { accent: seed }, only: 'dark' }).theme.inputs.dark
  const shades = slotsOfRole('accent').filter(slot => /\d$/.test(slot))
  const own = shades.filter(slot => written[slot] !== oracle[slot])

  // The one that may differ is the shade the fill stands at, which holds the seed itself.
  assert.ok(own.length <= 1, own.join(', '))
  assert.ok(own.every(slot => written[slot] === seed))
  assert.ok(shades.some(slot => written[slot] === seed))
})

test('a seed beside a surface edit takes its ink from the new grays', () => {
  const written = recolored(EMBER_THEME, { accent: '#f5c2e7', 'surface-0': '#01040c' })

  assert.equal(written['role-accent-on'], '#01040c')
})

test('a seed the app would not paint gives the nearest shade it paints, with a note that names both colors', () => {
  const seed = '#f9e2af'
  const { theme, notes } = recolorWith(EMBER_THEME, { warning: seed }, { id: 'pale' })
  const written = theme.computed
  const fill = written['role-warning-fill']
  const shades = slotsOfRole('warning').filter(slot => /\d$/.test(slot)).map(slot => written[slot])
  const distance = hex => Math.hypot(...channels(hex).map((value, i) => value - channels(seed)[i]))
  const nearer = shades.filter(hex => distance(hex) < distance(fill))

  assert.ok(shades.includes(fill), fill)
  assert.ok(nearer.length > 0)
  for (const hex of [seed, ...nearer]) {
    assert.match(refusal(EMBER_THEME, { warning: seed, 'role-warning-fill': hex }), /Desktop won't paint/, hex)
  }
  assertValid(theme, 'pale')
  onlyChanged(written, EMBER_THEME.computed, slotsOfRole('warning'))
  assert.equal(notes[0], `role-warning-fill is ${fill}, not ${seed}: the app won't paint this theme with that color, so the fill is the nearest shade of it that paints.`)
})

test('a fill slot given beside its seed is the fill, with no note about the seed', () => {
  const { theme, notes } = recolorWith(EMBER_THEME, { warning: '#f9e2af', 'role-warning-fill': '#c8a070' })

  assert.equal(theme.computed['role-warning-fill'], '#c8a070')
  assert.ok(!notes.some(note => note.includes('role-warning-fill')), notes.join('\n'))
})

test('a seed on a base the app won\'t paint for another reason refuses with that reason', () => {
  assert.match(refusal(WONT_PAINT_THEME, { accent: '#3b82f6' }), /the recolored theme would not paint:\n.*text-primary/)
})

test('a seed equal to the fill, in any case, changes no slot; alone it refuses under the no-change rule', () => {
  const source = EMBER_THEME.computed

  assert.match(refusal(EMBER_THEME, { accent: '#468D26' }), /changes nothing/)
  const written = recolored(EMBER_THEME, { accent: '#468D26', danger: '#2266dd' })

  assert.equal(written['role-danger-fill'], '#2266dd')
  onlyChanged(written, source, slotsOfRole('danger'))
})

test('every theme a gray, seed or slot edit gives passes the schema check under its id and has no error in its Verdict', () => {
  const cases = [
    [EMBER_THEME, { 'surface-0': '#01040c' }],
    [EMBER_THEME, { 'text-primary': '#e0e2e8', 'gray-500': '#606366' }],
    [EMBER_THEME, { success: '#00c853', pro: '#b05cff' }],
    [EMBER_THEME, { accent: '#ffffff', danger: '#000000' }],
    [latte().theme, { 'text-primary': '#3a3d55', 'surface-3': '#f5f6f9' }],
    [latte().theme, { accent: '#d20f39', 'role-accent-fill-hover': '#e0304f' }],
    [lightTheme(), { pro: '#7c3aed' }],
  ]

  cases.forEach(([source, edits], at) => {
    const id = `edited-${at}`

    assertValid(recolorWith(source, edits, { id }).theme, id, JSON.stringify(edits))
  })
})
