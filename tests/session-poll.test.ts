// `pollOnce`: the version checks, the reapply and the style key.

import { expect, test } from 'claude-code/testing'

import { activeStyleOf } from '../hooks/apply.js'
import { makeSessionState } from '../hooks/session.js'

import { BAD_STYLES, CATALOGUE, CLEAN, COMPACT, MOCHA, OTHER, OTHER_ORIGIN, READING, STYLES, argsOf, catalogueOf, driven, made, make, stylePolled, styledArgs } from './session-kit'

test('the poll clears a warning on a moved version with the same id: the status line cleared, then the flag down', async () => {
  const { session, held } = await made({ stored: 'catppuccin-mocha' }, { applied: { entry: MOCHA }, storeVersion: 1, hasWarning: true })

  held.store.version = 7
  expect(await session.pollOnce()).toBe('same-id')
  expect(held.statuses).toEqual([undefined])
  expect(held.status).toBeUndefined()
  expect(session.view.hasWarning).toBe(false)
  // The moved version is recorded all the same.
  expect(session.view.storeVersion).toBe(7)
})

test('the poll records a moved version; a store error skips the tick and records nothing', async () => {
  const moved = await made({ stored: 'catppuccin-mocha' }, { applied: { entry: MOCHA }, storeVersion: 1 })

  moved.held.store.version = 7
  expect(await moved.session.pollOnce()).toBe('same-id')
  expect(moved.session.view.storeVersion).toBe(7)
  // One read of each key per tick.
  expect(moved.held.store.reads).toBe(1)
  expect(moved.held.styleStore.reads).toBe(1)

  const failing = await made({ stored: 'clean-dark', storeReadThrows: { reason: 'store locked' } }, { applied: { entry: MOCHA }, storeVersion: 1 })

  expect(await failing.session.pollOnce()).toBe('store-error')
  expect(failing.held.logs.debug).toEqual(['theme-hub: the poll could not read activeId, so it skipped this tick: store locked'])
  expect(failing.session.view.storeVersion).toBe(1)
})

test('the poll: a store error on the style key skips the tick, names the key and records neither version', async () => {
  const { session, held } = await made(
    { stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE, STYLES), storedStyle: 'reading', styleReadThrows: { reason: 'store locked' } },
    { applied: { entry: MOCHA }, storeVersion: 1, styleStoreVersion: 2 },
  )

  held.store.version = 7
  held.styleStore.version = 9
  expect(await session.pollOnce()).toBe('store-error')
  expect(held.logs.debug).toEqual(['theme-hub: the poll could not read activeStyleId, so it skipped this tick: store locked'])
  expect({ sets: held.sets.length, scans: held.scans, statuses: held.statuses }).toEqual({ sets: 0, scans: 0, statuses: [] })
  expect(session.view.storeVersion).toBe(1)
  expect(session.view.styleStoreVersion).toBe(2)
})

// The poll and the style key.

test('pollOnce: a theme and a style that both moved apply once, with the stored style, each key read once', async () => {
  const { held, session, run } = await driven('poll', 'catppuccin-mocha', CATALOGUE, {
    setup: { storedStyle: 'reading', catalogue: catalogueOf(CATALOGUE, STYLES) },
    seed: { appliedStyle: COMPACT, styleStoreVersion: 2 },
  })

  held.styleStore.version = 5
  expect(await run()).toBe('reapplied')
  expect(held.sets).toEqual([styledArgs(MOCHA, READING)])
  expect({ reads: held.store.reads, styleReads: held.styleStore.reads, scans: held.scans }).toEqual({ reads: 1, styleReads: 1, scans: 1 })
  expect(held.logs.debug).toContain('theme-hub: followed a switch to catppuccin-mocha made in another session')
  expect(session.view.appliedStyle).toEqual(activeStyleOf(READING))
  expect(session.view.storeVersion).toBe(7)
  expect(session.view.styleStoreVersion).toBe(5)
})

test('pollOnce: a style version that moved to the style this session applied records the version and applies nothing', async () => {
  const { session, held } = await stylePolled('reading', READING)

  expect(await session.pollOnce()).toBe('same-id')
  expect({ sets: held.sets.length, scans: held.scans, statuses: held.statuses }).toEqual({ sets: 0, scans: 0, statuses: [] })
  expect(session.view.styleStoreVersion).toBe(5)
  expect(await session.pollOnce()).toBe('unchanged')
})

for (const stored of ['', 42]) {
  test(`pollOnce: with no applied style, a moved style key that holds ${JSON.stringify(stored)} names no style and applies nothing`, async () => {
    const { session, held } = await stylePolled(stored, null)

    expect(await session.pollOnce()).toBe('same-id')
    expect({ sets: held.sets.length, scans: held.scans }).toEqual({ sets: 0, scans: 0 })
  })
}

test('pollOnce: only the style moved: the stored theme applies with the new style, once, and the status line is left as it is', async () => {
  const { session, held } = await stylePolled('reading', COMPACT)

  expect(await session.pollOnce()).toBe('reapplied')
  expect(held.sets).toEqual([styledArgs(CLEAN, READING)])
  expect(held.statuses).toEqual([])
  expect(held.logs).toEqual({ transcript: [], debug: ['theme-hub: followed a style switch to reading made in another session'] })
  expect(session.view.appliedStyle).toEqual(activeStyleOf(READING))
  expect(session.view.storeVersion).toBe(1)
  expect(session.view.styleStoreVersion).toBe(5)
  // The poll writes neither key and no terminal file.
  expect({ writes: held.store.writes, styleWrites: held.styleStore.writes, terminal: held.terminalWrites.length }).toEqual({ writes: 0, styleWrites: 0, terminal: 0 })
})

test('pollOnce: off in another session clears the style on the next tick', async () => {
  const { session, held } = await stylePolled(null, READING)

  expect(await session.pollOnce()).toBe('reapplied')
  expect(held.sets).toEqual([argsOf(CLEAN).args])
  expect(held.statuses).toEqual([])
  expect(held.logs.debug).toEqual(['theme-hub: followed a style switch to no style made in another session'])
  expect(session.view.appliedStyle).toBeNull()
})

for (const bad of BAD_STYLES.filter(one => one.name !== 'a failed read')) {
  test(`pollOnce: a bad stored style (${bad.name}) gives the theme with no style key and one log line, and leaves the status line`, async () => {
    const { session, held } = await stylePolled(bad.setup.storedStyle, COMPACT, bad.setup)

    expect(await session.pollOnce()).toBe('reapplied')
    expect(held.sets).toEqual([argsOf(CLEAN).args])
    expect(held.logs.transcript).toEqual([`clean-dark.json: ${bad.line}`])
    expect(held.statuses).toEqual([])
    expect(session.view.hasWarning).toBe(false)
    expect(session.view.appliedStyle).toBeNull()
    expect(session.view.styleWarnings).toEqual([bad.line])
  })
}

test('pollOnce: a switch the app refuses during the rescan does not supersede the poll', async () => {
  // Another session over the same state switches while the poll scans, and its app refuses the set.
  const state = makeSessionState()
  const rival = make({ setThrows: { reason: 'refused' } }, state)
  const { session, held } = await made(
    { stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE), onScan: async () => { await rival.session.switchTheme('catppuccin-mocha', catalogueOf(CATALOGUE)) } },
    { applied: { entry: MOCHA }, storeVersion: 1 },
    state,
  )

  held.store.version = 7
  expect(await session.pollOnce()).toBe('reapplied')
  expect(rival.held.sets.length).toBe(1)
  expect(held.sets).toEqual([argsOf(CLEAN).args])
})

test('pollOnce: a theme cleared during the rescan stands the session aside too: nothing applied and no warning', async () => {
  const state = makeSessionState()
  const other = make({}, state)
  const { session, held } = await made(
    { stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE), onScan: () => other.session.noticeThemeCall(OTHER_ORIGIN, {}, 'clear') },
    { applied: { entry: MOCHA }, storeVersion: 1 },
    state,
  )

  held.store.version = 7
  expect(await session.pollOnce()).toBe('stepped-aside')
  expect(session.view.steppedAside).toEqual({ ...OTHER, action: 'clear' })
  expect(held.sets).toEqual([])
  expect(held.statuses).toEqual([])
  expect(held.logs).toEqual({ transcript: [], debug: [] })
})

test('pollOnce: a catalogue notice is ignored: one scan, and nothing in the transcript', async () => {
  const { session, held } = await stylePolled('reading', COMPACT, { catalogue: catalogueOf(CATALOGUE, STYLES, 'no data folder') })

  expect(await session.pollOnce()).toBe('reapplied')
  expect(held.scans).toBe(1)
  expect(held.logs.transcript).toEqual([])
})

test('pollOnce: the app refusing the style on a reapply keeps the retry rule: the theme applies bare and the log warns', async () => {
  const { session, held } = await stylePolled('reading', COMPACT, { styledSetThrows: { reason: 'no serif here' } })
  const warning = 'The app refused the style, so the theme applied without it: no serif here'

  expect(await session.pollOnce()).toBe('reapplied')
  expect(held.sets).toEqual([styledArgs(CLEAN, READING), argsOf(CLEAN).args])
  expect(held.logs.transcript).toEqual([`clean-dark.json: ${warning}`])
  expect(held.statuses).toEqual([])
  expect(session.view.appliedStyle).toBeNull()
  expect(session.view.styleWarnings).toEqual([warning])
})

for (const stored of ['nope', 'broken', 42]) {
  test(`pollOnce: only the style moved and the stored theme (${String(stored)}) cannot apply: nothing applies and the status line is left as it is`, async () => {
    const { session, held } = await stylePolled('reading', COMPACT, {}, stored)

    expect(await session.pollOnce()).toBe('invalid')
    expect(held.sets).toEqual([])
    expect(held.statuses).toEqual([])
    expect(held.logs.transcript).toEqual([])
    expect(session.view.hasWarning).toBe(false)
    expect(session.view.appliedId).toBe('clean-dark')
    expect(session.view.appliedStyle).toEqual(activeStyleOf(COMPACT))
    // A stored value that names no theme needs no rescan.
    expect(held.scans).toBe(stored === 42 ? 0 : 1)
    expect(session.view.styleStoreVersion).toBe(5)
  })
}

test('pollOnce: only the style moved and a theme-hub warning is shown: a good apply clears it, as any poll apply does', async () => {
  const { session, held } = await made(
    { stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE, STYLES), storedStyle: 'reading' },
    { applied: { entry: CLEAN }, storeVersion: 1, styleStoreVersion: 2, appliedStyle: COMPACT, hasWarning: true },
  )

  held.styleStore.version = 5
  expect(session.view.hasWarning).toBe(true)
  expect(await session.pollOnce()).toBe('reapplied')
  expect(held.sets).toEqual([styledArgs(CLEAN, READING)])
  expect(held.statuses).toEqual([undefined])
  expect(held.status).toBeUndefined()
  expect(session.view.hasWarning).toBe(false)
})

test('pollOnce: only the style moved and the theme rescan throws: one log line, no status line, and the style is not recorded as applied', async () => {
  const { session, held } = await stylePolled('reading', COMPACT, {
    onScan: () => {
      throw new Error('disk gone')
    },
  })

  expect(await session.pollOnce()).toBe('failed')
  expect(held.sets).toEqual([])
  expect(held.statuses).toEqual([])
  expect(held.logs.transcript).toEqual(['theme-hub: clean-dark.json: could not follow a style switch made in another session: disk gone'])
  expect(session.view.hasWarning).toBe(false)
  expect(session.view.appliedStyle).toEqual(activeStyleOf(COMPACT))
  expect(session.view.styleStoreVersion).toBe(5)
})

test('pollOnce: only the style moved and the set fails: one log line, and the status line is left as it is', async () => {
  const { session, held } = await stylePolled('reading', COMPACT, { setThrows: { reason: 'refused' } })

  expect(await session.pollOnce()).toBe('failed')
  expect(held.statuses).toEqual([])
  expect(held.logs.transcript).toEqual(['theme-hub: clean-dark.json: could not follow a style switch made in another session: refused'])
  expect(session.view.hasWarning).toBe(false)
  expect(session.view.appliedStyle).toEqual(activeStyleOf(COMPACT))
})
