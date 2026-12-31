import { expect, test } from 'claude-code/testing'
import type { ThemeSetArgs } from 'claude-code'

import { resolveStyle } from '../hooks/apply'
import { parseStyleFile, parseThemeFile } from '../hooks/catalogue'
import type { StyleEntry } from '../hooks/catalogue'
import { activeStyleText, styleCheckText, styleListText, styleSwitchText } from '../hooks/command-text'
import { START, mocha, engine, lightColors } from './fixture'
import { catalogueOf, command } from './session-kit'

const MOCHA = JSON.stringify(mocha)
const THEMES: Record<string, string> = { 'catppuccin-mocha.json': MOCHA }

const style = (id: string, label: string, parts: unknown = { Text: { fontFamily: ['serif'], fontSize: 16 } }) =>
  JSON.stringify({ schema: 1, id, label, description: 'A test style.', author: 'Tester', parts })
const BUNDLED: Record<string, string> = { 'compact.json': style('compact', 'Compact'), 'reading.json': style('reading', 'Reading') }

const run = ($: any, args: string) => $.command.run({ command: 'theme-hub', args })
const textOf = async ($: any, args: string): Promise<string> => (await run($, args)).text as string

const byId = <T extends { id: string }>(entries: T[]): T[] => entries.sort((a, b) => (a.id < b.id ? -1 : 1))

/** The themes the engine's scan answers for bundled `files`: one entry per file, sorted by id. */
const themesOf = (files: Record<string, string>) =>
  byId(Object.entries(files).map(([file, text]) => parseThemeFile(file.replace(/\.json$/, ''), file, 'bundled', text)))

/** The styles the engine's scan answers: one entry per file, a user file replacing a bundled one of its id, sorted by id. */
const stylesOf = (bundled: Record<string, string>, user: Record<string, string> = {}): StyleEntry[] => {
  const entries = new Map<string, StyleEntry>()

  for (const [origin, files] of [['bundled', bundled], ['user', user]] as const) {
    for (const [file, text] of Object.entries(files)) {
      const id = file.replace(/\.json$/, '')

      entries.set(id, parseStyleFile(id, file, origin, text))
    }
  }

  return byId([...entries.values()])
}

const THEME_ENTRIES = themesOf(THEMES)

test('/theme-hub style lists every style sorted by id and says none is active', async () => {
  const { run: answer } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED)) })

  const result = await answer('style')

  expect(result.text).toBe('Styles:\n  compact: Compact, bundled\n  reading: Reading, bundled\nNo style is active.')
  expect(result.isTextDisplayOnly).toBe(true)
})

test('the style list shows an invalid file with its first problem', async () => {
  const { text: ask } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED, { 'bad.json': '{ nope' })) })

  const text = await ask('style')

  expect(text).toMatch(/^  bad: invalid \(user\): .+$/m)
  expect(text).toMatch(/compact: Compact, bundled/)
})

test('a user style with a bundled id replaces it in the list', async ($, on) => {
  engine(on, { files: THEMES, styleFiles: BUNDLED, userStyleFiles: { 'reading.json': style('reading', 'My Reading') } })

  const text = await textOf($, 'style')

  expect(text).toMatch(/reading: My Reading, user/)
  expect(text).not.toMatch(/reading: Reading, bundled/)
  expect(text.match(/reading:/g)?.length).toBe(1)
})

test('style check reports every style, one style, and an unknown id', async () => {
  const { text: ask } = await command({
    catalogue: catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED, { 'huge.json': style('huge', 'Huge', { Text: { fontSize: 99 } }) })),
  })

  const all = await ask('style check')

  expect(all).toMatch(/^compact \(bundled\): ok, 0 errors$/m)
  expect(all).toMatch(/^huge \(user\): invalid, 1 error$/m)
  expect(all).toMatch(/^ {2}error: parts\.Text\.fontSize must be a number from 11 to 28$/m)
  expect(all).not.toMatch(/last apply warning/)
  expect(await ask('style check reading')).toBe('reading (bundled): ok, 0 errors')
  expect(await ask('style check huge')).toMatch(/^huge \(user\): invalid, 1 error\n {2}error: /)
  expect(await ask('style check nope')).toBe('No style has the id "nope", so nothing changed. Ids: compact, huge, reading.')
})

test('the style list gives the first of several problems, and a fixed reason when an invalid file has none', () => {
  const huge = parseStyleFile('huge', 'huge.json', 'user', style('huge', 'Huge', { Text: { fontSize: 99, lineHeight: 16 } }))

  expect(huge.problems.length).toBe(2)
  expect(styleListText([huge])).toBe('Styles:\n  huge: invalid (user): parts.Text.fontSize must be a number from 11 to 28\nNo style is active.')
  expect(styleListText([{ ...huge, problems: [] }])).toBe('Styles:\n  huge: invalid (user): the file is invalid\nNo style is active.')
})

test('a list marks only the row with the whole active id', () => {
  const styles = stylesOf({ 'read.json': style('read', 'Read'), 'reading.json': style('reading', 'Reading') })

  expect(styleListText(styles, 'read')).toBe('Styles:\n  read: Read, bundled (Active)\n  reading: Reading, bundled')
  expect(styleListText(styles, 'reading')).toBe('Styles:\n  read: Read, bundled\n  reading: Reading, bundled (Active)')
  // `read` is also the end of proofread's id.
  expect(styleListText(stylesOf({ 'proofread.json': style('proofread', 'Proofread'), 'read.json': style('read', 'Read') }), 'read'))
    .toBe('Styles:\n  proofread: Proofread, bundled\n  read: Read, bundled (Active)')
})

test('a style id that is only the start or the end of another finds no style', () => {
  for (const [id, other] of [['read', 'reading'], ['reading', 'read'], ['read', 'proofread']] as const) {
    const styles = stylesOf({ [`${other}.json`]: style(other, 'Other') })

    expect(styleListText(styles, id)).toBe(`Styles:\n  ${other}: Other, bundled\nNo style is active.`)
    expect(activeStyleText(styles, id)).toBe(`Active style: ${id} (not in the style folders).`)
    expect(resolveStyle(id, styles)).toEqual({ line: `The stored style "${id}" is not in the style folders, so no style applied.` })
  }
})

test('style check of every style puts a blank line between the reports', () => {
  expect(styleCheckText(stylesOf(BUNDLED))).toBe('compact (bundled): ok, 0 errors\n\nreading (bundled): ok, 0 errors')
})

test('style check ends with a line for each of the last style warnings', () => {
  expect(styleCheckText(stylesOf(BUNDLED), 'reading', ['first', 'second'])).toBe('reading (bundled): ok, 0 errors\n\nlast apply warning: first\nlast apply warning: second')
})

test('an unknown style with no id is named "off"', () => {
  expect(styleSwitchText(stylesOf(BUNDLED), null, { kind: 'unknown' })).toBe('No style has the id "off", so nothing changed. Ids: compact, reading.')
})

test('with no styles, the list and the check say so and an unknown id lists none', async () => {
  const { text: ask } = await command({ catalogue: catalogueOf(THEME_ENTRIES, []) })

  expect(await ask('style')).toBe('No styles found.\nNo style is active.')
  expect(await ask('style check')).toBe('No styles found.')
  expect(await ask('style check nope')).toBe('No style has the id "nope", so nothing changed. Ids: (none).')
})

test('style check of an invalid file with several problems lists each one and counts them', async () => {
  const { text: ask } = await command({
    catalogue: catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED, { 'huge.json': style('huge', 'Huge', { Text: { fontSize: 99, lineHeight: 16 } }) })),
  })

  expect(await ask('style check huge')).toBe(
    'huge (user): invalid, 2 errors\n  error: parts.Text.fontSize must be a number from 11 to 28\n  error: parts.Text.lineHeight must not be less than fontSize (99)',
  )
})

test('a theme and a style that share an id each list and check on their own', async () => {
  const { text: ask } = await command({
    catalogue: catalogueOf(themesOf({ ...THEMES, 'compact.json': MOCHA.replace('catppuccin-mocha', 'compact') }), stylesOf(BUNDLED)),
  })

  expect(await ask('')).toMatch(/compact: Catppuccin Mocha, dark, bundled/)
  expect(await ask('style')).toMatch(/compact: Compact, bundled/)
  expect(await ask('check compact')).toMatch(/^compact \(bundled\): ok/)
  expect(await ask('style check compact')).toBe('compact (bundled): ok, 0 errors')
})

// The style switch over the memory host: the replies, the `$.theme.set` arguments and the store writes.

const READING_PARTS = { Text: { fontFamily: ['serif'], fontSize: 18 } }
const COMPACT_PARTS = { Text: { fontFamily: ['sans'], fontSize: 12 } }
const SWITCHING: Record<string, string> = {
  'compact.json': style('compact', 'Compact', COMPACT_PARTS),
  'reading.json': style('reading', 'Reading', READING_PARTS),
  'huge.json': style('huge', 'Huge', { Text: { fontSize: 99 } }),
}
const LIGHT = JSON.stringify({ ...lightColors, id: 'ember-light', label: 'Ember Light' })
const TWO_THEMES: Record<string, string> = { ...THEMES, 'ember-light.json': LIGHT }
const lastSet = (seen: { sets: any[] }) => seen.sets[seen.sets.length - 1]
const styleWrites = (seen: { storeSets: { key: string }[] }) => seen.storeSets.filter(write => write.key === 'activeStyleId')

/**
 * An `onSet` for the app refusing the style whose parts are `parts`: it throws `reason` for that
 * style's set only (every set after the first refusal throws `rollbackReason`, when given). The
 * `theme-hub: $.theme.set: ` prefix is the engine's, which names the call in a denied set's
 * error; `step-aside.test.ts` keeps it pinned on the engine.
 */
const refusing = (parts: unknown, reason: string, rollbackReason?: string) => {
  let hasRefused = false

  return (args: ThemeSetArgs) => {
    if (hasRefused && rollbackReason !== undefined) {
      throw new Error(`theme-hub: $.theme.set: ${rollbackReason}`)
    }
    if (args.style !== undefined && JSON.stringify(args.style) === JSON.stringify(parts)) {
      hasRefused = true
      throw new Error(`theme-hub: $.theme.set: ${reason}`)
    }
  }
}

test('/theme-hub style <id> applies the active theme with the style, saves the style id only and writes no file', async () => {
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)) })

  await start()
  const started = lastSet(held)
  const writes = held.terminalWrites.length
  const text = await ask('style reading')

  expect(text).toBe('Switched style to Reading.')
  expect(held.sets.length).toBe(2)
  expect(lastSet(held)).toEqual({ ...started, style: READING_PARTS })
  expect(held.storeSets).toEqual([{ key: 'activeStyleId', value: 'reading', ifVersion: 0 }])
  expect(held.styleStore.value).toBe('reading')
  expect(held.terminalWrites.length).toBe(writes)
  expect(await ask('style')).toBe('Styles:\n  compact: Compact, bundled\n  huge: invalid (bundled): parts.Text.fontSize must be a number from 11 to 28\n  reading: Reading, bundled (Active)')
  expect(await ask('')).toMatch(/\nActive style: Reading \(reading\)\.$/)
})

test('/theme-hub style off applies the theme with no style key, saves null and says style is off', async () => {
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)), storedStyle: 'reading' })

  await start()
  expect(held.sets[0]?.style).toEqual(READING_PARTS)

  const text = await ask('style off')

  expect(text).toBe('Style is off.')
  expect('style' in lastSet(held)).toBe(false)
  expect(styleWrites(held)).toEqual([{ key: 'activeStyleId', value: null, ifVersion: 1 }])
  expect(await ask('')).toMatch(/\nNo style is active\.$/)
  expect(await ask('style')).toMatch(/reading: Reading, bundled\nNo style is active\.$/)
})

test('with the applied messages off, a style switch and style off give a reply with no text, and still apply and save', async () => {
  const { run: answer, held } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)), isAppliedShown: false })

  expect(await answer('style reading')).toEqual({ isTextDisplayOnly: true })
  expect(lastSet(held).style).toEqual(READING_PARTS)
  expect(await answer('style off')).toEqual({ isTextDisplayOnly: true })
  expect('style' in lastSet(held)).toBe(false)
  expect(held.storeSets).toEqual([
    { key: 'activeStyleId', value: 'reading', ifVersion: 0 },
    { key: 'activeStyleId', value: null, ifVersion: 1 },
  ])
})

test('with the applied messages off, a style switch still shows the not-saved line and a refusal', async () => {
  const { text: ask } = await command({
    catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)),
    isAppliedShown: false,
    styleWriteThrows: { reason: 'the store lock timed out' },
  })

  expect(await ask('style reading')).toBe('It is applied in this session but not saved, so new sessions will not use it: the store lock timed out.')
  expect(await ask('style nope')).toBe('No style has the id "nope", so nothing changed. Ids: compact, huge, reading.')
})

test('/theme-hub with no themes ends "No themes found." and then the style line', async () => {
  const { text: ask } = await command({ catalogue: catalogueOf([], stylesOf(BUNDLED)) })

  expect(await ask('')).toBe('No themes found.\nNo style is active.')
})

test('/theme-hub says a stored style that no file has is not in the style folders, where the style list marks nothing', async () => {
  // An unknown stored theme: start applies nothing, so the stored style id is all the lists have.
  const { text: ask, start } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED)), stored: 'no-such-theme', storedStyle: 'ghost' })

  await start()
  expect(await ask('')).toMatch(/\nActive style: ghost \(not in the style folders\)\.$/)
  expect(await ask('style')).toMatch(/reading: Reading, bundled\nNo style is active\.$/)
})

test('/theme-hub style with an unknown id reads no store and sets nothing; an invalid style is refused with its first error', async () => {
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)) })

  await start()
  const sets = held.sets.length
  const reads = held.store.reads + held.styleStore.reads

  expect(await ask('style nope')).toBe('No style has the id "nope", so nothing changed. Ids: compact, huge, reading.')
  expect(await ask('style huge')).toBe('huge.json is invalid, so nothing changed: parts.Text.fontSize must be a number from 11 to 28')
  expect(held.sets.length).toBe(sets)
  expect(held.store.reads + held.styleStore.reads).toBe(reads)
  expect(held.storeSets).toEqual([])
})

test('/theme-hub style with extra words gives the usage line', async () => {
  const { text: ask } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)) })

  expect(await ask('style reading compact')).toBe('/theme-hub style takes one style id, or off, and you gave more. Run /theme-hub style to see the ids.')
})

test('/theme-hub style with a stored theme no file has is refused with the theme\'s reason and saves nothing', async () => {
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)), stored: 'gone' })

  await start()

  expect(await ask('style reading')).toMatch(/^No theme has the id "gone", so the style has no theme to apply with and nothing changed\./)
  expect(held.sets).toEqual([])
  expect(held.storeSets).toEqual([])
})

test('at start the stored style applies with the theme in one set', async ($, on) => {
  const seen = engine(on, { files: THEMES, styleFiles: SWITCHING, storedStyle: 'compact' })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.sets[0].style).toEqual(COMPACT_PARTS)
  expect(seen.sets[0].overrideColorScheme).toBe('dark')
})

test('a bad stored style at start gives the theme with no style key and one log line, and no status line', async ($, on) => {
  const seen = engine(on, { files: THEMES, styleFiles: SWITCHING, storedStyle: 'ghost' })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect('style' in seen.sets[0]).toBe(false)
  // The other transcript line is start's contrast count.
  expect(seen.logs.filter(line => /style/.test(line))).toEqual(['catppuccin-mocha.json: The stored style "ghost" is not in the style folders, so no style applied.'])
  expect(seen.statuses).toEqual([undefined])
  expect(await textOf($, 'style')).toMatch(/No style is active\.$/)
  expect(await textOf($, 'style check')).toMatch(/\n\nlast apply warning: The stored style "ghost" is not in the style folders, so no style applied\.$/)
  expect(await textOf($, 'check')).not.toMatch(/last apply warning/)
})

test('a theme switch applies the new theme with the active style and never writes the style key', async () => {
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(themesOf(TWO_THEMES), stylesOf(SWITCHING)), storedStyle: 'compact' })

  await start()
  const text = await ask('ember-light')

  expect(text).toMatch(/^Switched to Ember Light\./)
  expect(lastSet(held).style).toEqual(COMPACT_PARTS)
  expect(lastSet(held).overrideColorScheme).toBe('light')
  expect(held.storeSets.map(write => write.key)).toEqual(['activeId'])
})

test('a theme switch with a bad stored style carries the line in its reply', async () => {
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(themesOf(TWO_THEMES), stylesOf(SWITCHING)), storedStyle: 42 })

  await start()
  const text = await ask('ember-light')

  expect(text).toMatch(/^Switched to Ember Light\.\nThe stored style 42 is not a style id, so no style applied\./)
  expect('style' in lastSet(held)).toBe(false)
})

test('the app refusing a new style sets the theme again with the old style, saves nothing and replies with the reason', async () => {
  const { text: ask, start, held } = await command({
    catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)),
    storedStyle: 'compact',
    // The `theme-hub: $.theme.set:` prefix is the engine's; step-aside.test.ts keeps it pinned.
    onSet: refusing(READING_PARTS, 'no serif here'),
  })

  await start()
  const text = await ask('style reading')

  expect(text).toBe('The app refused reading.json, so nothing changed: theme-hub: $.theme.set: no serif here')
  expect(held.sets.map(set => set.style)).toEqual([COMPACT_PARTS, READING_PARTS, COMPACT_PARTS])
  expect(held.storeSets).toEqual([])
  expect(await ask('style')).toMatch(/compact: Compact, bundled \(Active\)/)
})

test('a rollback that throws too is named in the reply, and nothing is saved', async () => {
  const { text: ask, start, held } = await command({
    catalogue: catalogueOf(THEME_ENTRIES, stylesOf(SWITCHING)),
    // The `theme-hub: $.theme.set:` prefix is the engine's; step-aside.test.ts keeps it pinned.
    onSet: refusing(READING_PARTS, 'no serif here', 'the app is busy'),
  })

  await start()
  const text = await ask('style reading')

  expect(text).toBe(
    'The app refused reading.json, so nothing changed: theme-hub: $.theme.set: no serif here\nSetting the last style again failed too: theme-hub: $.theme.set: the app is busy',
  )
  expect(held.sets.length).toBe(3)
  expect('style' in lastSet(held)).toBe(false)
  expect(held.storeSets).toEqual([])
})

test('the app refusing the active style on a theme switch: the theme applies bare, the reply warns and the theme is saved', async () => {
  const { text: ask, start, held } = await command({
    catalogue: catalogueOf(themesOf(TWO_THEMES), stylesOf(SWITCHING)),
    storedStyle: 'reading',
    // The `theme-hub: $.theme.set:` prefix is the engine's; step-aside.test.ts keeps it pinned.
    onSet: refusing(READING_PARTS, 'no serif here'),
  })
  const warning = 'The app refused the style, so the theme applied without it: theme-hub: $.theme.set: no serif here'

  await start()
  expect(held.sets.map(set => 'style' in set)).toEqual([true, false])
  expect(held.logs.transcript.filter(line => /style/.test(line))).toEqual([`catppuccin-mocha.json: ${warning}`])

  const text = await ask('ember-light')

  expect(text.startsWith(`Switched to Ember Light.\n${warning}`)).toBe(true)
  expect(held.sets.map(set => 'style' in set)).toEqual([true, false, true, false])
  expect(held.store.value).toBe('ember-light')
  expect((await ask('style check')).endsWith(`last apply warning: ${warning}`)).toBe(true)
})

test('reload says when the active style\'s file changed or is gone, and applies nothing', async () => {
  const mine = (parts: unknown) => stylesOf({}, { 'mine.json': style('mine', 'Mine', parts) })
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(THEME_ENTRIES, mine(READING_PARTS)) })

  await start()
  await ask('style mine')
  const sets = held.sets.length

  expect(await ask('reload')).not.toMatch(/active style/)

  held.catalogue = catalogueOf(THEME_ENTRIES, mine(COMPACT_PARTS))
  expect(await ask('reload')).toMatch(/\nThe active style mine changed on disk\. Reload does not reapply it: run \/theme-hub style mine to apply the change\.$/)

  held.catalogue = catalogueOf(THEME_ENTRIES, [])
  expect(await ask('reload')).toMatch(/\nThe active style mine is gone from the style folders\. The app keeps its look\./)
  expect(held.sets.length).toBe(sets)
})

test('reload ends with the whole "is gone" line of the active style', async () => {
  const { text: ask, start, held } = await command({ catalogue: catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED, { 'mine.json': style('mine', 'Mine') })) })

  await start()
  await ask('style mine')
  held.catalogue = catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED))

  expect(await ask('reload')).toBe(
    [
      'Rescanned the theme and style folders.',
      '  Themes: 1 (1 bundled, 0 user), 0 invalid.',
      '  Styles: 2 (2 bundled, 0 user), 0 invalid.',
      'The active style mine is gone from the style folders. The app keeps its look. Run /theme-hub style <id> to pick another style, or /theme-hub style off.',
    ].join('\n'),
  )
})

test('reload counts themes and styles and applies nothing', async () => {
  const { text: ask, start, held } = await command({
    catalogue: catalogueOf(THEME_ENTRIES, stylesOf(BUNDLED, { 'huge.json': style('huge', 'Huge', { Text: { fontSize: 99 } }) })),
  })

  await start()
  const sets = held.sets.length
  const text = await ask('reload')

  expect(text).toBe(
    [
      'Rescanned the theme and style folders.',
      '  Themes: 1 (1 bundled, 0 user), 0 invalid.',
      '  Styles: 3 (2 bundled, 1 user), 1 invalid.',
    ].join('\n'),
  )
  expect(held.sets.length).toBe(sets)
})

test('with no data folder the style list holds the bundled styles and logs one line naming styles', async ($, on) => {
  const seen = engine(on, { files: THEMES, styleFiles: BUNDLED, dataDir: null })

  const text = await textOf($, 'style')

  expect(text).toMatch(/compact: Compact, bundled/)
  expect(seen.logs).toEqual(['CLAUDE_PLUGIN_DATA is not set, so only the bundled themes and styles were loaded'])
})

test('the command names style in its description and argument hint', async ($, on) => {
  const seen = engine(on, { files: THEMES })

  await $.session.start(START)

  expect(seen.registered[0].description).toMatch(/styles/)
  expect(seen.registered[0].argumentHint).toMatch(/style/)
})
