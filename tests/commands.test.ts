import { expect, test } from 'claude-code/testing'

import { parseStyleFile, parseThemeFile } from '../hooks/catalogue'
import type { ThemeEntry } from '../hooks/catalogue'
import { parseArgs } from '../hooks/command-text'
import { ACTIVE_KEY, createSession, makeSessionState } from '../hooks/session'
import type { Setup } from './fixture'
import { START, darkColors, mocha, engine, lightColors } from './fixture'
import { memoryHost } from './memory-host'
import { BROKEN as BROKEN_ENTRY, CLEAN, MOCHA as MOCHA_ENTRY, COMPACT, READING, catalogueOf, command } from './session-kit'

const MOCHA = JSON.stringify(mocha)
const LIGHT = JSON.stringify({ ...lightColors, id: 'ember-light', label: 'Ember Light' })
const BROKEN = JSON.stringify({ ...mocha, id: 'broken', label: 'Broken', computed: { ...mocha.computed, 'gray-0': 'not-a-color' } })

// The two bundled themes, one per form and mode, plus a broken file.
const FILES: Record<string, string> = { 'catppuccin-mocha.json': MOCHA, 'ember-light.json': LIGHT, 'broken.json': BROKEN }

/** The catalogue the engine's scan answers for bundled `files`: one entry per file, sorted by id. */
const scanned = (files: Record<string, string>) =>
  catalogueOf(
    Object.entries(files)
      .map(([file, text]) => parseThemeFile(file.replace(/\.json$/, ''), file, 'bundled', text))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
  )
const CATALOGUE = scanned(FILES)

const run = ($: any, args: string) => $.command.run({ command: 'theme-hub', args })

test('/theme-hub registers its command at session start', async ($, on) => {
  const seen = engine(on, { files: FILES })

  await $.session.start(START)

  expect(seen.registered.length).toBe(1)
  expect(seen.registered[0].name).toBe('theme-hub')
})

const PATHS: [string, Setup][] = [
  ['applies the default', { files: FILES }],
  ['the theme file is missing', { files: {} }],
  ['the theme file is invalid', { files: { 'catppuccin-mocha.json': '{ nope' } }],
  ['the stored theme is invalid', { files: FILES, stored: 'broken' }],
  ['the stored theme is missing', { files: FILES, stored: 'gone' }],
  ['the stored id is not an id', { files: FILES, stored: 42 }],
  ['theme.set throws', { files: FILES, setThrows: 'host says no' }],
]

for (const [name, setup] of PATHS) {
  test(`command.register comes last when ${name}`, async ($, on) => {
    const seen = engine(on, setup)

    await $.session.start(START)

    expect(seen.registered.length).toBe(1)
    expect(seen.order[seen.order.length - 1]).toBe('command.register')
  })
}

test('every reply is display-only text, for the list, a switch and both refusals', async ($, on) => {
  engine(on, { files: FILES })
  await $.session.start(START)

  for (const args of ['', 'ember-light', 'broken', 'nope', 'a b']) {
    const result = await run($, args)

    expect(typeof result.text).toBe('string')
    expect(result.isTextDisplayOnly).toBe(true)
    expect(result.context).toBeUndefined()
  }
})

test('/theme-hub lists each theme with label, mode, origin, invalid ones marked, and the active one marked', async () => {
  const { text: ask, start } = await command({ catalogue: CATALOGUE })
  await start()

  const text = await ask('')
  const lines = text.split('\n')
  const line = (id: string) => lines.find(one => one.trim().startsWith(`${id}:`)) ?? ''

  expect(line('catppuccin-mocha')).toMatch(/Catppuccin Mocha/)
  expect(line('catppuccin-mocha')).toMatch(/dark/)
  expect(line('catppuccin-mocha')).toMatch(/bundled/)
  expect(line('catppuccin-mocha')).toMatch(/\(Active\)/)
  expect(line('ember-light')).toMatch(/Ember Light/)
  expect(line('ember-light')).toMatch(/light/)
  expect(line('ember-light')).not.toMatch(/\(Active\)/)
  expect(line('broken')).toMatch(/invalid/)
  expect(line('broken')).toMatch(/gray-0/)
})

test('with nothing applied and nothing stored, the list marks the default', async () => {
  const { text } = await command({ catalogue: CATALOGUE })

  expect(await text('')).toMatch(/catppuccin-mocha:.*\(Active\)/)
})

test('with nothing applied and an id stored, the list marks the stored id', async () => {
  // No start here: the active theme is the stored id.
  const { text: ask } = await command({ catalogue: CATALOGUE, stored: 'ember-light' })
  const text = await ask('')

  expect(text).toMatch(/ember-light:.*\(Active\)/)
  expect(text).not.toMatch(/catppuccin-mocha:.*\(Active\)/)
})

test('the list marks the id this session applied over the stored one', async () => {
  const { text: ask, start } = await command({ catalogue: CATALOGUE })
  await start()
  await ask('ember-light')

  const text = await ask('')

  expect(text).toMatch(/ember-light:.*\(Active\)/)
  expect(text).not.toMatch(/catppuccin-mocha:.*\(Active\)/)
})

test('a valid switch applies the theme, writes the id with ifVersion, clears the status line and replies', async ($, on) => {
  const seen = engine(on, { files: FILES })
  await $.session.start(START)
  seen.sets.length = 0

  const { text } = await run($, 'ember-light')

  expect(seen.sets.length).toBe(1)
  expect(seen.sets[0].overrideColorScheme).toBe('light')
  expect(seen.sets[0].colors.id).toBe('ember-light')
  // Nothing was stored at the start, so the write claims version 0.
  expect(seen.storeSets).toEqual([{ key: ACTIVE_KEY, value: 'ember-light', ifVersion: 0 }])
  expect(seen.statuses[seen.statuses.length - 1]).toBeUndefined()
  expect(text as string).toMatch(/Switched to Ember Light\./)
  // Ember Light has contrast warnings: the reply says so.
  expect(text as string).toMatch(/\d+ contrast warnings?/)
  expect(seen.debugLogs.some(line => /ember-light \d+ contrast warning/.test(line))).toBe(true)
})

test('a switch writes with the version it read, and the store keeps the new id', async () => {
  const { text, held } = await command({ catalogue: CATALOGUE, stored: 'catppuccin-mocha' })

  await text('ember-light')

  // The store stood at version 1 with a stored id.
  expect(held.storeSets).toEqual([{ key: ACTIVE_KEY, value: 'ember-light', ifVersion: 1 }])
})

test('a good switch clears a startup warning from the status line', async () => {
  const { text, held, start } = await command({ catalogue: CATALOGUE, stored: 'gone' })
  await start()

  expect(held.statuses[held.statuses.length - 1]).toMatch(/gone\.json not found/)

  await text('ember-light')

  expect(held.statuses[held.statuses.length - 1]).toBeUndefined()
})

test('a throwing $.theme.set refuses the switch and writes nothing', async () => {
  const { text: ask, held } = await command({ catalogue: CATALOGUE, setThrows: { reason: 'the host refused the colors' } })

  const text = await ask('ember-light')

  expect(held.sets.length).toBe(1)
  expect(held.storeSets).toEqual([])
  expect(text).toMatch(/refused/)
  expect(text).toMatch(/the host refused the colors/)
  expect(text).not.toMatch(/Switched/)
  // The session did not record it as applied.
  expect(await ask('')).not.toMatch(/ember-light:.*\(Active\)/)
})

test('a write that lost a race re-reads the version and retries once', async () => {
  const { text: ask, held } = await command({ catalogue: CATALOGUE, rivalWrites: 1 })

  const text = await ask('ember-light')

  expect(held.storeSets.length).toBe(2)
  expect(held.storeSets[1]?.ifVersion).not.toBe(held.storeSets[0]?.ifVersion)
  expect(text).toMatch(/Switched to Ember Light/)
  expect(text).not.toMatch(/not saved/)
})

test('two lost races: the theme stands in this session and the reply says it was not saved', async () => {
  const { text: ask, held } = await command({ catalogue: CATALOGUE, rivalWrites: 2 })

  const text = await ask('ember-light')

  expect(held.storeSets.length).toBe(2)
  expect(held.sets.length).toBe(1)
  expect(text).toMatch(/Switched to Ember Light/)
  expect(text).toMatch(/not saved/)
})

test('a store write that throws leaves the theme applied and says it was not saved', async () => {
  const { text: ask, held } = await command({ catalogue: CATALOGUE, storeWriteThrows: { reason: 'the store lock timed out' } })

  const text = await ask('ember-light')

  expect(held.sets.length).toBe(1)
  expect(text).toMatch(/not saved/)
  expect(text).toMatch(/lock timed out/)
})

// The reply a drawn switch gives: `isDrawn: false` must not change it.
const DRAWN_REPLY = /^Switched to Ember Light\.\n\d+ contrast warnings$/

test('isDrawn: true gives the plain reply', async () => {
  const { text } = await command({ catalogue: CATALOGUE, answer: { isDrawn: true, requestId: 'r1' } })

  expect(await text('ember-light')).toMatch(DRAWN_REPLY)
})

test('isDrawn: false adds nothing to the reply and sets no status line', async () => {
  const { text: ask, held } = await command({
    catalogue: CATALOGUE,
    answer: { isDrawn: false, reason: 'no attached desktop or mobile client draws themes yet' },
  })

  const text = await ask('ember-light')

  expect(held.sets.length).toBe(1)
  expect(text).toMatch(DRAWN_REPLY)
  expect(text).not.toMatch(/isDrawn|no attached/)
  expect(held.statuses.filter(one => one !== undefined)).toEqual([])
})

test('with the applied messages off, a good switch gives a reply with no text, and still applies and saves', async () => {
  const { run: answer, held, session } = await command({ catalogue: CATALOGUE, isAppliedShown: false })

  // Ember Light has contrast warnings: their count stays out too.
  expect(await answer('ember-light')).toEqual({ isTextDisplayOnly: true })
  expect(held.sets.length).toBe(1)
  expect(session.view.appliedId).toBe('ember-light')
  expect(held.storeSets).toEqual([{ key: ACTIVE_KEY, value: 'ember-light', ifVersion: 0 }])
  expect(held.terminalWrites.length).toBe(1)
})

test('with the applied messages off, a switch still shows a style warning, the not-saved line and the restart line', async () => {
  const unsaved = await command({ catalogue: CATALOGUE, isAppliedShown: false, storedStyle: 'ghost', storeWriteThrows: { reason: 'the store lock timed out' } })

  expect(await unsaved.text('ember-light')).toBe(
    'The stored style "ghost" is not in the style folders, so no style applied.\nIt is applied in this session but not saved, so new sessions will not use it: the store lock timed out.',
  )

  const restart = await command({
    catalogue: CATALOGUE,
    isAppliedShown: false,
    terminal: { kind: 'written', path: '/config/themes/theme-hub.json', isNewFolder: true },
  })

  expect(await restart.text('ember-light')).toBe(
    'The CLI needs one restart before /theme lists theme-hub. After it, pick "theme-hub" in /theme once; later switches repaint the terminal live.',
  )
})

test('with the applied messages off, a refusal and the list keep their text', async () => {
  const { text: ask } = await command({ catalogue: catalogueOf([CLEAN]), isAppliedShown: false })

  expect(await ask('nope')).toBe('No theme has the id "nope", so nothing changed. Ids: clean-dark.')
  expect(await ask('')).toBe('Themes:\n  clean-dark: Clean Dark, dark, bundled\nNo style is active.')
})

test('the appliedMessage setting at off: no applied line at start and no text in a switch reply', { options: { appliedMessage: 'off' } }, async ($, on) => {
  const seen = engine(on, { files: FILES })

  await $.session.start(START)
  expect(seen.sets.length).toBe(1)
  expect(seen.logs).toEqual([])

  const result = await run($, 'ember-light')

  expect(result.text).toBeUndefined()
  expect(result.isTextDisplayOnly).toBe(true)
  expect(seen.sets.length).toBe(2)
  expect(seen.store.value).toBe('ember-light')
})

test('with contrast warnings hidden, a switch reply leaves out the count alone', async () => {
  const on = await command({ catalogue: CATALOGUE, isContrastShown: true })
  const off = await command({ catalogue: CATALOGUE, isContrastShown: false })

  expect(await on.text('ember-light')).toMatch(DRAWN_REPLY)
  expect(await off.text('ember-light')).toBe('Switched to Ember Light.')
  expect(off.held.sets).toEqual(on.held.sets)
  expect(off.held.storeSets).toEqual(on.held.storeSets)
})

test('the contrastWarning setting at off: start, a switch and check mention no warning, and the debug log still lists them', { options: { contrastWarning: 'off' } }, async ($, on) => {
  const seen = engine(on, { files: FILES })

  await $.session.start(START)

  const switched = await run($, 'ember-light')
  const checked = await run($, 'check')

  expect(seen.logs).toEqual(['catppuccin-mocha applied'])
  expect(switched.text).toBe('Switched to Ember Light.')
  expect(checked.text).toBe(
    'broken (bundled): invalid, 1 error\n  error: computed.gray-0 must be six-digit hex such as #1a2b3c\n\ncatppuccin-mocha (bundled): ok, 0 errors\n\nember-light (bundled): ok, 0 errors',
  )
  expect([...seen.logs, switched.text, checked.text].join('\n')).not.toMatch(/contrast|warning/i)
  expect(seen.sets.map(set => set.colors.id)).toEqual(['catppuccin-mocha', 'ember-light'])
  expect(seen.debugLogs.some(line => /catppuccin-mocha \d+ contrast warnings:\n/.test(line))).toBe(true)
  expect(seen.debugLogs.some(line => /ember-light \d+ contrast warnings:\n/.test(line))).toBe(true)
})

test('an invalid theme is refused with the reason: no theme.set, no store write', async () => {
  const { text: ask, held } = await command({ catalogue: CATALOGUE })

  const text = await ask('broken')

  expect(held.sets.length).toBe(0)
  expect(held.storeSets).toEqual([])
  expect(text).toMatch(/broken\.json is invalid/)
  expect(text).toMatch(/gray-0/)
  expect(text).toMatch(/nothing changed/)
})

test('a theme the host would refuse to paint is refused the same way', async () => {
  const flat = Object.fromEntries(Object.keys(mocha.computed).map(name => [name, '#808080']))
  const { text: ask, held } = await command({ catalogue: scanned({ ...FILES, 'flat.json': JSON.stringify({ ...mocha, id: 'flat', computed: flat }) }) })

  const text = await ask('flat')

  expect(held.sets.length).toBe(0)
  expect(held.storeSets).toEqual([])
  expect(text).toMatch(/Desktop won't paint/)
})

test('an unknown id is refused with the list of ids and changes nothing', async () => {
  const { text: ask, held } = await command({ catalogue: CATALOGUE })

  const text = await ask('ember-ligth')

  expect(held.sets.length).toBe(0)
  expect(held.storeSets).toEqual([])
  expect(text).toMatch(/"ember-ligth"/)
  expect(text).toMatch(/broken, catppuccin-mocha, ember-light/)
})

test('more than one word is refused with a usage line and changes nothing', async () => {
  const { text: ask, held } = await command({ catalogue: CATALOGUE })

  const text = await ask('ember-light catppuccin-mocha')

  expect(held.sets.length).toBe(0)
  expect(held.storeSets).toEqual([])
  expect(text).toMatch(/one theme id/)
})

test('startup applies the stored id, not the default', async ($, on) => {
  const seen = engine(on, { files: FILES, stored: 'ember-light' })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.sets[0].colors.id).toBe('ember-light')
  expect(seen.sets[0].overrideColorScheme).toBe('light')
  expect(seen.statuses).toEqual([undefined])
})

test('startup with nothing stored applies catppuccin-mocha and writes nothing', async ($, on) => {
  const seen = engine(on, { files: FILES })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.sets[0].colors.id).toBe('catppuccin-mocha')
  expect(seen.storeSets).toEqual([])
})

test('startup with a stored id whose file is missing applies nothing and names the file', async ($, on) => {
  const seen = engine(on, { files: FILES, stored: 'gone' })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)
  expect(seen.statuses[0]).toMatch(/gone\.json not found/)
  expect(seen.storeSets).toEqual([])
})

test('startup with a stored invalid theme applies nothing, names the file and the problem, and does not fall back', async ($, on) => {
  const seen = engine(on, { files: FILES, stored: 'broken' })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)
  expect(seen.statuses[0]).toMatch(/broken\.json invalid/)
  expect(seen.statuses[0]).toMatch(/gray-0/)
  expect(seen.storeSets).toEqual([])
})

test('startup with a stored value that is not an id applies nothing and says so', async ($, on) => {
  const seen = engine(on, { files: FILES, stored: { not: 'an id' } })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses[0]).toMatch(/activeId/)
})

test('switching never calls theme.clear or config.set', async ($, on) => {
  const seen = engine(on, { files: FILES })
  await $.session.start(START)

  await run($, 'ember-light')
  await run($, 'broken')
  await run($, 'nope')
  await run($, '')

  expect(seen.clears).toBe(0)
  expect(seen.configSets).toBe(0)
})

test('parseArgs: style words', () => {
  expect(parseArgs('style')).toEqual({ kind: 'style-list' })
  expect(parseArgs(' style  check ')).toEqual({ kind: 'style-check', id: undefined })
  expect(parseArgs('style check reading')).toEqual({ kind: 'style-check', id: 'reading' })
  expect(parseArgs('style reading')).toEqual({ kind: 'style-switch', id: 'reading' })
  expect(parseArgs('style off')).toEqual({ kind: 'style-switch', id: null })
  // A theme may have the id off: only after style is it the switch to none.
  expect(parseArgs('off')).toEqual({ kind: 'switch', id: 'off' })
  expect(parseArgs('style check a b').kind).toBe('usage')
  expect(parseArgs('style a b').kind).toBe('usage')
})

test('parseArgs: bare is the list, one word is an id, more words are a usage line', async () => {
  expect(parseArgs('')).toEqual({ kind: 'list' })
  expect(parseArgs('   ')).toEqual({ kind: 'list' })
  expect(parseArgs(' ember-light ')).toEqual({ kind: 'switch', id: 'ember-light' })
  expect(parseArgs('a b').kind).toBe('usage')
})

test('the switch records the id it applied and the store version it wrote, for the poll', async () => {
  const entries: ThemeEntry[] = [parseThemeFile('catppuccin-mocha', 'catppuccin-mocha.json', 'bundled', MOCHA)]
  const { host, held } = memoryHost({ stored: 'x', catalogue: { themes: entries, styles: [] } })
  const session = createSession(host, makeSessionState())
  const writes: number[] = []
  const write = host.writeActive

  held.store.version = 4
  host.writeActive = async (id, ifVersion) => {
    writes.push(ifVersion)

    return write(id, ifVersion)
  }

  await session.switchTheme('catppuccin-mocha', held.catalogue)

  expect({ appliedId: session.view.appliedId, storeVersion: session.view.storeVersion }).toEqual({ appliedId: 'catppuccin-mocha', storeVersion: 5 })
  expect(writes).toEqual([4])
  expect(typeof session.view.appliedSignature).toBe('string')
})

test('run: a scan that throws answers the failure reply, and run does not reject', async () => {
  const { run: ask } = await command({
    onScan: () => {
      throw new Error('disk gone')
    },
  })
  const result = await ask('')

  expect(result.text).toBe('/theme-hub failed: disk gone')
  expect(result.isTextDisplayOnly).toBe(true)
})

test('run: with a notice, a usage reply logs the notice to the transcript once, before the reply', async () => {
  const { text, held, host } = await command({ catalogue: catalogueOf([MOCHA_ENTRY], [], 'styles line') })
  const events: string[] = []
  const log = host.log

  host.log = (line, to) => {
    events.push(`log ${line}`)
    log(line, to)
  }
  const answer = await text('a b')

  events.push('reply')
  expect(held.logs.transcript).toEqual(['styles line'])
  expect(events).toEqual(['log styles line', 'reply'])
  expect(answer).toBeDefined()
})

test('run: reload refreshes the provider from the one scan, so list() and styles() answer the valid entries', async () => {
  const bad = parseStyleFile('bad', 'bad.json', 'user', '{ nope')
  const { run: ask, held, provider } = await command({ catalogue: catalogueOf([MOCHA_ENTRY, CLEAN, BROKEN_ENTRY], [READING, COMPACT, bad]) })
  const noun = provider.noun({ read: async () => ({ value: undefined, version: 0 }) }, async () => undefined)

  expect(await noun.list({})).toEqual([])
  await ask('reload')

  expect(held.scans).toBe(1)
  expect((await noun.list({})).map(row => row.id).sort()).toEqual([CLEAN.id, MOCHA_ENTRY.id].sort())
  expect((await noun.styles({})).map(row => row.id).sort()).toEqual(['compact', 'reading'])
})

test('a dark colors-form theme also switches', async () => {
  const { text: ask, held } = await command({
    catalogue: scanned({ 'catppuccin-mocha.json': MOCHA, 'dusk.json': JSON.stringify({ ...darkColors, id: 'dusk', label: 'Dusk' }) }),
  })

  const text = await ask('dusk')

  expect(held.sets.length).toBe(1)
  expect(held.sets[0]?.overrideColorScheme).toBe('dark')
  expect(text).toMatch(/Switched to Dusk\./)
})
