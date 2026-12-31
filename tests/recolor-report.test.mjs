// Tests for Recolor's report: --dry-run, the warning diff against the base's Verdict and the
// Flat text note.
// Run: node --test tests/recolor-report.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.
//
// The tests on what the warning diff and the Flat text note hold call recolorTheme (the kit's
// recolorWith) in this process. The others start the script, through run or recolor, because
// they check its own work: --dry-run, and how the warning lines and the Flat text note print.
// The project path has a space, so every argument of a program run goes in an array.

import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { themeVerdict } from '../hooks/theme-verdict.js'
import { deepFreeze, donorOf, recolorWith, run } from './recolor-kit.mjs'
import { bundled, files, fixtureFile, newDataFolder, readJson, temp } from './script-kit.mjs'

const lines = out => out.split('\n').filter(line => line !== '')

/** A run of the script with the base, an id and the given arguments, in a fresh out folder. */
function recolor(base, id, args, dir = temp()) {
  const result = run([base, ...args, '--id', id, '--out', dir])

  return { ...result, dir, path: join(dir, `${id}.json`) }
}

// Each base theme as a path, for the script, and parsed, for recolorTheme.
const OK = fixtureFile('computed-ok.json')
const OK_THEME = deepFreeze(readJson(OK))
const WONT_PAINT = fixtureFile('computed-wont-paint.json')
const WONT_PAINT_THEME = deepFreeze(readJson(WONT_PAINT))
const MOCHA = fixtureFile('catppuccin-mocha.json')
const EMBER = fixtureFile('night-coder-ember.json')
const EMBER_THEME = deepFreeze(readJson(EMBER))
const DRY = 'dry run: nothing was written'

// On computed-ok, git.draft #ffffff clears `text-git-draft on bg-git-draft over surface-3` and
// git.conflicting #808080 adds `text-git-conflicting on bg-git-conflicting over surface-3`.
const SWAP_SETS = ['git.draft=#ffffff', 'git.conflicting=#808080']
const SWAP = SWAP_SETS.flatMap(set => ['--set', set])

const TEXT_ANCHORS = ['text-primary', 'text-secondary', 'text-muted']

/** A real run's report without its `wrote` and `next:` lines: what a dry run prints after its first line. */
const reportOf = out => lines(out).filter(line => !line.startsWith('wrote ') && !line.startsWith('next: '))

/** The warning of `list` whose text starts with `pair` and " is ". */
const warningOf = (list, pair) => list.filter(warning => warning.startsWith(`${pair} is `))

test('--dry-run writes nothing, prints its line first and the real report with no wrote or next line, and exits 0', () => {
  for (const args of [SWAP, ['--from-theme', MOCHA, '--roles', TEXT_ANCHORS.join(',')]]) {
    const base = args === SWAP ? OK : EMBER
    const real = recolor(base, 'previewed', args)
    const dry = recolor(base, 'previewed', [...args, '--dry-run'])

    assert.equal(real.status, 0, real.err)
    assert.equal(dry.status, 0, dry.err)
    assert.equal(dry.err, '')
    assert.deepEqual(files(dry.dir), [])
    const printed = lines(dry.out)

    assert.equal(printed[0], DRY)
    assert.deepEqual(printed.slice(1), reportOf(real.out))
    assert.ok(!printed.some(line => line.startsWith('wrote ') || line.startsWith('next: ')), dry.out)
  }
})

test('--dry-run with no --out makes no data folder and writes nothing beside it', () => {
  const data = newDataFolder()
  const result = run([OK, ...SWAP, '--id', 'previewed', '--dry-run', '--data', data])

  assert.equal(result.status, 0, result.err)
  assert.equal(lines(result.out)[0], DRY)
  assert.deepEqual(files(join(data, '..', '..', '..')), [])
})

test('--dry-run on a won\'t-paint result exits 1 with the real run\'s refusal and no dry-run line', () => {
  const real = recolor(WONT_PAINT, 'wont-paint-out', ['--set', 'git.added=#112233'])
  const dry = recolor(WONT_PAINT, 'wont-paint-out', ['--set', 'git.added=#112233', '--dry-run'])

  assert.equal(real.status, 1)
  assert.equal(dry.status, 1)
  assert.match(dry.err, /the recolored theme would not paint:\n/)
  assert.equal(dry.err, real.err)
  assert.equal(dry.out, '')
  assert.deepEqual(files(dry.dir), [])
})

test('--dry-run on an existing file exits 1 without --force, with the real run\'s refusal; with --force it exits 0 and keeps the file', () => {
  const dir = temp()
  const path = join(dir, 'taken.json')

  writeFileSync(path, 'keep me')
  const real = recolor(OK, 'taken', SWAP, dir)
  const dry = recolor(OK, 'taken', [...SWAP, '--dry-run'], dir)

  assert.equal(real.status, 1)
  assert.equal(dry.status, 1)
  assert.match(dry.err, /taken\.json already exists; pass --force to replace it/)
  assert.equal(dry.err, real.err)
  assert.equal(dry.out, '')
  const forced = recolor(OK, 'taken', [...SWAP, '--dry-run', '--force'], dir)

  assert.equal(forced.status, 0, forced.err)
  assert.equal(lines(forced.out)[0], DRY)
  assert.match(forced.out, /^changed \d+ slots?:$/m)
  assert.equal(readFileSync(path, 'utf8'), 'keep me')
  assert.deepEqual(files(dir), ['taken.json'])
})

test('--dry-run into the bundled themes folder exits 1 with the folder refusal, and nothing is written', () => {
  const folder = bundled('')
  const before = files(folder)
  const dry = run([OK, ...SWAP, '--id', 'bundled-try', '--out', folder, '--dry-run'])

  assert.equal(dry.status, 1)
  assert.equal(dry.err, `recolor-theme: ${folder} is inside the mod's bundled-themes folder, which theme-hub's scripts never write to\n`)
  assert.equal(dry.out, '')
  assert.deepEqual(files(folder), before)
})

test('--dry-run takes bad usage as a real run does: exit 64, nothing written', () => {
  for (const args of [[OK, ...SWAP, '--dry-run'], [OK, '--dry-run', '--id', 'x'], [OK, '--dry-run', 'yes', ...SWAP, '--id', 'x']]) {
    const result = run(args)

    assert.equal(result.status, 64, `${args.join(' ')}: ${result.err}`)
    assert.match(result.err, /usage:/)
    assert.equal(result.out, '')
  }
})

test('a Recolor that clears one warning pair and adds another prints 1 new, 1 gone, then the new warning and the gone one in full', () => {
  const result = recolor(OK, 'swapped', SWAP)
  const { added, gone, kept } = recolorWith(OK_THEME, undefined, { id: 'swapped', set: SWAP_SETS }).warningDiff

  assert.equal(result.status, 0, result.err)
  assert.deepEqual(
    lines(result.out).filter(line => /^(warnings|warning|gone): /.test(line)),
    [`warnings: 1 new, 1 gone, ${kept} kept`, `warning: ${added[0]}`, `gone: ${gone[0]}`],
  )
  // The three lines are one block.
  assert.ok(result.out.includes(`warnings: 1 new, 1 gone, ${kept} kept\nwarning: ${added[0]}\ngone: ${gone[0]}\n`), result.out)
})

test('a Recolor that clears one warning pair and adds another gives one new warning and one gone, both in full', () => {
  const { theme, warningDiff } = recolorWith(OK_THEME, undefined, { set: SWAP_SETS })
  const after = themeVerdict(theme).warnings
  const added = warningOf(after, 'text-git-conflicting on bg-git-conflicting over surface-3')
  const gone = warningOf(themeVerdict(OK_THEME).warnings, 'text-git-draft on bg-git-draft over surface-3')

  assert.equal(added.length, 1)
  assert.equal(gone.length, 1)
  assert.deepEqual(warningDiff, { added, gone, kept: after.length - 1 })
})

test('kept warnings show only in the count, and the same pair at a new ratio counts as kept', () => {
  const { theme, changes, warningDiff, notes, flatText } = recolorWith(OK_THEME, undefined, { set: ['git.merged=#b070a8'] })
  const pair = 'text-git-merged on bg-git-merged over surface-3'
  const before = themeVerdict(OK_THEME).warnings
  const after = themeVerdict(theme).warnings

  assert.equal(warningOf(before, pair).length, 1)
  assert.equal(warningOf(after, pair).length, 1)
  assert.notEqual(warningOf(after, pair)[0], warningOf(before, pair)[0])
  assert.deepEqual(warningDiff, { added: [], gone: [], kept: after.length })
  assert.ok(![...changes, ...notes, flatText ?? ''].some(line => line.includes(' is ')), 'no line holds a warning text')
})

test('a bubble pair whose default color moves counts as kept, not as one new and one gone', () => {
  const base = { ...OK_THEME, bubbles: { 'bg-user-message': '#a0a0a0' } }
  const { theme, changes, warningDiff, notes } = recolorWith(base, undefined, { set: ['text-primary=#d0d0d0'] })
  const bubbleOf = from => themeVerdict(from).warnings.filter(warning => warning.startsWith('bubbles: '))
  const [before] = bubbleOf(base)
  const [after] = bubbleOf(theme)

  assert.match(before, /^bubbles: text-user-message \(default #c1c2c6\) on bg-user-message #a0a0a0 is /)
  assert.match(after, /^bubbles: text-user-message \(default #d0d0d0\) on bg-user-message #a0a0a0 is /)
  assert.equal(warningDiff.kept, themeVerdict(theme).warnings.length - warningDiff.added.length)
  assert.ok(![...changes, ...warningDiff.added, ...warningDiff.gone, ...notes].some(line => line.includes('bubbles: ')))
})

test('a base with won\'t-paint errors keeps its warnings as the baseline: only the warnings the edit adds count as new', () => {
  // computed-wont-paint paints text-primary as dark as surface-0; a light text-primary fixes it.
  const { theme, warningDiff } = recolorWith(WONT_PAINT_THEME, undefined, { set: ['text-primary=#e0e0e0'] })
  const base = themeVerdict(WONT_PAINT_THEME)
  const after = themeVerdict(theme).warnings
  const basePairs = base.warnings.map(warning => warning.split(' is ')[0])
  const added = after.filter(warning => !basePairs.includes(warning.split(' is ')[0]))

  assert.ok(base.errors.length > 0)
  assert.ok(base.warnings.length > 0)
  assert.ok(added.length > 0 && added.length < after.length, `${added.length} of ${after.length} new`)
  assert.deepEqual(warningDiff.added, added)
  assert.equal(warningDiff.gone.length, base.warnings.length - (after.length - added.length))
  assert.equal(warningDiff.kept, after.length - added.length)
})

test('a Recolor that copies Mocha\'s three text anchors prints the Flat text note as its last line, on a real run and a dry run; with tiered text the last line is next:', () => {
  const args = ['--from-theme', MOCHA, '--roles', TEXT_ANCHORS.join(',')]
  const flat = /^note: Flat text: text-primary and text-secondary both paint #cdd6f4, /
  const real = recolor(EMBER, 'ember-mocha-text', args)
  const dry = recolor(EMBER, 'ember-mocha-text', [...args, '--dry-run'])

  for (const result of [real, dry]) {
    assert.equal(result.status, 0, result.err)
    const printed = lines(result.out)

    assert.match(printed.at(-1), flat)
    assert.equal(printed.filter(line => line.startsWith('note: Flat text: ')).length, 1)
  }
  assert.match(lines(real.out).at(-2), /^next: /)
  const tiered = recolor(OK, 'tiered', SWAP)

  assert.equal(tiered.status, 0, tiered.err)
  assert.doesNotMatch(tiered.out, /Flat text/)
  assert.match(lines(tiered.out).at(-1), /^next: /)
})

test('a Recolor that copies Mocha\'s three text anchors gets the Flat text note, apart from the other notes; tiered text gets none', () => {
  const flat = recolorWith(EMBER_THEME, undefined, { donor: donorOf(MOCHA, TEXT_ANCHORS) })
  const tiered = recolorWith(OK_THEME, undefined, { set: SWAP_SETS })

  assert.match(flat.flatText, /^Flat text: text-primary and text-secondary both paint #cdd6f4, /)
  assert.equal(tiered.flatText, undefined)
  for (const { notes } of [flat, tiered]) {
    assert.ok(!notes.some(note => note.includes('Flat text')), notes.join('\n'))
  }
})
