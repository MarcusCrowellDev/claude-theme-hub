import { expect, mock, test } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'

import { colorRoles, makeProvider } from '../hooks/provider'
import type { StatePort } from '../hooks/provider'
import { parseStyleFile, parseThemeFile } from '../hooks/catalogue'
import { buildColors } from '../hooks/theme-build.js'
import type { ThemeHubPublished } from '../types'
import type { Setup } from './fixture'
import { START, darkColors, mocha, engine, lightColors } from './fixture'
import { memoryState } from './memory-host'

const MOCHA = JSON.stringify(mocha)
const LIGHT_THEME = { ...lightColors, id: 'ember-light', label: 'Ember Light' }
const LIGHT = JSON.stringify(LIGHT_THEME)
const FILES: Setup['files'] = { 'catppuccin-mocha.json': MOCHA, 'ember-light.json': LIGHT }
// The shaped tests add a dark theme whose write the shaper denies.
const SHAPED_FILES: Setup['files'] = { ...FILES, 'ember-dusk.json': JSON.stringify({ ...darkColors, id: 'ember-dusk', label: 'Ember Dusk' }) }

const ROLE_KEYS = [
  'surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted',
  'accent', 'danger', 'success', 'warning', 'pro',
  'git-added', 'git-removed', 'git-modified', 'git-merged', 'git-closed', 'git-conflicting', 'git-draft',
]

// A mod that reads the provider as a consumer would, written out in full as
// $.themeHub.method(...). At a turn start it logs what it read with the prefix
// `consumer `, or `consumer fallback` when the call throws. `watch` loops on
// changes() until `stop` aborts its signal, logging each value and the end.
const consumer: Plugin = {
  name: 'consumer-mod',
  register(on) {
    let controller = new AbortController()

    on('turn.start', async ($, e, next) => {
      try {
        if (e.text === 'read') {
          const published = await $.themeHub.published({})

          await $.ui.log(`consumer published ${JSON.stringify(published ?? null)}`)
        } else if (e.text === 'list') {
          await $.ui.log(`consumer list ${JSON.stringify(await $.themeHub.list({}))}`)
        } else if (e.text === 'styles') {
          await $.ui.log(`consumer styles ${JSON.stringify(await $.themeHub.styles({}))}`)
        } else if (e.text === 'mutate') {
          // Changes everything it was handed, then reads again: theme-hub's own copy must not move.
          const first = await $.themeHub.published({})
          const rows = await $.themeHub.styles({})

          if (first !== undefined) {
            first.label = 'Changed'
            first.colors.accent = '#000000'
            if (first.style !== null) {
              first.style.label = 'Changed'
              first.style.parts.Text = { fontSize: 99 }
            }
          }
          rows.pop()
          await $.ui.log(`consumer published ${JSON.stringify(await $.themeHub.published({}) ?? null)}`)
          await $.ui.log(`consumer styles ${JSON.stringify(await $.themeHub.styles({}))}`)
        } else if (e.text === 'state') {
          const read = await $.state.get({ plugin: 'theme-hub', key: 'published' } as const)

          await $.ui.log(`consumer state ${JSON.stringify(read.value === undefined ? 'unset' : read.value)}`)
        } else if (e.text === 'watch') {
          controller = new AbortController()
          for await (const active of $.themeHub.changes({}, { signal: controller.signal })) {
            await $.ui.log(`consumer yield ${active.id} ${active.mode}`)
          }
          await $.ui.log('consumer watch ended')
        } else if (e.text === 'watch-style') {
          controller = new AbortController()
          for await (const active of $.themeHub.changes({}, { signal: controller.signal })) {
            // The engine hands each yield over frozen, so only the provider test below can change a yield.
            await $.ui.log(`consumer yield ${active.id} ${active.style?.id ?? 'none'}`)
          }
          await $.ui.log('consumer watch ended')
        } else if (e.text === 'stop') {
          controller.abort()
        }
      } catch (error) {
        await $.ui.log(`consumer fallback ${error instanceof Error ? error.message : String(error)}`)
      }

      return next(e)
    })
  },
}

// Another mod that sets a theme at a turn start whose text is `other-set`.
const otherMod: Plugin = {
  name: 'other-mod',
  register(on) {
    on('turn.start', async ($, e, next) => {
      if (e.text === 'other-set') {
        await $.theme.set({ overrideColorScheme: 'dark' })
      }

      return next(e)
    })
  },
}

const MODS = { plugins: [consumer, otherMod] }

// Another mod that shapes theme-hub's own write of `theme-hub.published`, as the d.ts allows.
// A hook runs apart from the test, so it decides from the value: a write of `ember-light`
// lands rewritten (id and label changed); a write of `ember-dusk` or of `null` is denied.
const shaper: Plugin = {
  name: 'shaper-mod',
  register(on) {
    on('state.set', { plugin: 'theme-hub', key: 'published' }, async ($, e, next) => {
      const id = typeof e.value === 'object' && e.value !== null ? (e.value as { id?: unknown }).id : undefined

      if (e.value === null || id === 'ember-dusk') {
        return { deny: 'shaper-mod refuses the write' }
      }
      if (id === 'ember-light') {
        return next({ ...e, value: { ...(e.value as ThemeHubPublished), id: 'rewritten', label: 'Rewritten' } })
      }

      return next(e)
    })
  },
}

const SHAPED = { plugins: [consumer, otherMod, shaper] }
const TICK = 5000
const STREAM_TICK = 1000

function world(on: any, setup: Setup) {
  const clock = mock.clock(on)
  const seen = engine(on, setup)

  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))

  return { clock, seen }
}

let turns = 0
const turn = ($: any, text: string) => $.turn.start({ text, turnId: `t${(turns += 1)}` })
const run = ($: any, args: string) => $.command.run({ command: 'theme-hub', args })

/** The consumer's last log line with this prefix, parsed. */
function lastRead(logs: readonly string[], prefix: 'published' | 'list' | 'styles' | 'state'): unknown {
  const line = [...logs].reverse().find(text => text.startsWith(`consumer ${prefix} `))

  if (line === undefined) {
    throw new Error(`the consumer logged no ${prefix} line; logs: ${logs.join(' | ')}`)
  }

  return JSON.parse(line.slice(`consumer ${prefix} `.length))
}

test('published() is undefined before the first apply, then the theme with its color roles', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES })

  await turn($, 'read')
  expect(lastRead(seen.logs, 'published')).toBeNull()

  await $.session.start(START)
  await turn($, 'read')
  const active = lastRead(seen.logs, 'published') as ThemeHubPublished

  expect({ id: active.id, label: active.label, mode: active.mode }).toEqual({ id: 'catppuccin-mocha', label: 'Catppuccin Mocha', mode: 'dark' })
  // The computed form: each role's fill shade, the dark anchors' gray stops, the git text colors.
  const slots = mocha.computed

  expect(active.colors).toEqual({
    'surface-0': slots['gray-900'],
    'surface-1': slots['gray-850'],
    'surface-2': slots['gray-830'],
    'surface-3': slots['gray-800'],
    'text-primary': slots['gray-50'],
    'text-secondary': slots['gray-200'],
    'text-muted': slots['gray-400'],
    accent: slots['role-accent-fill'],
    danger: slots['role-danger-fill'],
    success: slots['role-success-fill'],
    warning: slots['role-warning-fill'],
    pro: slots['role-pro-fill'],
    'git-added': slots['text-git-added'],
    'git-removed': slots['text-git-removed'],
    'git-modified': slots['text-git-modified'],
    'git-merged': slots['text-git-merged'],
    'git-closed': slots['text-git-closed'],
    'git-conflicting': slots['text-git-conflicting'],
    'git-draft': slots['text-git-draft'],
  })
  // The fixture's anchors come back from their gray stops.
  expect(active.colors['surface-0']).toBe('#030917')
  expect(active.colors['text-primary']).toBe('#e4e5e8')
})

test('theme-hub.published in $.state: unset before the first apply, then written on start, switch and poll reapply', MODS, async ($, on) => {
  const { clock, seen } = world(on, { files: FILES })

  await turn($, 'state')
  expect(lastRead(seen.logs, 'state')).toBe('unset')

  await $.session.start(START)
  await turn($, 'state')
  expect((lastRead(seen.logs, 'state') as ThemeHubPublished).id).toBe('catppuccin-mocha')

  await run($, 'ember-light')
  await turn($, 'state')
  expect(lastRead(seen.logs, 'state')).toMatchObject({ id: 'ember-light', label: 'Ember Light', mode: 'light' })

  seen.otherSession('catppuccin-mocha')
  await clock.advance(TICK)
  await turn($, 'state')
  expect((lastRead(seen.logs, 'state') as ThemeHubPublished).id).toBe('catppuccin-mocha')
})

test('a refused switch and a failed apply publish nothing', MODS, async ($, on) => {
  const { seen } = world(on, { files: { ...FILES, 'broken.json': '{ not json' } })

  await $.session.start(START)
  expect((await run($, 'broken')).text).toMatch(/invalid/)
  expect((await run($, 'nope')).text).toMatch(/No theme has the id/)
  await turn($, 'read')
  expect((lastRead(seen.logs, 'published') as ThemeHubPublished).id).toBe('catppuccin-mocha')
})

test('startup with a missing active theme publishes nothing', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES, stored: 'gone' })

  await $.session.start(START)
  await turn($, 'read')
  await turn($, 'state')

  expect(lastRead(seen.logs, 'published')).toBeNull()
  expect(lastRead(seen.logs, 'state')).toBe('unset')
})

test('stepped aside: published() is undefined and theme-hub.published is null; a switch publishes again', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES })

  await $.session.start(START)
  await turn($, 'other-set')
  await turn($, 'read')
  await turn($, 'state')

  expect(lastRead(seen.logs, 'published')).toBeNull()
  expect(lastRead(seen.logs, 'state')).toBeNull()

  await run($, 'ember-light')
  await turn($, 'read')
  expect((lastRead(seen.logs, 'published') as ThemeHubPublished).id).toBe('ember-light')
})

test('stepped aside before session.start: nothing is published', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES })

  await turn($, 'other-set')
  await $.session.start(START)
  await turn($, 'read')

  expect(lastRead(seen.logs, 'published')).toBeNull()
})

test('list() answers each valid theme from the cache filled at session start and on reload', MODS, async ($, on) => {
  const userFiles: Record<string, string | null> = {
    'dusk.json': JSON.stringify({ ...darkColors, id: 'dusk', label: 'Dusk', description: 'Mine.', author: 'Me' }),
    'bad.json': '{ not json',
  }
  const { seen } = world(on, { files: FILES, userFiles })

  await turn($, 'list')
  expect(lastRead(seen.logs, 'list')).toEqual([])

  await $.session.start(START)
  await turn($, 'list')
  expect(lastRead(seen.logs, 'list')).toEqual([
    { id: 'catppuccin-mocha', label: 'Catppuccin Mocha', mode: 'dark', description: 'A test copy.', author: 'Tester', origin: 'bundled' },
    { id: 'dusk', label: 'Dusk', mode: 'dark', description: 'Mine.', author: 'Me', origin: 'user' },
    { id: 'ember-light', label: 'Ember Light', mode: 'light', description: 'A light colors-form test theme.', author: 'Tester', origin: 'bundled' },
  ])

  // A theme saved after the start shows only after /theme-hub reload.
  userFiles['dawn.json'] = JSON.stringify({ ...lightColors, id: 'dawn', label: 'Dawn' })
  await turn($, 'list')
  expect((lastRead(seen.logs, 'list') as { id: string }[]).map(theme => theme.id)).toEqual(['catppuccin-mocha', 'dusk', 'ember-light'])

  await run($, 'reload')
  await turn($, 'list')
  expect((lastRead(seen.logs, 'list') as { id: string }[]).map(theme => theme.id)).toEqual(['catppuccin-mocha', 'dawn', 'dusk', 'ember-light'])
})

test('list() is filled at a stepped-aside start too', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES })

  await turn($, 'other-set')
  await $.session.start(START)
  await turn($, 'list')

  expect((lastRead(seen.logs, 'list') as { id: string }[]).map(theme => theme.id)).toEqual(['catppuccin-mocha', 'ember-light'])
})

test('changes() gives no first value, yields on each switch and ends when its signal fires', MODS, async ($, on) => {
  const { clock, seen } = world(on, { files: FILES })
  const yields = () => seen.logs.filter(text => /^consumer (yield|watch ended|fallback)/.test(text))

  await $.session.start(START)
  const watching = turn($, 'watch')

  await clock.advance(STREAM_TICK * 3)
  expect(yields()).toEqual([])
  await run($, 'ember-light')
  await clock.advance(STREAM_TICK)
  expect(yields()).toEqual(['consumer yield ember-light light'])

  // A switch from another session, followed by the poll, yields too.
  seen.otherSession('catppuccin-mocha')
  await clock.advance(TICK)
  await clock.advance(STREAM_TICK)
  expect(yields()).toEqual(['consumer yield ember-light light', 'consumer yield catppuccin-mocha dark'])

  // Stepping aside yields nothing.
  await turn($, 'other-set')
  await clock.advance(STREAM_TICK * 2)
  expect(yields().length).toBe(2)

  // The consumer's abort ends the stream; the engine rejects the caller's loop with the abort.
  await turn($, 'stop')
  await clock.advance(STREAM_TICK)
  await watching
  expect(yields()).toEqual(['consumer yield ember-light light', 'consumer yield catppuccin-mocha dark', 'consumer fallback This operation was aborted'])
})

test('colors form: the theme\'s own roles come back as given; the rest are worked out from the slots', async () => {
  const built = buildColors(LIGHT_THEME)
  const slots = (built as { inputs: { light: Record<string, string> } }).inputs.light
  const roles = colorRoles(LIGHT_THEME, built)

  expect(Object.keys(roles).sort()).toEqual([...ROLE_KEYS].sort())
  expect(roles).toMatchObject({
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
    'git-added': '#23703a',
    'git-removed': '#a82d2d',
  })
  // Not given: surface-3 from the light gray stop, the other git colors from their text slots.
  expect(roles['surface-3']).toBe(slots['gray-0'])
  expect(roles['git-modified']).toBe(slots['text-git-modified'])
  expect(roles['git-draft']).toBe(slots['text-git-draft'])
})

test('both forms give one flat shape with no bubble colors', async () => {
  const withBubbles = { ...LIGHT_THEME, bubbles: { 'bg-user-message': '#e1e8f2', 'text-user-message': '#0b1220' } }
  const computed = colorRoles(mocha, buildColors(mocha))
  const colors = colorRoles(withBubbles, buildColors(withBubbles))
  const dark = colorRoles(darkColors, buildColors(darkColors))

  for (const roles of [computed, colors, dark]) {
    expect(Object.keys(roles).sort()).toEqual([...ROLE_KEYS].sort())
    for (const value of Object.values(roles)) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/i)
    }
  }
  // A dark colors-form theme with the same anchors as the computed fixture gives the same surfaces and text.
  for (const key of ['surface-0', 'surface-1', 'surface-2', 'surface-3', 'text-primary', 'text-secondary', 'text-muted']) {
    expect(dark[key as keyof typeof dark]).toBe(computed[key as keyof typeof computed])
  }
})

test('every anchor, seed role and git color a colors-form theme gives comes back as written', async () => {
  const given = {
    'surface-0': '#A00001', 'surface-1': '#A00002', 'surface-2': '#A00003', 'surface-3': '#A00004',
    'text-primary': '#A00005', 'text-secondary': '#A00006', 'text-muted': '#A00007',
    accent: '#B00001', danger: '#B00002', success: '#B00003', warning: '#B00004', pro: '#B00005',
  }
  const git = {
    added: '#C00001', removed: '#C00002', modified: '#C00003', merged: '#C00004',
    closed: '#C00005', conflicting: '#C00006', draft: '#C00007',
  }
  // No built colors, so nothing but the theme's own colors can give these values.
  const roles = colorRoles({ ...LIGHT_THEME, colors: { ...given, git } }, undefined)

  expect(roles).toEqual({
    ...given,
    'git-added': '#C00001', 'git-removed': '#C00002', 'git-modified': '#C00003', 'git-merged': '#C00004',
    'git-closed': '#C00005', 'git-conflicting': '#C00006', 'git-draft': '#C00007',
  })
})

test('with no built colors, a computed-form theme gives its own slots, as stored', async () => {
  // A different hex in every slot, in capitals, so a wrong slot or a changed case shows.
  const computed: Record<string, string> = Object.fromEntries(Object.keys(mocha.computed).map((slot, at) => [slot, `#ABCD${at.toString(16).padStart(2, '0').toUpperCase()}`]))

  expect(colorRoles({ ...mocha, computed }, undefined)).toEqual({
    'surface-0': computed['gray-900'],
    'surface-1': computed['gray-850'],
    'surface-2': computed['gray-830'],
    'surface-3': computed['gray-800'],
    'text-primary': computed['gray-50'],
    'text-secondary': computed['gray-200'],
    'text-muted': computed['gray-400'],
    accent: computed['role-accent-fill'],
    danger: computed['role-danger-fill'],
    success: computed['role-success-fill'],
    warning: computed['role-warning-fill'],
    pro: computed['role-pro-fill'],
    'git-added': computed['text-git-added'],
    'git-removed': computed['text-git-removed'],
    'git-modified': computed['text-git-modified'],
    'git-merged': computed['text-git-merged'],
    'git-closed': computed['text-git-closed'],
    'git-conflicting': computed['text-git-conflicting'],
    'git-draft': computed['text-git-draft'],
  })
})

test('with no built colors, a colors-form theme gives empty text for each color it leaves out', async () => {
  const given = {
    'surface-0': '#A00001', 'text-primary': '#A00005',
    accent: '#B00001', danger: '#B00002', success: '#B00003', warning: '#B00004', pro: '#B00005',
  }

  expect(colorRoles({ ...LIGHT_THEME, colors: given }, undefined)).toEqual({
    ...given,
    'surface-1': '', 'surface-2': '', 'surface-3': '', 'text-secondary': '', 'text-muted': '',
    'git-added': '', 'git-removed': '', 'git-modified': '', 'git-merged': '', 'git-closed': '', 'git-conflicting': '', 'git-draft': '',
  })
})

test('another mod rewrites the value: changes() and published() yield and answer what landed', SHAPED, async ($, on) => {
  const { clock, seen } = world(on, { files: SHAPED_FILES })
  const yields = () => seen.logs.filter(text => /^consumer (yield|watch ended|fallback)/.test(text))

  await $.session.start(START)
  const watching = turn($, 'watch')

  await clock.advance(STREAM_TICK * 2)
  await run($, 'ember-light')
  await clock.advance(STREAM_TICK * 2)

  // $.state holds the rewritten value, and the stream and published() agree with it.
  expect(yields()).toEqual(['consumer yield rewritten light'])
  await turn($, 'read')
  expect((lastRead(seen.logs, 'published') as ThemeHubPublished).id).toBe('rewritten')
  await turn($, 'state')
  expect((lastRead(seen.logs, 'state') as ThemeHubPublished).id).toBe('rewritten')

  await turn($, 'stop')
  await clock.advance(STREAM_TICK)
  await watching
})

test('another mod denies the write: changes() yields nothing and published() keeps the old theme', SHAPED, async ($, on) => {
  const { clock, seen } = world(on, { files: SHAPED_FILES })
  const yields = () => seen.logs.filter(text => /^consumer (yield|watch ended|fallback)/.test(text))

  await $.session.start(START)
  const watching = turn($, 'watch')

  await clock.advance(STREAM_TICK * 2)
  await run($, 'ember-dusk')
  await clock.advance(STREAM_TICK * 3)

  // The write failed, so $.state still holds the first theme and the stream says nothing.
  expect(yields()).toEqual([])
  await turn($, 'read')
  expect((lastRead(seen.logs, 'published') as ThemeHubPublished).id).toBe('catppuccin-mocha')

  // A refused clear on step-aside leaves both at the old theme too.
  await turn($, 'other-set')
  await clock.advance(STREAM_TICK * 3)
  expect(yields()).toEqual([])
  await turn($, 'read')
  expect((lastRead(seen.logs, 'published') as ThemeHubPublished).id).toBe('catppuccin-mocha')

  await turn($, 'stop')
  await clock.advance(STREAM_TICK)
  await watching
})

// The provider's interface over the in-memory port: no engine. The live copy is seen only
// through what the noun answers: `changes()` loops on it, `published()` reads the port.

const theme = (id: string): ThemeHubPublished => ({ id, label: id, mode: 'dark', colors: {} as ThemeHubPublished['colors'], style: null })

/**
 * Runs `changes()` over the provider with a sleep the test releases. `ready` resolves at the
 * first sleep; `tick()` ends the sleep and resolves at the next one, so every yield of that
 * pass is in `got`; `stop()` aborts the signal, ends the sleep and waits for the loop to end.
 */
function watch(provider: ReturnType<typeof makeProvider>, port: Pick<StatePort, 'read'>) {
  const controller = new AbortController()
  let release: (() => void) | undefined
  let asked: (() => void) | undefined
  const nextSleep = () => new Promise<void>(resolve => {
    asked = resolve
  })
  const ready = nextSleep()
  const noun = provider.noun(port, (_ms, signal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'))

      return
    }
    release = resolve
    asked?.()
  }))
  const got: string[] = []
  // The whole value of each yield, for the tests that read the style or change what they got.
  const values: ThemeHubPublished[] = []
  const done = (async () => {
    for await (const published of noun.changes({}, { signal: controller.signal })) {
      got.push(published.id)
      values.push(published)
    }
  })()

  return {
    got,
    values,
    ready,
    tick: async () => {
      const sleeping = nextSleep()

      release?.()
      // A loop that fails never sleeps again: the race gives its error, not a timeout.
      await Promise.race([sleeping, done])
    },
    stop: async () => {
      controller.abort()
      release?.()
      await done
    },
  }
}

test('follow moves the live copy only for a landed write: bare or wrapped, not isSet false, a denial or nothing', async () => {
  const cases: [unknown, string[]][] = [
    [{ isSet: true, version: 9 }, ['a']],
    [{ value: { isSet: true, version: 9 } }, ['a']],
    [{ value: { isSet: false, version: 9 } }, []],
    [{ deny: 'no' }, []],
    [undefined, []],
  ]

  for (const [result, yielded] of cases) {
    const provider = makeProvider()
    const { port } = memoryState()
    const watcher = watch(provider, port)

    await watcher.ready
    // The port holds nothing at version 0, so a landed write takes the value passed on.
    await provider.follow(port, result, theme('a'))
    await watcher.tick()
    expect({ result, got: watcher.got }).toEqual({ result, got: yielded })
    await watcher.stop()
  }
})

test('follow takes the value read back at the answered version, else the one passed on, and never throws', async () => {
  const cases: [Parameters<typeof memoryState>[0], string][] = [
    [{ rewrite: theme('b') }, 'b'],
    [{ rewrite: theme('b'), staleRead: true }, 'a'],
    [{ rewrite: theme('b'), readThrows: { reason: 'no read' } }, 'a'],
  ]

  for (const [setup, yielded] of cases) {
    const provider = makeProvider()
    const { port } = memoryState(setup)
    const watcher = watch(provider, port)

    await watcher.ready
    // The write as the engine runs it beneath the state.set hook, then the hook's follow.
    await provider.follow(port, await port.write(theme('a')), theme('a'))
    await watcher.tick()
    expect({ setup, got: watcher.got }).toEqual({ setup, got: [yielded] })
    await watcher.stop()
  }
})

test('follow leaves the live copy alone after a denied write', async () => {
  const provider = makeProvider()
  const { port, held } = memoryState({ deny: 'no' })
  const watcher = watch(provider, port)

  await watcher.ready
  await provider.follow(port, await port.write(theme('a')), theme('a'))
  await watcher.tick()
  expect(watcher.got).toEqual([])
  expect(held.value).toBeUndefined()
  expect(await provider.noun(port, async () => undefined).published({})).toBeUndefined()
  await watcher.stop()
})

test('publish writes the value, moves the live copy and answers what the write answered', async () => {
  const provider = makeProvider()
  const { port, held } = memoryState()
  const watcher = watch(provider, port)

  await watcher.ready
  expect(await provider.publish(port, theme('a'))).toEqual({ isSet: true, version: 1 })
  await watcher.tick()
  expect(watcher.got).toEqual(['a'])
  expect(held).toMatchObject({ value: theme('a'), version: 1 })
  expect(await provider.noun(port, async () => undefined).published({})).toEqual(theme('a'))
  await watcher.stop()
})

test('publish: a rejected write reaches the caller and leaves the live copy as it was', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const refused = memoryState({ writeThrows: { reason: 'state locked' } })
  const watcher = watch(provider, port)

  await watcher.ready
  await provider.publish(port, theme('a'))
  await watcher.tick()
  let message = ''

  try {
    await provider.publish(refused.port, theme('b'))
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }
  expect(message).toBe('state locked')
  await watcher.tick()
  // The copy still holds a: b was never followed, so nothing yields.
  expect(watcher.got).toEqual(['a'])
  expect(refused.held.writes).toEqual([])
  await watcher.stop()
})

test('the API is read-only: published, list, styles and changes only, each taking plain data', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const noun = provider.noun(port, async () => undefined)

  expect(Object.keys(noun).sort()).toEqual(['changes', 'list', 'published', 'styles'])
  expect(await noun.published({})).toBeUndefined()
  expect(await noun.list({})).toEqual([])
  expect(await noun.styles({})).toEqual([])
})

test('changes() has no first value; the same theme again yields nothing; a step-aside resets', async () => {
  const provider = makeProvider()
  const { port } = memoryState()

  await provider.publish(port, theme('a'))
  const watcher = watch(provider, port)

  await watcher.ready
  // a is the baseline, read from the port.
  await watcher.tick()
  expect(watcher.got).toEqual([])
  for (const value of [theme('b'), theme('b'), null, theme('b'), theme('c')]) {
    await provider.publish(port, value)
    await watcher.tick()
  }
  // b twice yields once; after null, b yields again.
  expect(watcher.got).toEqual(['b', 'b', 'c'])
  await watcher.stop()
})

test('changes() over a theme published before a reload yields nothing until a write lands that changes it', async () => {
  const provider = makeProvider()
  const { port } = memoryState()

  // Written by the run before the reload: the port holds a, and this provider followed no write.
  await port.write(theme('a'))
  const watcher = watch(provider, port)

  await watcher.ready
  await watcher.tick()
  expect(watcher.got).toEqual([])
  await provider.publish(port, theme('a'))
  await watcher.tick()
  expect(watcher.got).toEqual([])
  await provider.publish(port, theme('b'))
  await watcher.tick()
  expect(watcher.got).toEqual(['b'])
  await watcher.stop()
})

test('changes() starts from the live copy when its first read fails, so the theme already on yields nothing', async () => {
  const provider = makeProvider()
  const { port } = memoryState({ readThrows: { reason: 'no read' } })

  await provider.publish(port, theme('a'))
  const watcher = watch(provider, port)

  await watcher.ready
  await watcher.tick()
  expect(watcher.got).toEqual([])
  await provider.publish(port, theme('b'))
  await watcher.tick()
  expect(watcher.got).toEqual(['b'])
  await watcher.stop()
})

test('changes() ends at once when its signal has already fired', async () => {
  const provider = makeProvider()
  const { port } = memoryState({ readThrows: { reason: 'no read' } })
  const stopped = new AbortController()

  await provider.publish(port, theme('x'))
  const noun = provider.noun(port, async () => undefined)
  const none: string[] = []

  stopped.abort()
  for await (const published of noun.changes({}, { signal: stopped.signal })) {
    none.push(published.id)
  }
  expect(none).toEqual([])
})

test('after refresh, list() answers the valid themes only, as copies a caller cannot change', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const noun = provider.noun(port, async () => undefined)

  provider.refresh({
    themes: [
      parseThemeFile('alpha', 'alpha.json', 'bundled', JSON.stringify({ ...darkColors, id: 'alpha', label: 'Alpha' })),
      parseThemeFile('broken', 'broken.json', 'user', '{ not json'),
      parseThemeFile('zulu', 'zulu.json', 'user', JSON.stringify({ ...lightColors, id: 'zulu', label: 'Zulu' })),
    ],
    styles: [],
  })
  const first = await noun.list({})

  expect(first.map(row => row.id)).toEqual(['alpha', 'zulu'])
  expect(first[0]).toEqual({ id: 'alpha', label: 'Alpha', mode: 'dark', description: darkColors.description, author: darkColors.author, origin: 'bundled' })
  first[0]!.label = 'Changed'
  first.pop()
  expect((await noun.list({})).map(row => row.label)).toEqual(['Alpha', 'Zulu'])
})

test('refresh replaces the cache, and list() is empty before the first one', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const noun = provider.noun(port, async () => undefined)

  expect(await noun.list({})).toEqual([])
  provider.refresh({ themes: [parseThemeFile('alpha', 'alpha.json', 'user', JSON.stringify({ ...darkColors, id: 'alpha', label: 'Alpha' }))], styles: [] })
  expect((await noun.list({})).map(row => row.id)).toEqual(['alpha'])
  provider.refresh({ themes: [], styles: [] })
  expect(await noun.list({})).toEqual([])
})

// The style in the published value and the styles() cache.

/** A deep copy of plain data, so each test publishes a value of its own. */
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const styleFile = (id: string, label: string, parts: unknown = { Text: { fontSize: 18 } }) =>
  parseStyleFile(id, `${id}.json`, 'bundled', JSON.stringify({ schema: 1, id, label, description: `${label} test style.`, author: 'Tester', parts }))
const styled = (id: string, style: ThemeHubPublished['style']): ThemeHubPublished => ({ ...theme(id), style })
const READING = { id: 'reading', label: 'Reading', parts: { Text: { fontFamily: ['serif'], fontSize: 18 } } } as NonNullable<ThemeHubPublished['style']>
const COMPACT = { id: 'compact', label: 'Compact', parts: { Text: { fontFamily: ['sans'], fontSize: 12 } } } as NonNullable<ThemeHubPublished['style']>

test('after refresh, styles() answers the valid styles only, as copies a caller cannot change', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const noun = provider.noun(port, async () => undefined)

  expect(await noun.styles({})).toEqual([])
  provider.refresh({
    themes: [],
    styles: [
      parseStyleFile('alpha', 'alpha.json', 'user', JSON.stringify({ schema: 1, id: 'alpha', label: 'Alpha', description: 'Mine.', author: 'Me', parts: { Text: { fontSize: 14 } } })),
      parseStyleFile('broken', 'broken.json', 'user', '{ not json'),
      styleFile('zulu', 'Zulu'),
    ],
  })
  const first = await noun.styles({})

  expect(first).toEqual([
    { id: 'alpha', label: 'Alpha', description: 'Mine.', author: 'Me', origin: 'user' },
    { id: 'zulu', label: 'Zulu', description: 'Zulu test style.', author: 'Tester', origin: 'bundled' },
  ])
  first[0]!.label = 'Changed'
  first.pop()
  expect((await noun.styles({})).map(row => row.label)).toEqual(['Alpha', 'Zulu'])
  // A new refresh replaces both caches.
  provider.refresh({ themes: [], styles: [] })
  expect(await noun.styles({})).toEqual([])
  expect(await noun.list({})).toEqual([])
})

test('published() and each changes() yield answer copies: changing what they gave changes nothing theme-hub holds', async () => {
  const provider = makeProvider()
  const { port, held } = memoryState()
  const noun = provider.noun(port, async () => undefined)

  await provider.publish(port, styled('a', clone(READING)))
  const first = await noun.published({})

  first!.label = 'Changed'
  first!.style!.label = 'Changed'
  ;(first!.style!.parts as { Text: { fontSize: number } }).Text.fontSize = 99
  expect(await noun.published({})).toEqual(styled('a', READING))
  expect(held.value).toEqual(styled('a', READING))

  const watcher = watch(provider, port)

  await watcher.ready
  await provider.publish(port, styled('b', clone(COMPACT)))
  await watcher.tick()
  const yielded = watcher.values[0]!

  expect(yielded.style).toEqual(COMPACT)
  ;(yielded.style!.parts as { Text: { fontSize: number } }).Text.fontSize = 99
  yielded.style!.id = 'changed'
  expect(await noun.published({})).toEqual(styled('b', COMPACT))
  expect(held.value).toEqual(styled('b', COMPACT))
  await watcher.stop()
})

test('two changes() streams get copies of their own: changing what one gave leaves the other as published', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const first = watch(provider, port)
  const second = watch(provider, port)

  await first.ready
  await second.ready
  await provider.publish(port, styled('a', clone(READING)))
  await first.tick()
  first.values[0]!.label = 'Changed'
  first.values[0]!.style!.label = 'Changed'
  await second.tick()
  expect(second.values).toEqual([styled('a', READING)])
  await first.stop()
  await second.stop()
})

test('a published value stored before styles, with no style key, reads as style null, from published() and changes()', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const old = { id: 'old', label: 'Old', mode: 'dark', colors: {} } as unknown as ThemeHubPublished
  const noun = provider.noun(port, async () => undefined)

  await provider.publish(port, old)
  expect('style' in old).toBe(false)
  expect(await noun.published({})).toEqual({ ...old, style: null })

  const watcher = watch(provider, port)

  await watcher.ready
  // The same theme again with `style: null` is the same value: no yield. A style makes it a new one.
  await provider.publish(port, { ...old, style: null })
  await watcher.tick()
  expect(watcher.got).toEqual([])
  await provider.publish(port, { ...old, style: clone(READING) })
  await watcher.tick()
  expect(watcher.values.map(value => value.style?.id)).toEqual(['reading'])
  await watcher.stop()
})

test('a malformed style in a stored value reads as null', async () => {
  const provider = makeProvider()
  const { port } = memoryState()
  const noun = provider.noun(port, async () => undefined)

  for (const style of [undefined, null, 'reading', { id: 'x' }, { id: 'x', label: 'X', parts: null }, { id: 'x', label: 'X', parts: [] }]) {
    await provider.publish(port, { ...theme('a'), style } as unknown as ThemeHubPublished)
    expect({ style, read: (await noun.published({}))?.style }).toEqual({ style, read: null })
  }
})

test('a stored value whose colors are not an object, a list among them, reads as no theme, from published() and changes()', async () => {
  for (const colors of [undefined, null, '#112233', ['#112233']]) {
    const provider = makeProvider()
    const { port } = memoryState()
    const watcher = watch(provider, port)

    await watcher.ready
    await provider.publish(port, { ...theme('a'), colors } as unknown as ThemeHubPublished)
    await watcher.tick()
    expect({ colors, read: await provider.noun(port, async () => undefined).published({}), got: watcher.got }).toEqual({ colors, read: undefined, got: [] })
    await watcher.stop()
  }
})

test('changes() yields on a style switch and on off; the same theme with the same style, by content, yields nothing', async () => {
  const provider = makeProvider()
  const { port } = memoryState()

  await provider.publish(port, styled('a', clone(READING)))
  const watcher = watch(provider, port)

  await watcher.ready
  await watcher.tick()
  expect(watcher.got).toEqual([])
  // The same style rebuilt with its keys in another order: the same content.
  const reordered = { parts: { Text: { fontSize: 18, fontFamily: ['serif'] } }, label: 'Reading', id: 'reading' } as NonNullable<ThemeHubPublished['style']>

  for (const style of [clone(READING), reordered, clone(COMPACT), clone(COMPACT), null, null, clone(READING)]) {
    await provider.publish(port, styled('a', style))
    await watcher.tick()
  }
  expect(watcher.values.map(value => value.style?.id ?? 'none')).toEqual(['compact', 'none', 'reading'])
  // Same id and label, other parts: a switch.
  await provider.publish(port, styled('a', { ...clone(READING), parts: { Text: { fontSize: 20 } } }))
  await watcher.tick()
  expect(watcher.values.length).toBe(4)
  await watcher.stop()
})

// The engine, through a consumer.

const styleText = (id: string, label: string, parts: unknown) =>
  JSON.stringify({ schema: 1, id, label, description: `${label} test style.`, author: 'Tester', parts })
const STYLE_FILES: Setup['styleFiles'] = {
  'compact.json': styleText('compact', 'Compact', COMPACT.parts),
  'reading.json': styleText('reading', 'Reading', READING.parts),
}

/** The published value the consumer last read, or `null` when `published()` answered `undefined`. */
const publishedRead = (logs: readonly string[]) => lastRead(logs, 'published') as ThemeHubPublished | null

test('published().style follows start, a theme switch, a style switch, off and a poll reapply', MODS, async ($, on) => {
  const { clock, seen } = world(on, { files: FILES, styleFiles: STYLE_FILES, storedStyle: 'reading' })
  const read = async () => {
    await turn($, 'read')

    return publishedRead(seen.logs)
  }

  await $.session.start(START)
  expect(await read()).toMatchObject({ id: 'catppuccin-mocha', style: READING })

  await run($, 'ember-light')
  expect(await read()).toMatchObject({ id: 'ember-light', style: READING })

  await run($, 'style compact')
  expect(await read()).toMatchObject({ id: 'ember-light', style: COMPACT })

  seen.otherSessionStyle('reading')
  await clock.advance(TICK)
  expect(await read()).toMatchObject({ id: 'ember-light', style: READING })

  await run($, 'style off')
  expect((await read())?.style).toBeNull()
  // The state key holds it too.
  await turn($, 'state')
  expect((lastRead(seen.logs, 'state') as ThemeHubPublished).style).toBeNull()
})

test('published().style is null with no active style', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES, styleFiles: STYLE_FILES })

  await $.session.start(START)
  await turn($, 'read')
  expect(publishedRead(seen.logs)).toMatchObject({ id: 'catppuccin-mocha', style: null })
})

test('published().style is null after a bad stored style', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES, styleFiles: { ...STYLE_FILES, 'broken.json': '{ not json' }, storedStyle: 'broken' })

  await $.session.start(START)
  await turn($, 'read')
  expect(publishedRead(seen.logs)).toMatchObject({ id: 'catppuccin-mocha', style: null })
})

test('published().style is null when the app refuses the style at start and the bare retry draws the theme', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES, styleFiles: STYLE_FILES, storedStyle: 'reading', styleRefused: { id: 'reading', reason: 'no serif here' } })

  await $.session.start(START)
  await turn($, 'read')
  expect(publishedRead(seen.logs)).toMatchObject({ id: 'catppuccin-mocha', style: null })
})

test('a refused style switch leaves the old style published and yields nothing', MODS, async ($, on) => {
  const { clock, seen } = world(on, { files: FILES, styleFiles: STYLE_FILES, storedStyle: 'compact', styleRefused: { id: 'reading', reason: 'no serif here' } })
  const yields = () => seen.logs.filter(text => /^consumer (yield|watch ended|fallback)/.test(text))

  await $.session.start(START)
  const watching = turn($, 'watch-style')

  await clock.advance(STREAM_TICK * 2)
  expect((await run($, 'style reading')).text).toMatch(/no serif here/)
  await clock.advance(STREAM_TICK * 2)
  await turn($, 'read')
  expect(publishedRead(seen.logs)).toMatchObject({ id: 'catppuccin-mocha', style: COMPACT })
  expect(yields()).toEqual([])
  await turn($, 'stop')
  await clock.advance(STREAM_TICK)
  await watching
})

test('while stood aside published() is undefined, style included; a style switch publishes again', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES, styleFiles: STYLE_FILES, storedStyle: 'compact' })

  await $.session.start(START)
  await turn($, 'other-set')
  await turn($, 'read')
  expect(publishedRead(seen.logs)).toBeNull()

  await run($, 'style reading')
  await turn($, 'read')
  expect(publishedRead(seen.logs)).toMatchObject({ id: 'catppuccin-mocha', style: READING })
})

test('changing what published() and styles() gave changes nothing theme-hub holds', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES, styleFiles: STYLE_FILES, storedStyle: 'reading' })

  await $.session.start(START)
  await turn($, 'read')
  const before = publishedRead(seen.logs)

  await turn($, 'styles')
  const rows = lastRead(seen.logs, 'styles')

  await turn($, 'mutate')
  // The consumer's changes must have run: a throw would log a fallback and leave the old lines to compare.
  expect(seen.logs.filter(text => text.startsWith('consumer fallback'))).toEqual([])
  expect(seen.logs.filter(text => text.startsWith('consumer published ')).length).toBe(2)
  expect(before?.style).toEqual(READING)
  expect(publishedRead(seen.logs)).toEqual(before)
  expect(lastRead(seen.logs, 'styles')).toEqual(rows)
})

test('styles() answers each valid style from the cache filled at session start and on reload', MODS, async ($, on) => {
  const userStyleFiles: Record<string, string | null> = {
    'zeta.json': styleText('zeta', 'Zeta', { Text: { fontSize: 14 } }),
    'bad.json': '{ not json',
  }
  const { seen } = world(on, { files: FILES, styleFiles: STYLE_FILES, userStyleFiles })

  await turn($, 'styles')
  expect(lastRead(seen.logs, 'styles')).toEqual([])

  await $.session.start(START)
  await turn($, 'styles')
  expect(lastRead(seen.logs, 'styles')).toEqual([
    { id: 'compact', label: 'Compact', description: 'Compact test style.', author: 'Tester', origin: 'bundled' },
    { id: 'reading', label: 'Reading', description: 'Reading test style.', author: 'Tester', origin: 'bundled' },
    { id: 'zeta', label: 'Zeta', description: 'Zeta test style.', author: 'Tester', origin: 'user' },
  ])

  // A style saved after the start shows only after /theme-hub reload.
  userStyleFiles['alpha.json'] = styleText('alpha', 'Alpha', { Text: { fontSize: 15 } })
  await turn($, 'styles')
  expect((lastRead(seen.logs, 'styles') as { id: string }[]).map(row => row.id)).toEqual(['compact', 'reading', 'zeta'])

  await run($, 'reload')
  await turn($, 'styles')
  expect((lastRead(seen.logs, 'styles') as { id: string }[]).map(row => row.id)).toEqual(['alpha', 'compact', 'reading', 'zeta'])
})

test('styles() is filled at a stepped-aside start too', MODS, async ($, on) => {
  const { seen } = world(on, { files: FILES, styleFiles: STYLE_FILES })

  await turn($, 'other-set')
  await $.session.start(START)
  await turn($, 'styles')
  expect((lastRead(seen.logs, 'styles') as { id: string }[]).map(row => row.id)).toEqual(['compact', 'reading'])
})

test('changes() yields on a style switch and on off; the same style again yields nothing', MODS, async ($, on) => {
  const { clock, seen } = world(on, { files: FILES, styleFiles: STYLE_FILES })
  const yields = () => seen.logs.filter(text => /^consumer (yield|watch ended|fallback)/.test(text))

  await $.session.start(START)
  const watching = turn($, 'watch-style')

  await clock.advance(STREAM_TICK * 2)
  expect(yields()).toEqual([])
  await run($, 'style reading')
  await clock.advance(STREAM_TICK)
  expect(yields()).toEqual(['consumer yield catppuccin-mocha reading'])

  // The same style again publishes an equal value: nothing yields.
  await run($, 'style reading')
  await clock.advance(STREAM_TICK * 2)
  expect(yields().length).toBe(1)

  await run($, 'style compact')
  await clock.advance(STREAM_TICK)
  await run($, 'style off')
  await clock.advance(STREAM_TICK)
  expect(yields()).toEqual([
    'consumer yield catppuccin-mocha reading',
    'consumer yield catppuccin-mocha compact',
    'consumer yield catppuccin-mocha none',
  ])

  await turn($, 'stop')
  await clock.advance(STREAM_TICK)
  await watching
})
