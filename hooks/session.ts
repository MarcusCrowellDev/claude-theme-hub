// The session module: one session's state, reached through one host interface that
// theme-hub defines. The hooks module fills the host from `$`; tests fill it from
// memory. The session owns its state: this module makes it, hands out an opaque handle,
// and is the only code that reads or writes inside it. Everyone else reads `Session.view`.
// The session also owns every status-line text it shows, and the step-aside decision: it takes
// each theme call whole (`noticeThemeCall`) and decides whether to ignore it, skip it as denied
// or step aside. Its interface is eight members; the operations behind them are local to
// `createSession`. Its sync poll reads two store keys, the active theme and the active style,
// and follows either in one apply. The interface types live in `session-types.ts`; this module re-exports them.

import { activeStyleOf, applyEntry, resolveStyle, storedStyleId, warningCount } from './apply.js'
import type { ActiveStyle, ApplyResult, Refusal, StyleChoice } from './apply.js'
import { firstProblem, lookupEntry, themeFileName } from './catalogue.js'
import type { Catalogue, StyleEntry, ThemeEntry } from './catalogue.js'
import { errorText } from './error-text.js'
import { publishedOf } from './provider.js'
import type { CallOrigin, Host, PollResult, SaveResult, Session, SessionView, StyleSwitchResult, SwitchResult } from './session-types.js'
import { terminalReplyLines } from './terminal.js'
import type { TerminalResult } from './terminal.js'
import type { ThemeFile } from './theme-schema.js'
import type { ThemeHubOverriddenBy } from '../types'

export type { Host, MessageSettings, PollResult, SaveResult, Session, SessionView, StyleSwitchResult, SwitchResult } from './session-types.js'

/** The one `$.store` key that holds the active theme id. */
export const ACTIVE_KEY = 'activeId'

/** The one `$.store` key that holds the active style id, or `null` for none. Unset is none. */
export const ACTIVE_STYLE_KEY = 'activeStyleId'

const DEFAULT_THEME_ID = 'catppuccin-mocha'

/** The id a stored value names: unset means the default, a non-text value names none. */
function storedId(value: unknown): string | undefined {
  if (value === undefined) {
    return DEFAULT_THEME_ID
  }

  return typeof value === 'string' && value !== '' ? value : undefined
}

// The status-line texts. The contrast-warning count text lives in the apply module, which the
// command text module shares.

/** The warning for a store with no usable id: `key` is the store key that held it. */
const storedMissingWarning = (key: string): string => `Stored active theme (${key}) not found. No theme applied.`

/** The status line for an id no theme has: `file` is the id's file name. */
const notFoundWarning = (file: string): string => `${file} not found. No theme applied.`

/** The status line for a theme that cannot apply: `reason` is the first problem. */
const invalidWarning = (file: string, reason: string): string => `${file} invalid. No theme applied: ${reason}`

/** The status line for an apply that threw: `what` is the theme's file name, or "the active theme" when no id was read. */
const couldNotApplyWarning = (what: string, error: unknown): string => `could not apply ${what}: ${errorText(error)}`

// The step-aside decision: who counts as another mod, and whether a call was denied.

/** theme-hub's own plugin name: its own theme calls reach its observers under it. */
const PLUGIN_NAME = 'theme-hub'

/** Callers that never count as another mod: theme-hub itself, the engine's call sites and a client surface. */
const IGNORED_ORIGINS: readonly string[] = [PLUGIN_NAME, 'engine', 'client']

/** The other mod behind a theme call, or `undefined` when the caller is one theme-hub ignores. */
function otherMod(origin: CallOrigin): string | undefined {
  const plugin = origin?.plugin

  return typeof plugin === 'string' && plugin !== '' && !IGNORED_ORIGINS.includes(plugin) ? plugin : undefined
}

/** Whether a hook's `next(e)` answered `{ deny }`: a refused call changed no theme. */
function isDenied(result: unknown): boolean {
  return typeof result === 'object' && result !== null && 'deny' in result
}

/** The status line while theme-hub stands aside. */
const stepAsideText = (by: ThemeHubOverriddenBy): string =>
  by.action === 'set' ? `${by.plugin} set a theme; stepped aside` : `${by.plugin} cleared the theme; stepped aside`

/**
 * Who asked for an apply. Start and poll log under the theme's file name; a theme switch and
 * a style switch apply while stepped aside, leave it on success, and log under the id. A style
 * switch has no bare retry: a refused set puts back the applied style.
 */
type ApplyCause = 'start' | 'poll' | 'switch' | 'style-switch'

/** One cause's rules for an apply: the doc comment on `ApplyCause` in one place. */
type CauseRules = {
  /** Logs under the id; otherwise under the theme's file name. */
  readonly labelsById: boolean
  /**
   * Clears the warning status line: always, only when the session shows one, or unless it stands aside.
   * Start can't use `when-shown`: a reload keeps the line on screen but loses `hasWarning`.
   */
  readonly clearsWarning: 'always' | 'when-shown' | 'unless-aside'
  /** Leaves step-aside after a good apply. */
  readonly leavesStepAside: boolean
  /** A refused set with a style retries once bare; otherwise the applied style goes back, or nothing while stood aside. */
  readonly retriesBare: boolean
}

const CAUSE_RULES: Record<ApplyCause, CauseRules> = {
  start: { labelsById: false, clearsWarning: 'unless-aside', leavesStepAside: false, retriesBare: true },
  poll: { labelsById: false, clearsWarning: 'when-shown', leavesStepAside: false, retriesBare: true },
  switch: { labelsById: true, clearsWarning: 'always', leavesStepAside: true, retriesBare: true },
  'style-switch': { labelsById: true, clearsWarning: 'always', leavesStepAside: true, retriesBare: false },
}

/** The view's fields, writable here alone, plus what only this module reads. Lost on a reload, as the session is. */
type State = { -readonly [K in keyof SessionView]: SessionView[K] } & {
  /** Whether a poll tick is running. */
  isPolling: boolean
  /** How many applies have landed: a poll tick compares it across its rescan to see a switch in this session. */
  applyCount: number
}

declare const stateBrand: unique symbol

/** The session's state, as a handle. Nothing outside this module can read or write inside it. */
export type SessionState = { readonly [stateBrand]: true }

/** Makes the state for one run of `register`. Every session created over the handle shares it. */
export function makeSessionState(): SessionState {
  const fields: State = {
    appliedId: undefined,
    appliedSignature: undefined,
    storeVersion: undefined,
    hasWarning: false,
    steppedAside: undefined,
    styleWarnings: undefined,
    appliedStyle: undefined,
    styleStoreVersion: undefined,
    isPolling: false,
    applyCount: 0,
  }

  return fields as unknown as SessionState
}

type StyleRead = { value: unknown } | { error: unknown }

/** One session over the state `handle` names. */
export function createSession(host: Host, handle: SessionState): Session {
  const state = handle as unknown as State
  const view: SessionView = state

  // Apply's log: a line that throws goes to the debug log, and a debug line that throws is dropped.
  const logAfterSet = (label: string, text: string, to?: 'debug'): void => {
    try {
      host.log(text, to)
    } catch (error) {
      if (to !== 'debug') {
        try {
          host.log(`theme-hub: ${label}: could not write a transcript line: ${errorText(error)}`, 'debug')
        } catch {
          // The debug log is the last place a failure can go.
        }
      }
    }
  }

  // The step-aside log: a debug line that throws is dropped, so noticeThemeCall never throws.
  const logDebug = (text: string): void => logAfterSet('', text, 'debug')

  const trySync = (work: () => void, onFail: (error: unknown) => void): void => {
    try {
      work()
    } catch (error) {
      onFail(error)
    }
  }

  const safely = async (work: () => Promise<unknown>, onFail: (error: unknown) => void): Promise<void> => {
    try {
      await work()
    } catch (error) {
      onFail(error)
    }
  }

  /**
   * A theme warning from start or the poll: the status line, a transcript line, then the warning
   * flag. Stood aside, the status line stays the other mod's, so the warning goes to the debug log only.
   */
  const showWarning = (text: string): void => {
    if (state.steppedAside !== undefined) {
      logDebug(`theme-hub: stepped aside, so this warning is not shown: ${text}`)

      return
    }
    host.setStatus(text)
    host.log(text)
    state.hasWarning = true
  }

  /** Clears the status line, then the warning flag. */
  const clearWarning = (): void => {
    host.setStatus(undefined)
    state.hasWarning = false
  }

  /** The stored id, with the stored-id rule applied, and its version. One store read; a store error throws. */
  const readActive = async (): Promise<{ id: string | undefined; version: number }> => {
    const stored = await host.readActive()

    return { id: storedId(stored.value), version: stored.version }
  }

  /**
   * Writes one store key through `read` and `write`. A refused write (another session got in
   * first) re-reads the version and tries once more. Answers the version written, which `record`
   * keeps, or why it was not written. Each key has its own version, so a style save never
   * touches the theme's.
   */
  const save = async (
    read: () => Promise<{ version: number }>,
    write: (ifVersion: number) => Promise<{ isSet: boolean; version: number }>,
    record: (version: number) => void,
  ): Promise<SaveResult> => {
    try {
      let result = await write((await read()).version)

      if (!result.isSet) {
        result = await write((await read()).version)
      }
      if (!result.isSet) {
        return { reason: 'another session wrote at the same moment, twice' }
      }
      record(result.version)

      return { version: result.version }
    } catch (error) {
      return { reason: errorText(error) }
    }
  }

  /** Saves the active theme id. */
  const saveActive = (id: string): Promise<SaveResult> =>
    save(host.readActive, ifVersion => host.writeActive(id, ifVersion), version => {
      state.storeVersion = version
    })

  /** Saves the active style id, `null` for none. */
  const saveStyle = (id: string | null): Promise<SaveResult> =>
    save(host.readActiveStyle, ifVersion => host.writeActiveStyle(id, ifVersion), version => {
      state.styleStoreVersion = version
    })

  /** The stored style value, or the read's error. Records the version only when `isRecorded`. Never throws. */
  const readStyle = async (isRecorded: boolean): Promise<StyleRead> => {
    try {
      const stored = await host.readActiveStyle()

      if (isRecorded) {
        state.styleStoreVersion = stored.version
      }

      return { value: stored.value }
    } catch (error) {
      return { error }
    }
  }

  /**
   * The style an apply sends from a stored value and the catalogue's styles (start and the poll's
   * rescan each scan once, with a style stored or not). A failed store read gives one line and no
   * style. Never throws.
   */
  const chooseStyle = (read: StyleRead, styles: readonly StyleEntry[]): StyleChoice => {
    if ('error' in read) {
      return { line: `Could not read the stored style (${ACTIVE_STYLE_KEY}), so no style applied: ${errorText(read.error)}` }
    }

    return resolveStyle(read.value, styles)
  }

  /** At start: stands aside if `theme-hub.overriddenBy` is set, and shows the status line whenever stood aside. */
  const restoreStepAside = async (): Promise<void> => {
    await safely(
      async () => {
        const held = await host.readOverride()

        if (held !== undefined && held !== null) {
          state.steppedAside = held
        }
      },
      error => host.log(`theme-hub: could not read the step-aside state: ${errorText(error)}`, 'debug'),
    )
    if (state.steppedAside !== undefined) {
      host.setStatus(stepAsideText(state.steppedAside))
    }
  }

  /** Ends step-aside and clears `theme-hub.overriddenBy`. A failed clear goes to the debug log. Never throws. */
  const leaveStepAside = async (): Promise<void> => {
    if (state.steppedAside === undefined) {
      return
    }
    state.steppedAside = undefined
    await safely(
      () => host.writeOverride(null),
      error => logDebug(`theme-hub: could not clear the step-aside state, so a reload will stand aside again: ${errorText(error)}`),
    )
  }

  /** Stands aside for `by`. Never throws: a failed step goes to the debug log. */
  const enterStepAside = async (by: ThemeHubOverriddenBy): Promise<void> => {
    // Before any await: an observer that hears a second call mid-await sees this one.
    state.steppedAside = by
    state.hasWarning = false
    trySync(() => host.setStatus(stepAsideText(by)), error => logDebug(`theme-hub: could not show the step-aside status line: ${errorText(error)}`))
    await safely(() => host.writeOverride(by), error => logDebug(`theme-hub: could not save the step-aside state, so a reload will forget it: ${errorText(error)}`))
    await safely(() => host.publish(null), error => logDebug(`theme-hub: could not clear the published active theme: ${errorText(error)}`))
  }

  /** The interface's `noticeThemeCall`: the gate, then the step-aside above. */
  const noticeThemeCall = async (
    origin: CallOrigin,
    result: unknown,
    action: ThemeHubOverriddenBy['action'],
  ): Promise<void> => {
    const plugin = otherMod(origin)

    if (plugin !== undefined && !isDenied(result)) {
      await enterStepAside({ plugin, action })
    }
  }

  /** What an apply asks for when the app refuses the set, by its cause and the state as it stands. */
  const refusalFor = (rules: CauseRules): Refusal => {
    if (rules.retriesBare) {
      return { kind: 'bare' }
    }

    // Stood aside, the refused set changed nothing, so there is nothing to put back.
    return state.steppedAside === undefined ? { kind: 'restore', style: state.appliedStyle ?? null } : { kind: 'nothing' }
  }

  /**
   * Applies `entry` with `choice`'s style (`applyEntry`), publishes it and records it, then applies
   * the cause's rules. An entry that is invalid or refused records and publishes nothing. It applies
   * while stood aside: start and the poll check for a step-aside before they call it, so one during
   * the set or the publish does not undo the apply. Never throws: a host call that throws after a
   * good set goes to the debug log, and the result stays applied.
   */
  const apply = async (entry: ThemeEntry, cause: ApplyCause, choice: StyleChoice): Promise<ApplyResult> => {
    const { id } = entry
    const rules = CAUSE_RULES[cause]
    // The refusal is built before the set, so a theme call during the set changes nothing in it.
    // What a good set answers is ignored: isDrawn: false is normal when no client draws yet.
    const result = await applyEntry(host.setTheme, entry, choice, refusalFor(rules))

    if (result.kind !== 'applied') {
      return result
    }
    const label = rules.labelsById ? id : themeFileName(id)

    await safely(
      () => host.publish(publishedOf(result.theme, result.colors, result.appliedStyle)),
      error => logAfterSet(label, `theme-hub: ${label}: could not publish the active theme: ${errorText(error)}`, 'debug'),
    )
    state.appliedStyle = result.appliedStyle
    // `style check` shows these again: the bad-stored-style line or the bare retry's warning.
    state.styleWarnings = result.styleWarnings
    // Style warnings go to the log only, never the status line.
    for (const warning of result.styleWarnings) {
      logAfterSet(label, `${label}: ${warning}`)
    }
    // Recorded before the caller saves, so the session's own poll never reapplies an unsaved switch.
    state.appliedId = id
    state.appliedSignature = entry.signature
    state.applyCount++
    if (
      rules.clearsWarning === 'always' ||
      (rules.clearsWarning === 'when-shown' && state.hasWarning) ||
      (rules.clearsWarning === 'unless-aside' && state.steppedAside === undefined)
    ) {
      trySync(clearWarning, error => logAfterSet(label, `theme-hub: ${label}: could not clear the warning status line: ${errorText(error)}`, 'debug'))
    }
    if (rules.leavesStepAside) {
      await leaveStepAside()
    }
    if (result.warnings.length > 0) {
      logAfterSet(label, `theme-hub: ${id} ${warningCount(result.warnings)}:\n${result.warnings.join('\n')}`, 'debug')
    }

    return result
  }

  /** Applies the stored theme with the stored style from a catalogue just scanned. */
  const applyStored = async (
    catalogue: Catalogue,
    id: string,
    cause: 'start' | 'poll',
    styleRead: StyleRead,
  ): Promise<{ kind: 'unknown' } | ApplyResult> => {
    const found = lookupEntry(catalogue.themes, id)

    return found.kind === 'unknown' ? found : apply(found.entry, cause, chooseStyle(styleRead, catalogue.styles))
  }

  /** The status line for a stored theme that is missing or invalid. */
  const unusableWarning = (file: string, outcome: { kind: 'unknown' } | { kind: 'invalid'; reason: string }): string =>
    outcome.kind === 'unknown' ? notFoundWarning(file) : invalidWarning(file, outcome.reason)

  // The terminal file write, unguarded: a skip reason goes to the debug log.
  const writeTerminal = async (theme: Pick<ThemeFile, 'mode' | 'terminal'>): Promise<TerminalResult> => {
    const result = await host.writeTerminal(theme)

    if (result.kind === 'skipped') {
      host.log(`theme-hub: terminal theme file skipped: ${result.reason}`, 'debug')
    }

    return result
  }

  const start = async (): Promise<Catalogue | undefined> => {
    let id: string | undefined
    // The catalogue as this start read it: outside the try, so a failed apply still answers it.
    let catalogue: Catalogue | undefined

    // Step-aside first: another mod's call may have come before the hooks module's start hook, or before a reload.
    await restoreStepAside()

    try {
      // A stored id wins; with none stored the default applies, and nothing is written.
      const stored = await readActive()

      // The poll's baseline: version 0 when nothing is stored.
      state.storeVersion = stored.version
      id = stored.id
      // The style key's baseline too. A failed read is a style line, never a theme warning.
      const styleRead = await readStyle(true)

      if (state.steppedAside !== undefined) {
        return undefined
      }
      if (id === undefined) {
        showWarning(storedMissingWarning(ACTIVE_KEY))

        return undefined
      }
      // The one scan runs whether or not a style is stored. A missing data folder logs its
      // notice here, once, before the apply.
      catalogue = await host.scan()
      if (catalogue.notice !== undefined) {
        host.log(catalogue.notice)
      }
      // Another mod's theme call during the scan: apply nothing and warn of nothing.
      if (state.steppedAside !== undefined) {
        return catalogue
      }
      const outcome = await applyStored(catalogue, id, 'start', styleRead)

      if (outcome.kind === 'failed') {
        // The catch below words it once.
        throw outcome.error
      }
      if (outcome.kind !== 'applied') {
        showWarning(unusableWarning(themeFileName(id), outcome))

        return catalogue
      }
      // The terminal file: every start that applies a theme rewrites it, so /theme can
      // list theme-hub after one CLI restart with no switch first. A failure only warns.
      for (const line of terminalReplyLines(await writeTerminal(outcome.theme))) {
        host.log(line)
      }
      // Contrast warnings never block. The transcript gets the count, and only when there are
      // warnings and the applied messages show; with contrast hidden the line stays, without the
      // count. Apply writes the full list to the debug log.
      if (host.isAppliedShown && outcome.warnings.length > 0) {
        host.log(host.isContrastShown ? `${id} applied with ${warningCount(outcome.warnings)}` : `${id} applied`)
      }
    } catch (error) {
      showWarning(couldNotApplyWarning(id === undefined ? 'the active theme' : themeFileName(id), error))
    }

    return catalogue
  }

  const switchTheme = async (id: string, catalogue: Catalogue): Promise<SwitchResult> => {
    const found = lookupEntry(catalogue.themes, id)

    if (found.kind === 'unknown') {
      return { kind: 'unknown' }
    }
    // The active style, from the store: a theme switch keeps it, and records no style version.
    const choice = chooseStyle(await readStyle(false), catalogue.styles)
    const outcome = await apply(found.entry, 'switch', choice)

    if (outcome.kind === 'failed') {
      return { kind: 'refused', entry: found.entry, error: outcome.error }
    }
    if (outcome.kind === 'invalid') {
      return { kind: 'invalid', entry: found.entry, reason: outcome.reason }
    }
    const saved = await saveActive(id)
    const switched: SwitchResult = {
      kind: 'switched',
      entry: found.entry,
      theme: outcome.theme,
      styleWarnings: outcome.styleWarnings,
      warnings: outcome.warnings,
      saved,
    }

    // The terminal file follows only a store write that set.
    if ('version' in saved) {
      switched.terminal = await writeTerminal(outcome.theme)
    }

    return switched
  }

  /** The id the theme list marks: applied, else stored, else the default. */
  const markedId = async (): Promise<string> => state.appliedId ?? (await readActive()).id ?? DEFAULT_THEME_ID

  const markedStyleId = async (): Promise<string | null> => {
    if (state.appliedStyle !== undefined) {
      return state.appliedStyle?.id ?? null
    }

    return storedStyleId((await host.readActiveStyle()).value)
  }

  const switchStyle = async (id: string | null, catalogue: Catalogue): Promise<StyleSwitchResult> => {
    let entry: StyleEntry | undefined
    let style: ActiveStyle | undefined

    // Lookup first: an unknown or invalid style reads nothing more and calls no engine.
    if (id !== null) {
      const found = lookupEntry(catalogue.styles, id)

      if (found.kind === 'unknown') {
        return { kind: 'unknown' }
      }
      if (found.kind === 'invalid') {
        return { kind: 'invalid', entry: found.entry, reason: firstProblem(found.entry) }
      }
      entry = found.entry
      style = activeStyleOf(found.entry)
    }
    const themeId = await markedId()
    const theme = lookupEntry(catalogue.themes, themeId)

    if (theme.kind === 'unknown') {
      return { kind: 'theme-unusable', themeId }
    }
    const outcome = await apply(theme.entry, 'style-switch', style === undefined ? {} : { style })

    if (outcome.kind === 'invalid') {
      return { kind: 'theme-unusable', themeId, entry: theme.entry, reason: outcome.reason }
    }
    if (outcome.kind === 'failed') {
      return { kind: 'refused', style: entry, error: outcome.error, ...('rollbackError' in outcome ? { rollbackError: outcome.rollbackError } : {}) }
    }
    // No terminal file: the terminal theme holds colors only.
    const saved = await saveStyle(id)

    return { kind: 'switched', style: entry, theme: theme.entry, styleWarnings: outcome.styleWarnings, saved }
  }

  const readForTick = async <T>(key: string, read: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await read()
    } catch (error) {
      host.log(`theme-hub: the poll could not read ${key}, so it skipped this tick: ${errorText(error)}`, 'debug')

      return undefined
    }
  }

  const tick = async (): Promise<PollResult> => {
    // Each key once per tick. Neither version is recorded until both reads succeed.
    const read = await readForTick(ACTIVE_KEY, readActive)

    if (read === undefined) {
      return 'store-error'
    }
    const styleRead = await readForTick(ACTIVE_STYLE_KEY, host.readActiveStyle)

    if (styleRead === undefined) {
      return 'store-error'
    }
    // Compare with !== only: a version may move with no new value, so the id checks follow.
    const isThemeMoved = read.version !== state.storeVersion
    const isStyleMoved = styleRead.version !== state.styleStoreVersion

    if (!isThemeMoved && !isStyleMoved) {
      return 'unchanged'
    }
    state.storeVersion = read.version
    state.styleStoreVersion = styleRead.version

    const { id } = read

    // The theme's warnings follow only a moved theme key: a tick where only the style moved
    // shows none, and a failure there goes to the transcript instead (`styleOnlyLine`).
    const warnTheme = (warning: string, styleOnlyLine?: string): void => {
      if (isThemeMoved) {
        showWarning(warning)
      } else if (styleOnlyLine !== undefined) {
        host.log(styleOnlyLine)
      }
    }

    if (id === undefined) {
      warnTheme(storedMissingWarning(ACTIVE_KEY))

      return 'invalid'
    }
    const styleId = storedStyleId(styleRead.value)
    const isNewTheme = isThemeMoved && id !== state.appliedId
    // For the style, the applied style, or none.
    const isNewStyle = isStyleMoved && styleId !== (state.appliedStyle?.id ?? null)

    if (!isNewTheme && !isNewStyle) {
      if (isThemeMoved && state.hasWarning) {
        clearWarning()
      }

      return 'same-id'
    }

    const file = themeFileName(id)

    try {
      // Rescan first: another session may have just saved this theme or this style. The
      // notice is ignored: only start and the command log it.
      const appliesBefore = state.applyCount
      const scanned = await host.scan()

      // A switch in this session during the rescan wins: it has its own theme, style and versions.
      // The count sees a switch that kept the applied ids, which comparing ids would miss.
      if (state.applyCount !== appliesBefore) {
        return 'superseded'
      }
      // Another mod's theme call during the rescan: stand aside from now on.
      if (state.steppedAside !== undefined) {
        return 'stepped-aside'
      }
      const outcome = await applyStored(scanned, id, 'poll', styleRead)

      if (outcome.kind === 'failed') {
        // The catch below words it once, as a scan that throws does.
        throw outcome.error
      }
      if (outcome.kind !== 'applied') {
        warnTheme(unusableWarning(file, outcome))

        return 'invalid'
      }
      host.log(
        isNewTheme
          ? `theme-hub: followed a switch to ${id} made in another session`
          : `theme-hub: followed a style switch to ${styleId ?? 'no style'} made in another session`,
        'debug',
      )

      return 'reapplied'
    } catch (error) {
      // Only the style moved: the theme this session shows still stands, so the log only.
      warnTheme(
        couldNotApplyWarning(file, error),
        `theme-hub: ${file}: could not follow a style switch made in another session: ${errorText(error)}`,
      )

      return 'failed'
    }
  }

  const pollOnce = async (): Promise<PollResult> => {
    if (state.steppedAside !== undefined) {
      return 'stepped-aside'
    }
    if (state.isPolling) {
      return 'busy'
    }
    state.isPolling = true
    try {
      return await tick()
    } finally {
      state.isPolling = false
    }
  }

  return {
    view,
    start,
    switchTheme,
    switchStyle,
    pollOnce,
    markedId,
    markedStyleId,
    noticeThemeCall,
  }
}
