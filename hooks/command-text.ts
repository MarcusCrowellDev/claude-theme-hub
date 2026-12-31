// The /theme-hub command text: the parsing and wording that the command module uses (argument parsing, list text, reply text and the typeahead).
// Pure: the session runs the switch and this module words its result.

import type { CommandRunResult } from 'claude-code'

import { warningCount } from './apply.js'
import { firstProblem } from './catalogue.js'
import type { Entry, StyleEntry, ThemeEntry } from './catalogue.js'
import { errorText } from './error-text.js'
import type { MessageSettings, SaveResult, SessionView, StyleSwitchResult, SwitchResult } from './session.js'
import type { StyleFile } from './style-schema.js'
import { styleVerdictReport } from './style-verdict.js'
import { terminalReplyLines } from './terminal.js'
import type { ThemeFile } from './theme-schema.js'
import { themeVerdict, themeVerdictReport } from './theme-verdict.js'
import type { ThemeHubOverriddenBy } from '../types'

const ALL_SHOWN: MessageSettings = { isAppliedShown: true, isContrastShown: true }

/** What the shared texts need to know of a kind. `T` is its parsed file. */
type Kind<T> = {
  word: 'theme' | 'style'
  /** The command that switches to one, up to its id. */
  command: string
  /** How a valid file's row reads, up to its origin. */
  valueText: (value: T) => string
  /** One entry's check: its Verdict report. */
  report: (entry: Entry<T>, shown: MessageSettings) => string
  /** The last sentence of reload's "is gone" line. */
  goneAdvice: string
}

const THEME: Kind<ThemeFile> = {
  word: 'theme',
  command: '/theme-hub',
  valueText: theme => `${theme.label}, ${theme.mode}`,
  report: (entry, { isContrastShown }) => {
    const name = `${entry.id} (${entry.origin})`
    // An invalid entry reports the problems the scan found. A valid one is judged with no file name: the scan already checked the id against it.
    const verdict = entry.value === undefined ? { errors: entry.problems, warnings: [] } : themeVerdict(entry.value)

    // Every theme warning is a contrast warning, so with those hidden the errors-only report of a style fits.
    return isContrastShown ? themeVerdictReport(name, verdict) : styleVerdictReport(name, verdict)
  },
  goneAdvice: 'Run /theme-hub <id> to pick another theme.',
}

const STYLE: Kind<StyleFile> = {
  word: 'style',
  command: '/theme-hub style',
  valueText: style => style.label,
  // The scan ran every style rule: a valid entry holds no problem.
  report: entry => styleVerdictReport(`${entry.id} (${entry.origin})`, { errors: entry.problems }),
  goneAdvice: 'Run /theme-hub style <id> to pick another style, or /theme-hub style off.',
}

/** What a list or the typeahead says of one entry. Runs no Verdict: the typeahead asks on every keystroke. */
function rowText<T>(kind: Kind<T>, entry: Entry<T>): string {
  return entry.value === undefined
    ? `invalid (${entry.origin}): ${firstProblem(entry)}`
    : `${kind.valueText(entry.value)}, ${entry.origin}`
}

/** The rows of a list, one line each, in the order given, `activeId`'s marked. */
function listRows<T>(kind: Kind<T>, entries: readonly Entry<T>[], activeId: string | null): string[] {
  return entries.map(entry => `  ${entry.id}: ${rowText(kind, entry)}${entry.id === activeId ? ' (Active)' : ''}`)
}

/** The typeahead's rows for the ids, in the order given. */
function idRows<T>(kind: Kind<T>, entries: readonly Entry<T>[]): Suggestion[] {
  return entries.map(entry => ({ text: entry.id, label: entry.id, description: rowText(kind, entry) }))
}

/** The check of one id, or of every entry. */
function checkReports<T>(kind: Kind<T>, entries: readonly Entry<T>[], id: string | undefined, shown: MessageSettings): string {
  if (id !== undefined) {
    const entry = entries.find(one => one.id === id)

    return entry === undefined ? unknownText(kind, entries, id) : kind.report(entry, shown)
  }

  return entries.length === 0 ? `No ${kind.word}s found.` : entries.map(entry => kind.report(entry, shown)).join('\n\n')
}

/** The refusal for an id that no file of the kind has. */
function unknownText<T>(kind: Kind<T>, entries: readonly Entry<T>[], id: string): string {
  const ids = entries.map(entry => entry.id)

  return `No ${kind.word} has the id "${id}", so nothing changed. Ids: ${ids.length === 0 ? '(none)' : ids.join(', ')}.`
}

/** The refusal for an invalid file of either kind. */
function invalidText(entry: ThemeEntry | StyleEntry, reason: string): string {
  return `${entry.file} is invalid, so nothing changed: ${reason}`
}

/** Reload's count line for one kind, indented under the heading. */
function countLine<T>(label: 'Themes' | 'Styles', entries: readonly Entry<T>[]): string {
  const user = entries.filter(entry => entry.origin === 'user').length
  const invalid = entries.filter(entry => entry.value === undefined).length

  return `  ${label}: ${entries.length} (${entries.length - user} bundled, ${user} user), ${invalid} invalid.`
}

/** Reload's line on the active theme or style when its file changed or is gone, else none. */
function diskLines<T>({ word, command, goneAdvice }: Kind<T>, entries: readonly Entry<T>[], id: string, signature: string): string[] {
  const now = entries.find(entry => entry.id === id)

  if (now === undefined) {
    return [`The active ${word} ${id} is gone from the ${word} folders. The app keeps its look. ${goneAdvice}`]
  }

  return now.signature === signature ? [] : [`The active ${word} ${id} changed on disk. Reload does not reapply it: run ${command} ${id} to apply the change.`]
}

export type Parsed =
  | { kind: 'list' }
  | { kind: 'switch'; id: string }
  | { kind: 'check'; id?: string }
  | { kind: 'reload' }
  | { kind: 'style-list' }
  | { kind: 'style-check'; id?: string }
  /** `id` is `null` for `style off`. */
  | { kind: 'style-switch'; id: string | null }
  | { kind: 'usage'; text: string }

/** Pure: splits the raw text after `/theme-hub`. */
export function parseArgs(raw: string): Parsed {
  const words = raw.trim().split(/\s+/).filter(word => word !== '')

  const [id] = words

  if (id === undefined) {
    return { kind: 'list' }
  }
  if (id === 'reload') {
    return words.length === 1 ? { kind: 'reload' } : { kind: 'usage', text: '/theme-hub reload takes no argument.' }
  }
  if (id === 'check') {
    return words.length <= 2 ? { kind: 'check', id: words[1] } : { kind: 'usage', text: '/theme-hub check takes one theme id, or none to check every theme.' }
  }
  if (id === 'style') {
    const [, second, third] = words

    if (second === undefined) {
      return { kind: 'style-list' }
    }
    if (second === 'check') {
      return words.length <= 3
        ? { kind: 'style-check', id: third }
        : { kind: 'usage', text: '/theme-hub style check takes one style id, or none to check every style.' }
    }

    if (words.length > 2) {
      return { kind: 'usage', text: '/theme-hub style takes one style id, or off, and you gave more. Run /theme-hub style to see the ids.' }
    }

    return { kind: 'style-switch', id: second === 'off' ? null : second }
  }
  if (words.length > 1) {
    return { kind: 'usage', text: `/theme-hub takes one theme id, and you gave ${words.length} words. Run /theme-hub to see the ids.` }
  }

  return { kind: 'switch', id }
}

/** Every reply is text for the person alone: it never enters the model's context. An empty one has no `text`, so the app shows nothing. */
export function reply(text: string): CommandRunResult {
  return text === '' ? { isTextDisplayOnly: true } : { text, isTextDisplayOnly: true }
}

/** The line `/theme-hub` shows in a stepped-aside session. */
function overriddenText(by: ThemeHubOverriddenBy): string {
  return `This session: overridden by ${by.plugin}, which ${by.action === 'set' ? 'set a theme' : 'cleared the theme'}. Run /theme-hub <id> to apply a theme here again.`
}

/**
 * The line that ends the theme list: the active style by label and id (the id alone when its
 * file is invalid; the id with a note when no file has it, as `/theme-hub style` marks nothing
 * then), or none.
 */
export function activeStyleText(styles: readonly StyleEntry[], activeStyleId: string | null): string {
  if (activeStyleId === null) {
    return 'No style is active.'
  }
  const entry = styles.find(one => one.id === activeStyleId)

  if (entry === undefined) {
    return `Active style: ${activeStyleId} (not in the style folders).`
  }
  const label = entry.value?.label

  return label === undefined ? `Active style: ${activeStyleId}.` : `Active style: ${label} (${activeStyleId}).`
}

/**
 * The list: one line per theme, the active one marked, a first line when the session stepped
 * aside, and `styleLine` (from `activeStyleText`) last, when given.
 */
export function listText(entries: readonly ThemeEntry[], activeId: string, overriddenBy?: ThemeHubOverriddenBy, styleLine?: string): string {
  const lines = listRows(THEME, entries, activeId)
  const head = overriddenBy === undefined ? '' : `${overriddenText(overriddenBy)}\n`
  const tail = styleLine === undefined ? '' : `\n${styleLine}`

  return lines.length === 0
    ? `${head}No themes found.${tail}`
    : `${head}Themes:\n${lines.join('\n')}${tail}`
}

/** `/theme-hub check [id]`: one theme or all of them, errors only without `isContrastShown`. Applies nothing. */
export function checkText(entries: readonly ThemeEntry[], id?: string, shown: MessageSettings = ALL_SHOWN): string {
  return checkReports(THEME, entries, id, shown)
}

/** The styles, one line each, in the order given, `activeId`'s row marked; a last line when no row is active. */
export function styleListText(entries: readonly StyleEntry[], activeId: string | null = null): string {
  const lines = listRows(STYLE, entries, activeId)
  const isMarked = entries.some(entry => entry.id === activeId)
  const tail = isMarked ? '' : '\nNo style is active.'

  return lines.length === 0 ? `No styles found.${tail}` : `Styles:\n${lines.join('\n')}${tail}`
}

/** `/theme-hub style check [id]`: one style or all of them, then this session's last style warnings. Applies nothing. */
export function styleCheckText(entries: readonly StyleEntry[], id?: string, styleWarnings: readonly string[] = []): string {
  const body = checkReports(STYLE, entries, id, ALL_SHOWN)
  const lines = styleWarnings.map(warning => `last apply warning: ${warning}`)

  return lines.length === 0 ? body : `${body}\n\n${lines.join('\n')}`
}

/** The unsaved-session line a switch reply appends when the store write failed. */
const unsavedLine = (saved: SaveResult): string[] =>
  'reason' in saved ? [`It is applied in this session but not saved, so new sessions will not use it: ${saved.reason}.`] : []

/**
 * The reply to `/theme-hub <id>`, worded from what the session's switch came to. `entries`
 * and `id` are what the switch was given: the unknown text lists the ids. Without
 * `isAppliedShown` a good switch leaves out its head line and contrast count, so it may be empty;
 * without `isContrastShown` it leaves out the count alone.
 */
export function switchText(entries: readonly ThemeEntry[], id: string, result: SwitchResult, shown: MessageSettings = ALL_SHOWN): string {
  switch (result.kind) {
    case 'unknown':
      return unknownText(THEME, entries, id)
    case 'invalid':
      return invalidText(result.entry, result.reason)
    case 'refused':
      return `The app refused ${result.entry.file}, so nothing changed: ${errorText(result.error)}`
    case 'switched': {
      const head = shown.isAppliedShown ? [`Switched to ${result.entry.value?.label ?? id}.`] : []
      const lines = [...head, ...result.styleWarnings]

      if (shown.isAppliedShown && shown.isContrastShown && result.warnings.length > 0) {
        lines.push(warningCount(result.warnings))
      }
      if ('reason' in result.saved) {
        lines.push(...unsavedLine(result.saved))
      } else if (result.terminal !== undefined) {
        lines.push(...terminalReplyLines(result.terminal))
      }

      return lines.join('\n')
    }
  }
}

/**
 * The reply to `/theme-hub style <id>` and `/theme-hub style off`, worded from what the session's
 * style switch came to. `styles` and `id` are what the switch was given: the unknown text lists the ids.
 * Without `isAppliedShown` a good switch leaves out its head line, so it may be empty.
 */
export function styleSwitchText(styles: readonly StyleEntry[], id: string | null, result: StyleSwitchResult, isAppliedShown = true): string {
  switch (result.kind) {
    case 'unknown':
      return unknownText(STYLE, styles, id ?? 'off')
    case 'invalid':
      return invalidText(result.entry, result.reason)
    case 'theme-unusable':
      return result.entry === undefined
        ? `No theme has the id "${result.themeId}", so the style has no theme to apply with and nothing changed. Run /theme-hub <id> to pick a theme.`
        : `The theme to apply the style with, ${result.entry.file}, is invalid, so nothing changed: ${result.reason}`
    case 'refused': {
      const what = result.style === undefined ? 'turning the style off' : result.style.file
      const lines = [`The app refused ${what}, so nothing changed: ${errorText(result.error)}`]

      if ('rollbackError' in result) {
        lines.push(`Setting the last style again failed too: ${errorText(result.rollbackError)}`)
      }

      return lines.join('\n')
    }
    case 'switched': {
      const head = result.style === undefined ? 'Style is off.' : `Switched style to ${result.style.value?.label ?? result.style.id}.`

      return [...(isAppliedShown ? [head] : []), ...result.styleWarnings, ...unsavedLine(result.saved)].join('\n')
    }
  }
}

/** `/theme-hub reload`: a heading, the counts from a fresh scan of both catalogues, and a line when the active theme's or style's file changed or is gone. It never reapplies. */
export function reloadText(
  entries: readonly ThemeEntry[],
  view: Pick<SessionView, 'appliedId' | 'appliedSignature' | 'appliedStyle'>,
  styles: readonly StyleEntry[],
): string {
  const lines = ['Rescanned the theme and style folders.', countLine('Themes', entries), countLine('Styles', styles)]

  if (view.appliedId !== undefined && view.appliedSignature !== undefined) {
    lines.push(...diskLines(THEME, entries, view.appliedId, view.appliedSignature))
  }
  const style = view.appliedStyle

  if (style !== undefined && style !== null) {
    lines.push(...diskLines(STYLE, styles, style.id, style.signature))
  }

  return lines.join('\n')
}

/** One row of the typeahead: what taking it writes, and what it shows. */
export type Suggestion = { text: string; label?: string; description?: string }

const wordRow = ([word, description]: readonly [string, string]): Suggestion => ({ text: word, label: word, description })

/** The subcommand words and help lines the typeahead offers after `/theme-hub ` and `/theme-hub style `. */
const ROOT_WORDS: readonly (readonly [string, string])[] = [
  ['check', 'List every problem in one theme or all, without switching'],
  ['reload', 'Rescan the theme and style folders'],
  ['style', 'List the styles, switch, turn off or check them'],
]
const STYLE_WORDS: readonly (readonly [string, string])[] = [
  ['check', 'List every problem in one style or all, without switching'],
  ['off', 'Turn the style off'],
]

/**
 * Pure: the rows for the typeahead. Only after `/theme-hub `: the first word offers the theme
 * ids plus `check`, `reload` and `style`, the word after `check` the theme ids, the word after
 * `style` `check`, `off` and the style ids, and the word after `style check` the style ids.
 * `start` is where the token begins in `text`; the rows are those whose text starts with the token.
 */
export function suggestionRows(
  entries: readonly ThemeEntry[],
  text: string,
  token: string,
  start: number,
  styles: readonly StyleEntry[],
): Suggestion[] {
  const prefix = '/theme-hub '

  if (!text.startsWith(prefix) || start < prefix.length) {
    return []
  }
  const before = parseArgs(text.slice(prefix.length, start))
  const wanted = token.toLowerCase()
  let rows: Suggestion[] = []

  switch (before.kind) {
    case 'list':
      rows = [...idRows(THEME, entries), ...ROOT_WORDS.map(wordRow)]
      break
    case 'check':
      rows = before.id === undefined ? idRows(THEME, entries) : []
      break
    case 'style-list':
      rows = [...STYLE_WORDS.map(wordRow), ...idRows(STYLE, styles)]
      break
    case 'style-check':
      rows = before.id === undefined ? idRows(STYLE, styles) : []
      break
  }

  return rows.filter(row => row.text.toLowerCase().startsWith(wanted))
}
