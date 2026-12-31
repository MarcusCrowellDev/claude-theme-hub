// The switch operations: `switchTheme`, `markedId`, `switchStyle` and `markedStyleId`.

import { expect, test } from 'claude-code/testing'

import { activeStyleOf, checkEntry, warningCount } from '../hooks/apply.js'
import { parseThemeFile } from '../hooks/catalogue.js'
import { styleSwitchText, switchText } from '../hooks/command-text.js'
import { errorText } from '../hooks/error-text.js'
import { makeSessionState } from '../hooks/session.js'

import { mocha } from './fixture'
import {
  BAD_STYLES,
  BROKEN,
  CATALOGUE,
  CLEAN,
  COMPACT,
  DEFAULT_ID,
  MOCHA,
  HUGE,
  OTHER,
  OTHER_ORIGIN,
  READING,
  STYLES,
  argsOf,
  catalogueOf,
  expectRefused,
  expectStyleSwitched,
  expectSwitched,
  made,
  make,
  startWith,
  styledArgs,
} from './session-kit'

// The switch.

/** Nothing recorded, saved, published, set or written to the terminal. */
function expectNothingDone(session: ReturnType<typeof make>['session'], held: ReturnType<typeof make>['held']): void {
  expect(session.view.appliedId).toBeUndefined()
  expect(held.sets).toEqual([])
  expect(held.published).toEqual([])
  expect(held.store.writes).toBe(0)
  expect(held.terminalWrites).toEqual([])
}

test('switchTheme: switched, with the save result and a written terminal file', async () => {
  const { session, held } = make({ stored: 'other' })
  const result = expectSwitched(await session.switchTheme('catppuccin-mocha', catalogueOf(CATALOGUE)))
  const checked = argsOf(MOCHA)

  expect(result.entry).toBe(MOCHA)
  expect(result.theme.id).toBe('catppuccin-mocha')
  expect(result.warnings).toEqual(checked.warnings)
  expect(result.styleWarnings).toEqual([])
  expect(result.saved).toEqual({ version: 2 })
  expect(result.terminal).toEqual({ kind: 'written', path: '/config/themes/theme-hub.json', isNewFolder: false })
  expect(held.store.value).toBe('catppuccin-mocha')
  expect(held.terminalWrites).toEqual([result.theme])
  expect(session.view.appliedId).toBe('catppuccin-mocha')
  expect(session.view.storeVersion).toBe(2)
  expect(held.sets).toEqual([checked.args])
  // Only apply's contrast line: a written terminal file adds no debug line.
  expect(held.logs.debug).toEqual([`theme-hub: catppuccin-mocha ${warningCount(checked.warnings)}:\n${checked.warnings.join('\n')}`])
})

test('switchTheme: a skipped terminal write goes to the result and a skip reason to the debug log', async () => {
  const { session, held } = make({ terminal: { kind: 'skipped', reason: 'no data folder' } })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.terminal).toEqual({ kind: 'skipped', reason: 'no data folder' })
  expect(held.logs.debug).toEqual(['theme-hub: terminal theme file skipped: no data folder'])
  expect(held.logs.transcript).toEqual([])
})

test('switchTheme: a failed terminal write goes to the result and nothing to the debug log', async () => {
  const { session, held } = make({ terminal: { kind: 'failed', reason: 'disk full' } })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.terminal).toEqual({ kind: 'failed', reason: 'disk full' })
  expect(held.logs.debug).toEqual([])
  expect(held.logs.transcript).toEqual([])
})

test('switchTheme: a save that did not set carries the reason and writes no terminal file', async () => {
  const clashed = make({ stored: 'other', rivalWrites: 2 })
  const result = expectSwitched(await clashed.session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.saved).toEqual({ reason: 'another session wrote at the same moment, twice' })
  expect('terminal' in result).toBe(false)
  expect(clashed.held.terminalWrites).toEqual([])
  // The theme is applied in this session all the same.
  expect(clashed.session.view.appliedId).toBe('clean-dark')

  const thrown = make({ storeWriteThrows: { reason: 'store locked' } })
  const second = expectSwitched(await thrown.session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(second.saved).toEqual({ reason: 'store locked' })
  expect('terminal' in second).toBe(false)
  expect(thrown.held.terminalWrites).toEqual([])
})

test('switchTheme: an unknown id answers unknown and does nothing', async () => {
  const { session, held } = make({ stored: 'other' })

  expect(await session.switchTheme('nope', catalogueOf(CATALOGUE))).toEqual({ kind: 'unknown' })
  expectNothingDone(session, held)
  expect(held.statuses).toEqual([])
})

test('switchTheme: an unknown id answers unknown and never reads the stored style', async () => {
  const { session, held } = make({ stored: 'other', storedStyle: 'reading' })

  expect(await session.switchTheme('nope', catalogueOf(CATALOGUE, STYLES))).toEqual({ kind: 'unknown' })
  expect(held.styleStore.reads).toBe(0)
})

test('switchTheme: an invalid theme answers invalid with its entry and reason, and does nothing', async () => {
  const { session, held } = make({ stored: 'other' })
  const result = await session.switchTheme('broken', catalogueOf(CATALOGUE))
  const checked = checkEntry(BROKEN)

  expect(checked.isOk).toBe(false)
  expect(result).toEqual({ kind: 'invalid', entry: BROKEN, reason: checked.isOk ? '' : checked.reason })
  expectNothingDone(session, held)
})

test('checkEntry: an invalid file with two problems gives the first as its reason', async () => {
  const twice = parseThemeFile('twice', 'twice.json', 'user', JSON.stringify({ ...mocha, id: 'twice', label: '', author: 7 }))

  expect(twice.problems).toEqual(['label must be 1 to 64 characters', 'author must be a string'])
  expect(checkEntry(twice)).toEqual({ isOk: false, reason: 'label must be 1 to 64 characters' })
})

test('switchTheme and checkEntry: a theme with a style key is refused with the refusal text, and nothing is set', async () => {
  const styled = parseThemeFile('styled', 'styled.json', 'user', JSON.stringify({ ...mocha, id: 'styled', label: 'Styled', style: { Text: { fontSize: 18 } } }))
  const refusal = 'style moved out of themes: put it in a style file'
  const { session, held } = make({ stored: 'other' })
  const result = await session.switchTheme('styled', catalogueOf([styled]))

  expect(checkEntry(styled)).toEqual({ isOk: false, reason: refusal })
  expect(result).toEqual({ kind: 'invalid', entry: styled, reason: refusal })
  expectNothingDone(session, held)
})

test('switchTheme: a set the app refuses answers refused with its entry and error, and does nothing', async () => {
  const { session, held } = make({ stored: 'other', setThrows: { reason: 'app said no' } })
  const result = await session.switchTheme('clean-dark', catalogueOf(CATALOGUE))

  expect(result.kind).toBe('refused')
  if (result.kind !== 'refused') {
    throw new Error(`expected refused, got ${result.kind}`)
  }
  expect(result.entry).toBe(CLEAN)
  expect(errorText(result.error)).toBe('app said no')
  expect(session.view.appliedId).toBeUndefined()
  expect(held.published).toEqual([])
  expect(held.store.writes).toBe(0)
  expect(held.terminalWrites).toEqual([])
})

test('switchTheme: a switch while stepped aside applies and leaves step-aside', async () => {
  const { session, held } = await made({}, { steppedAside: OTHER })
  const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE)))

  expect(result.entry).toBe(CLEAN)
  expect(session.view.steppedAside).toBeUndefined()
  expect(held.overriddenBy).toBeNull()
})

// The marked id.

test('markedId: the applied id wins, and reads no store', async () => {
  const { session, held } = await made({ stored: 'ember-light' }, { applied: { entry: CLEAN } })

  expect(await session.markedId()).toBe('clean-dark')
  expect(held.store.reads).toBe(0)
})

test('markedId: with nothing applied, the stored id with one store read and no version recorded', async () => {
  const { session, held } = make({ stored: 'ember-light' })

  expect(await session.markedId()).toBe('ember-light')
  expect(held.store.reads).toBe(1)
  expect(session.view.storeVersion).toBeUndefined()
})

test('markedId: the default theme id when the store is unset or holds a non-text value', async () => {
  expect(await make().session.markedId()).toBe(DEFAULT_ID)
  expect(await make({ stored: 42 }).session.markedId()).toBe(DEFAULT_ID)
  expect(await make({ stored: '' }).session.markedId()).toBe(DEFAULT_ID)
})

test('markedId: a store read that throws rejects', async () => {
  const { session } = make({ storeReadThrows: { reason: 'store locked' } })
  let message = ''

  try {
    await session.markedId()
  } catch (error) {
    message = errorText(error)
  }
  expect(message).toBe('store locked')
})

// The active style: the style key, the style switch, and the style every apply carries.

test('switchStyle: applies the applied theme with the new style, saves the style id and never the theme key', async () => {
  const { session, held } = await made({ catalogue: catalogueOf(CATALOGUE) }, { applied: { entry: CLEAN } })
  const themeVersion = session.view.storeVersion
  const result = await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))
  const switched = expectStyleSwitched(result)

  expect(held.sets).toEqual([styledArgs(CLEAN, READING)])
  expect(switched.style).toBe(READING)
  expect(switched.theme).toBe(CLEAN)
  expect(switched.saved).toEqual({ version: 1 })
  expect(switched.styleWarnings).toEqual([])
  expect(held.styleStore.value).toBe('reading')
  expect(held.styleStore.writes).toBe(1)
  // No theme key write, no theme version change and no terminal file.
  expect(held.store.writes).toBe(0)
  expect(session.view.storeVersion).toBe(themeVersion)
  expect(held.terminalWrites).toEqual([])
  expect(session.view.appliedStyle).toEqual(activeStyleOf(READING))
  expect(session.view.styleStoreVersion).toBe(1)
  expect(styleSwitchText(STYLES, 'reading', result)).toBe('Switched style to Reading.')
})

test('switchStyle: with no theme applied, the stored theme id, else the default theme', async () => {
  const stored = make({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE) })

  expectStyleSwitched(await stored.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES)))
  expect(stored.held.sets).toEqual([styledArgs(CLEAN, READING)])

  const unset = make({ catalogue: catalogueOf(CATALOGUE) })

  expectStyleSwitched(await unset.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES)))
  expect(unset.held.sets).toEqual([styledArgs(MOCHA, READING)])
  expect(unset.session.view.appliedId).toBe(DEFAULT_ID)
})

test('switchStyle: a save clash retries once; two clashes answer the reason, with the style applied all the same', async () => {
  const once = make({ stored: 'clean-dark', styleRivalWrites: 1 })

  expect(expectStyleSwitched(await once.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))).saved).toEqual({ version: 2 })
  expect(once.session.view.styleStoreVersion).toBe(2)

  const twice = make({ stored: 'clean-dark', styleRivalWrites: 2 })
  const result = await twice.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))

  expect(expectStyleSwitched(result).saved).toEqual({ reason: 'another session wrote at the same moment, twice' })
  expect(twice.session.view.appliedStyle).toEqual(activeStyleOf(READING))
  expect(styleSwitchText(STYLES, 'reading', result)).toBe(
    'Switched style to Reading.\nIt is applied in this session but not saved, so new sessions will not use it: another session wrote at the same moment, twice.',
  )
})

test('switchStyle (off): applies the theme with no style key, saves null and says style is off', async () => {
  const { session, held } = await made({ storedStyle: 'reading' }, { applied: { entry: CLEAN }, appliedStyle: READING })
  const result = await session.switchStyle(null, catalogueOf(CATALOGUE, STYLES))
  const switched = expectStyleSwitched(result)

  expect(held.sets).toEqual([argsOf(CLEAN).args])
  expect('style' in (held.sets[0] ?? {})).toBe(false)
  expect(switched.style).toBeUndefined()
  expect(held.styleStore.value).toBeNull()
  expect(session.view.appliedStyle).toBeNull()
  expect(styleSwitchText(STYLES, null, result)).toBe('Style is off.')
})

test('switchStyle: an unknown style answers unknown and reads nothing more; an invalid one answers its first error; neither saves', async () => {
  const { session, held } = make({ stored: 'clean-dark', storedStyle: 'compact', catalogue: catalogueOf(CATALOGUE) })
  const unknown = await session.switchStyle('nope', catalogueOf(CATALOGUE, STYLES))

  expect(unknown).toEqual({ kind: 'unknown' })
  expect(styleSwitchText(STYLES, 'nope', unknown)).toBe('No style has the id "nope", so nothing changed. Ids: compact, huge, reading.')

  const invalid = await session.switchStyle('huge', catalogueOf(CATALOGUE, STYLES))

  expect(invalid).toEqual({ kind: 'invalid', entry: HUGE, reason: HUGE.problems[0] ?? '' })
  expect(styleSwitchText(STYLES, 'huge', invalid)).toBe(`huge.json is invalid, so nothing changed: ${HUGE.problems[0] ?? ''}`)
  expect(held.store.reads).toBe(0)
  expect(held.styleStore.reads).toBe(0)
  expect(held.styleStore.writes).toBe(0)
  expect(held.sets).toEqual([])
  expect(held.published).toEqual([])
})

test('switchStyle: an unknown or invalid theme to apply with refuses with the theme\'s reason and saves nothing', async () => {
  const gone = make({ stored: 'gone' })
  const unknown = await gone.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))

  expect(unknown).toEqual({ kind: 'theme-unusable', themeId: 'gone' })
  expect(styleSwitchText(STYLES, 'reading', unknown)).toMatch(/^No theme has the id "gone", so the style has no theme to apply with and nothing changed\./)

  const broken = make({ stored: 'broken' })
  const invalid = await broken.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))
  const reason = BROKEN.problems[0] ?? ''

  expect(invalid).toEqual({ kind: 'theme-unusable', themeId: 'broken', entry: BROKEN, reason })
  expect(styleSwitchText(STYLES, 'reading', invalid)).toBe(`The theme to apply the style with, broken.json, is invalid, so nothing changed: ${reason}`)
  for (const { held } of [gone, broken]) {
    expect(held.sets).toEqual([])
    expect(held.styleStore.writes).toBe(0)
  }
})

test('switchStyle: the app refusing the new style sets the theme again with the style that drew before, and saves nothing', async () => {
  const { session, held } = await made({ styledSetThrows: { reason: 'no serif here', once: true } }, { applied: { entry: CLEAN }, appliedStyle: COMPACT })
  const result = await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))
  const refused = expectRefused(result)

  expect(held.sets).toEqual([styledArgs(CLEAN, READING), styledArgs(CLEAN, COMPACT)])
  expect(refused.style).toBe(READING)
  expect(errorText(refused.error)).toBe('no serif here')
  expect('rollbackError' in refused).toBe(false)
  expect(session.view.appliedStyle).toEqual(activeStyleOf(COMPACT))
  expect(held.styleStore.writes).toBe(0)
  expect(held.published).toEqual([])
  expect(styleSwitchText(STYLES, 'reading', result)).toBe('The app refused reading.json, so nothing changed: no serif here')
})

test('switchStyle: with no style drawn before, the rollback sets the theme bare', async () => {
  const { session, held } = await made({ styledSetThrows: { reason: 'no serif here' } }, { applied: { entry: CLEAN } })

  expectRefused(await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES)))
  expect(held.sets).toEqual([styledArgs(CLEAN, READING), argsOf(CLEAN).args])
  expect(session.view.appliedStyle).toBeNull()
})

test('switchStyle: in a session that has applied nothing yet, a refused style still sets the stored theme again, bare', async () => {
  const { session, held } = make({ stored: 'clean-dark', styledSetThrows: { reason: 'no serif here' } })

  expect(session.view.appliedStyle).toBeUndefined()
  expectRefused(await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES)))
  expect(held.sets).toEqual([styledArgs(CLEAN, READING), argsOf(CLEAN).args])
})

test('switchStyle: a rollback that throws too is reported, and nothing is saved', async () => {
  const { session, held } = await made({ styledSetThrows: { reason: 'no fonts at all' } }, { applied: { entry: CLEAN }, appliedStyle: COMPACT })
  const result = await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))
  const refused = expectRefused(result)

  expect(held.sets.length).toBe(2)
  expect(errorText(refused.rollbackError)).toBe('no fonts at all')
  expect(held.styleStore.writes).toBe(0)
  expect(styleSwitchText(STYLES, 'reading', result)).toBe(
    'The app refused reading.json, so nothing changed: no fonts at all\nSetting the last style again failed too: no fonts at all',
  )
})

test('switchStyle: a refused set and a refused rollback each keep their own error', async () => {
  const { session } = await made(
    {
      onSet: args => {
        throw new Error(args.style === undefined ? 'no such colors' : 'no serif here')
      },
    },
    { applied: { entry: CLEAN } },
  )
  const result = await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))
  const refused = expectRefused(result)

  expect(errorText(refused.error)).toBe('no serif here')
  expect(errorText(refused.rollbackError)).toBe('no such colors')
  expect(styleSwitchText(STYLES, 'reading', result)).toBe(
    'The app refused reading.json, so nothing changed: no serif here\nSetting the last style again failed too: no such colors',
  )
})

test('switchStyle: a step-aside or another apply during the refused set changes nothing in the rollback', async () => {
  // Another session over the same state acts while the app holds the first set.
  const during: ((rival: ReturnType<typeof make>['session']) => Promise<unknown>)[] = [
    rival => rival.noticeThemeCall(OTHER_ORIGIN, {}, 'set'),
    rival => rival.switchTheme('catppuccin-mocha', catalogueOf(CATALOGUE)),
  ]

  for (const act of during) {
    const state = makeSessionState()
    const rival = make({}, state)
    let sets = 0
    const { session, held } = await made(
      {
        styledSetThrows: { reason: 'no serif here', once: true },
        onSet: async () => {
          sets += 1
          if (sets === 1) {
            await act(rival.session)
          }
        },
      },
      { applied: { entry: CLEAN }, appliedStyle: COMPACT },
      state,
    )

    expectRefused(await session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES)))
    expect(held.sets).toEqual([styledArgs(CLEAN, READING), styledArgs(CLEAN, COMPACT)])
  }
})

test('switchStyle while stood aside: a refused set skips the rollback; a good one applies and ends the step-aside, off included', async () => {
  const refusedSide = await made({ stored: 'clean-dark', setThrows: { reason: 'app said no' } }, { steppedAside: OTHER })
  const result = await refusedSide.session.switchStyle('reading', catalogueOf(CATALOGUE, STYLES))

  expect(errorText(expectRefused(result).error)).toBe('app said no')
  expect(refusedSide.held.sets).toEqual([styledArgs(CLEAN, READING)])
  expect(refusedSide.session.view.steppedAside).toEqual(OTHER)
  expect(styleSwitchText(STYLES, 'reading', result)).toBe('The app refused reading.json, so nothing changed: app said no')

  for (const id of ['reading', null]) {
    const { session, held } = await made({ stored: 'clean-dark' }, { steppedAside: OTHER })

    expectStyleSwitched(await session.switchStyle(id, catalogueOf(CATALOGUE, STYLES)))
    expect(session.view.steppedAside).toBeUndefined()
    expect(held.overriddenBy).toBeNull()
  }
})

test('switchTheme: applies the new theme with the stored style and never writes the style key', async () => {
  const { session, held } = make({ stored: 'clean-dark', storedStyle: 'reading' })
  const result = expectSwitched(await session.switchTheme('catppuccin-mocha', catalogueOf(CATALOGUE, STYLES)))

  expect(held.sets).toEqual([styledArgs(MOCHA, READING)])
  expect(result.styleWarnings).toEqual([])
  expect(held.store.value).toBe('catppuccin-mocha')
  expect(held.styleStore.writes).toBe(0)
  expect(held.styleStore.value).toBe('reading')
  expect(session.view.appliedStyle).toEqual(activeStyleOf(READING))
  // A theme switch reads the style key but records no style version.
  expect(session.view.styleStoreVersion).toBeUndefined()
})

for (const bad of BAD_STYLES) {
  test(`switchTheme: a bad stored style (${bad.name}) gives the theme with no style key, one log line and the line in the reply`, async () => {
    const { session, held } = make({ stored: 'catppuccin-mocha', ...bad.setup })
    const result = expectSwitched(await session.switchTheme('clean-dark', catalogueOf(CATALOGUE, STYLES)))

    expect(held.sets).toEqual([argsOf(CLEAN).args])
    expect(held.logs.transcript).toEqual([`clean-dark: ${bad.line}`])
    expect(result.styleWarnings).toEqual([bad.line])
    expect(switchText(CATALOGUE, 'clean-dark', result)).toContain(bad.line)
    expect(held.statuses).toEqual([undefined])
    expect(held.store.value).toBe('clean-dark')
  })
}

test('the app refusing the active style at start or on a theme switch: the theme applies bare, the log warns, the reply warns and the theme is saved', async () => {
  const warning = 'The app refused the style, so the theme applied without it: no serif here'
  const start = startWith('clean-dark', { storedStyle: 'reading', catalogue: catalogueOf(CATALOGUE, STYLES), styledSetThrows: { reason: 'no serif here' } })

  await start.session.start()
  expect(start.held.sets).toEqual([styledArgs(CLEAN, READING), argsOf(CLEAN).args])
  expect(start.held.logs.transcript).toEqual([`clean-dark.json: ${warning}`])
  expect(start.held.statuses).toEqual([undefined])
  expect(start.session.view.appliedStyle).toBeNull()
  expect(start.session.view.styleWarnings).toEqual([warning])

  const switched = make({ stored: 'catppuccin-mocha', storedStyle: 'reading', styledSetThrows: { reason: 'no serif here' } })
  const result = expectSwitched(await switched.session.switchTheme('clean-dark', catalogueOf(CATALOGUE, STYLES)))

  expect(switched.held.sets).toEqual([styledArgs(CLEAN, READING), argsOf(CLEAN).args])
  expect(switched.held.logs.transcript).toEqual([`clean-dark: ${warning}`])
  expect(result.styleWarnings).toEqual([warning])
  expect(switchText(CATALOGUE, 'clean-dark', result)).toContain(warning)
  expect(result.saved).toEqual({ version: 2 })
  expect(switched.held.store.value).toBe('clean-dark')
})

test('markedStyleId: the style this session applied wins and reads no store; off counts', async () => {
  const applied = await made({ storedStyle: 'compact' }, { applied: { entry: CLEAN }, appliedStyle: READING })

  expect(await applied.session.markedStyleId()).toBe('reading')
  expect(applied.held.styleStore.reads).toBe(0)

  const off = await made({ storedStyle: 'compact' }, { applied: { entry: CLEAN }, appliedStyle: null })

  expect(await off.session.markedStyleId()).toBeNull()
})

test('markedStyleId: with nothing applied, the stored id, else none', async () => {
  const stored = make({ storedStyle: 'reading' })

  expect(await stored.session.markedStyleId()).toBe('reading')
  expect(stored.held.styleStore.reads).toBe(1)
  expect(stored.session.view.styleStoreVersion).toBeUndefined()
  expect(await make().session.markedStyleId()).toBeNull()
  expect(await make({ storedStyle: null }).session.markedStyleId()).toBeNull()
  expect(await make({ storedStyle: 42 }).session.markedStyleId()).toBeNull()
})

test('markedStyleId: an empty text in the style store marks no style', async () => {
  const { session, held } = make({ storedStyle: '' })

  expect(await session.markedStyleId()).toBeNull()
  expect(held.styleStore.reads).toBe(1)
})
