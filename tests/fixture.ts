// A computed-form theme for the tests, built with makeColors. Tests can't read
// the shipped JSON (a test imports code files only), so this stands in for it: it has the
// default theme's id and label, and colors of its own.

import type { On, ThemeResult } from 'claude-code'

import { makeColors } from '../hooks/make-colors.js'
import type { ThemeFile } from '../hooks/theme-schema.js'

const { theme } = makeColors({
  label: 'Catppuccin Mocha',
  id: 'catppuccin-mocha',
  roles: { accent: '#89b971', danger: '#ff7575', success: '#81b88b', warning: '#e2c08d', pro: '#c982c1' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#030917',
        'surface-1': '#0b1220',
        'surface-2': '#141b29',
        'surface-3': '#1c2331',
        'text-primary': '#e4e5e8',
        'text-secondary': '#c1c2c6',
        'text-muted': '#9a9da4',
      },
    },
  },
  only: 'dark',
})

export const mocha: ThemeFile & { computed: Record<string, string> } = {
  schema: 1,
  id: 'catppuccin-mocha',
  label: 'Catppuccin Mocha',
  mode: 'dark',
  description: 'A test copy.',
  author: 'Tester',
  computed: { ...theme.inputs.dark },
}

// A colors-form theme in each mode. The roles and anchors are the ones the
// computed fixture above came from, so a test can compare the two forms.
export const mochaRoles = { accent: '#89b971', danger: '#ff7575', success: '#81b88b', warning: '#e2c08d', pro: '#c982c1' }

export const darkColors: ThemeFile = {
  schema: 1,
  id: 'catppuccin-mocha',
  label: 'Catppuccin Mocha',
  mode: 'dark',
  description: 'A colors-form test theme.',
  author: 'Tester',
  colors: {
    'surface-0': '#030917',
    'surface-1': '#0b1220',
    'surface-2': '#141b29',
    'surface-3': '#1c2331',
    'text-primary': '#e4e5e8',
    'text-secondary': '#c1c2c6',
    'text-muted': '#9a9da4',
    ...mochaRoles,
  },
}

// A light colors-form theme (the file name is the one session start loads).
export const lightColors: ThemeFile = {
  schema: 1,
  id: 'catppuccin-mocha',
  label: 'Ember Light',
  mode: 'light',
  description: 'A light colors-form test theme.',
  author: 'Tester',
  colors: {
    'surface-0': '#f0f3f7',
    'surface-1': '#f5f7fa',
    'surface-2': '#fafbfd',
    'text-primary': '#0b1220',
    'text-secondary': '#34405a',
    'text-muted': '#535d72',
    accent: '#4f7f3a',
    danger: '#c23b3b',
    success: '#2f7d4b',
    warning: '#9a6a14',
    pro: '#8e3f86',
    git: { added: '#23703a', removed: '#a82d2d' },
  },
}

// Session start: the stand-in for the engine under the plugin.
export type Setup = {
  /** Files in the bundled folder, by file name. A value of `null` fails the read. */
  files: Record<string, string | null>
  /** Files in the user `themes` folder of the data folder. Unset: the folder does not exist. A value of `null` fails the read. */
  userFiles?: Record<string, string | null>
  /** Files in the bundled styles folder, by file name. Unset: the folder is empty. A value of `null` fails the read. */
  styleFiles?: Record<string, string | null>
  /** Files in the user `styles` folder of the data folder. Unset: the folder does not exist. A value of `null` fails the read. */
  userStyleFiles?: Record<string, string | null>
  /** `CLAUDE_PLUGIN_DATA`; defaults to `/data`. `null` leaves the variable out of `hookEnv`. */
  dataDir?: string | null
  /** Makes `$.process.hookEnv` reject with this reason, when set. */
  hookEnvThrows?: string
  /** What `$.theme.set` answers. */
  answer?: ThemeResult
  /** Makes `$.theme.set` reject with this reason, when set. */
  setThrows?: string
  /** Makes `$.theme.clear` reject with this reason, when set. */
  clearThrows?: string
  /** The stored active id: unset when absent. */
  stored?: unknown
  /** How many store writes of the theme key meet a rival write first (another session got in), so `ifVersion` fails. */
  rivalWrites?: number
  /** The stored active style id (`activeStyleId`): unset when absent. */
  storedStyle?: unknown
  /** How many writes of the style key meet a rival write first. */
  styleRivalWrites?: number
  /** Makes reads of the style key fail with this reason, when set. */
  styleGetThrows?: string
  /** Makes writes of the style key fail with this reason, when set. */
  styleSetThrows?: string
  /** Makes `$.theme.set` refuse a set whose `style` is this style id's parts (from `styleFiles` or `userStyleFiles`), with `reason`. */
  styleRefused?: { id: string; reason: string }
  /** Makes every `$.theme.set` after the first refused one reject too, with this reason: the rollback throws. */
  rollbackThrows?: string
  /** Whether the Claude config `themes` folder (the terminal file's) already exists. Default: it does not. */
  terminalFolderExists?: boolean
  /** Makes a write of the terminal file reject with this reason, when set. */
  terminalWriteThrows?: string
  /** Makes `$.store.set` reject with this reason, when set (the store's lock timed out). */
  storeThrows?: string
}

// Stands in for the engine under the plugin; records what theme-hub sends it.
export function engine(on: On, setup: Setup) {
  // The store, keyed by store key: each key has its own value and a version that rises on
  // every write. `store` is the theme key (`activeId`), `styleStore` the style key
  // (`activeStyleId`). A test plays another session by calling `seen.otherSession(id)` or
  // `seen.otherSessionStyle(id)`, and fails reads with `getThrows`.
  type Held = { value: unknown; version: number; rivals: number; getThrows: string | undefined; setThrows: string | undefined; reads: number }
  const held = (value: unknown, rivals: number | undefined, getThrows?: string, setThrows?: string): Held => ({
    value,
    version: value === undefined ? 0 : 1,
    rivals: rivals ?? 0,
    getThrows,
    setThrows,
    /** How many reads of this key the plugin made. */
    reads: 0,
  })
  const store = held(setup.stored, setup.rivalWrites, undefined, setup.storeThrows)
  const styleStore = held(setup.storedStyle, setup.styleRivalWrites, setup.styleGetThrows, setup.styleSetThrows)
  const stores: Record<string, Held> = { activeId: store, activeStyleId: styleStore }
  const keyed = (key: string): Held => {
    stores[key] ??= held(undefined, 0)

    return stores[key]
  }
  const seen = {
    sets: [] as any[],
    statuses: [] as (string | undefined)[],
    logs: [] as string[],
    debugLogs: [] as string[],
    clears: 0,
    configSets: 0,
    /** Every `$.store.set` the plugin made, in order. */
    storeSets: [] as { key: string; value: unknown; ifVersion?: number }[],
    /** Every path `$.fs.exists` was asked about. */
    exists: [] as string[],
    /** Every `$.fs.write` the plugin tried (path only). */
    writes: [] as string[],
    /** What the stub accepted: path and file text, in order. */
    written: [] as { path: string; text: string }[],
    /** The command specs registered. */
    registered: [] as any[],
    /** theme.set and command.register in the order they were called. */
    order: [] as string[],
    /** Every toast; the poll must show none. */
    toasts: [] as string[],
    store,
    styleStore,
    /** Another session saves `value` as the active id: the version moves on. */
    otherSession: (value: unknown): void => {
      store.value = value
      store.version += 1
    },
    /** Another session saves `value` as the active style id: the version moves on. */
    otherSessionStyle: (value: unknown): void => {
      styleStore.value = value
      styleStore.version += 1
    },
  }
  // The parts of the style `styleRefused` names, as JSON, to tell its sets from the rest.
  const refusedParts = (): string | undefined => {
    const refused = setup.styleRefused

    if (refused === undefined) {
      return undefined
    }
    const text = setup.userStyleFiles?.[`${refused.id}.json`] ?? setup.styleFiles?.[`${refused.id}.json`]

    return typeof text === 'string' ? JSON.stringify((JSON.parse(text) as { parts: unknown }).parts) : undefined
  }
  let hasRefusedStyle = false

  // The user folder is any path ending in /themes; every other folder is the bundled one.
  const isUserPath = (path: string): boolean => /[\\/]themes(?:[\\/]|$)/.test(path)

  // The style folders: `bundled-styles` under the plugin root, `styles` in the data folder.
  const isBundledStylePath = (path: string): boolean => /[\\/]bundled-styles(?:[\\/]|$)/.test(path)
  const isUserStylePath = (path: string): boolean => /[\\/]styles(?:[\\/]|$)/.test(path)
  // The files a style path reads from; undefined means the folder does not exist.
  const styleFolder = (path: string): Record<string, string | null> | undefined =>
    isBundledStylePath(path) ? (setup.styleFiles ?? {}) : setup.userStyleFiles

  // The terminal file's folder is `<config>/themes`; the user themes folder sits under `plugins/data`.
  const isTerminalFolder = (path: string): boolean => /\.claude[\\/]themes$/.test(path)

  on('process.hookEnv', () => {
    if (setup.hookEnvThrows !== undefined) {
      return { deny: setup.hookEnvThrows }
    }

    const env: Record<string, string> = setup.dataDir === null ? {} : { CLAUDE_PLUGIN_DATA: setup.dataDir ?? '/data' }

    return { value: env }
  })
  on('fs.exists', (_, e) => {
    const path = String((e as { path: string }).path)

    seen.exists.push(path)

    if (isTerminalFolder(path)) {
      return { value: setup.terminalFolderExists === true }
    }

    if (isBundledStylePath(path) || isUserStylePath(path)) {
      return { value: styleFolder(path) !== undefined }
    }

    return { value: isUserPath(path) && setup.userFiles !== undefined }
  })
  on('fs.write', (_, e) => {
    const write = e as { path: string; text?: string; content?: string }
    const path = String(write.path)

    seen.writes.push(path)
    if (!/[\\/]themes[\\/]theme-hub\.json$/.test(path)) {
      return { deny: 'theme-hub writes no file but the terminal theme file' }
    }
    if (setup.terminalWriteThrows !== undefined) {
      return { deny: setup.terminalWriteThrows }
    }
    seen.written.push({ path, text: String(write.text ?? write.content ?? '') })

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const path = String((e as { path: string }).path)
    const files = isBundledStylePath(path) || isUserStylePath(path) ? styleFolder(path) : isUserPath(path) ? setup.userFiles : setup.files

    if (files === undefined) {
      return { deny: 'ENOENT: no such folder' }
    }

    return { value: Object.keys(files).map(name => ({ name, kind: 'file', size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('fs.read', (_, e) => {
    const path = String((e as { path: string }).path)
    const name = path.split(/[\\/]/).pop() as string
    const folder = isBundledStylePath(path) || isUserStylePath(path) ? styleFolder(path) : isUserPath(path) ? setup.userFiles : setup.files
    const text = folder?.[name]

    if (typeof text !== 'string') {
      throw new Error(`ENOENT: ${name}`)
    }

    return { value: text }
  })
  on('theme.set', (_, e) => {
    seen.sets.push(e)
    seen.order.push('theme.set')

    // A stub that throws is skipped; a denied call rejects with the reason.
    if (setup.setThrows !== undefined) {
      return { deny: setup.setThrows }
    }
    const style = (e as { style?: unknown }).style

    if (hasRefusedStyle && setup.rollbackThrows !== undefined) {
      return { deny: setup.rollbackThrows }
    }
    if (setup.styleRefused !== undefined && style !== undefined && JSON.stringify(style) === refusedParts()) {
      hasRefusedStyle = true

      return { deny: setup.styleRefused.reason }
    }

    return { value: setup.answer ?? { isDrawn: true, requestId: 'r1' } }
  })
  on('theme.clear', () => {
    seen.clears += 1

    if (setup.clearThrows !== undefined) {
      return { deny: setup.clearThrows }
    }

    return { value: { isDrawn: false, reason: 'cleared' } }
  })
  on('config.set', () => {
    seen.configSets += 1

    return { deny: 'theme-hub must never call config.set' }
  })
  on('ui.status', (_, e) => {
    seen.statuses.push((e as { text: string | undefined }).text)

    return { value: undefined }
  })
  on('ui.log', (_, e) => {
    const log = e as { text: string; to?: string }

    ;(log.to === 'debug' ? seen.debugLogs : seen.logs).push(log.text)

    return { value: undefined }
  })
  on('command.register', (_, e) => {
    seen.registered.push(e)
    seen.order.push('command.register')

    return { value: { command: 'theme-hub' } }
  })
  on('ui.toast', (_, e) => {
    seen.toasts.push(String((e as { text: unknown }).text))

    return { value: undefined }
  })
  on('store.get', (_, e) => {
    const read = e as { key: string; isVersioned?: true }
    const one = keyed(read.key)

    one.reads += 1
    if (one.getThrows !== undefined) {
      return { deny: one.getThrows }
    }

    return read.isVersioned ? { value: one.value, version: one.version } : { value: one.value }
  })
  on('store.set', (_, e) => {
    const write = e as { key: string; value: unknown; ifVersion?: number }
    const one = keyed(write.key)

    seen.storeSets.push(write)

    if (one.setThrows !== undefined) {
      return { deny: one.setThrows }
    }
    if (one.rivals > 0) {
      // Another session writes first: the version moves on.
      one.rivals -= 1
      one.version += 1
    }
    if (write.ifVersion !== undefined && write.ifVersion !== one.version) {
      return { value: { isSet: false, version: one.version } }
    }
    one.value = write.value
    one.version += 1

    return { value: { isSet: true, version: one.version } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return seen
}

export const START = { cwd: '/', surface: 'desktop', isInteractive: true } as const
