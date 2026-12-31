// Recolors a theme of either form from the command line: reads the base, the donor and the edit
// file, has recolor-rules.mjs make the new theme, writes it and prints the report. The edit keys,
// the two forms and the color rules are in recolor-rules.mjs.
//
//   node recolor-theme.mjs <base> [--edits <edit file>] [--set <key>=<value>]... [--from-theme <donor>] [--roles <anchor,...>] --id <new-id> --data <folder> [--label <text>] [--out <folder>] [--force] [--dry-run]
//
// The base and the donor are each a path or an id (theme-reading.mjs findThemeFile): an id
// is looked up as <id>.json in the user themes folder, then in the bundled themes, never in --out.
//
// --data is theme-hub's data folder, <Claude config folder>/plugins/data/<plugin id>: it holds
// the user themes folder, where --out points by default. A run with --out and no id needs no
// --data; any other run without it is a usage error. The script never
// writes the source file unless --id is the source's id and --force is given, and never
// writes into the mod's bundled-themes folder. It does not replace a file without --force.
//
// The edits come from --edits (a JSON file), each --set <key>=<value> and --from-theme, in any
// mix. --from-theme copies the donor's painted value of each anchor --roles names (by default
// text-secondary,text-muted; text-primary only when named).
//
// The script does all its file work first, so a file fault prints before a fault in the colors
// or the edits. A file that starts with a byte order mark is refused: the base, the donor and
// the edit file alike.
//
// The report lists the changed slots or color roles, then the warning diff. It prints
// `warnings: N new, M gone, K kept`, then each new warning in full, then each gone one; kept
// warnings are only counted. A new theme with Flat text ends the report with
// theme-reading.mjs's Flat text note.
//
// --dry-run runs every step but the write, and prints the report under `dry run: nothing was
// written`, with no `wrote` or `next:` line. Its refusals and exit codes are the real run's.
//
// Exit code: 0 a file was written (or would be, on a dry run), 1 refused or failed, 64 bad usage,
// 70 the script crashed (script-run.mjs).

import { ANCHORS } from '../hooks/theme-schema.js'
import { recolorTheme } from './recolor-rules.mjs'
import { checkOutputPath, readJson, writeTheme } from './script-files.mjs'
import { EXIT_OK, FLAG, Refusal, TEXT, UsageError, count, errorText, isRefusal, readOptions, runMain } from './script-run.mjs'
import { findThemeFile, readTheme, userThemesFolder } from './theme-reading.mjs'

const USAGE = [
  'usage:',
  '  node recolor-theme.mjs <base> [--edits <edit file>] [--set <key>=<value>]... [--from-theme <donor>] [--roles <anchor,...>] --id <new-id> --data <folder> [--label <text>] [--out <folder>] [--force] [--dry-run]',
  '  <base> and <donor> are each a theme file or a theme id. Give --edits, --set, --from-theme, or a mix.',
  '  --roles names the anchors --from-theme copies, by default text-secondary,text-muted.',
  '  The base is in the computed form or the colors form; only a computed-form base takes a slot, such as gray-200, as a key.',
].join('\n')

// The anchors --from-theme copies when --roles is not given.
const DEFAULT_ROLES = ['text-secondary', 'text-muted']

const shown = value => JSON.stringify(value)

// ---- command line and files ----

/**
 * The anchors a --roles value names, trimmed, each once, in the order given. Throws
 * UsageError for an empty value, an empty item or a name that is not an anchor.
 */
function parseRoles(value) {
  if (value.trim() === '') {
    throw new UsageError(`--roles is empty; give anchors separated by commas, such as --roles ${DEFAULT_ROLES.join(',')}`)
  }
  const names = value.split(',').map(name => name.trim())

  if (names.includes('')) {
    throw new UsageError(`--roles "${value}" has an empty item; give anchors separated by commas`)
  }
  const unknown = names.filter(name => !ANCHORS.includes(name))

  if (unknown.length > 0) {
    throw new UsageError(`--roles takes only the anchors ${ANCHORS.join(', ')}; ${unknown.map(shown).join(', ')} ${unknown.length === 1 ? 'is not one' : 'are not'}`)
  }

  return [...new Set(names)]
}

/** Adds one --set to those before it. Throws a UsageError for one with no `=`. */
function addPair(value, earlier = []) {
  if (!value.includes('=')) {
    throw new UsageError(`--set ${value} has no =; give --set <key>=<value>`)
  }

  return [...earlier, value]
}

const OPTIONS = {
  '--edits': TEXT,
  '--set': addPair,
  '--from-theme': TEXT,
  '--roles': TEXT,
  '--id': TEXT,
  '--data': TEXT,
  '--label': TEXT,
  '--out': TEXT,
  '--force': FLAG,
  '--dry-run': FLAG,
}

/**
 * Splits argv into the base and its options. `options.set` lists each --set argument in
 * order; `options.roles`, when given, lists the anchors --roles names (parseRoles); every
 * other option keeps its last value. Throws UsageError.
 */
function parseArgs(argv) {
  const { positional, options } = readOptions(argv, OPTIONS)

  options.set ??= []
  if (positional.length !== 1) {
    throw new UsageError('give one base theme: a theme file or a theme id')
  }
  if (options.edits === undefined && options.set.length === 0 && options['from-theme'] === undefined) {
    throw new UsageError('give the colors to change: --edits <edit file>, --set <key>=<value>, --from-theme <donor>, or a mix')
  }
  if (options.roles !== undefined) {
    if (options['from-theme'] === undefined) {
      throw new UsageError('--roles names the anchors --from-theme copies; give --from-theme <donor> too')
    }
    options.roles = parseRoles(options.roles)
  }
  if (options.id === undefined) {
    throw new UsageError('give --id <new-id>, the id of the new theme')
  }

  return { file: positional[0], options }
}

// ---- the run ----

/** The donor as `recolorTheme` takes it. Throws a Refusal when it cannot be found, read or built; a UsageError and a crash pass through. */
function donorTheme(donor, roles, data) {
  let read

  try {
    read = readTheme(donor, data)
  } catch (error) {
    if (!isRefusal(error)) {
      throw error
    }
    throw new Refusal(`cannot use the donor theme: ${errorText(error)}`)
  }

  return { arg: donor, theme: read.theme, verdict: read.verdict, anchors: roles }
}

/** A run up to the write: all the file work, then the one call to `recolorTheme`. Answers its data and the output `path`. */
function recolor(base, options) {
  const out = options.out ?? userThemesFolder(options.data)
  const file = findThemeFile(base, options.data)
  const source = readJson(file, 'the theme file')
  const path = checkOutputPath(out, options.id, options.force === true)
  const donor = options['from-theme'] === undefined ? undefined : donorTheme(options['from-theme'], options.roles ?? DEFAULT_ROLES, options.data)
  const editFile = options.edits === undefined ? undefined : { path: options.edits, value: readJson(options.edits, 'the edit file') }
  const result = recolorTheme({ base: { path: file, theme: source }, id: options.id, label: options.label, editFile, set: options.set, donor })

  return { ...result, path }
}

function main(argv) {
  const args = parseArgs(argv)
  const result = recolor(args.file, args.options)
  const dryRun = args.options['dry-run'] === true

  if (dryRun) {
    console.log('dry run: nothing was written')
  } else {
    writeTheme(result.path, result.theme)
    console.log(`wrote ${result.path}`)
  }
  if (result.copied !== undefined) {
    console.log(`copied from ${result.copied.id}: ${result.copied.pairs.map(([anchor, hex]) => `${anchor} ${hex}`).join(', ')}`)
  }
  console.log(`changed ${count(result.changes.length, result.unit)}:`)
  for (const change of result.changes) {
    console.log(`  ${change}`)
  }
  const { added, gone, kept } = result.warningDiff

  console.log(`warnings: ${added.length} new, ${gone.length} gone, ${kept} kept`)
  for (const warning of added) {
    console.log(`warning: ${warning}`)
  }
  for (const warning of gone) {
    console.log(`gone: ${warning}`)
  }
  for (const note of result.notes) {
    console.log(`note: ${note}`)
  }
  if (!dryRun) {
    console.log(`next: run /theme-hub reload, then /theme-hub ${result.theme.id}`)
  }
  if (result.flatText !== undefined) {
    console.log(`note: ${result.flatText}`)
  }

  return EXIT_OK
}

runMain('recolor-theme', USAGE, () => main(process.argv.slice(2)))
