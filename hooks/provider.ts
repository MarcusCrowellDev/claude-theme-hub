// The provider API: the `themeHub` noun other mods call as `$.themeHub.method(...)`, and the
// published theme behind it. `makeProvider()` owns the live copy of `theme-hub.published`
// and the rules for writing and following it. Each operation takes a `StatePort` for the
// hook it runs in, so every engine call runs from the hook that asked; the hooks module
// builds the ports, since only it may spell the key. The noun is read-only: no `set(id)`
// and no callbacks. The published color roles are put together here too: the painted colors,
// which theme-schema.js reads (paintedColors), under the hexes a colors-form theme gives. The
// published style's parts are copied on the way in and on the way out, so no caller holds
// theme-hub's own data.

import type { ThemeColors } from 'claude-code'

import type { ThemeHubPublished, ThemeHubPublishedStyle, ThemeHubColors, ThemeHubStyle, ThemeHubStyleParts, ThemeHubTheme } from '../types'
import type { ActiveStyle } from './apply.js'
import type { Catalogue, StyleEntry } from './catalogue.js'
import { ANCHORS, GIT_KEYS, ROLE_NAMES, paintedColors } from './theme-schema.js'
import type { ThemeFile } from './theme-schema.js'

/** How long `changes()` waits between two reads of the live copy. */
const CHANGES_POLL_MS = 1000

/**
 * The color roles of an applied theme, in one flat shape for both forms. `colors` is the
 * `$.theme.set` argument's colors. `paintedColors` (theme-schema.js) reads each role's
 * painted color from the mode's slots, or from a computed-form theme's own slots when
 * `colors` is not given; a role with no hex there is empty text. A colors-form theme's own
 * values replace the painted ones, so the roles it gives come back as given. Bubble colors
 * are never part of it.
 */
export function colorRoles(theme: ThemeFile, colors: ThemeColors | undefined): ThemeHubColors {
  const inputs = (colors as { inputs?: Record<string, Record<string, unknown> | undefined> } | undefined)?.inputs
  const { anchors, roles, git } = paintedColors(inputs?.[theme.mode] ?? theme.computed ?? {}, theme.mode)
  const painted = { ...anchors, ...roles }
  const own = theme.colors

  return Object.fromEntries([
    ...[...ANCHORS, ...ROLE_NAMES].map(name => [name, own?.[name] ?? painted[name].hex ?? '']),
    ...GIT_KEYS.map(name => [`git-${name}`, own?.git?.[name] ?? git[name].hex ?? '']),
  ]) as ThemeHubColors
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** A deep copy of plain data (JSON values only). */
function plainCopy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/**
 * What `published()` answers for an applied theme. `style` is the style that drew, or `null` when
 * none did. The style's parts are copied, so the published value shares nothing with the session.
 */
export function publishedOf(theme: ThemeFile, colors: ThemeColors | undefined, style: ActiveStyle | null): ThemeHubPublished {
  return {
    id: theme.id,
    label: theme.label,
    mode: theme.mode,
    colors: colorRoles(theme, colors),
    style: style === null ? null : { id: style.id, label: style.label, parts: plainCopy(style.parts) as ThemeHubStyleParts },
  }
}

/** The plain-data summary `list()` answers for one valid theme. */
function summaryOf(theme: ThemeFile, origin: ThemeHubTheme['origin']): ThemeHubTheme {
  return { id: theme.id, label: theme.label, mode: theme.mode, description: theme.description, author: theme.author, origin }
}

/** The style of a published value: kept when it has an id, a label and parts, else `null` (a value saved before styles has none). */
function styleOf(value: unknown): ThemeHubPublishedStyle | null {
  if (!isRecord(value)) {
    return null
  }
  const { id, label, parts } = value

  return typeof id === 'string' && typeof label === 'string' && isRecord(parts) ? (value as ThemeHubPublishedStyle) : null
}

/**
 * A published value as `published()` answers it: a deep copy, with `style` filled in as `null`
 * for a value saved before styles. `null` (stepped aside) and anything else that is no theme are
 * `undefined`. The copy means nothing a caller changes reaches theme-hub's own copy of the value.
 */
function asPublished(value: unknown): ThemeHubPublished | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || !isRecord(value.colors)) {
    return undefined
  }
  const published = plainCopy(value) as ThemeHubPublished

  published.style = styleOf(published.style)

  return published
}

/** A string for comparing two values by content: object keys in order, so the order a value was built in does not matter. */
function contentKey(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(contentKey).join(',')}]`
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>

    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${contentKey(record[key])}`).join(',')}}`
  }

  return JSON.stringify(value) ?? 'null'
}

/** The plain-data row `styles()` answers for one valid style. */
function styleRowOf(entry: StyleEntry, style: NonNullable<StyleEntry['value']>): ThemeHubStyle {
  return { id: entry.id, label: style.label, description: style.description, author: style.author, origin: entry.origin }
}

/**
 * `theme-hub.published` in `$.state`, as one hook reaches it. `read` answers the value with its
 * version; `write` sets it and answers what `$.state.set` answered, which for a denied write is
 * `{ deny }`, no `StateSetResult`.
 */
export type StatePort = {
  read(): Promise<{ value: unknown; version: number }>
  write(value: ThemeHubPublished | null): Promise<unknown>
}

/** The clock's sleep; rejects at once when the signal aborts. */
export type Sleep = (ms: number, signal: AbortSignal) => Promise<void>

/**
 * The `{ isSet: true, version }` a `state.set` answered once the write landed, or
 * `undefined`. `next(e)` answers it bare or inside the `{ value }` a call event uses;
 * `{ deny }` and `isSet: false` did not land.
 */
function landedWrite(result: unknown): { isSet: true; version: number } | undefined {
  const inner = isRecord(result) && 'value' in result ? result.value : result

  if (!isRecord(inner)) {
    return undefined
  }
  const { isSet, version } = inner

  return isSet === true && typeof version === 'number' ? { isSet, version } : undefined
}

/**
 * theme-hub's live copy of `theme-hub.published`, kept beside each write.
 * `value` is `undefined` until this provider first follows a landed write, `null` for a
 * landed clear or unusable value, and a normalized copy for a published theme. `key` is the
 * canonical `contentKey` of `value ?? null`, updated once per write.
 */
type PublishedCopy = { value: ThemeHubPublished | null | undefined; key: string }

/**
 * Moves the live copy to what a `state.set` of `theme-hub.published` landed, when `result` says
 * it landed (see `landedWrite`). Another mod's hook may have rewritten the value on the way,
 * so it reads the value back and takes it when its version is the one the write answered;
 * else (a stale read, or a read that throws) it takes `passed`, the value this side wrote.
 * A denied or unset write leaves the copy alone. Never throws.
 */
async function followWrite(
  copy: PublishedCopy,
  result: unknown,
  passed: unknown,
  read: () => Promise<{ value: unknown; version: number }>,
): Promise<void> {
  const write = landedWrite(result)

  if (write === undefined) {
    return
  }
  let value = passed

  try {
    const back = await read()

    if (back.version === write.version) {
      value = back.value
    }
  } catch {
    // Keep the value that was passed on.
  }
  const next = asPublished(value) ?? null

  copy.value = next
  copy.key = contentKey(next)
}

/**
 * Yields the published theme on each switch: loops on theme-hub's live copy of
 * `theme-hub.published`, with a sleep between reads. The stream reads the copy, not `$.state`:
 * every `$.state.get` of one dispatch reads one moment, so a loop inside one call would never
 * see a write. No first value: the value in `$.state` at the start is the baseline (the live
 * copy when that read fails). A write of the same theme again yields nothing, so a reload's
 * fresh start yields nothing; a step-aside (`null`) yields nothing, and the next theme after it
 * yields even if it is the same one. A style switch yields too, and the same theme with the same style
 * (by content) yields nothing. Every yield is a copy. Stops when `signal` fires.
 */
async function* changesStream(
  read: () => Promise<{ value: unknown; version: number }>,
  copy: PublishedCopy,
  sleep: Sleep,
  signal: AbortSignal,
): AsyncGenerator<ThemeHubPublished, void> {
  let last: string

  try {
    last = contentKey(asPublished((await read()).value) ?? null)
  } catch {
    last = copy.key
  }
  while (!signal.aborted) {
    try {
      await sleep(CHANGES_POLL_MS, signal)
    } catch {
      return
    }
    const { value, key } = copy

    if (signal.aborted || value === undefined || key === last) {
      continue
    }
    last = key
    if (value !== null) {
      yield plainCopy(value)
    }
  }
}

/** The provider side of the `themeHub` noun. */
export type ThemeHubProvided = {
  published: (e?: Record<string, never>) => Promise<ThemeHubPublished | undefined>
  list: (e?: Record<string, never>) => Promise<ThemeHubTheme[]>
  styles: (e?: Record<string, never>) => Promise<ThemeHubStyle[]>
  changes: (e: Record<string, never> | undefined, call: { readonly signal: AbortSignal }) => AsyncGenerator<ThemeHubPublished, void>
}

/** What `makeProvider()` answers: the operations over its one live copy. */
export type Provider = {
  /**
   * The `themeHub` noun. Every method answers plain data. `port` reads `theme-hub.published`
   * through the engine value beneath `engine.create`; `list()` and `styles()` read the provider's caches.
   */
  noun: (port: Pick<StatePort, 'read'>, sleep: Sleep) => ThemeHubProvided
  /**
   * Fills both caches from one catalogue: `list()` answers plain-data summaries of its valid themes,
   * `styles()` plain-data rows of its valid styles, each in the catalogue's order (it arrives sorted
   * by id). Called at session start and on `/theme-hub reload`. An invalid file has no label or mode, so it is left out.
   */
  refresh: (catalogue: Catalogue) => void
  /** What the `state.set` hook calls after the write passes it: moves the live copy to what landed. Never throws. */
  follow: (port: Pick<StatePort, 'read'>, result: unknown, passed: unknown) => Promise<void>
  /**
   * Publishes the theme: writes it, `null` while theme-hub stands aside, then follows the write
   * and answers what the write answered. A rejection reaches the caller and leaves the copy as it was.
   */
  publish: (port: StatePort, value: ThemeHubPublished | null) => Promise<unknown>
}

/**
 * Makes the provider and its live copy, empty until a write lands. The hooks module makes one
 * per run of `register`, so a reload starts it fresh.
 */
export function makeProvider(): Provider {
  const copy: PublishedCopy = { value: undefined, key: 'null' }
  // The list() cache: filled by refresh, empty until then.
  let themes: ThemeHubTheme[] = []
  // The styles() cache: filled by refresh, empty until then.
  let styleRows: ThemeHubStyle[] = []

  return {
    noun: (port, sleep) => ({
      published: async () => asPublished((await port.read()).value),
      list: async () => themes.map(theme => ({ ...theme })),
      styles: async () => styleRows.map(row => ({ ...row })),
      // An `async *` method: the engine streams it, and hands the second parameter `{ signal }`.
      async *changes(_e, { signal }) {
        yield* changesStream(() => port.read(), copy, sleep, signal)
      },
    }),
    refresh: catalogue => {
      themes = catalogue.themes.flatMap(entry => (entry.value === undefined ? [] : [summaryOf(entry.value, entry.origin)]))
      styleRows = catalogue.styles.flatMap(entry => (entry.value === undefined ? [] : [styleRowOf(entry, entry.value)]))
    },
    follow: (port, result, passed) => followWrite(copy, result, passed, () => port.read()),
    publish: async (port, value) => {
      const result = await port.write(value)

      await followWrite(copy, result, value, () => port.read())

      return result
    },
  }
}
