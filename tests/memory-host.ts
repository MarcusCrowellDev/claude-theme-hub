// The in-memory host: fills the session module's `Host` with plain values a test can
// set up and read back, and `memoryState`, the in-memory port the provider's operations
// take. Its one `scan` counts, then answers the setup's one `catalogue` and logs nothing.
// Test-only. It does not import `fixture.ts`: the engine fixture proves the hooks
// module, and these adapters must not lean on it.

import type { ThemeSetArgs } from 'claude-code'

import type { Catalogue, StyleEntry, ThemeEntry } from '../hooks/catalogue.js'
import type { StatePort } from '../hooks/provider.js'
import { ACTIVE_KEY, ACTIVE_STYLE_KEY, createSession } from '../hooks/session.js'
import type { Host, SessionState } from '../hooks/session.js'
import type { TerminalResult } from '../hooks/terminal.js'
import type { ThemeFile } from '../hooks/theme-schema.js'
import type { ThemeHubPublished, ThemeHubOverriddenBy } from '../types'

/** A call that throws: every time, or only the first time (`once`). */
export type Fail = { reason: string; once?: boolean }

export type MemorySetup = {
  /** Whether the applied messages show. Default: true. */
  isAppliedShown?: boolean
  /** Whether messages mention contrast warnings. Default: true. */
  isContrastShown?: boolean
  /** The stored active id: unset when absent. */
  stored?: unknown
  /** How many store writes meet a rival write first (another session got in), so the version clashes. */
  rivalWrites?: number
  /** The stored active style id: unset when absent (none). */
  storedStyle?: unknown
  /** How many style key writes meet a rival write first. */
  styleRivalWrites?: number
  styleReadThrows?: Fail
  styleWriteThrows?: Fail
  /** `theme-hub.overriddenBy` in `$.state`. */
  overriddenBy?: ThemeHubOverriddenBy | null
  /** The catalogue the scan answers: themes, styles and an optional notice. The scan logs nothing. */
  catalogue?: Catalogue
  /** What a terminal write answers. Default: written. */
  terminal?: TerminalResult
  /** What the set-theme call answers. Default: `{ isDrawn: false }`. */
  answer?: unknown
  /** Makes the set-theme call throw. */
  setThrows?: Fail
  /** Makes a set-theme call that carries a style throw; bare sets land. */
  styledSetThrows?: Fail
  storeReadThrows?: Fail
  storeWriteThrows?: Fail
  overrideReadThrows?: Fail
  overrideWriteThrows?: Fail
  publishThrows?: Fail
  statusThrows?: Fail
  /** Makes a transcript line throw; debug lines still land, so a test can read where the throw went. */
  transcriptLogThrows?: Fail
  /** Makes a debug line throw; the line is not kept. */
  debugLogThrows?: Fail
  /** Runs during each set-theme call, before it answers: a test changes the session's state mid-await here. */
  onSet?: (args: ThemeSetArgs) => void | Promise<void>
  /** Runs during each scan, before it answers. */
  onScan?: () => void | Promise<void>
}

/** What a test wants a session's state to hold before it starts. */
export type Seed = {
  /** An apply that landed: sets the applied id and signature. */
  applied?: { entry: ThemeEntry }
  /**
   * A style that drew, by `switchStyle` over the applied theme after the theme switch (so it
   * needs `applied`); `null` is `off`. Its save moves the seeding host's style key only.
   */
  appliedStyle?: StyleEntry | null
  storeVersion?: number
  /** The style key's version, the poll's style baseline. */
  styleStoreVersion?: number
  /** Not with `hasWarning`: a session that stands aside shows no warning. */
  steppedAside?: ThemeHubOverriddenBy
  hasWarning?: boolean
}

/**
 * Brings a session's state to `seed` through the session's public operations, run by another
 * session over the same handle on a host of its own. The test's host sees none of it, and the
 * state is never written from outside the session module. Each seed has one route:
 *
 * - `applied`: `switchTheme` (a switch also saves, so the state's store version becomes the one
 *   written).
 * - `appliedStyle`: `switchStyle` right after that switch, over the same theme.
 * - `storeVersion`: the seeding host's `held.store.version` is set before a public read or save,
 *   as the poll tests do. Alone with `applied`, the switch's save lands on it. With a warning or
 *   a step-aside, the `start` that seeds those reads it.
 * - `styleStoreVersion`: like `storeVersion`, on the seeding host's `held.styleStore.version`.
 *   With `applied`, a `switchStyle` saves it (`off` when no `appliedStyle` is seeded, which keeps
 *   the none the theme switch drew); with a warning or a step-aside, the seeding `start` reads it.
 * - `hasWarning`: `start` over a stored value that names no theme (the missing-id warning).
 * - `steppedAside`: `noticeThemeCall` with that mod's origin, an empty result and its action.
 *
 * `hasWarning` with `steppedAside` throws: standing aside drops the warning, and none shows after it.
 * A store version (of either key) with none of `applied`, `hasWarning` and `steppedAside` has no
 * public route free of side effects, and a version of 0 is no switch's save: both throw.
 */
export async function seedState(state: SessionState, seed: Seed): Promise<void> {
  const { applied, appliedStyle, hasWarning, steppedAside, storeVersion, styleStoreVersion } = seed

  if (appliedStyle !== undefined && applied === undefined) {
    throw new Error('seedState: appliedStyle needs applied, the theme it applies with')
  }
  if (hasWarning === true && steppedAside !== undefined) {
    throw new Error('seedState: a stepped-aside session shows no warning, so seed one or the other')
  }
  const { host, held } = memoryHost()
  const session = createSession(host, state)
  const startsLater = hasWarning === true || steppedAside !== undefined

  if (storeVersion !== undefined && !startsLater && (applied === undefined || storeVersion < 1)) {
    throw new Error('seedState: no public operation records this store version alone')
  }
  if (styleStoreVersion !== undefined && !startsLater && (applied === undefined || styleStoreVersion < 1)) {
    throw new Error('seedState: no public operation records this style store version alone')
  }
  // First: a switch clears the warning and ends step-aside.
  if (applied !== undefined) {
    if (storeVersion !== undefined && !startsLater) {
      held.store.version = storeVersion - 1
    }
    await session.switchTheme(applied.entry.id, { themes: [applied.entry], styles: [] })
    if (appliedStyle !== undefined || (styleStoreVersion !== undefined && !startsLater)) {
      // The theme key stays where the switch left it: a style switch never writes it. With no
      // style seeded, `off` keeps the none the theme switch drew and records the style version.
      const style = appliedStyle ?? null

      if (styleStoreVersion !== undefined && !startsLater) {
        held.styleStore.version = styleStoreVersion - 1
      }
      await session.switchStyle(style === null ? null : style.id, { themes: [applied.entry], styles: style === null ? [] : [style] })
    }
  }
  if (startsLater && styleStoreVersion !== undefined) {
    // The start below records it.
    held.styleStore.version = styleStoreVersion
  }
  if (hasWarning === true) {
    if (storeVersion !== undefined) {
      held.store.version = storeVersion
    }
    held.store.value = ''
    await session.start()
  } else if (steppedAside !== undefined) {
    await session.noticeThemeCall({ plugin: steppedAside.plugin }, {}, steppedAside.action)
    if (storeVersion !== undefined || styleStoreVersion !== undefined) {
      // Stepped aside, start applies nothing: it only reads the versions.
      if (storeVersion !== undefined) {
        held.store.version = storeVersion
      }
      await session.start()
    }
  }
}

/** Throws the fail's reason when it is due; a `once` fail is spent by its first throw. */
function trip(fail: Fail | undefined, spent: Set<Fail>): void {
  if (fail === undefined || spent.has(fail)) {
    return
  }
  if (fail.once === true) {
    spent.add(fail)
  }
  throw new Error(fail.reason)
}

/** Builds the host and what it holds. `held` is live: read it after the session acts. */
export function memoryHost(setup: MemorySetup = {}) {
  const spent = new Set<Fail>()
  const keyStore = (value: unknown, rivals: number | undefined) => ({ value, version: value === undefined ? 0 : 1, rivals: rivals ?? 0, reads: 0, writes: 0 })
  // The store, keyed by store key; `store` is the theme key and `styleStore` the style key.
  const stores = { [ACTIVE_KEY]: keyStore(setup.stored, setup.rivalWrites), [ACTIVE_STYLE_KEY]: keyStore(setup.storedStyle, setup.styleRivalWrites) }
  const held = {
    stores,
    store: stores[ACTIVE_KEY],
    styleStore: stores[ACTIVE_STYLE_KEY],
    overriddenBy: setup.overriddenBy as ThemeHubOverriddenBy | null | undefined,
    /** The status line now. */
    status: undefined as string | undefined,
    /** Every status call, in order; `undefined` is a clear. */
    statuses: [] as (string | undefined)[],
    logs: { transcript: [] as string[], debug: [] as string[] },
    /** Every publish that landed, in order. */
    published: [] as (ThemeHubPublished | null)[],
    terminalWrites: [] as Pick<ThemeFile, 'mode' | 'terminal'>[],
    /** Every set-theme call, thrown ones included. */
    sets: [] as ThemeSetArgs[],
    /** Every store write attempt, in order: refused and throwing ones included. */
    storeSets: [] as { key: string; value: string | null; ifVersion: number }[],
    /** Every scan, whatever it answered. */
    scans: 0,
    /** The catalogue every scan answers: the one the setup gave, the same object. */
    catalogue: setup.catalogue ?? { themes: [], styles: [] },
  }

  /** One keyed read: counts it, then fails when due. */
  const readKey = async (key: keyof typeof stores, fail: Fail | undefined) => {
    stores[key].reads += 1
    trip(fail, spent)

    return { value: stores[key].value, version: stores[key].version }
  }
  /** One keyed versioned write: a rival write lands first when one is due; a stale version does not set. */
  const writeKey = async (key: keyof typeof stores, value: string | null, ifVersion: number, fail: Fail | undefined) => {
    const store = stores[key]

    held.storeSets.push({ key, value, ifVersion })
    trip(fail, spent)
    if (store.rivals > 0) {
      store.rivals -= 1
      store.value = 'rival'
      store.version += 1
    }
    if (ifVersion !== store.version) {
      return { isSet: false as const, version: store.version }
    }
    store.value = value
    store.version += 1
    store.writes += 1

    return { isSet: true as const, version: store.version }
  }

  const host: Host = {
    isAppliedShown: setup.isAppliedShown ?? true,
    isContrastShown: setup.isContrastShown ?? true,
    setTheme: async args => {
      held.sets.push(args)
      await setup.onSet?.(args)
      trip(setup.setThrows, spent)
      if (args.style !== undefined) {
        trip(setup.styledSetThrows, spent)
      }

      return setup.answer ?? { isDrawn: false }
    },
    setStatus: text => {
      held.statuses.push(text)
      trip(setup.statusThrows, spent)
      held.status = text
    },
    log: (text, to) => {
      trip(to === 'debug' ? setup.debugLogThrows : setup.transcriptLogThrows, spent)
      ;(to === 'debug' ? held.logs.debug : held.logs.transcript).push(text)
    },
    readActive: () => readKey(ACTIVE_KEY, setup.storeReadThrows),
    writeActive: (id, ifVersion) => writeKey(ACTIVE_KEY, id, ifVersion, setup.storeWriteThrows),
    readActiveStyle: () => readKey(ACTIVE_STYLE_KEY, setup.styleReadThrows),
    writeActiveStyle: (id, ifVersion) => writeKey(ACTIVE_STYLE_KEY, id, ifVersion, setup.styleWriteThrows),
    readOverride: async () => {
      trip(setup.overrideReadThrows, spent)

      return held.overriddenBy
    },
    writeOverride: async value => {
      trip(setup.overrideWriteThrows, spent)
      held.overriddenBy = value
    },
    publish: async value => {
      trip(setup.publishThrows, spent)
      held.published.push(value)
    },
    scan: async () => {
      held.scans += 1
      await setup.onScan?.()

      return held.catalogue
    },
    writeTerminal: async theme => {
      held.terminalWrites.push(theme)

      return setup.terminal ?? { kind: 'written', path: '/config/themes/theme-hub.json', isNewFolder: false }
    },
  }

  return { host, held }
}

export type MemoryStateSetup = {
  /** The value each write stores in place of the one passed, as a mod that shapes the write would. */
  rewrite?: ThemeHubPublished | null
  /** Each write answers `{ deny }` and stores nothing. */
  deny?: string
  /** Makes the read throw. */
  readThrows?: Fail
  /** The read answers `version - 1`, a version other than the one the last write answered. */
  staleRead?: boolean
  /** Makes the write reject. */
  writeThrows?: Fail
}

/**
 * Builds an in-memory `theme-hub.published`: a port over one value and its version, and what
 * it holds. A write that lands answers `{ isSet: true, version }`. `held` is live: read it after
 * the provider acts.
 */
export function memoryState(setup: MemoryStateSetup = {}) {
  const spent = new Set<Fail>()
  const held = {
    value: undefined as unknown,
    version: 0,
    /** Every value passed to a write that did not throw, denied ones included. */
    writes: [] as (ThemeHubPublished | null)[],
  }

  const port: StatePort = {
    read: async () => {
      trip(setup.readThrows, spent)

      return { value: held.value, version: setup.staleRead === true ? held.version - 1 : held.version }
    },
    write: async value => {
      trip(setup.writeThrows, spent)
      held.writes.push(value)
      if (setup.deny !== undefined) {
        return { deny: setup.deny }
      }
      held.value = 'rewrite' in setup ? setup.rewrite : value
      held.version += 1

      return { isSet: true, version: held.version }
    },
  }

  return { port, held }
}
