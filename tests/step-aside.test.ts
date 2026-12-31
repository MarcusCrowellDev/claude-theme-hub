import { expect, mock, test } from 'claude-code/testing'
import type { Plugin } from 'claude-code/testing'

import type { Setup } from './fixture'
import { START, mocha, engine, lightColors } from './fixture'

const MOCHA = JSON.stringify(mocha)
const LIGHT = JSON.stringify({ ...lightColors, id: 'ember-light', label: 'Ember Light' })
const FILES: Setup['files'] = { 'catppuccin-mocha.json': MOCHA, 'ember-light.json': LIGHT }

const TICK = 5000
const run = ($: any, args: string) => $.command.run({ command: 'theme-hub', args })
const lastStatus = (statuses: readonly (string | undefined)[]) => statuses[statuses.length - 1]

// Another mod, played by an inline plugin: a turn start whose text is `set` or `clear`
// makes it call $.theme.set or $.theme.clear. It logs what the call answered, or
// `refused: <reason>` when the call rejects, so a test can read it in `seen.logs`.
// The test's own $ has no theme noun, so the engine and client origins are checked in
// the session tests, on noticeThemeCall. A register is self-contained, so the second mod
// repeats the first.
const otherMod1: Plugin = {
  name: 'other-mod',
  register(on) {
    on('turn.start', async ($, e, next) => {
      if (e.text === 'set' || e.text === 'clear') {
        try {
          const result = e.text === 'set' ? await $.theme.set({ overrideColorScheme: 'dark' }) : await $.theme.clear()

          await $.ui.log(`other-mod got ${JSON.stringify(result)}`)
        } catch (error) {
          await $.ui.log(`other-mod refused: ${error instanceof Error ? error.message : String(error)}`)
        }
      }

      return next(e)
    })
  },
}
const otherMod2: Plugin = {
  name: 'second-mod',
  register(on) {
    on('turn.start', async ($, e, next) => {
      if (e.text === 'second') {
        await $.theme.set({ overrideColorScheme: 'light' })
      }

      return next(e)
    })
  },
}
const MODS = { plugins: [otherMod1, otherMod2] }

/**
 * The engine stand-in, a turn.start answer so a turn can play another mod's call, and
 * a $.state stand-in that keeps theme-hub's values by key where a test can read them:
 * `state` is `overriddenBy`, `published` is the published theme.
 */
function world(on: any, setup: Setup) {
  const seen = engine(on, setup)
  const keys = new Map<string, { value: unknown; version: number; writes: number }>()
  const slot = (key: string) => {
    if (!keys.has(key)) {
      keys.set(key, { value: undefined, version: 0, writes: 0 })
    }

    return keys.get(key) as { value: unknown; version: number; writes: number }
  }

  on('turn.start', (_: unknown, e: { turnId: string }) => ({ turnId: e.turnId }))
  on('state.get', (_: unknown, e: { key: string }) => ({ value: { value: slot(e.key).value, version: slot(e.key).version } }))
  on('state.set', (_: unknown, e: { key: string; value: unknown }) => {
    const held = slot(e.key)

    held.value = e.value
    held.version += 1
    held.writes += 1

    return { value: { isSet: true, version: held.version } }
  })

  return Object.assign(seen, { state: slot('overriddenBy'), published: slot('published') })
}
const turn = ($: any, text: string) => $.turn.start({ text, turnId: `t-${text}` })

test('another mod\'s set before session.start: theme-hub applies nothing but reads the store, starts the poll and registers', MODS, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { files: FILES })

  await turn($, 'set')
  const otherSets = seen.sets.length

  await $.session.start(START)

  expect(seen.sets.length).toBe(otherSets)
  expect(lastStatus(seen.statuses)).toBe('other-mod set a theme; stepped aside')
  expect(seen.store.reads).toBeGreaterThan(0)
  expect(seen.registered.length).toBe(1)
  expect(seen.state.value).toEqual({ plugin: 'other-mod', action: 'set' })

  // The poll does nothing while stepped aside: no read, no apply.
  const reads = seen.store.reads

  seen.otherSession('ember-light')
  await clock.advance(TICK * 2)
  expect(seen.store.reads).toBe(reads)
  expect(seen.sets.length).toBe(otherSets)
})

test('another mod\'s set mid-session steps aside with its status line', MODS, async ($, on) => {
  const seen = world(on, { files: FILES })

  await $.session.start(START)
  expect(seen.sets.length).toBe(1)
  expect(seen.statuses).toEqual([undefined])

  await turn($, 'set')

  expect(seen.statuses).toEqual([undefined, 'other-mod set a theme; stepped aside'])
  expect(seen.state.value).toEqual({ plugin: 'other-mod', action: 'set' })
})

test('another mod\'s clear steps aside with its own status line', MODS, async ($, on) => {
  const seen = world(on, { files: FILES })

  await $.session.start(START)
  await turn($, 'clear')

  expect(seen.clears).toBe(1)
  expect(seen.statuses).toEqual([undefined, 'other-mod cleared the theme; stepped aside'])
  expect(seen.state.value).toEqual({ plugin: 'other-mod', action: 'clear' })
})

test('when several mods call, the latest one is named', MODS, async ($, on) => {
  const seen = world(on, { files: FILES })

  await $.session.start(START)
  await turn($, 'set')
  await turn($, 'second')

  expect(lastStatus(seen.statuses)).toBe('second-mod set a theme; stepped aside')
  expect(seen.state.value).toEqual({ plugin: 'second-mod', action: 'set' })
  expect((await run($, '')).text).toMatch(/overridden by second-mod/)
})

test('a denied set does not step aside, and the refusal reaches the caller', MODS, async ($, on) => {
  const seen = world(on, { files: FILES, setThrows: 'no themes today' })

  await $.session.start(START)
  const statuses = seen.statuses.length

  await turn($, 'set')

  expect(seen.logs.some(line => /^other-mod refused: .*no themes today/.test(line))).toBe(true)
  expect(seen.statuses.length).toBe(statuses)
  expect(seen.state.value).toBeUndefined()
  expect((await run($, '')).text).not.toMatch(/overridden/)
})

test('a denied clear does not step aside, and the refusal reaches the caller', MODS, async ($, on) => {
  const seen = world(on, { files: FILES, clearThrows: 'no clearing today' })

  await $.session.start(START)
  const statuses = seen.statuses.length

  await turn($, 'clear')

  expect(seen.clears).toBe(1)
  expect(seen.logs.some(line => /^other-mod refused: .*no clearing today/.test(line))).toBe(true)
  expect(seen.statuses.length).toBe(statuses)
  expect(seen.state.value).toBeUndefined()
  expect((await run($, '')).text).not.toMatch(/overridden/)
})

test('each observer hands back next(e)\'s result unchanged', MODS, async ($, on) => {
  const seen = world(on, { files: FILES, answer: { isDrawn: false, reason: 'no client yet' } })

  await $.session.start(START)
  await turn($, 'set')
  await turn($, 'clear')

  expect(seen.logs).toContain('other-mod got {"isDrawn":false,"reason":"no client yet"}')
  expect(seen.logs).toContain('other-mod got {"isDrawn":false,"reason":"cleared"}')
})

test('theme-hub\'s own sets are ignored', MODS, async ($, on) => {
  const seen = world(on, { files: FILES })

  // theme-hub's startup apply and its switch reach its observers as theme-hub.
  await $.session.start(START)
  await run($, 'ember-light')

  expect(seen.sets.length).toBe(2)
  expect(seen.statuses.filter(text => text !== undefined)).toEqual([])
  expect(seen.state.writes).toBe(0)
  expect((await run($, '')).text).not.toMatch(/overridden/)
})

test('/theme-hub lists "overridden by <mod>" in a stepped-aside session', MODS, async ($, on) => {
  world(on, { files: FILES })

  await $.session.start(START)
  await turn($, 'set')
  const text = (await run($, '')).text as string

  expect(text.split('\n')[0]).toMatch(/^This session: overridden by other-mod, which set a theme\./)
  expect(text).toMatch(/catppuccin-mocha: Catppuccin Mocha, dark, bundled \(Active\)/)
})

test('/theme-hub in a stepped-aside session starts with the overridden line and ends with the style line', MODS, async ($, on) => {
  world(on, { files: FILES, styleFiles: { 'reading.json': JSON.stringify({ schema: 1, id: 'reading', label: 'Reading', description: 'A test style.', author: 'Tester', parts: { Text: { fontSize: 18 } } }) }, storedStyle: 'reading' })

  await $.session.start(START)
  await turn($, 'set')
  const lines = ((await run($, '')).text as string).split('\n')

  expect(lines[0]).toMatch(/^This session: overridden by other-mod, which set a theme\./)
  expect(lines[lines.length - 1]).toBe('Active style: Reading (reading).')
})

test('/theme-hub <id> applies in a stepped-aside session and clears the state and the status line', MODS, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { files: FILES })

  await turn($, 'set')
  await $.session.start(START)
  const before = seen.sets.length

  const answer = (await run($, 'ember-light')).text as string

  expect(answer).toMatch(/^Switched to Ember Light\./)
  expect(seen.sets.length).toBe(before + 1)
  expect(seen.sets[seen.sets.length - 1].overrideColorScheme).toBe('light')
  expect(lastStatus(seen.statuses)).toBeUndefined()
  expect(seen.state.value).toBeNull()
  expect((await run($, '')).text).not.toMatch(/overridden/)

  // The session follows the poll again, from the switch's own id and version.
  await clock.advance(TICK)
  expect(seen.sets.length).toBe(before + 1)
  seen.otherSession('catppuccin-mocha')
  await clock.advance(TICK)
  expect(seen.sets.length).toBe(before + 2)
})

test('a refused switch, check and reload leave step-aside and its status line', MODS, async ($, on) => {
  const seen = world(on, { files: FILES })

  await $.session.start(START)
  await turn($, 'set')
  const statuses = [...seen.statuses]
  const sets = seen.sets.length

  expect((await run($, 'nope')).text).toMatch(/^No theme has the id "nope"/)
  await run($, 'check')
  await run($, 'reload')

  expect(seen.statuses).toEqual(statuses)
  expect(seen.sets.length).toBe(sets)
  expect(seen.state.value).toEqual({ plugin: 'other-mod', action: 'set' })
  expect((await run($, '')).text).toMatch(/overridden by other-mod/)
})

const STYLE_FILES: Setup['styleFiles'] = {
  'reading.json': JSON.stringify({ schema: 1, id: 'reading', label: 'Reading', description: 'A test style.', author: 'Tester', parts: { Text: { fontFamily: ['serif'], fontSize: 18 } } }),
}

for (const args of ['style reading', 'style off']) {
  test(`/theme-hub ${args} applies while stood aside and ends the step-aside; start applied no style`, MODS, async ($, on) => {
    const seen = world(on, { files: FILES, styleFiles: STYLE_FILES, storedStyle: 'reading' })

    await turn($, 'set')
    await $.session.start(START)
    // Start applies nothing while stood aside, so no style either.
    const before = seen.sets.length
    const answer = (await run($, args)).text as string

    expect(answer).toBe(args === 'style off' ? 'Style is off.' : 'Switched style to Reading.')
    expect(seen.sets.length).toBe(before + 1)
    expect(lastStatus(seen.statuses)).toBeUndefined()
    expect(seen.state.value).toBeNull()
    expect((await run($, '')).text).not.toMatch(/overridden/)
  })
}

test('a refused style switch while stood aside skips the rollback, replies with the reason and keeps the step-aside', MODS, async ($, on) => {
  const seen = world(on, { files: FILES, styleFiles: STYLE_FILES, styleRefused: { id: 'reading', reason: 'no serif here' } })

  await $.session.start(START)
  await turn($, 'set')
  const sets = seen.sets.length
  const answer = (await run($, 'style reading')).text as string

  expect(answer).toBe('The app refused reading.json, so nothing changed: theme-hub: $.theme.set: no serif here')
  // The refused set only: no rollback, since the refused set changed nothing.
  expect(seen.sets.length).toBe(sets + 1)
  expect(seen.state.value).toEqual({ plugin: 'other-mod', action: 'set' })
  expect(lastStatus(seen.statuses)).toBe('other-mod set a theme; stepped aside')
})

test('a stepped-aside session does not reapply on the poll', MODS, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { files: FILES })

  await $.session.start(START)
  await turn($, 'set')
  const sets = seen.sets.length
  const statuses = [...seen.statuses]

  seen.otherSession('ember-light')
  await clock.advance(TICK * 3)

  expect(seen.sets.length).toBe(sets)
  expect(seen.statuses).toEqual(statuses)
})

test('a style change from another session while stood aside reads neither key and applies nothing', MODS, async ($, on) => {
  const clock = mock.clock(on)
  const seen = world(on, { files: FILES, styleFiles: STYLE_FILES })

  await $.session.start(START)
  await turn($, 'set')
  const sets = seen.sets.length
  const statuses = [...seen.statuses]
  const reads = { theme: seen.store.reads, style: seen.styleStore.reads }

  seen.otherSessionStyle('reading')
  await clock.advance(TICK * 3)

  expect({ theme: seen.store.reads, style: seen.styleStore.reads }).toEqual(reads)
  expect(seen.sets.length).toBe(sets)
  expect(seen.statuses).toEqual(statuses)
})

test('the state kept through a reload: session.start reads it, stands aside and restores the status line', async ($, on) => {
  const seen = engine(on, { files: FILES })

  // What the earlier copy of the module wrote stays in $.state through /reload-plugins.
  on('state.get', () => ({ value: { value: { plugin: 'other-mod', action: 'clear' }, version: 1 } }))
  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses).toEqual(['other-mod cleared the theme; stepped aside'])
  expect(seen.registered.length).toBe(1)
})

test('a store error at startup keeps the step-aside line: no theme-hub warning replaces it', async ($, on) => {
  const seen = engine(on, { files: FILES })

  // The state held through a reload says another mod set a theme; the store then refuses the read.
  on('state.get', () => ({ value: { value: { plugin: 'other-mod', action: 'set' }, version: 1 } }))
  seen.store.getThrows = 'the store lock timed out'
  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses).toEqual(['other-mod set a theme; stepped aside'])
  expect(seen.logs.filter(line => /could not apply/.test(line))).toEqual([])
  expect(seen.registered.length).toBe(1)
})
