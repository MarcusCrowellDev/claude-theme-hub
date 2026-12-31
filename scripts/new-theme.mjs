// How Import, Convert and Recolor put a new theme file together: its keys in the schema's order,
// and the Verdict on it. A plain ES module among the scripts. It reads no file, prints nothing
// and keeps nothing between calls.

import { THEME_KEYS } from '../hooks/theme-schema.js'
import { themeVerdict } from '../hooks/theme-verdict.js'
import { Refusal, indented } from './script-run.mjs'

/**
 * A new theme from `values`, which holds values under a theme file's keys: the keys come out in
 * the schema's order, and a key whose value is `undefined` is left out.
 */
export function newTheme(values) {
  return Object.fromEntries(THEME_KEYS.filter(key => values[key] !== undefined).map(key => [key, values[key]]))
}

/**
 * The Verdict on a new theme. Throws a Refusal that lists the error lines when it has any.
 * `what` names the theme in the message: `imported` or `recolored`. With no colors the errors
 * are the schema's or the color build's, and the message says so.
 */
export function newThemeVerdict(theme, what) {
  const verdict = themeVerdict(theme, theme.id)

  if (verdict.errors.length > 0) {
    throw new Refusal(
      verdict.colors === undefined
        ? `the ${what} theme could not be built:\n${indented(verdict.errors)}`
        : `the ${what} theme would not paint:\n${indented(verdict.errors)}`,
    )
  }

  return verdict
}
