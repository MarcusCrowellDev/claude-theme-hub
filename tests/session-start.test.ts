// `start`: the first apply of a session, the stored id and style, step-aside and the scan.

import { expect, test } from 'claude-code/testing'

import { activeStyleOf, warningCount } from '../hooks/apply.js'
import { publishedOf } from '../hooks/provider.js'
import { makeSessionState } from '../hooks/session.js'
import { RESTART_LINE } from '../hooks/terminal.js'

import {
  BAD_STYLES,
  CATALOGUE,
  CLEAN,
  DEFAULT_ID,
  MOCHA,
  OTHER,
  OTHER_LINE,
  OTHER_ORIGIN,
  READING,
  STYLES,
  argsOf,
  catalogueOf,
  made,
  make,
  startWith,
  styledArgs,
} from './session-kit'

test('a warning on the start path: the status line, a transcript line and nothing on the debug log, then the flag', async () => {
  const { session, held } = make({ stored: 'nope', catalogue: catalogueOf(CATALOGUE) })

  await session.start()
  expect(held.status).toBe('nope.json not found. No theme applied.')
  expect(held.statuses).toEqual(['nope.json not found. No theme applied.'])
  expect(held.logs.transcript).toEqual(['nope.json not found. No theme applied.'])
  expect(held.logs.debug).toEqual([])
  expect(session.view.hasWarning).toBe(true)
})

// Start.

test('start (applied, with contrast warnings): sets, publishes, records, writes the terminal file and logs the count', async () => {
  const { session, held } = startWith('catppuccin-mocha')
  const checked = argsOf(MOCHA)

  expect(await session.start()).toBe(held.catalogue)
  expect(held.scans).toBe(1)
  expect(held.sets).toEqual([checked.args])
  expect(held.published).toEqual([publishedOf(checked.theme, checked.args.colors, null)])
  expect(session.view.appliedId).toBe('catppuccin-mocha')
  expect(session.view.storeVersion).toBe(1)
  expect(held.terminalWrites).toEqual([checked.theme])
  // The transcript gets the count; apply's debug line holds the list. A start never writes the store, and only clears the status line.
  expect(held.logs.transcript).toEqual([`catppuccin-mocha applied with ${warningCount(checked.warnings)}`])
  expect(held.logs.debug).toEqual([`theme-hub: catppuccin-mocha ${warningCount(checked.warnings)}:\n${checked.warnings.join('\n')}`])
  expect(held.store.writes).toBe(0)
  expect(held.statuses).toEqual([undefined])
})

test('start (applied, no contrast warnings): no count in the transcript and no debug line', async () => {
  const { session, held } = startWith('clean-dark')

  expect(await session.start()).toBe(held.catalogue)
  expect(held.sets.length).toBe(1)
  expect(held.terminalWrites.length).toBe(1)
  expect(held.logs.transcript).toEqual([])
  expect(held.logs.debug).toEqual([])
})

test('start (applied, with contrast warnings): the count line shows with the applied messages on and not with them off', async () => {
  const on = startWith('catppuccin-mocha', { isAppliedShown: true })
  const off = startWith('catppuccin-mocha', { isAppliedShown: false })

  await on.session.start()
  await off.session.start()
  expect(on.held.logs.transcript).toEqual(['catppuccin-mocha applied with 20 contrast warnings'])
  expect(off.held.logs.transcript).toEqual([])
  // Off hides the line alone: the theme applies and the debug log still lists the warnings.
  expect(off.session.view.appliedId).toBe('catppuccin-mocha')
  expect(off.held.sets).toEqual(on.held.sets)
  expect(off.held.published).toEqual(on.held.published)
  expect(off.held.terminalWrites).toEqual(on.held.terminalWrites)
  expect(off.held.logs.debug[0]).toMatch(/^theme-hub: catppuccin-mocha 20 contrast warnings:\n/)
})

test('start with the applied messages off still logs the notice, a style line and the restart line, and warns of a missing theme', async () => {
  const applied = startWith('catppuccin-mocha', {
    isAppliedShown: false,
    catalogue: catalogueOf(CATALOGUE, STYLES, 'no data folder here'),
    storedStyle: 'ghost',
    terminal: { kind: 'written', path: '/config/themes/theme-hub.json', isNewFolder: true },
  })

  await applied.session.start()
  expect(applied.held.logs.transcript).toEqual([
    'no data folder here',
    'catppuccin-mocha.json: The stored style "ghost" is not in the style folders, so no style applied.',
    'The CLI needs one restart before /theme lists theme-hub. After it, pick "theme-hub" in /theme once; later switches repaint the terminal live.',
  ])

  const missing = startWith('nope', { isAppliedShown: false })

  await missing.session.start()
  expect(missing.held.status).toBe('nope.json not found. No theme applied.')
  expect(missing.held.logs.transcript).toEqual(['nope.json not found. No theme applied.'])
})

test('start with contrast warnings hidden: the applied line has no count, and shows only where the count line would', async () => {
  const transcriptOf = async (id: string, setup: Parameters<typeof startWith>[1]) => {
    const { session, held } = startWith(id, setup)

    await session.start()
    expect(session.view.appliedId).toBe(id)

    return held.logs.transcript
  }

  expect(await transcriptOf('catppuccin-mocha', { isContrastShown: false })).toEqual(['catppuccin-mocha applied'])
  expect(await transcriptOf('catppuccin-mocha', { isContrastShown: false, isAppliedShown: false })).toEqual([])
  expect(await transcriptOf('clean-dark', { isContrastShown: false })).toEqual([])
})

test('start: an unset stored id applies the default theme, and nothing is written to the store', async () => {
  const { session, held } = startWith(undefined)

  expect(await session.start()).toBe(held.catalogue)
  expect(session.view.appliedId).toBe(DEFAULT_ID)
  expect(session.view.storeVersion).toBe(0)
  expect(held.store.writes).toBe(0)
  expect(held.store.reads).toBe(1)
})

test('start: a stored id with its version: the version is the poll\'s baseline', async () => {
  const { session } = startWith('clean-dark')

  await session.start()
  expect(session.view.appliedId).toBe('clean-dark')
  expect(session.view.storeVersion).toBe(1)
})

test('start (unknown): the not-found warning on the status line and in the transcript, and nothing set', async () => {
  const { session, held } = startWith('nope')
  const text = 'nope.json not found. No theme applied.'

  expect(await session.start()).toBe(held.catalogue)
  expect(held.status).toBe(text)
  expect(held.logs.transcript).toEqual([text])
  expect(held.sets).toEqual([])
  expect(held.published).toEqual([])
  expect(held.terminalWrites).toEqual([])
  expect(session.view.appliedId).toBeUndefined()
  expect(session.view.hasWarning).toBe(true)
  // The poll's baseline is recorded all the same.
  expect(session.view.storeVersion).toBe(1)
})

test('start (invalid): the invalid warning names the file and the reason, and nothing is set', async () => {
  const { session, held } = startWith('broken')
  // The reason is the test runtime's own JSON parser message for `{ not json`, so it follows that runtime's wording.
  const text = "broken.json invalid. No theme applied: not valid JSON: JSON Parse error: Expected '}'"

  expect(await session.start()).toBe(held.catalogue)
  expect(held.status).toBe(text)
  expect(held.logs.transcript).toEqual([text])
  expect(held.sets).toEqual([])
  expect(held.terminalWrites).toEqual([])
})

test('start (refused): the set throws, so "could not apply" shows with the file name, and the entries still come back', async () => {
  const { session, held } = startWith('clean-dark', { setThrows: { reason: 'app said no' } })
  const text = 'could not apply clean-dark.json: app said no'

  expect(await session.start()).toBe(held.catalogue)
  expect(held.scans).toBe(1)
  expect(held.status).toBe(text)
  expect(held.logs.transcript).toEqual([text])
  expect(held.published).toEqual([])
  expect(held.terminalWrites).toEqual([])
  expect(session.view.appliedId).toBeUndefined()
})

test('start: stepped aside before the scan applies nothing, scans nothing and answers undefined', async () => {
  const { session, held } = await made({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE, [], 'no data folder') }, { steppedAside: OTHER })

  expect(await session.start()).toBeUndefined()
  expect(held.scans).toBe(0)
  expect(held.sets).toEqual([])
  expect(held.terminalWrites).toEqual([])
  // Restore shows the step-aside line, and the store is read for the poll's baseline.
  expect(held.status).toBe(OTHER_LINE)
  expect(held.logs.transcript).toEqual([])
  expect(session.view.storeVersion).toBe(1)
})

test('start: a saved overriddenBy stands the session aside, with the step-aside line', async () => {
  const { session, held } = startWith('clean-dark', { overriddenBy: OTHER })

  expect(await session.start()).toBeUndefined()
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.status).toBe(OTHER_LINE)
  expect(held.scans).toBe(0)
  expect(held.sets).toEqual([])
})

test('start: stepped aside during the scan applies nothing, writes no terminal file and still answers the entries', async () => {
  const state = makeSessionState()
  const other = make({}, state)
  const { session, held } = make({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE), onScan: () => other.session.noticeThemeCall(OTHER_ORIGIN, {}, 'set') }, state)

  expect(await session.start()).toBe(held.catalogue)
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.scans).toBe(1)
  expect(held.sets).toEqual([])
  expect(held.published).toEqual([])
  expect(held.terminalWrites).toEqual([])
  expect(held.statuses).toEqual([])
  expect(held.logs.transcript).toEqual([])
  expect(held.logs.debug).toEqual([])
})

test('start: a theme cleared during the scan stands the session aside too: nothing applied and no warning', async () => {
  const state = makeSessionState()
  const other = make({}, state)
  const { session, held } = make({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE), onScan: () => other.session.noticeThemeCall(OTHER_ORIGIN, {}, 'clear') }, state)

  expect(await session.start()).toBe(held.catalogue)
  expect(session.view.steppedAside).toEqual({ ...OTHER, action: 'clear' })
  expect(held.sets).toEqual([])
  expect(held.published).toEqual([])
  expect(held.terminalWrites).toEqual([])
  expect(held.statuses).toEqual([])
  expect(held.logs.transcript).toEqual([])
  expect(held.logs.debug).toEqual([])
})

test('start: stepped aside during the scan still logs the no-data-folder notice', async () => {
  const state = makeSessionState()
  const other = make({}, state)
  const { session, held } = make({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE, [], 'no data folder'), onScan: () => other.session.noticeThemeCall(OTHER_ORIGIN, {}, 'set') }, state)

  await session.start()
  expect(session.view.steppedAside).toEqual(OTHER)
  expect(held.sets).toEqual([])
  expect(held.logs.transcript).toEqual(['no data folder'])
})

test('start: an empty or non-text stored id shows the missing-id warning and scans nothing', async () => {
  for (const stored of ['', 42, null]) {
    const { session, held } = startWith(stored)
    const text = 'Stored active theme (activeId) not found. No theme applied.'

    expect(await session.start()).toBeUndefined()
    expect(held.status).toBe(text)
    expect(held.logs.transcript).toEqual([text])
    expect(held.scans).toBe(0)
    expect(held.sets).toEqual([])
    expect(session.view.storeVersion).toBe(1)
  }
})

test('start: a store read that fails shows "could not apply the active theme" and scans nothing', async () => {
  const { session, held } = startWith('clean-dark', { storeReadThrows: { reason: 'store locked' } })
  const text = 'could not apply the active theme: store locked'

  expect(await session.start()).toBeUndefined()
  expect(held.status).toBe(text)
  expect(held.logs.transcript).toEqual([text])
  expect(held.logs.debug).toEqual([])
  expect(held.scans).toBe(0)
  expect(session.view.storeVersion).toBeUndefined()
})

test('start: a store read that fails while stepped aside goes to the debug log, and the status line stays the other mod\'s', async () => {
  const { session, held } = await made({ catalogue: catalogueOf(CATALOGUE), storeReadThrows: { reason: 'store locked' } }, { steppedAside: OTHER })

  expect(await session.start()).toBeUndefined()
  expect(held.logs.debug).toEqual(['theme-hub: stepped aside, so this warning is not shown: could not apply the active theme: store locked'])
  expect(held.logs.transcript).toEqual([])
  expect(held.statuses).toEqual([OTHER_LINE])
  expect(held.scans).toBe(0)
})

test('start: a scan that throws shows "could not apply" with the file name and answers undefined', async () => {
  const { session, host, held } = startWith('clean-dark')

  host.scan = async () => {
    throw new Error('disk gone')
  }
  expect(await session.start()).toBeUndefined()
  expect(held.status).toBe('could not apply clean-dark.json: disk gone')
  expect(held.sets).toEqual([])
})

test('start: the catalogue\'s notice reaches the transcript once, from one scan', async () => {
  const { session, held } = startWith('clean-dark', { catalogue: catalogueOf(CATALOGUE, [], 'no data folder') })

  await session.start()
  expect(held.scans).toBe(1)
  expect(held.logs.transcript).toEqual(['no data folder'])
})

test('start: a notice comes before the apply: it is logged ahead of the set', async () => {
  let transcriptAtSet: string[] = []
  const { session, held } = startWith('clean-dark', {
    catalogue: catalogueOf(CATALOGUE, [], 'no data folder'),
    onSet: () => {
      transcriptAtSet = [...held.logs.transcript]
    },
  })

  await session.start()
  expect(transcriptAtSet).toEqual(['no data folder'])
})

test('start: a stepped-aside start logs no notice, and neither does a start with no stored id', async () => {
  const aside = await made({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE, [], 'no data folder') }, { steppedAside: OTHER })

  await aside.session.start()
  expect(aside.held.scans).toBe(0)
  expect(aside.held.logs.transcript).toEqual([])

  const noId = startWith('', { catalogue: catalogueOf(CATALOGUE, [], 'no data folder') })

  await noId.session.start()
  expect(noId.held.scans).toBe(0)
  expect(noId.held.logs.transcript).toEqual(['Stored active theme (activeId) not found. No theme applied.'])
})

test('start: a terminal write into a new folder adds the restart line before the contrast count', async () => {
  const { session, held } = startWith('catppuccin-mocha', { terminal: { kind: 'written', path: '/config/themes/theme-hub.json', isNewFolder: true } })

  await session.start()
  expect(held.logs.transcript).toEqual([RESTART_LINE, `catppuccin-mocha applied with ${warningCount(argsOf(MOCHA).warnings)}`])
})

test('start: a skipped terminal write logs its reason to the debug log, and a failed one adds a transcript line', async () => {
  const skipped = startWith('clean-dark', { terminal: { kind: 'skipped', reason: 'no data folder' } })

  await skipped.session.start()
  expect(skipped.held.logs.debug).toEqual(['theme-hub: terminal theme file skipped: no data folder'])
  expect(skipped.held.logs.transcript).toEqual([])

  const failed = startWith('clean-dark', { terminal: { kind: 'failed', reason: 'disk full' } })

  await failed.session.start()
  expect(failed.held.logs.transcript).toEqual(['Warning: the terminal theme file was not written, so the CLI keeps its old colors: disk full.'])
  expect(failed.held.logs.debug).toEqual([])
})

test('start: the stored style applies with the theme; the style version is recorded and the one scan logs nothing', async () => {
  const { session, held } = startWith('clean-dark', { storedStyle: 'reading', catalogue: catalogueOf(CATALOGUE, STYLES) })

  await session.start()
  expect(held.sets).toEqual([styledArgs(CLEAN, READING)])
  expect(session.view.appliedStyle).toEqual(activeStyleOf(READING))
  expect(session.view.styleStoreVersion).toBe(1)
  expect(held.scans).toBe(1)
  expect(held.logs.transcript).toEqual([])
})

test('start: an unset or null style key is none, with no line and one scan', async () => {
  for (const storedStyle of [undefined, null]) {
    const { session, held } = startWith('clean-dark', { storedStyle, catalogue: catalogueOf(CATALOGUE, STYLES) })

    await session.start()
    expect(held.sets).toEqual([argsOf(CLEAN).args])
    expect(held.logs.transcript).toEqual([])
    expect(held.scans).toBe(1)
    expect(session.view.styleWarnings).toEqual([])
    expect(session.view.appliedStyle).toBeNull()
  }
})

test('start while stood aside applies no style, scans nothing and still records the style version', async () => {
  const { session, held } = await made({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE, STYLES), storedStyle: 'reading' }, { steppedAside: OTHER })

  await session.start()
  expect(held.sets).toEqual([])
  expect(held.scans).toBe(0)
  expect(session.view.styleStoreVersion).toBe(1)
})

test('start: an empty stored style is no style id: the theme applies bare and the log says so', async () => {
  const { session, held } = startWith('clean-dark', { catalogue: catalogueOf(CATALOGUE, STYLES), storedStyle: '' })

  await session.start()
  expect(held.sets).toEqual([argsOf(CLEAN).args])
  expect(held.logs.transcript).toEqual(['clean-dark.json: The stored style "" is not a style id, so no style applied.'])
})

for (const bad of BAD_STYLES) {
  test(`start: a bad stored style (${bad.name}) gives the theme with no style key and one log line, and shows no status line`, async () => {
    const { session, held } = startWith('clean-dark', { catalogue: catalogueOf(CATALOGUE, STYLES), ...bad.setup })

    await session.start()
    expect(held.sets).toEqual([argsOf(CLEAN).args])
    expect(held.logs.transcript).toEqual([`clean-dark.json: ${bad.line}`])
    expect(held.statuses).toEqual([undefined])
    expect(session.view.hasWarning).toBe(false)
    expect(session.view.appliedStyle).toBeNull()
    expect(session.view.styleWarnings).toEqual([bad.line])
    // A stored style that did not draw is not marked.
    expect(await session.markedStyleId()).toBeNull()
  })
}

test('start answers the catalogue it scanned, none when it scanned none, a failed apply included', async () => {
  const scanned = startWith('clean-dark', { catalogue: catalogueOf(CATALOGUE, STYLES) })

  expect(await scanned.session.start()).toBe(scanned.held.catalogue)

  const aside = await made({ stored: 'clean-dark', catalogue: catalogueOf(CATALOGUE, STYLES) }, { steppedAside: OTHER })

  expect(await aside.session.start()).toBeUndefined()

  const failed = startWith('clean-dark', { catalogue: catalogueOf(CATALOGUE, STYLES), setThrows: { reason: 'refused' } })

  expect(await failed.session.start()).toBe(failed.held.catalogue)
})
