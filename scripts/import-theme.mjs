// Imports a claude-themes-library theme as a theme-hub user theme, and converts a
// computed-form theme to the colors form so it can be edited.
//
//   node import-theme.mjs import <name> --data <folder> [--id <id>] [--library <folder>] [--out <folder>] [--force]
//   node import-theme.mjs convert <file> --id <id> --data <folder> [--label <text>] [--out <folder>] [--force]
//   node import-theme.mjs list [filter] --data <folder> [--library <folder>] [--out <folder>]
//
// --data is theme-hub's data folder, <Claude config folder>/plugins/data/<plugin id>. --out
// defaults to its themes folder, and --library to plugins/marketplaces/claude-themes-library
// in the same config folder. A run that is given both, or convert with --out, needs no --data:
// without it, a missing default is a usage error. Neither import nor convert overwrites
// a file unless --force is given, and neither writes into the mod's bundled-themes folder,
// with or without --force. A library name that is not a valid theme id (it starts with a
// digit, or runs past 32 characters: 14 of the 908 do) needs --id on import.
//
// The rules of import and convert are in import-rules.mjs; no flag bypasses its refusals.
//
// import: finds themes/<family>/<name>/ in the library and reads all its files, the plugin
// manifest, hooks/register.ts and themes/<name>.json when there is one, before any rule is
// checked, so a file fault prints before a rule fault. A write prints one line with the
// warning count, and the Flat text note when the theme has Flat text.
//
// list: prints the library's version (the manifest's metadata.version) and the number of
// themes shown, then one row per library theme sorted by name: the name (with * for a theme
// with two modes), its mode (? when its folder cannot be read) and the id of each user theme
// in --out whose source names it (- for none). The filter is a case-insensitive part of the
// name. It builds no colors and writes nothing.
//
// convert: writes a colors-form copy of a theme file under a new id, and prints each warning
// in full, then its notes. The copy's label is --label, or "Converted from <the file's label>".
//
// A file that starts with a byte order mark is refused, a library file included. list skips
// such a user theme and shows ? for such a library theme.
//
// Exit code: 0 a file was written (list: the list was printed, even with no match), 1 refused
// or failed (list: the library folder or its manifest is missing), 64 bad usage, 70 the script
// crashed (script-run.mjs).

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { ID_PATTERN } from '../hooks/theme-schema.js'
import { convertTheme, importTheme, libraryModes } from './import-rules.mjs'
import { checkOutputPath, readJson, readText, writeTheme } from './script-files.mjs'
import { EXIT_OK, FLAG, Refusal, TEXT, UsageError, count, indented, readOptions, runMain } from './script-run.mjs'
import { dataFolder, userThemesFolder } from './theme-reading.mjs'

const USAGE = [
  'usage:',
  '  node import-theme.mjs import <name> --data <folder> [--id <id>] [--library <folder>] [--out <folder>] [--force]',
  '  node import-theme.mjs convert <file> --id <id> --data <folder> [--label <text>] [--out <folder>] [--force]',
  '  node import-theme.mjs list [filter] --data <folder> [--library <folder>] [--out <folder>]',
].join('\n')

// A library folder name: lowercase letters, digits and hyphens (all 908 folders). Stricter
// than a theme id, which must start with a letter; it also keeps the name inside the library.
const LIBRARY_NAME = /^[a-z0-9][a-z0-9-]*$/

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The library folder: `--library`, or the one in the config folder that holds the data folder. Throws a UsageError with neither. */
const libraryOf = options => options.library ?? join(dataFolder(options.data), '..', '..', 'marketplaces', 'claude-themes-library')

/** The folder of the user themes: `--out`, or the one in the data folder. Throws a UsageError with neither. */
const outOf = options => options.out ?? userThemesFolder(options.data)

// The options each command takes.
const OPTIONS = {
  import: { '--data': TEXT, '--library': TEXT, '--out': TEXT, '--id': TEXT, '--force': FLAG },
  convert: { '--data': TEXT, '--id': TEXT, '--label': TEXT, '--out': TEXT, '--force': FLAG },
  list: { '--data': TEXT, '--library': TEXT, '--out': TEXT },
}

/** Splits argv into the command, its positional (one; `list` takes zero or one) and its options. Throws UsageError. */
function parseArgs(argv) {
  const [command, ...rest] = argv

  if (command === undefined || !Object.hasOwn(OPTIONS, command)) {
    throw new UsageError(command === undefined ? 'no command given' : `unknown command "${command}"`)
  }
  const { positional, options } = readOptions(rest, OPTIONS[command], ` for ${command}`)

  if (command === 'list') {
    if (positional.length > 1) {
      throw new UsageError('list takes a filter, at most once')
    }
  } else if (positional.length !== 1) {
    throw new UsageError(`${command} takes ${command === 'import' ? 'a library theme name' : 'a theme file'}, once`)
  }
  if (command === 'convert' && options.id === undefined) {
    throw new UsageError('convert needs --id <id>, the id of the new theme')
  }

  return { command, target: positional[0], options }
}

/** The library's `themes` folder. Throws a Refusal when the library has none. */
function themesRoot(library) {
  const root = join(library, 'themes')

  if (!existsSync(root) || !statSync(root).isDirectory()) {
    throw new Refusal(`the library folder has no themes folder: ${root}`)
  }

  return root
}

/** Every folder `<library>/themes/<family>/<name>`, in family order. */
function findThemeFolders(library, name) {
  const root = themesRoot(library)

  if (!LIBRARY_NAME.test(name)) {
    return []
  }

  return readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => join(root, entry.name, name))
    .filter(path => existsSync(path) && statSync(path).isDirectory())
}

/** A library theme's code file, as `importTheme` and `libraryModes` take it. Throws a Refusal when it cannot be read. */
function readRegister(folder) {
  const path = join(folder, 'hooks', 'register.ts')

  return { path, text: readText(path, 'the theme file') }
}

/** An import up to the write: all the file work, then the one call to `importTheme`. Answers its data and the output `path`. */
function runImport(name, options) {
  const library = libraryOf(options)
  const out = outOf(options)
  const folders = findThemeFolders(library, name)

  if (folders.length === 0) {
    throw new Refusal(`no theme named "${name}" in ${join(library, 'themes')}`)
  }
  if (folders.length > 1) {
    throw new Refusal(`more than one theme is named "${name}":\n${indented(folders)}`)
  }
  const id = options.id ?? name

  if (options.id === undefined && !ID_PATTERN.test(name)) {
    throw new Refusal(
      `"${name}" is not a valid theme id (lowercase letters, digits and hyphens, starting with a letter, 32 characters at most); pass --id <id> to import it under another id`,
    )
  }
  const [folder] = folders
  const path = checkOutputPath(out, id, options.force === true)
  const manifest = readJson(join(folder, '.claude-plugin', 'plugin.json'), 'the plugin manifest')
  const register = readRegister(folder)
  const terminalPath = join(folder, 'themes', `${name}.json`)
  const terminal = existsSync(terminalPath) ? readJson(terminalPath, 'the terminal theme') : undefined
  const isInLibrary = other => findThemeFolders(library, other).length === 1

  return { ...importTheme({ name, id, manifest, register, terminal, isInLibrary }), path }
}

/** A convert up to the write: the read and the output path check, then the one call to `convertTheme`. Answers its data and the output `path`. */
function runConvert(file, options) {
  const out = outOf(options)
  const theme = readJson(file, 'the theme file')
  const { id, label } = options
  const path = checkOutputPath(out, id, options.force === true)

  return { ...convertTheme({ path: file, theme, id, label }), path }
}

// A user theme's `source` as import writes it: the library theme's name, then `@<version>`.
const SOURCE = /^claude-themes-library\/([^@/]+)(?:@.*)?$/

/** The library's version: `metadata.version` of its marketplace manifest. Throws a Refusal. */
function libraryVersion(library) {
  const path = join(library, '.claude-plugin', 'marketplace.json')
  const version = readJson(path, 'the library manifest')?.metadata?.version

  if (typeof version !== 'string' || version === '') {
    throw new Refusal(`the library manifest ${path} has no metadata.version`)
  }

  return version
}

/** A library theme name to the sorted ids of the user themes in `out` whose source names it. */
function userIdsBySource(out) {
  const ids = new Map()

  if (!existsSync(out) || !statSync(out).isDirectory()) {
    return ids
  }
  for (const file of readdirSync(out).filter(name => name.endsWith('.json'))) {
    let theme

    try {
      theme = readJson(join(out, file), 'a user theme')
    } catch (error) {
      if (!(error instanceof Refusal)) {
        throw error
      }
      continue
    }
    const name = isObject(theme) && typeof theme.id === 'string' && typeof theme.source === 'string' ? SOURCE.exec(theme.source)?.[1] : undefined

    if (name !== undefined) {
      ids.set(name, [...(ids.get(name) ?? []), theme.id].sort())
    }
  }

  return ids
}

/** The modes a library theme folder holds, as list shows them: `{ text, two }`, with `?` when it cannot be read. */
function modesOf(folder) {
  try {
    const modes = libraryModes(readRegister(folder))

    return modes.length === 0 ? { text: '?', two: false } : { text: modes.join(', '), two: modes.length === 2 }
  } catch (error) {
    if (!(error instanceof Refusal)) {
      throw error
    }

    return { text: '?', two: false }
  }
}

/** The lines `list` prints: the header, then one row per library theme whose name holds `filter`, sorted by name. */
function listLibrary(filter, options) {
  const library = libraryOf(options)
  const out = outOf(options)
  const root = themesRoot(library)
  const version = libraryVersion(library)
  const needle = filter?.toLowerCase()
  const folders = path => readdirSync(path, { withFileTypes: true }).filter(entry => entry.isDirectory())
  const themes = folders(root)
    .flatMap(family => folders(join(root, family.name)).map(entry => ({ name: entry.name, folder: join(root, family.name, entry.name) })))
    .filter(theme => needle === undefined || theme.name.toLowerCase().includes(needle))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const ids = userIdsBySource(out)
  const rows = themes.map(theme => {
    const { text, two } = modesOf(theme.folder)

    return [`${theme.name}${two ? '*' : ''}`, text, (ids.get(theme.name) ?? ['-']).join(', ')]
  })
  const widths = [0, 1].map(column => Math.max(0, ...rows.map(row => row[column].length)))

  return [
    `claude-themes-library ${version}: ${count(themes.length, 'theme')}${filter === undefined ? '' : ` matching "${filter}"`}`,
    ...rows.map(row => `${row[0].padEnd(widths[0])}  ${row[1].padEnd(widths[1])}  ${row[2]}`),
  ]
}

function main(argv) {
  const args = parseArgs(argv)

  if (args.command === 'list') {
    for (const line of listLibrary(args.target, args.options)) {
      console.log(line)
    }

    return EXIT_OK
  }
  const result = args.command === 'import' ? runImport(args.target, args.options) : runConvert(args.target, args.options)

  writeTheme(result.path, result.theme)
  console.log(`wrote ${result.path}`)
  if (args.command === 'import') {
    console.log(`${result.warnings.length} warnings`)
  } else {
    for (const warning of result.warnings) {
      console.log(`warning: ${warning}`)
    }
  }
  for (const note of result.notes) {
    console.log(`note: ${note}`)
  }
  if (args.command === 'import') {
    console.log(`next: run /theme-hub reload, then /theme-hub ${result.theme.id}`)
  }
  if (result.flatText !== undefined) {
    console.log(`note: ${result.flatText}`)
  }

  return EXIT_OK
}

runMain('import-theme', USAGE, () => main(process.argv.slice(2)))
