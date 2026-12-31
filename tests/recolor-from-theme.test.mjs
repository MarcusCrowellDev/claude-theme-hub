// Tests for Recolor's --from-theme and --roles: the donor's painted anchors join the one
// edit object, the mode check, the report line, donor failures and the usage errors.
// Run: node --test tests/recolor-from-theme.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.
//
// The tests on what the copy does call recolorTheme (the kit's recolorWith and refusal) in this
// process, with a donor read by the kit's donorOf, which names the anchors to copy. The others
// start the script, through run or recolor, because they check its own work: the default
// --roles and how it reads the option, the report line, finding and reading the donor, the
// texts it hands on for an overlap refusal, and the usage errors. The project path has a
// space, so every argument of a program run goes in an array.

import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { makeColors } from '../hooks/make-colors.js'
import { makeColorsInput } from '../hooks/theme-build.js'
import { deepFreeze, donorOf, latte, recolorWith, refusal, run } from './recolor-kit.mjs'
import { bundled, bundledDir, files, fixtureFile, jsonFile, newDataFolder, readJson, temp } from './script-kit.mjs'

/** A run of the script with the base, an id and the given arguments, in a fresh out folder and with a data folder that holds nothing, unless one is given. */
function recolor(base, id, args, data = newDataFolder()) {
  const dir = temp()
  const result = run([base, ...args, '--id', id, '--out', dir, '--data', data])

  return { ...result, dir, path: join(dir, `${id}.json`) }
}

// Each base theme as a path, for the script and donorOf, and parsed, for recolorTheme.
const EMBER = fixtureFile('night-coder-ember.json')
const EMBER_THEME = deepFreeze(readJson(EMBER))
const EMBER_LIGHT = fixtureFile('ember-light.json')
const MOCHA = fixtureFile('catppuccin-mocha.json')
const MOCHA_THEME = deepFreeze(readJson(MOCHA))
const NO_SECONDARY = fixtureFile('colors-dark-no-secondary.json')
const BOM_ADVICE = 'the file starts with a byte order mark; save it as UTF-8 without BOM'
const slotsOf = path => readJson(path).computed

test('--from-theme with the donor theme\'s values gives the same theme, as JSON text, as an edit file holding those values', () => {
  // The dark anchors' gray stops: text-secondary gray-200, text-muted gray-400.
  const { 'gray-200': secondary, 'gray-400': muted } = EMBER_THEME.computed
  const { copied, ...byDonor } = recolorWith(MOCHA_THEME, undefined, { donor: donorOf(EMBER) })
  const { copied: copiedByFile, ...byFile } = recolorWith(MOCHA_THEME, { 'text-secondary': secondary.toLowerCase(), 'text-muted': muted.toLowerCase() })

  assert.equal(JSON.stringify(byDonor.theme), JSON.stringify(byFile.theme))
  // The rest of the answer is the edit file's too, but for what was copied.
  assert.deepEqual(byDonor, byFile)
  assert.equal(copied.id, 'night-coder-ember')
  assert.equal(copiedByFile, undefined)
})

test('default roles copy the donor gray-200 and gray-400 into a dark base and leave its text-primary', () => {
  const result = recolor(MOCHA, 'mocha-text', ['--from-theme', EMBER])

  assert.equal(result.status, 0, result.err)
  const slots = slotsOf(result.path)

  assert.equal(slots['gray-50'], slotsOf(MOCHA)['gray-50'])
  assert.equal(slots['gray-50'].toLowerCase(), '#cdd6f4')
  assert.equal(slots['gray-200'].toLowerCase(), '#a4a6ab')
  assert.equal(slots['gray-400'].toLowerCase(), '#878a90')
  assert.doesNotMatch(result.out, /^ {2}gray-50:/m)
})

test('the report names the donor by id and each copied hex, in one line after wrote and before the slot list', () => {
  const result = recolor(MOCHA, 'mocha-text', ['--from-theme', EMBER])

  assert.equal(result.status, 0, result.err)
  const lines = result.out.split('\n')

  assert.equal(lines[0], `wrote ${result.path}`)
  assert.equal(lines[1], 'copied from night-coder-ember: text-secondary #a4a6ab, text-muted #878a90')
  assert.match(lines[2], /^changed \d+ slots:$/)
  assert.equal(lines.filter(line => line.startsWith('copied from')).length, 1)
})

test('a copied text-primary gives what --set text-primary gives, and moves only gray slots', () => {
  const byDonor = recolorWith(EMBER_THEME, undefined, { id: 'ember-primary', donor: donorOf(MOCHA, ['text-primary']) })
  const bySet = recolorWith(EMBER_THEME, undefined, { id: 'ember-primary', set: ['text-primary=#cdd6f4'] })

  assert.equal(JSON.stringify(byDonor.theme), JSON.stringify(bySet.theme))
  assert.equal(byDonor.theme.computed['gray-50'], '#cdd6f4')
  assert.deepEqual(byDonor.copied, { id: 'catppuccin-mocha', pairs: [['text-primary', '#cdd6f4']] })
  assert.ok(byDonor.changes.every(change => change.startsWith('gray-')), byDonor.changes.join('\n'))
  assert.deepEqual(byDonor.notes, ['ember-primary has a terminal block, and this recolor did not change it.'])
  assert.equal(byDonor.flatText, undefined)
})

test('a donor theme\'s text-secondary lighter than the base theme\'s text-primary copies as it is', () => {
  const written = recolorWith(EMBER_THEME, undefined, { donor: donorOf(MOCHA) }).theme.computed

  assert.equal(written['gray-50'], EMBER_THEME.computed['gray-50'])
  assert.equal(written['gray-200'], '#cdd6f4')
  assert.equal(written['gray-400'], '#cdd6f4')
})

test('a light donor theme into a dark base theme refuses, naming both themes and both modes, before the overlap check', () => {
  for (const set of [[], ['text-muted=#7a7d85']]) {
    const message = refusal(EMBER_THEME, undefined, { donor: donorOf(EMBER_LIGHT), set })

    assert.match(message, /ember-light/)
    assert.match(message, /night-coder-ember/)
    assert.match(message, /\blight\b/)
    assert.match(message, /\bdark\b/)
    assert.match(message, /one mode/)
    assert.doesNotMatch(message, /given twice/)
  }
})

test('a colors-form donor with no text-secondary or text-muted gives the values it paints', () => {
  const donor = readJson(NO_SECONDARY)

  assert.equal(donor.colors['text-secondary'], undefined)
  assert.equal(donor.colors['text-muted'], undefined)
  const painted = makeColors(makeColorsInput(donor)).theme.inputs.dark
  const secondary = painted['gray-200'].toLowerCase()
  const muted = painted['gray-400'].toLowerCase()
  const answer = recolorWith(EMBER_THEME, undefined, { donor: donorOf(NO_SECONDARY) })

  assert.deepEqual(answer.copied, { id: 'colors-dark-no-secondary', pairs: [['text-secondary', secondary], ['text-muted', muted]] })
  assert.equal(answer.theme.computed['gray-200'].toLowerCase(), secondary)
  assert.equal(answer.theme.computed['gray-400'].toLowerCase(), muted)
})

test('a donor with upper-case hexes gives its values in lower case, in the copied pairs and in the new theme', () => {
  const computed = Object.fromEntries(Object.entries(EMBER_THEME.computed).map(([slot, hex]) => [slot, hex.toUpperCase()]))
  const donor = donorOf(jsonFile({ ...EMBER_THEME, computed }, 'shouted.json'))
  const answer = recolorWith(MOCHA_THEME, undefined, { donor })

  assert.equal(donor.theme.computed['gray-200'], '#A4A6AB')
  assert.deepEqual(answer.copied, { id: 'night-coder-ember', pairs: [['text-secondary', '#a4a6ab'], ['text-muted', '#878a90']] })
  assert.equal(answer.theme.computed['gray-200'], '#a4a6ab')
  assert.equal(answer.theme.computed['gray-400'], '#878a90')
})

test('a light donor theme into a light base theme gives what light mode paints for each anchor', () => {
  const donor = donorOf(EMBER_LIGHT, ['text-primary', 'text-secondary', 'text-muted'])
  const answer = recolorWith(latte().theme, undefined, { donor })

  assert.deepEqual(answer.copied, {
    id: 'ember-light',
    pairs: [['text-primary', '#0b1220'], ['text-secondary', '#34405a'], ['text-muted', '#535d72']],
  })
  assert.equal(answer.theme.computed['gray-900'], '#0b1220')
  assert.equal(answer.theme.computed['gray-600'], '#34405a')
  assert.equal(answer.theme.computed['gray-400'], '#535d72')
})

test('a donor with Verdict errors whose colors build still gives its values', () => {
  const donor = donorOf(fixtureFile('computed-wont-paint.json'))

  assert.ok(donor.verdict.errors.length > 0)
  assert.deepEqual(recolorWith(MOCHA_THEME, undefined, { donor }).copied, {
    id: 'computed-wont-paint',
    pairs: [['text-secondary', '#a4a6ab'], ['text-muted', '#878a90']],
  })
})

test('a donor that cannot be read, parsed, checked or built exits 1 naming the donor, and writes nothing', () => {
  // The folder is found as a path, so it fails at the read itself.
  const cases = [...['bad-json.json', 'bad-hex.json', 'make-colors-throws.json', 'no-such-file.json'].map(fixtureFile), temp()]

  for (const donor of cases) {
    const result = recolor(EMBER, 'ember-bad-donor', ['--from-theme', donor])

    assert.equal(result.status, 1, donor)
    assert.ok(result.err.includes(donor), `${donor}: ${result.err}`)
    assert.match(result.err, /donor/, donor)
    assert.equal(result.out, '')
    assert.deepEqual(files(result.dir), [], donor)
  }
})

test('a donor file that is missing, and a folder given as one: the donor opening, then the message of the read', () => {
  const folder = temp()
  const missing = join(folder, 'no-such-file.json')
  const cases = [
    [missing, `the theme file ${missing} does not exist`],
    [folder, `cannot read the theme file ${folder}: EISDIR: illegal operation on a directory, read`],
  ]

  for (const [donor, message] of cases) {
    const result = recolor(EMBER, 'ember-unread-donor', ['--from-theme', donor])

    assert.equal(result.status, 1, donor)
    assert.equal(result.err, `recolor-theme: cannot use the donor theme: ${message}\n`)
    assert.equal(result.out, '')
    assert.deepEqual(files(result.dir), [], donor)
  }
})

test('a donor theme that starts with a byte order mark: exit 1 with the donor opening and the advice, nothing written', () => {
  const donor = jsonFile(`\uFEFF${readFileSync(MOCHA, 'utf8')}`)
  const result = recolor(EMBER, 'ember-marked-donor', ['--from-theme', donor])

  assert.equal(result.status, 1)
  assert.equal(
    result.err,
    `recolor-theme: cannot use the donor theme: the theme file ${donor} is not valid JSON: ${BOM_ADVICE}\n`,
  )
  assert.equal(result.out, '')
  assert.deepEqual(files(result.dir), [])
})

test('a donor named by id is found in the user themes folder, and an unknown donor id gets the lookup refusal', () => {
  const data = newDataFolder()
  const userThemes = join(data, 'themes')

  mkdirSync(userThemes, { recursive: true })
  copyFileSync(MOCHA, join(userThemes, 'catppuccin-mocha.json'))
  const byId = recolor(EMBER, 'ember-primary', ['--from-theme', 'catppuccin-mocha', '--roles', 'text-primary'], data)

  assert.equal(byId.status, 0, byId.err)
  assert.match(byId.out, /^copied from catppuccin-mocha: text-primary #cdd6f4$/m)
  const unknown = recolor(EMBER, 'ember-unknown', ['--from-theme', 'no-such-theme'], data)

  assert.equal(unknown.status, 1)
  assert.match(unknown.err, /no theme "no-such-theme"/)
  assert.ok(unknown.err.includes(userThemes), unknown.err)
  assert.ok(unknown.err.includes(bundledDir.replace(/[\\/]$/, '')), unknown.err)
  assert.deepEqual(files(unknown.dir), [])
})

test('an overlap refusal prints the --from-theme argument, the --set text and the edit file\'s path as the command gave them', () => {
  const bySet = recolor(MOCHA, 'mocha-overlap', ['--from-theme', EMBER, '--set', 'text-muted=#7a7d85'])

  assert.equal(bySet.status, 1)
  assert.equal(bySet.err, `recolor-theme: text-muted is given twice, by --set text-muted=#7a7d85 and by --from-theme ${EMBER}. Give each key once.\n`)
  assert.deepEqual(files(bySet.dir), [])
  const editsPath = jsonFile({ 'text-secondary': '#a0a2a8' }, 'edits.json')
  const byFile = recolor(MOCHA, 'mocha-overlap', ['--from-theme', EMBER, '--edits', editsPath])

  assert.equal(byFile.status, 1)
  assert.equal(byFile.err, `recolor-theme: text-secondary is given twice, by the edit file ${editsPath} and by --from-theme ${EMBER}. Give each key once.\n`)
  assert.deepEqual(files(byFile.dir), [])
})

test('a key copied from the donor theme and also given by --set or the edit file refuses, naming the key and both places that give it', () => {
  const donor = donorOf(EMBER)

  assert.equal(
    refusal(MOCHA_THEME, undefined, { donor, set: ['text-muted=#7a7d85'] }),
    `text-muted is given twice, by --set text-muted=#7a7d85 and by --from-theme ${EMBER}. Give each key once.`,
  )
  assert.equal(
    refusal(MOCHA_THEME, { 'text-secondary': '#a0a2a8' }, { donor, editPath: 'my-edits.json' }),
    `text-secondary is given twice, by the edit file my-edits.json and by --from-theme ${EMBER}. Give each key once.`,
  )
})

test('--from-theme combines with --set on other keys', () => {
  const combined = recolorWith(MOCHA_THEME, undefined, { donor: donorOf(EMBER), set: ['git.added=#112233'] })
  const byFile = recolorWith(MOCHA_THEME, { 'text-secondary': '#a4a6ab', 'text-muted': '#878a90', 'git.added': '#112233' })

  assert.equal(JSON.stringify(combined.theme), JSON.stringify(byFile.theme))
})

test('gray-200 from an edit file beside a copied text-secondary is no overlap, and gives what one edit file holding both gives', () => {
  const slot = { 'gray-200': '#a0a2a8' }
  const combined = recolorWith(MOCHA_THEME, slot, { donor: donorOf(EMBER) })
  const byFile = recolorWith(MOCHA_THEME, { 'text-secondary': '#a4a6ab', 'text-muted': '#878a90', ...slot })

  assert.equal(JSON.stringify(combined.theme), JSON.stringify(byFile.theme))
  assert.equal(combined.theme.computed['gray-200'].toLowerCase(), '#a0a2a8')
})

test('--roles trims spaces and counts a repeated name once', () => {
  for (const roles of ['text-muted, text-muted', ' text-muted ', 'text-muted,text-muted']) {
    const result = recolor(MOCHA, 'mocha-one', ['--from-theme', EMBER, '--roles', roles])

    assert.equal(result.status, 0, `${roles}: ${result.err}`)
    assert.match(result.out, /^copied from night-coder-ember: text-muted #878a90$/m, roles)
    assert.equal(slotsOf(result.path)['gray-200'], slotsOf(MOCHA)['gray-200'], roles)
    assert.equal(slotsOf(result.path)['gray-400'].toLowerCase(), '#878a90', roles)
  }
  const secondary = recolor(EMBER, 'ember-one', ['--from-theme', NO_SECONDARY, '--roles', 'text-secondary, text-secondary'])

  assert.equal(secondary.status, 0, secondary.err)
  assert.match(secondary.out, /^copied from colors-dark-no-secondary: text-secondary #[0-9a-f]{6}$/m)
  assert.equal(slotsOf(secondary.path)['gray-400'], slotsOf(EMBER)['gray-400'])
})

test('--roles without --from-theme, an empty --roles, an empty item, a name that is not an anchor, and no edit source exit 64', () => {
  const out = temp()
  const cases = [
    [[MOCHA, '--set', 'git.added=#112233', '--roles', 'text-muted'], /--roles.*--from-theme/],
    [[MOCHA, '--from-theme', EMBER, '--roles', ''], /--roles/],
    [[MOCHA, '--from-theme', EMBER, '--roles', 'text-secondary,'], /--roles/],
    [[MOCHA, '--from-theme', EMBER, '--roles', 'text-secondary,,text-muted'], /--roles/],
    [[MOCHA, '--from-theme', EMBER, '--roles', 'accent'], /accent/],
    [[MOCHA, '--from-theme', EMBER, '--roles', 'Text-Muted'], /Text-Muted/],
    [[MOCHA, '--from-theme', EMBER, '--roles', 'git.added'], /git\.added/],
    [[MOCHA], /--from-theme/],
  ]

  for (const [args, message] of cases) {
    const result = run([...args, '--id', 'x', '--out', out])

    assert.equal(result.status, 64, JSON.stringify(args))
    assert.match(result.err, message, JSON.stringify(args))
    assert.match(result.err, /\[--from-theme <donor>\] \[--roles <anchor,\.\.\.>\]/, JSON.stringify(args))
    assert.equal(result.out, '')
  }
  assert.deepEqual(files(out), [])
})

test('the refusal of a --roles name that is not an anchor lists the seven anchors in order', () => {
  const result = recolor(MOCHA, 'x', ['--from-theme', EMBER, '--roles', 'accent'])

  assert.equal(result.status, 64)
  assert.match(result.err, /--roles takes only the anchors surface-0, surface-1, surface-2, surface-3, text-primary, text-secondary, text-muted; "accent" is not one/)
})

test('a --from-theme run needs no --edits or --set', () => {
  const result = run([MOCHA, '--from-theme', EMBER, '--id', 'x', '--out', temp()])

  assert.equal(result.status, 0, result.err)
})
