// Step-aside: `noticeThemeCall`, the restore at start, and leave step-aside.

import { expect, test } from 'claude-code/testing'

import type { ThemeHubOverriddenBy } from '../types'

import { CATALOGUE, OTHER, OTHER_LINE, OTHER_ORIGIN, catalogueOf, expectSwitched, made, make } from './session-kit'

// A theme call: another mod's call steps aside.

test('noticeThemeCall: the state is set before any await, and the warning dropped', async () => {
  const { session } = await made({}, { hasWarning: true })

  expect(session.view.hasWarning).toBe(true)
  const entering = session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')

  expect(session.view.steppedAside).toEqual(OTHER)
  expect(session.view.hasWarning).toBe(false)
  await entering
})

test('noticeThemeCall: the status line, overriddenBy saved, null published', async () => {
  const { session, held } = make()

  await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
  expect(held.status).toBe(OTHER_LINE)
  expect(held.overriddenBy).toEqual(OTHER)
  expect(held.published).toEqual([null])
  expect(held.logs.debug).toEqual([])
})

test('noticeThemeCall: the status line names the mod and what it did', async () => {
  const set = make()
  const cleared = make()

  await set.session.noticeThemeCall({ plugin: 'm' }, {}, 'set')
  await cleared.session.noticeThemeCall({ plugin: 'm' }, {}, 'clear')
  expect(set.held.status).toBe('m set a theme; stepped aside')
  expect(cleared.held.status).toBe('m cleared the theme; stepped aside')
})

test('noticeThemeCall: a failed overriddenBy write and a failed publish go to the debug log', async () => {
  const { session, held } = make({ overrideWriteThrows: { reason: 'denied' }, publishThrows: { reason: 'no state' } })

  await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
  expect(held.logs.debug).toEqual([
    'theme-hub: could not save the step-aside state, so a reload will forget it: denied',
    'theme-hub: could not clear the published active theme: no state',
  ])
  expect(held.logs.transcript).toEqual([])
  expect(session.view.steppedAside).toEqual(OTHER)
})

test('noticeThemeCall never throws: a status line throw goes to the debug log, and the rest still runs', async () => {
  const { session, held } = make({ statusThrows: { reason: 'no surface' } })

  await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.overriddenBy).toEqual(OTHER)
  expect(held.published).toEqual([null])
  expect(held.logs.debug.length).toBe(1)
  expect(held.logs.debug[0]).toMatch(/no surface$/)
})

test('noticeThemeCall never throws: every step fails and the debug log throws too, and the state still stands', async () => {
  const { session, held } = make({
    statusThrows: { reason: 'no surface' },
    overrideWriteThrows: { reason: 'denied' },
    publishThrows: { reason: 'no state' },
    debugLogThrows: { reason: 'no log' },
  })

  await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.statuses).toEqual([OTHER_LINE])
  expect(held.logs.debug).toEqual([])
  expect(held.logs.transcript).toEqual([])
})

test('noticeThemeCall: a status line throw and a debug log throw drop the line, and the save and publish still run', async () => {
  const { session, held } = make({ statusThrows: { reason: 'no surface' }, debugLogThrows: { reason: 'no log' } })

  await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.overriddenBy).toEqual(OTHER)
  expect(held.published).toEqual([null])
  expect(held.logs.debug).toEqual([])
})

test('noticeThemeCall: two mods in turn: the latest caller wins', async () => {
  const { session, held } = make()
  const second: ThemeHubOverriddenBy = { plugin: 'second-mod', action: 'clear' }

  await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
  await session.noticeThemeCall({ plugin: 'second-mod' }, {}, 'clear')
  expect(session.view.steppedAside).toEqual(second)
  expect(held.overriddenBy).toEqual(second)
  expect(held.published).toEqual([null, null])
  expect(held.status).toBe('second-mod cleared the theme; stepped aside')
})

// What counts as another mod's landed call: the ignored origins, the denial and the answers it leaves alone.

/** An ignored or denied call leaves no status line, no `theme-hub.overriddenBy` write and no publish. */
function expectNoStepAside(session: ReturnType<typeof make>['session'], held: ReturnType<typeof make>['held']): void {
  expect(session.view.steppedAside).toBeUndefined()
  expect(held.statuses).toEqual([])
  expect(held.overriddenBy).toBeUndefined()
  expect(held.published).toEqual([])
  expect(held.logs.debug).toEqual([])
}

for (const [name, origin] of [
  ['theme-hub itself', { plugin: 'theme-hub' }],
  ['the engine', { plugin: 'engine' }],
  ['a client surface', { plugin: 'client' }],
  ['no origin', undefined],
  ['an origin with no plugin', {}],
  ['an empty plugin name', { plugin: '' }],
] as const) {
  for (const action of ['set', 'clear'] as const) {
    test(`noticeThemeCall: a ${action} from ${name} is ignored`, async () => {
      const { session, held } = make()

      await session.noticeThemeCall(origin, {}, action)
      expectNoStepAside(session, held)
    })
  }
}

for (const action of ['set', 'clear'] as const) {
  test(`noticeThemeCall: another mod's denied ${action} changes nothing`, async () => {
    const { session, held } = await made({}, { hasWarning: true })

    await session.noticeThemeCall(OTHER_ORIGIN, { deny: 'refused by a hook' }, action)
    expectNoStepAside(session, held)
    expect(session.view.hasWarning).toBe(true)
  })
}

test('noticeThemeCall: a result that is not a denial steps aside: nothing, null, a string, and an object with other fields', async () => {
  for (const result of [undefined, null, 'done', { isSet: true }]) {
    const { session, held } = make()

    await session.noticeThemeCall(OTHER_ORIGIN, result, 'set')
    expect(session.view.steppedAside).toEqual(OTHER)
    expect(held.status).toBe(OTHER_LINE)
  }
})

test('noticeThemeCall: another mod\'s set and clear each step aside with that action and its status line', async () => {
  const set = make()
  const cleared = make()

  await set.session.noticeThemeCall({ plugin: 'catppuccin-mocha' }, {}, 'set')
  await cleared.session.noticeThemeCall({ plugin: 'catppuccin-mocha' }, {}, 'clear')
  expect(set.session.view.steppedAside).toEqual({ plugin: 'catppuccin-mocha', action: 'set' })
  expect(cleared.session.view.steppedAside).toEqual({ plugin: 'catppuccin-mocha', action: 'clear' })
  expect(set.held.statuses).toEqual(['catppuccin-mocha set a theme; stepped aside'])
  expect(cleared.held.statuses).toEqual(['catppuccin-mocha cleared the theme; stepped aside'])
  expect(set.held.overriddenBy).toEqual({ plugin: 'catppuccin-mocha', action: 'set' })
  expect(cleared.held.overriddenBy).toEqual({ plugin: 'catppuccin-mocha', action: 'clear' })
  expect(set.held.published).toEqual([null])
  expect(cleared.held.published).toEqual([null])
})

test('noticeThemeCall: an ignored or denied call after another mod\'s call leaves the first mod named', async () => {
  const { session, held } = make()

  await session.noticeThemeCall(OTHER_ORIGIN, {}, 'set')
  await session.noticeThemeCall({ plugin: 'theme-hub' }, {}, 'clear')
  await session.noticeThemeCall({ plugin: 'second-mod' }, { deny: 'no' }, 'clear')
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.overriddenBy).toEqual(OTHER)
  expect(held.statuses).toEqual([OTHER_LINE])
  expect(held.published).toEqual([null])
})

// Restore step-aside at start, through start.

test('restore at start: none saved (unset or null) changes nothing, and the theme applies', async () => {
  for (const overriddenBy of [undefined, null]) {
    const { session, held } = make({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE), overriddenBy })

    await session.start()
    expect(session.view.steppedAside).toBeUndefined()
    expect(held.statuses).toEqual([undefined])
    expect(session.view.appliedId).toBe('clean-dark')
  }
})

test('restore at start: a failed read goes to the debug log, and the theme applies', async () => {
  const { session, held } = make({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE), overrideReadThrows: { reason: 'no state' } })

  await session.start()
  expect(held.logs.debug).toEqual(['theme-hub: could not read the step-aside state: no state'])
  expect(session.view.steppedAside).toBeUndefined()
  expect(held.statuses).toEqual([undefined])
  expect(session.view.appliedId).toBe('clean-dark')
})

test('restore at start: an observer that stood aside first still gets the status line, even when the read fails', async () => {
  const { session, held } = await made({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE), overrideReadThrows: { reason: 'no state' } }, { steppedAside: OTHER })

  await session.start()
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.status).toBe(OTHER_LINE)
  expect(held.sets).toEqual([])
})

// Leave step-aside, through the switch.

test('leave step-aside: a switch clears overriddenBy and the state', async () => {
  const { session, held } = await made({ overriddenBy: OTHER }, { steppedAside: OTHER })

  expect(session.view.steppedAside).toEqual(OTHER)
  expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))
  expect(session.view.steppedAside).toBeUndefined()
  expect(held.overriddenBy).toBeNull()
  expect(held.logs.debug).toEqual([])
})

test('leave step-aside: a failed clear goes to the debug log, and the session still leaves', async () => {
  const { session, held } = await made({ overriddenBy: OTHER, overrideWriteThrows: { reason: 'denied' } }, { steppedAside: OTHER })

  expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))
  expect(session.view.steppedAside).toBeUndefined()
  expect(held.overriddenBy).toEqual(OTHER)
  expect(held.logs.debug).toEqual(['theme-hub: could not clear the step-aside state, so a reload will stand aside again: denied'])
})

test('leave step-aside: a failed clear and a debug log throw drop the line, and the switch still applies and saves', async () => {
  const { session, held } = await made(
    { overriddenBy: OTHER, overrideWriteThrows: { reason: 'denied' }, debugLogThrows: { reason: 'no log' } },
    { steppedAside: OTHER },
  )

  expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))
  expect(session.view.steppedAside).toBeUndefined()
  expect(session.view.appliedId).toBe('clean-dark')
  expect(held.store.value).toBe('clean-dark')
  expect(held.logs.debug).toEqual([])
})

test('leave step-aside: a session not stood aside writes nothing', async () => {
  const { session, held } = make()

  expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))
  expect(held.overriddenBy).toBeUndefined()
})
