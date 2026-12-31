// The session module through its interface, on the in-memory host. No engine: each
// test reads what the host holds after an operation. The session's interface is `view`,
// `start`, `pollOnce`, `switchTheme`, `switchStyle`, `noticeThemeCall`, `markedId` and
// `markedStyleId`; every rule behind them (apply, the warnings, the stored-id and
// stored-style rules, the saves, the rollback, the step-aside decision, restore and leave)
// is tested through one of those.

import { expect } from 'claude-code/testing'

import { checkEntry } from '../hooks/apply.js'
import { parseStyleFile, parseThemeFile } from '../hooks/catalogue.js'
import type { Catalogue, StyleEntry, ThemeEntry } from '../hooks/catalogue.js'
import { run } from '../hooks/command.js'
import { makeProvider } from '../hooks/provider.js'
import { createSession, makeSessionState } from '../hooks/session.js'
import type { PollResult, SessionState, StyleSwitchResult, SwitchResult } from '../hooks/session.js'
import type { ThemeFile } from '../hooks/theme-schema.js'
import type { ThemeHubOverriddenBy } from '../types'

import { mocha } from './fixture'
import type { MemorySetup, Seed } from './memory-host'
import { memoryHost, seedState } from './memory-host'

export const OTHER: ThemeHubOverriddenBy = { plugin: 'other-mod', action: 'set' }
/** The status line for `OTHER`, as the person reads it. */
export const OTHER_LINE = 'other-mod set a theme; stepped aside'
/** The origin `OTHER` calls from, as the engine gives it to an observer. */
export const OTHER_ORIGIN = { plugin: 'other-mod' }
/** The theme a store with no id applies. */
export const DEFAULT_ID = 'catppuccin-mocha'

export function make(setup: MemorySetup = {}, state: SessionState = makeSessionState()) {
  const { host, held } = memoryHost(setup)

  return { session: createSession(host, state), held, state, host }
}

/** A session whose state was brought to `seed` through the session's public operations, on a host of its own. */
export async function made(setup: MemorySetup, seed: Seed, state: SessionState = makeSessionState()) {
  await seedState(state, seed)

  return make(setup, state)
}

/**
 * The `/theme-hub` command over the memory host, no engine: a session (through `made` when a
 * seed is given, else `make`) and a real provider. `text` is the reply text (a string: a reply
 * without one throws), `run` the whole `CommandRunResult`, `start` session start on the same
 * host and session.
 */
export async function command(setup: MemorySetup = {}, seed?: Seed) {
  const { session, held, state, host } = seed === undefined ? make(setup) : await made(setup, seed)
  const provider = makeProvider()
  const answer = (args: string) => run(args, { host, session, provider })
  const textOf = async (args: string): Promise<string> => {
    const { text } = await answer(args)

    if (text === undefined) {
      throw new Error(`/theme-hub ${args} answered no text`)
    }

    return text
  }

  return {
    text: textOf,
    run: answer,
    start: () => session.start(),
    held,
    provider,
    session,
    state,
    host,
  }
}

export type Cause = 'start' | 'poll' | 'switch'

// The colors of tests\fixtures\clean-dark.json, which gives no contrast warnings.
export const cleanDark: ThemeFile = {
  schema: 1,
  id: 'clean-dark',
  label: 'Clean Dark',
  mode: 'dark',
  description: 'A dark colors-form theme that gives no warnings.',
  author: 'Tests',
  contrast: 'more',
  colors: {
    'surface-0': '#0d0d0d',
    'surface-1': '#1c1c1c',
    'surface-2': '#1e1e1e',
    'surface-3': '#1e1e1e',
    'text-primary': '#ffffff',
    'text-secondary': '#e6e6e6',
    'text-muted': '#cccccc',
    accent: '#6bc8b6',
    danger: '#f7ec89',
    success: '#84d389',
    warning: '#e3f48e',
    pro: '#ef6da1',
  },
}

export const entryOf = (theme: ThemeFile): ThemeEntry => parseThemeFile(theme.id, `${theme.id}.json`, 'bundled', JSON.stringify(theme))
export const MOCHA = entryOf(mocha)
export const CLEAN = entryOf(cleanDark)
export const BROKEN = parseThemeFile('broken', 'broken.json', 'user', '{ not json')
/** The theme list most tests scan; `catalogueOf(CATALOGUE)` is the catalogue they scan. */
export const CATALOGUE = [MOCHA, CLEAN, BROKEN]

/** A catalogue of `themes` and `styles`, with the no-data-folder `notice` only when given. */
export const catalogueOf = (themes: ThemeEntry[], styles: StyleEntry[] = [], notice?: string): Catalogue =>
  notice === undefined ? { themes, styles } : { themes, styles, notice }

/** The checked args apply sets for an entry. */
export function argsOf(entry: ThemeEntry) {
  const checked = checkEntry(entry)

  if (!checked.isOk) {
    throw new Error(`test entry ${entry.id} is invalid: ${checked.reason}`)
  }

  return checked
}

/** The theme a poll's session applied before the tick, so the tick finds a new id. */
export const priorOf = (id: string): ThemeEntry => (id === MOCHA.id ? CLEAN : MOCHA)

/**
 * A session set up for one operation that applies theme `id` from `entries`: start reads `id`
 * from the store and scans a catalogue of `entries`; the poll finds `id` stored at version 7 over
 * a session that applied another theme at version 1; a switch takes `id` and that catalogue.
 * `run` calls the operation and answers what it answers (start's catalogue, the poll result or
 * the switch result).
 */
export async function driven(cause: Cause, id: string, entries: ThemeEntry[], extra: { setup?: MemorySetup; seed?: Seed; state?: SessionState } = {}) {
  const seed: Seed = cause === 'poll' ? { applied: { entry: priorOf(id) }, storeVersion: 1, ...extra.seed } : (extra.seed ?? {})
  const subject = await made({ stored: id, catalogue: catalogueOf(entries), ...extra.setup }, seed, extra.state)

  if (cause === 'poll') {
    subject.held.store.version = 7
  }
  const run = async (): Promise<Ran> => {
    if (cause === 'start') {
      return subject.session.start()
    }

    return cause === 'poll' ? subject.session.pollOnce() : subject.session.switchTheme(id, subject.held.catalogue)
  }

  return { ...subject, run }
}

/** What `driven`'s `run` answers: start's catalogue, a poll result or a switch result. */
export type Ran = Catalogue | PollResult | SwitchResult | undefined

export function expectSwitched(result: SwitchResult): Extract<SwitchResult, { kind: 'switched' }> {
  expect(result.kind).toBe('switched')
  if (result.kind !== 'switched') {
    throw new Error(`expected switched, got ${result.kind}`)
  }

  return result
}

/** A session over a catalogue of the tests' themes, with a stored id. */
export const startWith = (stored: unknown, setup: MemorySetup = {}) => make({ stored, catalogue: catalogueOf(CATALOGUE), ...setup })

export const styleText = (id: string, label: string, parts: unknown): string =>
  JSON.stringify({ schema: 1, id, label, description: 'A test style.', author: 'Tests', parts })
export const READING = parseStyleFile('reading', 'reading.json', 'bundled', styleText('reading', 'Reading', { Text: { fontFamily: ['serif'], fontSize: 18 } }))
export const COMPACT = parseStyleFile('compact', 'compact.json', 'bundled', styleText('compact', 'Compact', { Text: { fontFamily: ['sans'], fontSize: 12 } }))
export const HUGE = parseStyleFile('huge', 'huge.json', 'user', styleText('huge', 'Huge', { Text: { fontSize: 99 } }))
export const STYLES: StyleEntry[] = [COMPACT, HUGE, READING]

/** The set apply makes for theme `entry` with `style`'s parts, or bare with none. */
export function styledArgs(entry: ThemeEntry, style?: StyleEntry) {
  const parts = style?.value?.parts

  return parts === undefined ? argsOf(entry).args : { ...argsOf(entry).args, style: parts }
}

export function expectStyleSwitched(result: StyleSwitchResult): Extract<StyleSwitchResult, { kind: 'switched' }> {
  expect(result.kind).toBe('switched')
  if (result.kind !== 'switched') {
    throw new Error(`expected switched, got ${result.kind}`)
  }

  return result
}

export function expectRefused(result: StyleSwitchResult): Extract<StyleSwitchResult, { kind: 'refused' }> {
  expect(result.kind).toBe('refused')
  if (result.kind !== 'refused') {
    throw new Error(`expected refused, got ${result.kind}`)
  }

  return result
}

/** Each bad stored style: the setup that gives it and the line it logs. */
export const BAD_STYLES: { name: string; setup: MemorySetup; line: string }[] = [
  { name: 'unknown', setup: { storedStyle: 'ghost' }, line: 'The stored style "ghost" is not in the style folders, so no style applied.' },
  { name: 'invalid', setup: { storedStyle: 'huge' }, line: `The stored style "huge" is invalid, so no style applied: ${HUGE.problems[0] ?? ''}` },
  { name: 'not text', setup: { storedStyle: 42 }, line: 'The stored style 42 is not a style id, so no style applied.' },
  {
    name: 'a failed read',
    setup: { storedStyle: 'reading', styleReadThrows: { reason: 'store locked' } },
    line: 'Could not read the stored style (activeStyleId), so no style applied: store locked',
  },
]

/**
 * A poll's session that applied clean-dark (the theme key at version 1, unmoved) with
 * `appliedStyle` at style version 2, whose style key then moved to `storedStyle` at version 5.
 */
export async function stylePolled(storedStyle: unknown, appliedStyle: StyleEntry | null, setup: MemorySetup = {}, stored: unknown = 'clean-dark') {
  const subject = await made(
    { stored, catalogue: catalogueOf(CATALOGUE, STYLES), storedStyle, ...setup },
    { applied: { entry: CLEAN }, storeVersion: 1, styleStoreVersion: 2, appliedStyle },
  )

  subject.held.styleStore.version = 5

  return subject
}
