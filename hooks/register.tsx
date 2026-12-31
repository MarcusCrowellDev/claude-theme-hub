// theme-hub: one place to pick, switch and share themes.
// The hooks module, and the only file that calls the engine.

import type { EngineInterface, Register } from 'claude-code'

import { scanCatalogue } from './catalogue'
import { run } from './command'
import { suggestionRows } from './command-text'
import { errorText } from './error-text'
import { ACTIVE_KEY, ACTIVE_STYLE_KEY, createSession, makeSessionState } from './session'
import type { Host, MessageSettings, SessionState } from './session'
import { writeTerminalFile } from './terminal'
import { makeProvider } from './provider'
import type { Provider, StatePort } from './provider'

/** How often each session polls the stored active theme and style ids. */
const POLL_MS = 5000

/** Where the step-aside state lives in `$.state`: kept through a reload, gone with the session. */
const OVERRIDE = { plugin: 'theme-hub', key: 'overriddenBy' } as const

/** Where the published theme is in `$.state`, for readers that redraw and for `$.themeHub`. */
const PUBLISHED = { plugin: 'theme-hub', key: 'published' } as const

/**
 * The engine adapter: the session module's `Host`, filled from one hook's `$`. Each hook
 * builds its own, so every `$.theme.set` runs from the hook that asked; the poll timer
 * keeps the one built from `session.start`'s `$`. Publishing goes through the provider,
 * over a port on this `$`, live copy included.
 */
function engineHost($: EngineInterface, provider: Provider, messages: MessageSettings): Host {
  // The plugin data folder: the raw `CLAUDE_PLUGIN_DATA`, read on every call. A `hookEnv`
  // rejection reaches the caller, and each caller keeps its own catch.
  const dataFolder = async (): Promise<string | undefined> => (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  // The file calls as lambdas: `$.fs` is not a value. One object feeds the catalogue and the terminal write.
  const fs = {
    exists: (path: string) => $.fs.exists(path),
    list: (path: string) => $.fs.list(path),
    read: (path: string) => $.fs.read(path),
    write: (path: string, text: string) => $.fs.write(path, text),
  }

  return {
    ...messages,
    setTheme: args => $.theme.set(args),
    setStatus: text => $.ui.status(text),
    log: (text, to) => $.ui.log(text, to === undefined ? undefined : { to }),
    readActive: () => $.store.get(ACTIVE_KEY, { isVersioned: true }),
    writeActive: (id, ifVersion) => $.store.set(ACTIVE_KEY, id, { ifVersion }),
    readActiveStyle: () => $.store.get(ACTIVE_STYLE_KEY, { isVersioned: true }),
    writeActiveStyle: (id, ifVersion) => $.store.set(ACTIVE_STYLE_KEY, id, { ifVersion }),
    readOverride: async () => (await $.state.get(OVERRIDE)).value,
    writeOverride: value => $.state.set(OVERRIDE, value),
    publish: value => provider.publish(publishedPort($), value),
    // The folder rules live in the catalogue module; read on every call, so a reload needs no cache to clear.
    // The scan logs nothing: each caller decides what to do with the catalogue's notice.
    scan: () => scanCatalogue(fs, $.plugin.root, dataFolder),
    // A hookEnv rejection reaches writeTerminalFile, which reports `failed`.
    writeTerminal: theme => writeTerminalFile({ dataDir: dataFolder, exists: fs.exists, write: fs.write }, theme),
  }
}

export const register: Register = (on, options) => {
  // The engine gives the default for a missing or unlisted value, so this checks nothing more.
  const messages: MessageSettings = {
    isAppliedShown: options.appliedMessage !== 'off',
    isContrastShown: options.contrastWarning !== 'off',
  }
  // What this session did itself, made by the session module and written only by it. Lost on a
  // reload, which runs session.start again.
  const state = makeSessionState()
  // The published theme's owner: the live copy changes() loops on, publish and follow. Lost on a reload.
  const provider = makeProvider()
  // The poll's timer. A reload stops it and runs session.start again, which starts a new one.
  let pollTimer: { cancel: () => void } | undefined

  // The provider: adds $.themeHub in the one form validate accepts. `$` throws in this hook,
  // so the noun reads only through closures over the engine value beneath it. It never throws.
  on('engine.create', async ($, e, next) => {
    const { ...beneath } = await next(e)

    return {
      ...beneath,
      themeHub: provider.noun(
        { read: () => beneath.state.get(PUBLISHED) },
        (ms, signal) => beneath.clock.sleep(ms, { signal }),
      ),
    }
  })

  // The live copy follows every write of theme-hub.published that lands, whoever shaped it.
  // This hook hears each write that crosses it (a hook beneath may rewrite the value after
  // this hook passes it on, so the provider reads $.state back); the provider's publish
  // follows too, since a write from the poll's timer never crosses this hook.
  on('state.set', { plugin: 'theme-hub', key: 'published' }, async ($, e, next) => {
    const result = await next(e)

    await provider.follow(publishedPort($), result, e.value)

    return result
  })

  // The observers sit here, not in session.start, so they hear a mod that sets a theme
  // before theme-hub's session.start runs. Each returns next(e)'s result unchanged.
  // The engine wants each hook as a function literal, so each observer is a short literal.
  // The order is a rule: read next.origin before awaiting next(e). No test covers reading
  // it later. The session decides what the call was: a denied call, or one from a
  // caller theme-hub ignores, changes nothing; else it stands aside. noticeThemeCall never
  // throws: the call has run, and its result goes back as it came. A call that rejects
  // rejects the observer first, so the session is not told.
  on('theme.set', async ($, e, next) => {
    const origin = next.origin
    const result = await next(e)

    await createSession(engineHost($, provider, messages), state).noticeThemeCall(origin, result, 'set')

    return result
  })
  on('theme.clear', async ($, e, next) => {
    const origin = next.origin
    const result = await next(e)

    await createSession(engineHost($, provider, messages), state).noticeThemeCall(origin, result, 'clear')

    return result
  })

  on('session.start', async ($, e, next) => {
    // This hook's adapter: the poll timer keeps it, so the poll's engine calls carry this `$`.
    const host = engineHost($, provider, messages)
    // This start's session; the poll keeps it.
    const session = createSession(host, state)
    // Start's theme work. It throws only when its own warning throws, which the hook lets through.
    // The catalogue as this start read it, for the list() and styles() caches: none when it scanned none.
    const scanned = await session.start()

    // The list() and styles() caches, on every path: a stepped-aside or failed start still knows the catalogue.
    // Start's catalogue fills them; with none, one fresh scan, whose notice is ignored.
    try {
      provider.refresh(scanned ?? (await host.scan()))
    } catch (error) {
      $.ui.log(`theme-hub: could not list the themes and styles for $.themeHub: ${errorText(error)}`, { to: 'debug' })
    }

    // After the startup apply: one poll per session, idle ones included. No turn.start check.
    try {
      pollTimer?.cancel()
      // `$.clock.every` takes `() => void`: the tick's promise is dropped here, a rejection swallowed.
      pollTimer = $.clock.every(POLL_MS, () => {
        void session.pollOnce().catch(() => undefined)
      })
    } catch (error) {
      $.ui.log(`could not start the poll, so this session will not follow switches made elsewhere: ${errorText(error)}`)
    }

    // Last, and on every path above: a taken name throws, and that must not hide the rest.
    try {
      await $.command.register({
        name: 'theme-hub',
        description: 'List the themes and styles, switch, check or reload them',
        argumentHint: '[id | style [check [id]] | check [id] | reload]',
      })
    } catch (error) {
      $.ui.log(`could not register /theme-hub: ${errorText(error)}`)
    }

    return next(e)
  })

  // Fires in the terminal only. The prefix check is here, since a { token } matcher sees only the token.
  on('prompt.autocomplete', async ($, e, next) => {
    const base = await next(e)

    if (!e.text.startsWith('/theme-hub ')) {
      return base
    }
    try {
      const host = engineHost($, provider, messages)
      // One scan; the notice is ignored: only start and the command log it.
      const catalogue = await host.scan()
      const rows = suggestionRows(catalogue.themes, e.text, e.token, e.start, catalogue.styles)

      return { suggestions: [...base.suggestions, ...rows] }
    } catch {
      return base
    }
  })

  on('command.run', { command: 'theme-hub' }, async ($, e) => {
    const host = engineHost($, provider, messages)
    const session = createSession(host, state)

    return run(e.args, { host, session, provider })
  })
}

/**
 * The provider's port on `theme-hub.published`, over one hook's `$`, so each read and write
 * runs from that hook. A top-level function declaration, since the engine lets `$` pass only to one.
 */
function publishedPort($: EngineInterface): StatePort {
  return {
    read: () => $.state.get(PUBLISHED),
    write: value => $.state.set(PUBLISHED, value),
  }
}
