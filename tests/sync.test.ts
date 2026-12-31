import { expect, mock, test } from 'claude-code/testing'

import { parseStyleFile, parseThemeFile } from '../hooks/catalogue'
import { createSession, makeSessionState } from '../hooks/session'
import type { Setup } from './fixture'
import { START, mocha, engine, lightColors } from './fixture'
import type { MemorySetup, Seed } from './memory-host'
import { memoryHost, seedState } from './memory-host'

const MOCHA = JSON.stringify(mocha)
const LIGHT = JSON.stringify({ ...lightColors, id: 'ember-light', label: 'Ember Light' })
const BROKEN = JSON.stringify({ ...mocha, id: 'broken', label: 'Broken', computed: { ...mocha.computed, 'gray-0': 'not-a-color' } })
const FILES: Setup['files'] = { 'catppuccin-mocha.json': MOCHA, 'ember-light.json': LIGHT, 'broken.json': BROKEN }

const TICK = 5000
const run = ($: any, args: string) => $.command.run({ command: 'theme-hub', args })

test('a switch in another session is followed on the next tick, with no toast', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  expect(seen.sets.length).toBe(1)

  seen.otherSession('ember-light')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].overrideColorScheme).toBe('light')
  expect(seen.sets[1].colors.id).toBe('ember-light')
  expect(seen.toasts).toEqual([])
  expect(seen.statuses).toEqual([undefined])
})

test('with no data folder the poll never logs the no-data-folder line: start logged it once, and a followed switch adds none', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES, dataDir: null })
  const noticeLines = () => seen.logs.filter(line => line.startsWith('CLAUDE_PLUGIN_DATA is not set'))

  await $.session.start(START)
  expect(noticeLines()).toEqual(['CLAUDE_PLUGIN_DATA is not set, so only the bundled themes and styles were loaded'])

  seen.otherSession('ember-light')
  await clock.advance(TICK)

  // The tick rescanned and followed the switch, and logged nothing of the notice.
  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].colors.id).toBe('ember-light')
  expect(noticeLines().length).toBe(1)
})

test('startup with nothing stored records version 0: ticks with no write apply nothing', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  expect(seen.store.version).toBe(0)
  await clock.advance(TICK * 4)

  expect(seen.sets.length).toBe(1)
})

test('an unchanged version does nothing even when the stored id differs from the applied id', async ($, on) => {
  const clock = mock.clock(on)
  // The stored id is missing, so startup warns and applies nothing: appliedId stays unset.
  const seen = engine(on, { files: FILES, stored: 'gone' })

  await $.session.start(START)
  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)

  const scansBefore = seen.exists.length
  const readsBefore = seen.store.reads
  const styleReadsBefore = seen.styleStore.reads

  await clock.advance(TICK * 4)

  // Each tick reads each key once, and the versions start recorded have not moved.
  expect(seen.store.reads - readsBefore).toBe(4)
  expect(seen.styleStore.reads - styleReadsBefore).toBe(4)
  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)
  expect(seen.exists.length).toBe(scansBefore)
})

test('a new version with the id this session applied reapplies nothing', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  seen.otherSession('catppuccin-mocha')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(1)
})

test('no turn.start hook: a turn start reads nothing and applies nothing', async ($, on) => {
  mock.clock(on)
  const seen = engine(on, { files: FILES })

  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  await $.session.start(START)
  seen.otherSession('ember-light')
  const before = seen.store.reads
  await $.turn.start({ text: 'hi', turnId: 't1' })

  expect(seen.store.reads).toBe(before)
  expect(seen.sets.length).toBe(1)
})

test('this session\'s own switch is not reapplied by its poll', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  await run($, 'ember-light')
  expect(seen.sets.length).toBe(2)
  await clock.advance(TICK * 3)

  expect(seen.sets.length).toBe(2)
})

test('an invalid new active theme applies nothing and sets a status line naming the file and the problem', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  seen.otherSession('broken')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(1)
  const status = seen.statuses[seen.statuses.length - 1] ?? ''
  expect(status).toMatch(/broken\.json/)
  expect(status).toMatch(/gray-0/)
  expect(seen.toasts).toEqual([])
})

test('a missing new active theme applies nothing and names the file', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  seen.otherSession('gone')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(1)
  expect(seen.statuses[seen.statuses.length - 1]).toMatch(/gone\.json not found/)
})

test('a good reapply clears the startup warning', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES, stored: 'gone' })

  await $.session.start(START)
  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)

  seen.otherSession('ember-light')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(1)
  expect(seen.statuses).toEqual([seen.statuses[0], undefined])
})

test('back to the applied id clears the poll\'s warning without reapplying', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  seen.otherSession('broken')
  await clock.advance(TICK)
  expect(seen.statuses.length).toBe(2)

  seen.otherSession('catppuccin-mocha')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(1)
  expect(seen.statuses[2]).toBeUndefined()
  expect(seen.statuses.length).toBe(3)
})

test('a store error skips the tick and the next tick tries again', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  seen.store.getThrows = 'the store lock timed out'
  seen.otherSession('ember-light')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(1)
  expect(seen.statuses).toEqual([undefined])

  seen.store.getThrows = undefined
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].colors.id).toBe('ember-light')
})

test('on a version change the poll rescans, so it finds a theme another session just saved', async ($, on) => {
  const clock = mock.clock(on)
  const setup: Setup = { files: FILES, userFiles: {} }
  const seen = engine(on, setup)

  await $.session.start(START)
  ;(setup.userFiles as Record<string, string>)['my-light.json'] = JSON.stringify({ ...lightColors, id: 'my-light', label: 'My Light' })
  seen.otherSession('my-light')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].colors.id).toBe('my-light')
})

test('a second session.start cancels the first timer: one reapply per switch', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  await $.session.start(START)
  expect(seen.sets.length).toBe(2)

  // One timer left: one read of each key per tick.
  const before = seen.store.reads
  const styleBefore = seen.styleStore.reads
  await clock.advance(TICK)
  expect(seen.store.reads - before).toBe(1)
  expect(seen.styleStore.reads - styleBefore).toBe(1)

  seen.otherSession('ember-light')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(3)
})

// The decision itself, on the in-memory adapter: the cases the engine tests can't set up.
// The store holds 'ember-light' at version 7 and the catalogue is empty.
// The poll's session starts from `seed`, brought there through the session's own operations.
const OTHER_MOD = { plugin: 'other-mod', action: 'set' } as const
const entryFor = (id: string) => parseThemeFile(id, `${id}.json`, 'bundled', JSON.stringify({ ...mocha, id, label: id }))

/** The style baseline `pollOn` seeds: the style key's version the session recorded. */
const STYLE_BASE = 3

async function pollOn(seed: Seed, onScan?: (rival: ReturnType<typeof createSession>) => void | Promise<void>, setup: MemorySetup = {}) {
  const state = makeSessionState()
  // Another session over the same handle plays what happens in this session during the rescan.
  // Its host starts at version 7 for the theme and STYLE_BASE for the style, so a switch it
  // makes saves at 8, and a style switch at STYLE_BASE + 1.
  const rivalHost = memoryHost({ stored: 'ember-light' })

  rivalHost.held.store.version = 7
  rivalHost.held.styleStore.version = STYLE_BASE
  const rival = createSession(rivalHost.host, state)
  const { host, held } = memoryHost({ stored: 'ember-light', ...(onScan === undefined ? {} : { onScan: () => onScan(rival) }), ...setup })
  const session = createSession(host, state)

  await seedState(state, { styleStoreVersion: STYLE_BASE, ...seed })
  held.store.version = 7
  held.styleStore.version = STYLE_BASE

  return { held, host, session }
}

test('a stepped-aside session ignores the poll and keeps its step-aside line', async () => {
  const { held, session } = await pollOn({ applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 1, steppedAside: OTHER_MOD })

  expect(await session.pollOnce()).toBe('stepped-aside')
  expect({ sets: held.sets.length, statuses: held.statuses, scans: held.scans }).toEqual({ sets: 0, statuses: [], scans: 0 })
  expect(session.view.storeVersion).toBe(1)
})

test('a switch in this session during the rescan wins over the tick', async () => {
  const { held, session } = await pollOn({ applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 1 }, async rival => {
    await rival.switchTheme('my-light', { themes: [entryFor('my-light')], styles: [] })
  })

  expect(await session.pollOnce()).toBe('superseded')
  expect(held.sets.length).toBe(0)
  expect(held.statuses).toEqual([])
  expect(session.view.appliedId).toBe('my-light')
  expect(session.view.storeVersion).toBe(8)
})

test('a step-aside during the rescan of an unknown id wins over the not-found warning', async () => {
  // The scan finds no themes, so without the step-aside the tick would warn that ember-light.json is missing.
  const { held, session } = await pollOn({ applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 1 }, async rival => {
    await rival.noticeThemeCall({ plugin: OTHER_MOD.plugin }, {}, OTHER_MOD.action)
  })

  expect(await session.pollOnce()).toBe('stepped-aside')
  expect(held.sets.length).toBe(0)
  expect(held.statuses).toEqual([])
  expect(session.view.hasWarning).toBe(false)
})

test('a failed apply shows the could-not-apply warning once, and a status line that throws on it throws once', async () => {
  const entry = parseThemeFile(mocha.id, `${mocha.id}.json`, 'bundled', JSON.stringify(mocha))
  const failing = async (statusThrows?: { reason: string; once?: boolean }) => {
    const state = makeSessionState()
    const { host, held } = memoryHost({ stored: mocha.id, catalogue: { themes: [entry], styles: [] }, setThrows: { reason: 'refused' }, ...(statusThrows === undefined ? {} : { statusThrows }) })
    const session = createSession(host, state)

    await seedState(state, { applied: { entry: entryFor('other-theme') }, storeVersion: 1 })
    held.store.version = 7

    return { held, session }
  }
  const text = `could not apply ${mocha.id}.json: refused`
  const plain = await failing()

  expect(await plain.session.pollOnce()).toBe('failed')
  expect(plain.held.statuses).toEqual([text])
  expect(plain.held.logs.transcript).toEqual([text])
  expect(plain.session.view.hasWarning).toBe(true)

  // The status line throws on its first call: the tick rejects at once, with no second attempt, no transcript line and no flag.
  const throwing = await failing({ reason: 'status broke', once: true })

  await expect(throwing.session.pollOnce()).rejects.toThrow('status broke')
  expect(throwing.held.statuses).toEqual([text])
  expect(throwing.held.logs.transcript).toEqual([])
  expect(throwing.session.view.hasWarning).toBe(false)
})

test('an unchanged version neither scans nor applies, and a tick already running is not doubled', async () => {
  const { held, host, session } = await pollOn({ applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 7 })
  const read = host.readActive
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => {
    release = resolve
  })

  // The first tick waits in its store read; the second finds the lock taken.
  host.readActive = async () => {
    await gate

    return read()
  }
  const first = session.pollOnce()

  expect(await session.pollOnce()).toBe('busy')
  release()
  expect(await first).toBe('unchanged')
  expect(await session.pollOnce()).toBe('unchanged')
  expect({ sets: held.sets.length, statuses: held.statuses, scans: held.scans }).toEqual({ sets: 0, statuses: [], scans: 0 })
})

// The lock lives in the state. "A second poll" is a second session over the same state handle,
// as a second session.start makes while the first poll's tick still runs.
test('a tick running in one session makes a tick from a second session over the same state answer busy', async () => {
  const state = makeSessionState()
  const first = memoryHost({ stored: 'ember-light' })
  const second = memoryHost({ stored: 'ember-light' })
  const older = createSession(first.host, state)
  const newer = createSession(second.host, state)

  await seedState(state, { applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 7, styleStoreVersion: STYLE_BASE })
  for (const one of [first, second]) {
    one.held.store.version = 7
    one.held.styleStore.version = STYLE_BASE
  }

  const read = first.host.readActive
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => {
    release = resolve
  })

  // The older session's tick waits in its store read, holding the lock.
  first.host.readActive = async () => {
    await gate

    return read()
  }
  const running = older.pollOnce()

  expect(await newer.pollOnce()).toBe('busy')
  expect(second.held.scans).toBe(0)
  release()
  expect(await running).toBe('unchanged')
  expect(await newer.pollOnce()).toBe('unchanged')
})

// The active style on the poll: the one tick reads both keys and follows either in one apply.

const READING_PARTS = { Text: { fontFamily: ['serif'], fontSize: 18 } }
const COMPACT_PARTS = { Text: { fontFamily: ['sans'], fontSize: 12 } }
const styleText = (id: string, label: string, parts: unknown): string => JSON.stringify({ schema: 1, id, label, description: 'A test style.', author: 'Tests', parts })
const STYLE_FILES: Setup['styleFiles'] = { 'reading.json': styleText('reading', 'Reading', READING_PARTS) }
const READING = parseStyleFile('reading', 'reading.json', 'bundled', styleText('reading', 'Reading', READING_PARTS))
const COMPACT = parseStyleFile('compact', 'compact.json', 'bundled', styleText('compact', 'Compact', COMPACT_PARTS))

test('a style switch in another session is followed on the next tick, with the stored theme and no status line', async ($, on) => {
  const clock = mock.clock(on)
  // A stored theme other than the default: the follow applies it, not catppuccin-mocha.
  const seen = engine(on, { files: FILES, styleFiles: STYLE_FILES, stored: 'ember-light' })

  await $.session.start(START)
  expect(seen.sets.length).toBe(1)
  expect('style' in seen.sets[0]).toBe(false)

  seen.otherSessionStyle('reading')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].colors.id).toBe('ember-light')
  expect(seen.sets[1].overrideColorScheme).toBe('light')
  expect(seen.sets[1].style).toEqual(READING_PARTS)
  expect(seen.statuses).toEqual([undefined])
  expect(seen.toasts).toEqual([])
  expect(seen.debugLogs).toContain('theme-hub: followed a style switch to reading made in another session')
})

test('off in another session clears the style on the next tick', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES, styleFiles: STYLE_FILES, stored: 'ember-light', storedStyle: 'reading' })

  await $.session.start(START)
  expect(seen.sets[0].style).toEqual(READING_PARTS)

  seen.otherSessionStyle(null)
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].colors.id).toBe('ember-light')
  expect('style' in seen.sets[1]).toBe(false)
  expect(seen.statuses).toEqual([undefined])
  expect(seen.debugLogs).toContain('theme-hub: followed a style switch to no style made in another session')
})

test('a theme and a style switched in one tick apply once, together', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES, styleFiles: STYLE_FILES })

  await $.session.start(START)
  seen.otherSession('ember-light')
  seen.otherSessionStyle('reading')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].colors.id).toBe('ember-light')
  expect(seen.sets[1].style).toEqual(READING_PARTS)
  // The next tick finds both versions recorded.
  await clock.advance(TICK)
  expect(seen.sets.length).toBe(2)
})

test('a store error on the style key skips the tick without recording either version; the next tick follows both', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES, styleFiles: STYLE_FILES })

  await $.session.start(START)
  seen.styleStore.getThrows = 'the store lock timed out'
  seen.otherSession('ember-light')
  seen.otherSessionStyle('reading')
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(1)
  expect(seen.statuses).toEqual([undefined])
  expect(seen.debugLogs.some(line => line.startsWith('theme-hub: the poll could not read activeStyleId, so it skipped this tick:'))).toBe(true)

  seen.styleStore.getThrows = undefined
  await clock.advance(TICK)

  expect(seen.sets.length).toBe(2)
  expect(seen.sets[1].colors.id).toBe('ember-light')
  expect(seen.sets[1].style).toEqual(READING_PARTS)
})

test('this session\'s own style switch is not reapplied by its poll', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, { files: FILES, styleFiles: STYLE_FILES })

  await $.session.start(START)
  await run($, 'style reading')
  await run($, 'style off')
  expect(seen.sets.length).toBe(3)
  await clock.advance(TICK * 3)

  expect(seen.sets.length).toBe(3)
})

test('a stepped-aside session reads neither key when the style moves', async () => {
  const { held, session } = await pollOn({ applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 1, steppedAside: OTHER_MOD })

  held.styleStore.value = 'reading'
  held.styleStore.version = STYLE_BASE + 1
  expect(await session.pollOnce()).toBe('stepped-aside')
  expect({ reads: held.store.reads, styleReads: held.styleStore.reads, sets: held.sets.length, scans: held.scans }).toEqual({ reads: 0, styleReads: 0, sets: 0, scans: 0 })
  expect(session.view.styleStoreVersion).toBe(STYLE_BASE)
})

test('a style switch in this session during the rescan wins over the tick', async () => {
  // The theme key has not moved; the style key moved to reading. During the rescan this session switches to compact.
  const { held, session } = await pollOn(
    { applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 7 },
    async rival => {
      expect((await rival.switchStyle('compact', { themes: [entryFor('catppuccin-mocha')], styles: [COMPACT] })).kind).toBe('switched')
    },
    { catalogue: { themes: [], styles: [READING] } },
  )

  held.styleStore.value = 'reading'
  held.styleStore.version = STYLE_BASE + 5
  expect(await session.pollOnce()).toBe('superseded')
  expect(held.sets.length).toBe(0)
  expect(held.statuses).toEqual([])
  expect(session.view.appliedStyle?.id).toBe('compact')
  // The switch's own save, on the rival host, is the style baseline now.
  expect(session.view.styleStoreVersion).toBe(STYLE_BASE + 1)
})

test('another mod\'s theme call during the rescan of a style-only tick answers stepped-aside and applies nothing', async () => {
  // The theme key has not moved; the style key moved to reading, and the stored theme could apply.
  const { held, session } = await pollOn(
    { applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 7 },
    async rival => {
      await rival.noticeThemeCall({ plugin: OTHER_MOD.plugin }, {}, OTHER_MOD.action)
    },
    { catalogue: { themes: [entryFor('ember-light')], styles: [READING] } },
  )

  held.styleStore.value = 'reading'
  held.styleStore.version = STYLE_BASE + 5
  expect(await session.pollOnce()).toBe('stepped-aside')
  expect(held.sets.length).toBe(0)
  expect(held.statuses).toEqual([])
  expect(session.view.hasWarning).toBe(false)
})

test('a style switch in this session during the rescan wins even when it keeps the applied style id', async () => {
  // This session draws no style; the style key moved to reading. During the rescan the person runs `style off`:
  // it applies none again, so the ids match, and it saves null at a new version.
  const { held, session } = await pollOn(
    { applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 7 },
    async rival => {
      expect((await rival.switchStyle(null, { themes: [entryFor('catppuccin-mocha')], styles: [] })).kind).toBe('switched')
    },
    { catalogue: { themes: [entryFor('ember-light')], styles: [READING] } },
  )

  held.styleStore.value = 'reading'
  held.styleStore.version = STYLE_BASE + 5
  expect(await session.pollOnce()).toBe('superseded')
  expect(held.sets.length).toBe(0)
  expect(held.statuses).toEqual([])
  expect(session.view.appliedStyle).toBeNull()
  expect(session.view.styleStoreVersion).toBe(STYLE_BASE + 1)
})

test('a theme switch in this session during the rescan wins even when it keeps the applied theme id', async () => {
  // The theme key moved to ember-light (version 7). During the rescan the person switches to the theme already shown.
  const { held, session } = await pollOn(
    { applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 1 },
    async rival => {
      expect((await rival.switchTheme('catppuccin-mocha', { themes: [entryFor('catppuccin-mocha')], styles: [] })).kind).toBe('switched')
    },
    { catalogue: { themes: [entryFor('ember-light')], styles: [] } },
  )

  expect(await session.pollOnce()).toBe('superseded')
  expect(held.sets.length).toBe(0)
  expect(held.statuses).toEqual([])
  expect(session.view.appliedId).toBe('catppuccin-mocha')
  expect(session.view.storeVersion).toBe(8)
})

test('a tick waiting in its style key read holds the lock: a second tick answers busy', async () => {
  const { held, host, session } = await pollOn({ applied: { entry: entryFor('catppuccin-mocha') }, storeVersion: 7 })
  const read = host.readActiveStyle
  let release: () => void = () => undefined
  const gate = new Promise<void>(resolve => {
    release = resolve
  })

  host.readActiveStyle = async () => {
    await gate

    return read()
  }
  const first = session.pollOnce()

  expect(await session.pollOnce()).toBe('busy')
  release()
  expect(await first).toBe('unchanged')
  expect({ reads: held.store.reads, styleReads: held.styleStore.reads }).toEqual({ reads: 1, styleReads: 1 })
})
