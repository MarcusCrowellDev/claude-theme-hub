// The apply module: one call, `applyEntry`, checks a theme's entry, sets it with the chosen
// style, handles a refusal and answers what was applied or why nothing was. It writes no log,
// publishes nothing and keeps no state: the session does all three. The verdict module judges
// the theme and builds its colors; the style's parts go in unchanged, since the style scan
// already checked them. The stored-style rule, which chooses that style, is here too.

import type { ThemeSetArgs } from 'claude-code'

import { firstProblem } from './catalogue.js'
import type { StyleEntry, ThemeEntry } from './catalogue.js'
import { errorText } from './error-text.js'
import type { ThemeFileStyle } from './style-schema.js'
import { themeVerdict } from './theme-verdict.js'
import type { ThemeFile } from './theme-schema.js'

/** The count the transcript and the switch reply show for contrast warnings: `1 contrast warning`, `12 contrast warnings`. */
export const warningCount = (warnings: readonly string[]): string => `${warnings.length} contrast warning${warnings.length === 1 ? '' : 's'}`

/** The verdict on a catalogue entry, reached before any engine call. `warnings` are contrast lines, which never block. */
export type Checked =
  | { isOk: true; theme: ThemeFile; args: ThemeSetArgs; warnings: string[] }
  | { isOk: false; reason: string }

/**
 * Checks a catalogue entry of either form: the scan's first problem, else the Verdict's first
 * error. A good one carries the `$.theme.set` argument, with `style`'s parts when given.
 */
export function checkEntry(entry: ThemeEntry, style?: ThemeFileStyle): Checked {
  const theme = entry.value

  if (theme === undefined) {
    return { isOk: false, reason: firstProblem(entry) }
  }
  // No file name: the scan already checked the id against it.
  const { errors, warnings, colors } = themeVerdict(theme)

  // `colors` is only absent when there is an error, so the fallback reason never shows; it narrows the type.
  if (errors.length > 0 || colors === undefined) {
    return { isOk: false, reason: errors[0] ?? 'the theme cannot be applied' }
  }

  return { isOk: true, theme, args: withStyle({ colors, overrideColorScheme: theme.mode }, style), warnings }
}

/** `args` with `style` in place of its own. `undefined` leaves the key out: `$.theme.set` refuses `undefined`. */
function withStyle(args: ThemeSetArgs, style: ThemeFileStyle | undefined): ThemeSetArgs {
  const next = { ...args }

  delete next.style

  return style === undefined ? next : { ...next, style }
}

/** What `applyEntry` does when the app refuses the set. The caller picks it before the call. */
export type Refusal =
  /** Set again without the style. With no style in the set, there is nothing to drop and no second set. */
  | { kind: 'bare' }
  /** Put this style back on the same theme, or none. */
  | { kind: 'restore'; style: ActiveStyle | null }
  /** Leave things as they are. */
  | { kind: 'nothing' }

/** What an apply came to. Each caller words it its own way. */
export type ApplyResult =
  | {
      kind: 'applied'
      /** The entry's theme, as checked. */
      theme: ThemeFile
      /** The colors the set carried. */
      colors: ThemeSetArgs['colors']
      /** The contrast warnings, which never block. */
      warnings: string[]
      /** The chosen style; `null` when none was chosen or when the theme went in without it. */
      appliedStyle: ActiveStyle | null
      /** The style warnings, finished: the choice's line or the refusal's, or none. */
      styleWarnings: string[]
    }
  /** The entry is no good. Nothing was set. */
  | { kind: 'invalid'; reason: string }
  /** The app refused the theme. After `bare`, `error` is the last set's; `rollbackError` is there only when a `restore` threw too. */
  | { kind: 'failed'; error: unknown; rollbackError?: unknown }

/**
 * Checks `entry`, sets it through `setTheme` with `choice`'s style and, when that throws, does
 * what `onRefusal` says. Every set runs from the caller's own hook, so it reaches the observers
 * as theme-hub. Never throws.
 */
export async function applyEntry(
  setTheme: (args: ThemeSetArgs) => Promise<unknown>,
  entry: ThemeEntry,
  choice: StyleChoice,
  onRefusal: Refusal,
): Promise<ApplyResult> {
  const { style, line } = choice
  const checked = checkEntry(entry, style?.parts)

  if (!checked.isOk) {
    return { kind: 'invalid', reason: checked.reason }
  }
  const { theme, args, warnings } = checked
  const applied = (appliedStyle: ActiveStyle | null, styleLine: string | undefined): ApplyResult => ({
    kind: 'applied',
    theme,
    colors: args.colors,
    warnings,
    appliedStyle,
    styleWarnings: styleLine === undefined ? [] : [styleLine],
  })

  try {
    await setTheme(args)

    return applied(style ?? null, line)
  } catch (error) {
    if (onRefusal.kind === 'bare' && style !== undefined) {
      // An app that takes no style, or not this one, may still take the theme.
      try {
        await setTheme(withStyle(args, undefined))

        return applied(null, `The app refused the style, so the theme applied without it: ${errorText(error)}`)
      } catch (bareError) {
        return { kind: 'failed', error: bareError }
      }
    }
    if (onRefusal.kind === 'restore') {
      try {
        await setTheme(withStyle(args, onRefusal.style?.parts))
      } catch (rollbackError) {
        return { kind: 'failed', error, rollbackError }
      }
    }

    return { kind: 'failed', error }
  }
}

/** The style an apply sends: its id, label, the file's signature and its parts. */
export type ActiveStyle = { readonly id: string; readonly label: string; readonly signature: string; readonly parts: ThemeFileStyle }

/** The active style of a valid style entry; `undefined` for an invalid one. */
export function activeStyleOf(entry: StyleEntry): ActiveStyle | undefined {
  return entry.value === undefined ? undefined : { id: entry.id, label: entry.value.label, signature: entry.signature, parts: entry.value.parts }
}

/** The style an apply sends, if any, and the log line when the stored style gives none. Never both. */
export type StyleChoice = { style?: ActiveStyle; line?: string }

/** Whether a stored style value names a style id. */
const isStyleId = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** The style id a stored value names, or `null` when it names none. */
export const storedStyleId = (value: unknown): string | null => (isStyleId(value) ? value : null)

/**
 * The stored-style rule: turns the stored value and the style entries into the style an apply
 * sends, or a log line naming the style and why it gives none. Unset and `null` are none, with
 * no line; any other value that is no id, an unknown id and an invalid style give a line.
 */
export function resolveStyle(stored: unknown, entries: readonly StyleEntry[]): StyleChoice {
  if (stored === undefined || stored === null) {
    return {}
  }
  if (!isStyleId(stored)) {
    return { line: `The stored style ${JSON.stringify(stored)} is not a style id, so no style applied.` }
  }
  const entry = entries.find(one => one.id === stored)

  if (entry === undefined) {
    return { line: `The stored style "${stored}" is not in the style folders, so no style applied.` }
  }
  const style = activeStyleOf(entry)

  return style === undefined
    ? { line: `The stored style "${stored}" is invalid, so no style applied: ${firstProblem(entry)}` }
    : { style }
}
