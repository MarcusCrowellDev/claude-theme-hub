// What the Recolor test files share: a run of the Recolor script, the short calls to
// recolorTheme for an answer or a refusal, a donor theme, and the catppuccin-latte theme, which
// comes from importTheme. What every script test shares is in script-kit.mjs. It holds no tests,
// and its name keeps it out of both runners.

import { fileURLToPath } from 'node:url'

import { importTheme } from '../scripts/import-rules.mjs'
import { recolorTheme } from '../scripts/recolor-rules.mjs'
import { readTheme } from '../scripts/theme-reading.mjs'
import { importInput } from './import-kit.mjs'
import { refusal as refusalOf, runScript } from './script-kit.mjs'

const script = fileURLToPath(new URL('../scripts/recolor-theme.mjs', import.meta.url))

/** A run of the Recolor script; `options` are those of `runScript`. */
export const run = (args, options) => runScript(script, args, options)

/**
 * A call to `recolorTheme` in this process: the parsed base theme and the edit file's value,
 * where `undefined` is no edit file and `null` is a file that holds `null`. `set` lists --set
 * texts and `donor` comes from `donorOf`. Refusals name the base and the edit file by
 * `basePath` and `editPath`. Answers what `recolorTheme` answers, and throws its Refusal.
 */
export function recolorWith(theme, edits, { id = 'out-theme', label, set = [], donor, basePath = 'base.json', editPath = 'edits.json' } = {}) {
  const editFile = edits === undefined ? undefined : { path: editPath, value: edits }

  return recolorTheme({ base: { path: basePath, theme }, id, label, editFile, set, donor })
}

/** The message of the Refusal that `recolorWith` throws for these arguments; fails when it throws none, or any other error. */
export const refusal = (theme, edits, options) =>
  refusalOf(() => recolorWith(theme, edits, options), `no refusal for ${JSON.stringify({ edits, set: options?.set })}`)

/** The donor `recolorTheme` takes, read from the theme file at `path` (an id would search the person's own themes). */
export function donorOf(path, anchors = ['text-secondary', 'text-muted']) {
  const { theme, verdict } = readTheme(path)

  return { arg: path, theme, verdict, anchors }
}

/** Freezes `value` and all it holds, so a shared theme cannot change between tests; answers it. */
export function deepFreeze(value) {
  if (value !== null && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze)
    Object.freeze(value)
  }

  return value
}

let imported

/**
 * catppuccin-latte, a real light theme: `{ theme }`, the computed-form theme an Import gives,
 * frozen. The first call makes it, with `importTheme` and no program run.
 */
export function latte() {
  imported ??= deepFreeze({ theme: importTheme(importInput('catppuccin-latte')).theme })

  return imported
}
