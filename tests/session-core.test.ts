// The session's core: the store keys, the read view, two sessions over one state handle, and save.

import { expect, test } from 'claude-code/testing'

import { ACTIVE_KEY, ACTIVE_STYLE_KEY, makeSessionState } from '../hooks/session.js'

import { seedState } from './memory-host'
import { CATALOGUE, CLEAN, OTHER, catalogueOf, expectSwitched, make } from './session-kit'

// The store key.

test('the store key lives in the session module', async () => {
  expect(ACTIVE_KEY).toBe('activeId')
})

test('the style store key lives in the session module, beside the theme key', async () => {
  expect(ACTIVE_STYLE_KEY).toBe('activeStyleId')
})

// The read view.

test('the view reads the live state, never a copy', async () => {
  const { session, state } = make()

  expect(session.view.appliedId).toBeUndefined()
  // Another session over the same handle writes; the first session's view sees it.
  await seedState(state, { applied: { entry: CLEAN }, storeVersion: 4, hasWarning: true })
  expect(session.view.appliedId).toBe('clean-dark')
  expect(session.view.appliedSignature).toBe(CLEAN.signature)
  expect(session.view.storeVersion).toBe(4)
  expect(session.view.hasWarning).toBe(true)
  expect(session.view.styleWarnings).toEqual([])
  // Standing aside drops the warning.
  await seedState(state, { steppedAside: OTHER })
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(session.view.hasWarning).toBe(false)
})

test('two sessions over one state handle see each other\'s writes', async () => {
  const state = makeSessionState()
  const first = make({ stored: 'nope', catalogue: catalogueOf(CATALOGUE) }, state)
  const second = make({ stored: 'catppuccin-mocha' }, state)

  // The first session's start shows a warning; the second sees the flag.
  await first.session.start()
  expect(second.session.view.hasWarning).toBe(true)
  // The second session's tick reads version 9, with no theme to apply; the first sees the version.
  second.held.store.version = 9
  await second.session.pollOnce()
  expect(first.session.view.storeVersion).toBe(9)
})

// Save the active id, through the switch.

test('save: a first write sets, and the version written is recorded', async () => {
  const { session, held } = make()
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.saved).toEqual({ version: 1 })
  expect(held.store.value).toBe('clean-dark')
  expect(session.view.storeVersion).toBe(1)
})

test('save: a clash, then a retry that sets', async () => {
  const { session, held } = make({ stored: 'catppuccin-mocha', rivalWrites: 1 })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.saved).toEqual({ version: 3 })
  expect(held.store.value).toBe('clean-dark')
  expect(session.view.storeVersion).toBe(3)
})

test('save: two clashes answer the reason and record nothing', async () => {
  const { session, held } = make({ rivalWrites: 2 })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.saved).toEqual({ reason: 'another session wrote at the same moment, twice' })
  expect(held.store.value).toBe('rival')
  expect(session.view.storeVersion).toBeUndefined()
})

test('save: a thrown write answers its text as the reason', async () => {
  const { session } = make({ storeWriteThrows: { reason: 'lock timed out' } })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.saved).toEqual({ reason: 'lock timed out' })
  expect(session.view.storeVersion).toBeUndefined()
})

test('save: a thrown read answers its text as the reason', async () => {
  const { session } = make({ storeReadThrows: { reason: 'store locked' } })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.saved).toEqual({ reason: 'store locked' })
})
