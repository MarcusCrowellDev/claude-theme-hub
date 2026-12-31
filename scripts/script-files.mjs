// What the Node scripts share to read and write files: one read for text, one for JSON, one
// check of the output path, one write of a theme, one message per fault, and the Validators'
// walk over a file or a folder. A plain ES module among the scripts. It keeps nothing between
// calls, prints nothing and reads no command line.
//
// Every fault of a read, the output path check or the write is a Refusal (script-run.mjs).
// `what` is the name the calling script gives the file, such as "the theme file":
//   missing          <what> <path> does not exist
//   cannot be read   cannot read <what> <path>: <reason> (a folder counts as one)
//   bad JSON         <what> <path> is not valid JSON: <reason>
// A file that starts with a byte order mark is refused: as bad JSON by readJson, as a file
// that cannot be read by readText. The advice comes from theme-verdict.js faultReason.
//
// The walk (filesToCheck) throws nothing for a file it cannot read, so that one bad file does
// not stop a folder check. It keeps a byte order mark, which the Verdict reports.
//
// No script writes into the mod's bundled-themes folder (checkOutputPath): not through a
// link, a hard link, a \\?\ path or another case.

import { existsSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { faultReason } from '../hooks/theme-verdict.js'
import { Refusal, errorText } from './script-run.mjs'

/** The plugin's bundled themes folder, found from this file. */
export const BUNDLED_THEMES = fileURLToPath(new URL('../bundled-themes/', import.meta.url))

/** The file's text, a byte order mark kept, as `{ text }`, or `{ error }` when the read fails. Throws nothing. */
function readKept(path) {
  try {
    return { text: readFileSync(path, 'utf8') }
  } catch (error) {
    return { error }
  }
}

/** The file's text, a byte order mark kept. Throws a Refusal when it is missing or cannot be read. */
function rawText(path, what) {
  const { text, error } = readKept(path)

  if (error !== undefined) {
    throw new Refusal(error.code === 'ENOENT' ? `${what} ${path} does not exist` : `cannot read ${what} ${path}: ${errorText(error)}`)
  }

  return text
}

/** The text of the file at `path`. Throws a Refusal for a missing file, a failed read or a byte order mark. */
export function readText(path, what) {
  const text = rawText(path, what)
  const fault = faultReason(text)

  if (fault !== undefined) {
    throw new Refusal(`cannot read ${what} ${path}: ${fault}`)
  }

  return text
}

/** The parsed value of the JSON file at `path`. Throws a Refusal for a missing file, a failed read, a byte order mark or bad JSON. */
export function readJson(path, what) {
  const text = rawText(path, what)

  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Refusal(`${what} ${path} is not valid JSON: ${faultReason(text, error)}`)
  }
}

/** The names of the .json files in `folder`, folders skipped, sorted. */
const jsonFiles = folder =>
  readdirSync(folder, { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => entry.name)
    .sort()

/**
 * What a Validator checks at `path`: the file itself, or the .json files of the folder.
 * Answers `{ reason }` when there is nothing to check, else `{ files }` in report order: each
 * `{ label, name, text }`, or `{ label, name, readFault }` with the system's reason for one
 * that cannot be read. `name` is what the file's id must match: its name without .json in a
 * folder or with `isCheckName`, else undefined. A path that exists but cannot be opened or
 * listed is one file, labelled `path`, with no `name`. Throws nothing for a file it cannot
 * read.
 */
export function filesToCheck(path, isCheckName) {
  let isFolder
  let labels

  try {
    isFolder = statSync(path).isDirectory()
    labels = isFolder ? jsonFiles(path) : [path]
  } catch (error) {
    return error.code === 'ENOENT' ? { reason: 'the path does not exist' } : { files: [{ label: path, readFault: errorText(error) }] }
  }
  if (labels.length === 0) {
    return { reason: 'the folder holds no .json files' }
  }

  return {
    files: labels.map(label => {
      const { text, error } = readKept(isFolder ? join(path, label) : label)
      const name = isFolder || isCheckName ? basename(label).replace(/\.json$/, '') : undefined

      return error === undefined ? { label, name, text } : { label, name, readFault: errorText(error) }
    }),
  }
}

/** `path` made absolute with its links resolved. Of a path that does not exist, the nearest parent that does is resolved. */
function realPath(path) {
  const full = resolve(path)

  try {
    return realpathSync(full)
  } catch {
    const parent = dirname(full)

    return parent === full ? full : join(realPath(parent), basename(full))
  }
}

/** Which file or folder `path` names, however it is spelled; undefined when the system will not say. */
function identity(path) {
  try {
    const { dev, ino } = statSync(path, { bigint: true })

    return `${dev}:${ino}`
  } catch {
    return undefined
  }
}

/**
 * True when `folder` is the bundled themes folder or inside it: links resolved, then it and
 * each folder above it compared with that folder by identity, not by the text of the path.
 */
function insideBundled(folder) {
  const bundled = identity(BUNDLED_THEMES)

  for (let at = realPath(folder); ; at = dirname(at)) {
    if (identity(at) === bundled) {
      return true
    }
    if (dirname(at) === at) {
      return false
    }
  }
}

/** Where a write to `path` lands: `path` itself, or what the link there names, link after link. */
function writtenAt(path) {
  let at = path

  // Windows and Linux both give up on a write long before 100 links.
  for (let links = 0; links < 100; links++) {
    try {
      at = resolve(realPath(dirname(at)), readlinkSync(at))
    } catch {
      break // not a link, or nothing there
    }
  }

  return at
}

/**
 * True when a write to the file at `path` would change a file of the bundled themes folder,
 * or make one there: `path` is a link into that folder, or a hard link to a file in it.
 */
function leadsIntoBundled(path) {
  const at = writtenAt(path)

  if (at !== path && insideBundled(dirname(at))) {
    return true
  }
  const target = identity(path)

  return target !== undefined && readdirSync(BUNDLED_THEMES, { recursive: true }).some(name => identity(join(BUNDLED_THEMES, name)) === target)
}

/**
 * The path a theme with `id` is written to, `<out>/<id>.json`. Throws a Refusal for an `out`
 * that is the bundled themes folder or inside it, then for a file there that leads into that
 * folder, then for a file already there unless `force`. `id` need not have passed the schema
 * yet: the check writes nothing.
 */
export function checkOutputPath(out, id, force) {
  if (insideBundled(out)) {
    throw new Refusal(`${out} is inside the mod's bundled-themes folder, which theme-hub's scripts never write to`)
  }
  const path = join(out, `${id}.json`)

  if (leadsIntoBundled(path)) {
    throw new Refusal(`${path} leads to a file in the mod's bundled-themes folder, which theme-hub's scripts never write to`)
  }
  if (existsSync(path) && !force) {
    throw new Refusal(`${path} already exists; pass --force to replace it`)
  }

  return path
}

/** Writes `theme` to `path` as JSON, making a missing folder. Throws a Refusal when the write fails. */
export function writeTheme(path, theme) {
  try {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, `${JSON.stringify(theme, null, 2)}\n`)
  } catch (error) {
    throw new Refusal(`cannot write ${path}: ${errorText(error)}`)
  }
}
