// What the Node scripts need to read a theme: theme lookup by path or id, the painted slot
// map, and the Flat text check with its note line. Which slot shows each color role is
// paintedColors' rule, in ../hooks/theme-schema.js. A plain ES module among the scripts: it
// reads files (through script-files.mjs), which the mod's own modules do not. Each function
// takes what it needs and keeps no state.

import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { paintedColors } from '../hooks/theme-schema.js'
import { themeVerdict } from '../hooks/theme-verdict.js'
import { BUNDLED_THEMES, readJson } from './script-files.mjs'
import { Refusal, UsageError, indented } from './script-run.mjs'

/**
 * theme-hub's data folder, as `--data` gives it. Its name holds the marketplace's name, and the
 * Claude config folder can be anywhere, so no script guesses it. Throws a UsageError for a
 * missing, empty or relative one, which would put files in the working folder.
 */
export function dataFolder(data) {
  if (data === undefined) {
    throw new UsageError("give --data <folder>, theme-hub's data folder")
  }
  if (!isAbsolute(data)) {
    throw new UsageError(`--data takes the full path of theme-hub's data folder, not "${data}"`)
  }

  return data
}

/** The user themes folder in the data folder `data`: where the importer and Recolor write by default. Throws `dataFolder`'s UsageError. */
export const userThemesFolder = data => join(dataFolder(data), 'themes')

/** True when `arg` is a path: it holds a path separator or ends in `.json`. Anything else is an id. */
function isThemePath(arg) {
  return /[\\/]/.test(arg) || /\.json$/i.test(arg)
}

/**
 * The theme file `arg` names: `arg` itself when it is a path, else `<id>.json` in the user
 * themes folder of `data`, then in the bundled themes folder. A path is not checked: a missing
 * file fails at the read. Throws a Refusal naming both folders for an id found in neither, and
 * `dataFolder`'s UsageError for an id with no data folder.
 */
export function findThemeFile(arg, data) {
  if (isThemePath(arg)) {
    return arg
  }
  const folders = [userThemesFolder(data), BUNDLED_THEMES]
  const found = folders.map(folder => join(folder, `${arg}.json`)).find(path => existsSync(path))

  if (found === undefined) {
    throw new Refusal(`no theme "${arg}": looked for ${arg}.json in ${folders[0]} and in ${folders[1]}`)
  }

  return found
}

/**
 * Reads the theme `arg` names (a path, or an id looked up with `data`). Answers `{ path, theme, verdict }` where
 * `theme` is the parsed value and `verdict.colors` is built; `verdict.errors` may still
 * hold the Verdict's won't-paint lines. Throws a Refusal: `findThemeFile`'s for an unknown
 * id, `readJson`'s for a file fault, or one naming the path when the theme fails the schema
 * check or its colors cannot be built.
 */
export function readTheme(arg, data) {
  const path = findThemeFile(arg, data)
  const theme = readJson(path, 'the theme file')
  const verdict = themeVerdict(theme)

  if (verdict.colors === undefined) {
    throw new Refusal(`${path} cannot be painted:\n${indented(verdict.errors)}`)
  }

  return { path, theme, verdict }
}

/** The painted slot map of a parsed theme in its own mode: `colors.inputs[mode]`. */
export function paintedSlots(theme, colors) {
  return colors.inputs[theme.mode]
}

/**
 * The color a parsed theme's `text-primary` and `text-secondary` both paint (lower case),
 * or `undefined` when they differ, whatever their case: the theme has Flat text.
 * `text-muted` does not matter.
 */
function flatTextColor(theme, colors) {
  const { anchors } = paintedColors(paintedSlots(theme, colors), theme.mode)
  const primary = anchors['text-primary'].hex?.toLowerCase()
  const secondary = anchors['text-secondary'].hex?.toLowerCase()

  return primary === secondary ? primary : undefined
}

/**
 * The note line for a parsed theme with Flat text, with no prefix, or `undefined` when it
 * has none. `inspect`, Recolor and Import print the same line.
 */
export function flatTextNote(theme, colors) {
  const color = flatTextColor(theme, colors)

  return color === undefined
    ? undefined
    : `Flat text: text-primary and text-secondary both paint ${color}, so secondary text such as thinking and tool text looks like body text. The theme-maker skill's "Dim thinking text" recipes give it its own color.`
}
