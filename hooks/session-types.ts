// The session's interface types: what theme-hub asks of the engine (`Host`), which messages show
// (`MessageSettings`), what the session answers (`SessionView`, `SaveResult`, `PollResult`,
// `SwitchResult`, `StyleSwitchResult`) and the session itself (`Session`). Types only, no code.
// `session.ts` is the module's one front door: it re-exports every type here, and code outside
// the session module imports them from `./session`, never from this file.

import type { ThemeSetArgs } from 'claude-code'

import type { ActiveStyle } from './apply.js'
import type { Catalogue, StyleEntry, ThemeEntry } from './catalogue.js'
import type { TerminalResult } from './terminal.js'
import type { ThemeFile } from './theme-schema.js'
import type { ThemeHubOverriddenBy, ThemeHubPublished } from '../types'

/** Where a theme call came from: `next.origin`, read before the call runs. */
export type CallOrigin = { plugin?: string } | undefined

/** Which messages the person's settings let through. */
export type MessageSettings = {
  /** Whether the messages that say a theme or style was applied show: the `appliedMessage` setting. */
  readonly isAppliedShown: boolean
  /** Whether messages mention contrast warnings: the `contrastWarning` setting. The debug log always lists them. */
  readonly isContrastShown: boolean
}

/** Everything theme-hub asks of the engine, and the message settings. */
export type Host = MessageSettings & {
  setTheme: (args: ThemeSetArgs) => Promise<unknown>
  /** Sets the status line; `undefined` clears it. */
  setStatus: (text: string | undefined) => void
  /** A transcript line, or with `'debug'` a debug-log line. */
  log: (text: string, to?: 'debug') => void
  /** The stored active id with its version (0 when unset). May reject. */
  readActive: () => Promise<{ value: unknown; version: number }>
  /** Writes the active id only while the key stands at `ifVersion`. May reject. */
  writeActive: (id: string, ifVersion: number) => Promise<{ isSet: boolean; version: number }>
  /** The stored active style id with its version (0 when unset). May reject. */
  readActiveStyle: () => Promise<{ value: unknown; version: number }>
  /** Writes the active style id, `null` for none, only while the key stands at `ifVersion`. May reject. */
  writeActiveStyle: (id: string | null, ifVersion: number) => Promise<{ isSet: boolean; version: number }>
  /** `theme-hub.overriddenBy` in `$.state`. May reject. */
  readOverride: () => Promise<ThemeHubOverriddenBy | null | undefined>
  writeOverride: (value: ThemeHubOverriddenBy | null) => Promise<unknown>
  /** Publishes `theme-hub.published`,`null` while stood aside, live copy included. May reject. */
  publish: (value: ThemeHubPublished | null) => Promise<unknown>
  /** The catalogue (themes, styles and the "no data folder" notice) as it is on disk now. Logs nothing: each caller decides what to do with the notice. */
  scan: () => Promise<Catalogue>
  /** Writes the terminal file. Never rejects: a failure is a result. */
  writeTerminal: (theme: Pick<ThemeFile, 'mode' | 'terminal'>) => Promise<TerminalResult>
}

/** The session's state, read-only. Each field reads the live state. */
export type SessionView = {
  /** The id this session last applied. */
  readonly appliedId: string | undefined
  /** The signature of the file behind `appliedId` when it was applied; reload compares it. */
  readonly appliedSignature: string | undefined
  /** The store version this session last read or wrote; the poll acts only when the stored version differs. */
  readonly storeVersion: number | undefined
  /** Whether this session's status line holds a theme-hub warning a good apply should clear. */
  readonly hasWarning: boolean
  /** The mod this session stepped aside for, mirrored from `$.state`. While set, nothing applies but an explicit switch. */
  readonly steppedAside: ThemeHubOverriddenBy | undefined
  /** The style warnings of this session's last apply (a bad stored style, the retry), for `style check`. Empty after a clean apply. */
  readonly styleWarnings: readonly string[] | undefined
  /** The applied style: `null` for none, `undefined` before any apply. */
  readonly appliedStyle: ActiveStyle | null | undefined
  /** The style key's version this session last read (at start or on a poll tick) or wrote; the poll compares it. */
  readonly styleStoreVersion: number | undefined
}

export type SaveResult = { version: number } | { reason: string }

/**
 * What one poll tick did. Tests read it; the timer ignores it. `store-error`: a read of either
 * key threw. `unchanged`: neither version moved. `same-id`: a version moved, but to the theme and
 * the style this session applied. `reapplied`: it followed a new theme, a new style or both, in
 * one apply. `superseded`: a theme or style switch in this session during the rescan won.
 */
export type PollResult =
  | 'busy'
  | 'stepped-aside'
  | 'store-error'
  | 'unchanged'
  | 'same-id'
  | 'reapplied'
  | 'superseded'
  | 'invalid'
  | 'failed'

/**
 * What a switch came to. The command text module words each case. A switch applies while stood
 * aside, so there is no stepped-aside case.
 */
export type SwitchResult =
  | { kind: 'unknown' }
  | { kind: 'invalid'; entry: ThemeEntry; reason: string }
  /** The app refused the set. Nothing was recorded, saved or published. */
  | { kind: 'refused'; entry: ThemeEntry; error: unknown }
  | {
      kind: 'switched'
      entry: ThemeEntry
      theme: ThemeFile
      /** Every style warning of the apply. */
      styleWarnings: string[]
      /** The contrast warnings, which never block. */
      warnings: string[]
      /** The store version written, or why the save failed. */
      saved: SaveResult
      /** The terminal file write; present only after a save that set. */
      terminal?: TerminalResult
    }

/** What a style switch came to. The command text module words each case. `style` is `undefined` for `off`. */
export type StyleSwitchResult =
  | { kind: 'unknown' }
  | { kind: 'invalid'; entry: StyleEntry; reason: string }
  /** The theme to apply with (`themeId`, the one the list marks) is unknown (no `entry`) or invalid. Nothing was set or saved. */
  | { kind: 'theme-unusable'; themeId: string; entry?: undefined }
  | { kind: 'theme-unusable'; themeId: string; entry: ThemeEntry; reason: string }
  /** The app refused the set; the applied style was set again, unless stood aside. `rollbackError` when that set threw too. Nothing was saved. */
  | { kind: 'refused'; style: StyleEntry | undefined; error: unknown; rollbackError?: unknown }
  | {
      kind: 'switched'
      style: StyleEntry | undefined
      /** The theme it applied with. */
      theme: ThemeEntry
      /** Every style warning of the apply. */
      styleWarnings: string[]
      /** The style key's version written, or why the save failed. */
      saved: SaveResult
    }

export type Session = {
  readonly view: SessionView
  /**
   * Start's theme work, taking no catalogue. In order: restores step-aside; reads the active id
   * (the stored-id rule) and records its version as the poll's baseline; reads the active style
   * id and records its version; stepped aside applies nothing, with no id shows the
   * missing-stored-id warning, otherwise scans the catalogue once, logs its notice to the
   * transcript right after the scan, and applies with the start cause and the stored style (a bad
   * one gives no style and one log line). A step-aside during the scan applies nothing, shows
   * nothing and answers the catalogue. An unknown or invalid theme shows its warning; an
   * applied one clears a warning a reload left on the status line, unless stood aside, writes
   * the terminal file, reports it (reply lines to the transcript, a skip reason to the debug
   * log) and logs the contrast-warning count to the transcript when there are warnings and
   * the host's `isAppliedShown` is true; without `isContrastShown` that line leaves out the
   * count. A failure shows "could not apply", or when stepped aside writes a debug line. Answers
   * the catalogue it scanned, a failed apply included, or `undefined` when it scanned none (no
   * stored id, stepped aside before the scan, a store read that threw, or a scan that threw). It
   * throws only when the warning in its catch throws.
   */
  start: () => Promise<Catalogue | undefined>
  /**
   * Switches to `id`, a theme in `catalogue` (the one the command scanned). Looks the id up and
   * answers unknown, reads the stored style (a bad one, or a failed read, gives no style and one
   * line in the log and the result), applies with the switch cause and that style from the catalogue,
   * then on applied saves the id with one retry on a clash; after a save that set, writes the
   * terminal file and logs a skip reason to the debug log. A refused set saves nothing. It never
   * writes the style key. A store or log error that is not a result throws.
   */
  switchTheme: (id: string, catalogue: Catalogue) => Promise<SwitchResult>
  /**
   * Switches to style `id` in `catalogue`, or with `null` to none (`off`). An unknown id answers
   * unknown and reads nothing more; an invalid style answers invalid. Then applies the theme
   * `markedId` names, from the catalogue, with the new style and the style-switch cause: it applies
   * while stood aside and ends the step-aside on success. A refused set sets the theme again with
   * the style this session last applied (or none), unless stood aside. On applied, saves the style
   * id with one retry on a clash. Never writes the theme key or the terminal file.
   */
  switchStyle: (id: string | null, catalogue: Catalogue) => Promise<StyleSwitchResult>
  /**
   * The id the list marks "(Active)": the id this session last applied, else the stored id, else
   * the default theme id. With an applied id it reads no store, and it records no store version. It
   * prefers the applied id, so it may differ from the Active theme for up to one poll interval after
   * a switch in another session. A store read that throws rejects.
   */
  markedId: () => Promise<string>
  /**
   * The id of the style the lists mark active: the applied style's (`null` for none, `off`
   * included), else the stored id, else `null`. With an apply behind it, it reads no store; it
   * records no store version. A store read that throws rejects.
   */
  markedStyleId: () => Promise<string | null>
  /**
   * One sync poll tick. Reads the active id and the active style id, each once, with their
   * versions, and records both only after both reads succeed. When either version moved and its id
   * differs from the one this session last applied (for the style, the applied style, or none),
   * rescans the catalogue once, ignoring its notice, and applies once, with the stored theme and
   * the stored style (a bad style gives none and one log line). A
   * theme warning follows only a moved theme key: a tick where only the style moved shows none and
   * logs a failure to the transcript instead, but a good apply still clears a warning that is
   * shown. A switch in this session during the rescan, one that applied a theme or a style, wins:
   * the tick answers `superseded`. A store error on either key skips the tick without recording
   * either version, so the next tick tries again. Never toasts. A stepped-aside session does
   * nothing and records no version: after an explicit switch ends step-aside, the switch's own id
   * and version are the baseline. The lock that keeps a slow tick from overlapping the next lives
   * in the state, so every session over one state shares it; a store read that never settles
   * keeps it until a reload.
   */
  pollOnce: () => Promise<PollResult>
  /**
   * Takes one theme call whole: `origin` is the caller's origin as the engine gives it to an observer,
   * `result` what the call answered (any type), `action` whether it set or cleared a theme. Ignores
   * a call with no plugin name, an empty one, or one of the ignored origins (theme-hub, the engine,
   * a client surface), and a call whose result is a denial (an object with a `deny` field). Otherwise
   * stands aside for the named plugin and action: the state and the warning flag first, before any
   * await, then the status line, the `theme-hub.overriddenBy` save and the `null` publish, each
   * failure going to the debug log. Never throws, and answers nothing.
   */
  noticeThemeCall: (origin: CallOrigin, result: unknown, action: ThemeHubOverriddenBy['action']) => Promise<void>
}

