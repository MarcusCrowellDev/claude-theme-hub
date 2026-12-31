import { expect, test } from 'claude-code/testing'

import { parseThemeFile, scanCatalogue } from '../hooks/catalogue'
import type { ThemeEntry } from '../hooks/catalogue'
import { checkText, parseArgs, reloadText, suggestionRows } from '../hooks/command-text'
import { memoryFs } from './fake-fs'
import { START, mocha, engine, lightColors } from './fixture'
import { COMPACT, READING, STYLES, catalogueOf, command } from './session-kit'

const MOCHA = JSON.stringify(mocha)
const LIGHT = JSON.stringify({ ...lightColors, id: 'ember-light', label: 'Ember Light' })
const BUNDLED: Record<string, string> = { 'catppuccin-mocha.json': MOCHA, 'ember-light.json': LIGHT }

/** The catalogue the engine's scan answers: `user` files over the bundled files of the same id, sorted by id, with the `notice` when given. */
const scanned = (user: Record<string, string> = {}, notice?: string) => {
  const merged = new Map<string, ThemeEntry>()

  for (const [origin, files] of [['bundled', BUNDLED], ['user', user]] as const) {
    for (const [file, text] of Object.entries(files)) {
      const id = file.replace(/\.json$/, '')

      merged.set(id, parseThemeFile(id, file, origin, text))
    }
  }

  return catalogueOf([...merged.values()].sort((a, b) => (a.id < b.id ? -1 : 1)), [], notice)
}

// A user copy of a bundled theme, with a new label so a test can tell the two apart.
const MINE = JSON.stringify({ ...mocha, label: 'My Mocha' })
// A user theme with its own id, whose text is the light theme's colors.
const MY_LIGHT = JSON.stringify({ ...lightColors, id: 'my-light', label: 'My Light' })
// Light colors with muted text just under 4.5:1: valid, and it adds contrast warnings.
const LOW_CONTRAST = JSON.stringify({
  ...lightColors,
  id: 'low',
  label: 'Low',
  colors: { ...(lightColors.colors as Record<string, unknown>), 'text-muted': '#6a707c' },
})

const run = ($: any, args: string) => $.command.run({ command: 'theme-hub', args })
const textOf = async ($: any, args: string): Promise<string> => (await run($, args)).text as string

test('a user theme joins the list and is marked user', async () => {
  const { text: ask } = await command({ catalogue: scanned({ 'my-light.json': MY_LIGHT }) })

  const text = await ask('')

  expect(text).toMatch(/my-light: My Light, light, user/)
  expect(text).toMatch(/ember-light: Ember Light, light, bundled/)
})

test('a user theme with a bundled id replaces it and is marked user', async ($, on) => {
  const seen = engine(on, { files: BUNDLED, userFiles: { 'catppuccin-mocha.json': MINE } })

  const text = await textOf($, '')

  expect(text).toMatch(/catppuccin-mocha: My Mocha, dark, user/)
  expect(text).not.toMatch(/catppuccin-mocha: Catppuccin Mocha/)
  expect(text.match(/catppuccin-mocha:/g)?.length).toBe(1)
  expect(seen.writes).toEqual([])
})

test('a user theme switches through the same path as a bundled one', async () => {
  const { text: ask, held } = await command({ catalogue: scanned({ 'my-light.json': MY_LIGHT }) })

  const text = await ask('my-light')

  expect(text).toMatch(/Switched to My Light\./)
  expect(held.sets.length).toBe(1)
  expect(held.sets[0]?.overrideColorScheme).toBe('light')
  expect(held.sets[0]?.colors?.id).toBe('my-light')
})

test('session start applies a stored user theme', async ($, on) => {
  const seen = engine(on, { files: BUNDLED, userFiles: { 'my-light.json': MY_LIGHT }, stored: 'my-light' })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.sets[0].colors.id).toBe('my-light')
  expect(seen.statuses.filter(text => text !== undefined)).toEqual([])
})

test('an invalid user file with a bundled id still wins: listed invalid, refused, and the bundled theme does not step in', async () => {
  const { text: ask, held } = await command({ catalogue: scanned({ 'catppuccin-mocha.json': '{ nope' }) })

  const list = await ask('')

  expect(list).toMatch(/catppuccin-mocha: invalid \(user\)/)
  expect(list).not.toMatch(/Catppuccin Mocha/)

  const refusal = await ask('catppuccin-mocha')

  expect(refusal).toMatch(/catppuccin-mocha\.json is invalid, so nothing changed/)
  expect(held.sets).toEqual([])
  expect(held.storeSets).toEqual([])
})

test('startup with an invalid user file under the active id applies nothing and names the file', async ($, on) => {
  const seen = engine(on, { files: BUNDLED, userFiles: { 'catppuccin-mocha.json': '{ nope' } })

  await $.session.start(START)

  expect(seen.sets).toEqual([])
  expect(seen.statuses[0]).toMatch(/catppuccin-mocha\.json invalid/)
})

test('an invalid user file does not stop the other themes from loading', async ($, on) => {
  engine(on, { files: BUNDLED, userFiles: { 'bad.json': '[]', 'unreadable.json': null, 'my-light.json': MY_LIGHT } })

  const text = await textOf($, '')

  expect(text).toMatch(/bad: invalid \(user\)/)
  expect(text).toMatch(/unreadable: invalid \(user\): cannot read the file/)
  expect(text).toMatch(/my-light: My Light/)
  expect(text).toMatch(/ember-light: Ember Light/)
})

test('a JSON value that is not an object comes back as problems, never as a throw', () => {
  for (const text of ['null', '[]', '"x"', '42', 'true', '{}']) {
    const entry = parseThemeFile('x', 'x.json', 'user', text)

    expect(entry.value).toBeUndefined()
    expect(entry.problems.length).toBeGreaterThan(0)
  }
})

test('files that are not .json, and folders, are ignored in the user folder', async ($, on) => {
  engine(on, { files: BUNDLED, userFiles: { 'notes.txt': 'hello', 'my-light.json': MY_LIGHT } })

  const text = await textOf($, '')

  expect(text).not.toMatch(/notes/)
  expect(text).toMatch(/my-light/)
})

test('a missing themes folder means zero user themes, and nothing is written', async ($, on) => {
  const seen = engine(on, { files: BUNDLED })

  const text = await textOf($, '')

  expect(text).toMatch(/catppuccin-mocha: Catppuccin Mocha, dark, bundled/)
  expect(text).not.toMatch(/user/)
  // The stub engine may turn / into \\, so compare with the separators folded.
  expect(seen.exists.map(path => path.replaceAll('\\', '/'))).toEqual([expect.stringMatching(/\/data\/themes$/), expect.stringMatching(/\/data\/styles$/)])
  expect(seen.writes).toEqual([])
})

test('a missing CLAUDE_PLUGIN_DATA loads the bundled themes and writes a log line', async ($, on) => {
  const seen = engine(on, { files: BUNDLED, dataDir: null, userFiles: { 'my-light.json': MY_LIGHT } })

  const text = await textOf($, '')

  expect(text).toMatch(/ember-light/)
  expect(text).not.toMatch(/my-light/)
  expect(seen.logs.some(line => /CLAUDE_PLUGIN_DATA is not set/.test(line))).toBe(true)
  expect(seen.writes).toEqual([])
})

// Every verb branch of `command.run`, usage included: each makes the one scan, so each logs the line once.
const NO_DATA_FOLDER_LINE = 'CLAUDE_PLUGIN_DATA is not set, so only the bundled themes and styles were loaded'
const VERB_ARGS: Record<string, string> = {
  'the usage reply': 'check a b',
  'list': '',
  'check': 'check',
  'reload': 'reload',
  'style list': 'style',
  'style check': 'style check',
  'style switch': 'style reading',
  'theme switch': 'ember-light',
}

for (const [name, args] of Object.entries(VERB_ARGS)) {
  test(`with no data folder ${name} logs the line once, with no start before it`, async () => {
    const { text, held } = await command({ catalogue: scanned({}, NO_DATA_FOLDER_LINE) })

    await text(args)

    expect(held.logs.transcript).toEqual([NO_DATA_FOLDER_LINE])
  })
}

test('a hookEnv that rejects loads the bundled themes and writes a log line', async ($, on) => {
  const seen = engine(on, { files: BUNDLED, hookEnvThrows: 'no data folder', userFiles: { 'my-light.json': MY_LIGHT } })

  const text = await textOf($, '')

  expect(text).toMatch(/ember-light/)
  expect(text).not.toMatch(/my-light/)
  expect(seen.logs.some(line => /no data folder/.test(line))).toBe(true)
})

test('the user folder is read by absolute path inside CLAUDE_PLUGIN_DATA', async ($, on) => {
  const seen = engine(on, { files: BUNDLED, dataDir: '/home/me/data', userFiles: {} })

  await textOf($, '')

  // The engine makes a path absolute in the system's own form: on Windows, with a drive and backslashes.
  expect(seen.exists.map(path => path.replaceAll('\\', '/').replace(/^[A-Z]:/i, ''))).toEqual(['/home/me/data/themes', '/home/me/data/styles'])
})

test('reload picks up a new file with no restart and reports the counts', async () => {
  const { text: ask, held } = await command({ catalogue: scanned() })

  expect(await ask('reload')).toMatch(/Themes: 2 \(2 bundled, 0 user\), 0 invalid/)

  // The files change on disk: the next scan answers a new catalogue.
  held.catalogue = scanned({ 'my-light.json': MY_LIGHT, 'bad.json': '{ nope' })

  const text = await ask('reload')

  expect(text).toMatch(/Themes: 4 \(2 bundled, 2 user\), 1 invalid/)
  expect(await ask('')).toMatch(/my-light: My Light/)
})

test('reload does not reapply the theme and says so when the active theme file changed', async () => {
  const { text: ask, held, start } = await command({ catalogue: scanned({ 'catppuccin-mocha.json': MINE }) })

  await start()
  held.sets.length = 0

  expect(await ask('reload')).not.toMatch(/changed on disk/)

  held.catalogue = scanned({ 'catppuccin-mocha.json': JSON.stringify({ ...mocha, label: 'My Mocha 2' }) })

  const text = await ask('reload')

  expect(text).toMatch(/catppuccin-mocha changed on disk/)
  expect(text).toMatch(/does not reapply/)
  expect(held.sets).toEqual([])
  expect(held.storeSets).toEqual([])
})

test('reload says the active theme changed when its user file is deleted and a bundled theme takes the id', async () => {
  const { text: ask, held, start } = await command({ catalogue: scanned({ 'catppuccin-mocha.json': MINE }) })

  await start()
  held.catalogue = scanned()

  expect(await ask('reload')).toMatch(/catppuccin-mocha changed on disk/)
})

test('reload ends with the whole "changed on disk" line of the active theme', async () => {
  const { text: ask, held, start } = await command({ catalogue: scanned({ 'my-light.json': MY_LIGHT }) })

  await start()
  await ask('my-light')
  held.catalogue = scanned({ 'my-light.json': MY_LIGHT.replace('My Light', 'My Light 2') })

  expect(await ask('reload')).toBe(
    [
      'Rescanned the theme and style folders.',
      '  Themes: 3 (2 bundled, 1 user), 0 invalid.',
      '  Styles: 0 (0 bundled, 0 user), 0 invalid.',
      'The active theme my-light changed on disk. Reload does not reapply it: run /theme-hub my-light to apply the change.',
    ].join('\n'),
  )
})

test('reload has no line on the active theme until the session has both its id and its signature', () => {
  const counts = 'Rescanned the theme and style folders.\n  Themes: 3 (1 bundled, 2 user), 1 invalid.\n  Styles: 0 (0 bundled, 0 user), 0 invalid.'

  expect(reloadText(ENTRIES, { appliedId: undefined, appliedSignature: 'old', appliedStyle: undefined }, [])).toBe(counts)
  expect(reloadText(ENTRIES, { appliedId: 'my-light', appliedSignature: undefined, appliedStyle: undefined }, [])).toBe(counts)
})

test('reload compares the whole id and the whole signature of the active theme', () => {
  const lastLine = (appliedId: string, appliedSignature: string) =>
    reloadText(ENTRIES, { appliedId, appliedSignature, appliedStyle: undefined }, []).split('\n').at(-1)
  const signature = ENTRIES[2]!.signature

  // `my` is only the start of my-light's id, and my-light only the start of `my-light-2`.
  expect(lastLine('my', signature)).toMatch(/^The active theme my is gone from the theme folders\./)
  expect(lastLine('my-light-2', signature)).toMatch(/^The active theme my-light-2 is gone from the theme folders\./)
  // `light` is only the end of my-light's id.
  expect(lastLine('light', signature)).toMatch(/^The active theme light is gone from the theme folders\./)
  // The file gained text at its end, then lost some, then gained some at its start.
  expect(lastLine('my-light', signature.slice(0, -1))).toMatch(/^The active theme my-light changed on disk\./)
  expect(lastLine('my-light', `${signature} `)).toMatch(/^The active theme my-light changed on disk\./)
  expect(lastLine('my-light', signature.slice(1))).toMatch(/^The active theme my-light changed on disk\./)
  expect(lastLine('my-light', signature)).toMatch(/^ {2}Styles: /)
})

test('reload says the active theme is gone, and does not suggest its id, when no file has it', async () => {
  const low = JSON.stringify({ ...mocha, id: 'low', label: 'Low' })
  const { text: ask, held, start } = await command({ catalogue: scanned({ 'low.json': low }) })

  await start()
  await ask('low')
  held.sets.length = 0
  held.catalogue = scanned()

  const text = await ask('reload')

  expect(text).toMatch(/The active theme low is gone from the theme folders\. The app keeps its look\./)
  expect(text).toMatch(/Run \/theme-hub <id> to pick another theme\./)
  expect(text).not.toMatch(/changed on disk/)
  expect(text).not.toMatch(/\/theme-hub low/)
  expect(held.sets).toEqual([])
})

test('check for all lists every error and warning per theme, and applies nothing', async ($, on) => {
  const seen = engine(on, {
    files: { ...BUNDLED, 'broken.json': JSON.stringify({ ...mocha, id: 'broken', computed: { ...mocha.computed, 'gray-0': 'nope' } }) },
    userFiles: { 'low.json': LOW_CONTRAST },
  })

  const text = await textOf($, 'check')

  expect(text).toMatch(/^broken \(bundled\): invalid, 1 error, 0 warnings\n  error: computed\.gray-0/m)
  expect(text).toMatch(/error: .*gray-0/)
  expect(text).toMatch(/^ember-light \(bundled\): ok with warnings, 0 errors, \d+ warnings/m)
  expect(text).toMatch(/^low \(user\): ok with warnings, 0 errors, \d+ warnings/m)
  expect(text).toMatch(/warning: /)
  expect(seen.sets).toEqual([])
  expect(seen.storeSets).toEqual([])
  expect(seen.clears).toBe(0)
})

test('check <id> checks one theme only', async () => {
  const { text: ask } = await command({ catalogue: scanned({ 'low.json': LOW_CONTRAST }) })

  const text = await ask('check low')

  expect(text).toMatch(/^low \(user\): ok/)
  expect(text).not.toMatch(/ember-light/)
  expect(text).not.toMatch(/catppuccin-mocha/)
})

// The colors of tests\fixtures\clean-dark.json: no contrast warnings.
const CLEAN_COLORS = {
  'surface-0': '#0d0d0d',
  'surface-1': '#1c1c1c',
  'surface-2': '#1e1e1e',
  'surface-3': '#1e1e1e',
  'text-primary': '#ffffff',
  'text-secondary': '#e6e6e6',
  'text-muted': '#cccccc',
  accent: '#6bc8b6',
  danger: '#f7ec89',
  success: '#84d389',
  warning: '#e3f48e',
  pro: '#ef6da1',
}
const cleanTheme = (id: string, extra: Record<string, unknown>, colors: Record<string, string> = CLEAN_COLORS): string =>
  JSON.stringify({ schema: 1, id, label: id, mode: 'dark', description: 'A test theme.', author: 'Tests', contrast: 'more', colors, ...extra })
// A bubble pair under 3:1 (tests\fixtures\bubbles-low.json): the theme's only warning.
const BUBBLES_LOW = cleanTheme('bubbles-low', { bubbles: { 'bg-user-message': '#303030', 'text-user-message': '#383838' } })
// Secondary and muted text near the surfaces (the colors of tests\fixtures\wont-paint.json): the theme won't paint.
// It also carries the low bubble pair, so the check has a warning line to put after the errors.
const WONT_PAINT = cleanTheme('wont-paint', { bubbles: { 'bg-user-message': '#303030', 'text-user-message': '#383838' } }, { ...CLEAN_COLORS, 'text-secondary': '#2a3242', 'text-muted': '#232a38' })

test('check of a theme with a low bubble pair says "ok with warnings" and shows the bubble line', async () => {
  const { text: ask } = await command({ catalogue: scanned({ 'bubbles-low.json': BUBBLES_LOW }) })

  const text = await ask('check bubbles-low')

  expect(text).toMatch(/^bubbles-low \(user\): ok with warnings, 0 errors, 1 warning\n/)
  expect(text).toMatch(/\n  warning: .*is 1\.\d\d:1, under 3:1/)
})

test('check of a theme that won\'t paint lists every won\'t-paint line as an error, before the warning lines', async () => {
  const { text: ask } = await command({ catalogue: scanned({ 'wont-paint.json': WONT_PAINT }) })

  const lines = (await ask('check wont-paint')).split('\n')
  const errors = lines.filter(line => line.startsWith('  error: '))
  const warnings = lines.filter(line => line.startsWith('  warning: '))

  expect(lines[0]).toBe(`wont-paint (user): invalid, ${errors.length} errors, ${warnings.length} warning${warnings.length === 1 ? '' : 's'}`)
  expect(errors.length).toBeGreaterThan(1)
  expect(errors.every(line => line.startsWith("  error: Desktop won't paint"))).toBe(true)
  expect(warnings.length).toBeGreaterThan(0)
  expect(lines.slice(1, 1 + errors.length)).toEqual(errors)
  expect(lines.lastIndexOf(errors[errors.length - 1] as string)).toBeLessThan(lines.indexOf(warnings[0] as string))
})

test('with contrast warnings hidden, check shows no warning line and no warning count, and still shows every error', async () => {
  const catalogue = scanned({ 'low.json': LOW_CONTRAST, 'wont-paint.json': WONT_PAINT, 'two.json': JSON.stringify({ ...mocha, id: 'two', label: '', description: 4 }) })
  const { text: shown } = await command({ catalogue })
  const { text: hidden } = await command({ catalogue, isContrastShown: false })

  expect(await shown('check low')).toMatch(/^low \(user\): ok with warnings, 0 errors, \d+ warnings\n  warning: /)
  expect(await hidden('check low')).toBe('low (user): ok, 0 errors')
  expect(await hidden('check two')).toBe('two (user): invalid, 2 errors\n  error: label must be 1 to 64 characters\n  error: description must be a string')

  // This theme has errors and a warning: the errors stay, in order.
  const errors = (await shown('check wont-paint')).split('\n').filter(line => line.startsWith('  error: '))

  expect(await hidden('check wont-paint')).toBe([`wont-paint (user): invalid, ${errors.length} errors`, ...errors].join('\n'))
})

test('check and the list show the byte order mark message for a file that starts with a mark', async () => {
  const { text: ask } = await command({ catalogue: scanned({ 'bom-light.json': `\u{FEFF}${LIGHT}` }) })

  const message = 'not valid JSON: the file starts with a byte order mark; save it as UTF-8 without BOM'

  expect(await ask('check bom-light')).toBe(`bom-light (user): invalid, 1 error, 0 warnings\n  error: ${message}`)
  expect(await ask('')).toMatch(new RegExp(`bom-light: invalid \\(user\\): ${message}`))
})

test('check of an invalid user file lists its problems', async () => {
  const { text: ask } = await command({ catalogue: scanned({ 'bad.json': '{ nope' }) })

  expect(await ask('check bad')).toMatch(/^bad \(user\): invalid, 1 error, 0 warnings\n  error: not valid JSON/)
})

test('check of an invalid user file with several problems lists each one and counts them', async () => {
  const { text: ask } = await command({ catalogue: scanned({ 'two.json': JSON.stringify({ ...mocha, id: 'two', label: '', description: 4 }) }) })

  expect(await ask('check two')).toBe('two (user): invalid, 2 errors, 0 warnings\n  error: label must be 1 to 64 characters\n  error: description must be a string')
})

test('check of an unknown id names the ids and changes nothing', async () => {
  const { text: ask, held } = await command({ catalogue: scanned() })

  const text = await ask('check nope')

  expect(text).toMatch(/No theme has the id "nope"/)
  expect(text).toMatch(/catppuccin-mocha, ember-light/)
  expect(held.sets).toEqual([])
})

test('an unknown theme id gets the same whole line from check and from a switch', async () => {
  const { text: ask } = await command({ catalogue: scanned() })
  const line = 'No theme has the id "nope", so nothing changed. Ids: catppuccin-mocha, ember-light.'

  expect(await ask('check nope')).toBe(line)
  expect(await ask('nope')).toBe(line)
  // The start of an id, or an id with more after it, is not the id.
  expect(await ask('check ember')).toBe('No theme has the id "ember", so nothing changed. Ids: catppuccin-mocha, ember-light.')
  expect(await ask('check ember-light-2')).toBe('No theme has the id "ember-light-2", so nothing changed. Ids: catppuccin-mocha, ember-light.')
})

test('an unknown theme id beside one theme names that one id', () => {
  expect(checkText(ENTRIES.slice(1, 2), 'nope')).toBe('No theme has the id "nope", so nothing changed. Ids: ember-light.')
})

test('with no themes, check says so and an unknown id lists none', async () => {
  const { text: ask } = await command({ catalogue: catalogueOf([], []) })

  expect(await ask('check')).toBe('No themes found.')
  expect(await ask('check nope')).toBe('No theme has the id "nope", so nothing changed. Ids: (none).')
})

test('check, reload and usage replies are display-only text', async ($, on) => {
  engine(on, { files: BUNDLED })

  for (const args of ['check', 'check catppuccin-mocha', 'check nope', 'reload', 'reload now', 'check a b']) {
    const result = await run($, args)

    expect(typeof result.text).toBe('string')
    expect(result.isTextDisplayOnly).toBe(true)
    expect(result.context).toBeUndefined()
  }
})

test('parseArgs reads check and reload', () => {
  expect(parseArgs('reload')).toEqual({ kind: 'reload' })
  expect(parseArgs(' check ')).toEqual({ kind: 'check', id: undefined })
  expect(parseArgs('check x')).toEqual({ kind: 'check', id: 'x' })
  expect(parseArgs('reload x').kind).toBe('usage')
  expect(parseArgs('check x y').kind).toBe('usage')
})

test('checkText on entries applies nothing and answers text', () => {
  const entry: ThemeEntry = parseThemeFile('catppuccin-mocha', 'catppuccin-mocha.json', 'bundled', MOCHA)

  expect(checkText([entry], 'catppuccin-mocha')).toMatch(/^catppuccin-mocha \(bundled\): ok/)
})

test('checkText on a user theme with a style key shows the refusal line, for one id and for all', () => {
  const styled = parseThemeFile('styled', 'styled.json', 'user', JSON.stringify({ ...mocha, id: 'styled', label: 'Styled', style: { Text: { fontSize: 18 } } }))
  const refusal = '  error: style moved out of themes: put it in a style file'

  expect(checkText([styled], 'styled')).toBe(`styled (user): invalid, 1 error, 0 warnings\n${refusal}`)
  expect(checkText([styled])).toContain(refusal)
})

// The suggestion builder. A test can't fire prompt.autocomplete, so it is called directly.
// Sorted by id, as the scan answers them: the suggestion builder no longer sorts.
const ENTRIES: ThemeEntry[] = [
  parseThemeFile('bad', 'bad.json', 'user', '{ nope'),
  parseThemeFile('ember-light', 'ember-light.json', 'bundled', LIGHT),
  parseThemeFile('my-light', 'my-light.json', 'user', MY_LIGHT),
]
const textsFor = (text: string, token: string): string[] => suggestionRows(ENTRIES, text, token, text.length - token.length, []).map(row => row.text)

test('suggestions after /theme-hub offer ids, check and reload, with label and description', () => {
  const rows = suggestionRows(ENTRIES, '/theme-hub e', 'e', 11, [])

  expect(rows.map(row => row.text)).toEqual(['ember-light'])
  expect(rows[0]?.label).toBe('ember-light')
  expect(rows[0]?.description).toBe('Ember Light, light, bundled')
  expect(textsFor('/theme-hub ', 'x').length).toBe(0)
  expect(suggestionRows(ENTRIES, '/theme-hub ', '', 11, []).map(row => row.text)).toEqual(['bad', 'ember-light', 'my-light', 'check', 'reload', 'style'])
  expect(textsFor('/theme-hub r', 'r')).toEqual(['reload'])
  expect(suggestionRows(ENTRIES, '/theme-hub b', 'b', 11, [])[0]?.description).toMatch(/^invalid \(user\)/)
})

test('suggestions after check offer ids only', () => {
  expect(suggestionRows(ENTRIES, '/theme-hub check ', '', 17, []).map(row => row.text)).toEqual(['bad', 'ember-light', 'my-light'])
  expect(textsFor('/theme-hub check m', 'm')).toEqual(['my-light'])
})

test('suggestions after style offer check, off and the style ids; after style check, the ids', () => {
  const rows = (text: string, token: string) => suggestionRows(ENTRIES, text, token, text.length - token.length, [COMPACT, READING]).map(row => row.text)

  expect(rows('/theme-hub s', 's')).toEqual(['style'])
  expect(rows('/theme-hub style ', '')).toEqual(['check', 'off', 'compact', 'reading'])
  expect(rows('/theme-hub style o', 'o')).toEqual(['off'])
  expect(suggestionRows(ENTRIES, '/theme-hub style o', 'o', 17, []).find(row => row.text === 'off')?.description).toBe('Turn the style off')
  expect(rows('/theme-hub style r', 'r')).toEqual(['reading'])
  expect(rows('/theme-hub style check ', '')).toEqual(['compact', 'reading'])
  expect(rows('/theme-hub style check c', 'c')).toEqual(['compact'])
  expect(rows('/theme-hub style compact x', 'x')).toEqual([])
  // An empty token matches every row, so these show that none is offered.
  expect(rows('/theme-hub style compact ', '')).toEqual([])
  expect(rows('/theme-hub check check ', '')).toEqual([])
  expect(rows('/theme-hub style check compact ', '')).toEqual([])
  // Without style entries the rows still offer check and off.
  expect(suggestionRows(ENTRIES, '/theme-hub style ', '', 17, []).map(row => row.text)).toEqual(['check', 'off'])
})

test('suggestions after style and after style check describe a valid style and an invalid one', () => {
  const styleRows = [
    { text: 'compact', label: 'compact', description: 'Compact, bundled' },
    { text: 'huge', label: 'huge', description: 'invalid (user): parts.Text.fontSize must be a number from 11 to 28' },
    { text: 'reading', label: 'reading', description: 'Reading, bundled' },
  ]

  expect(suggestionRows(ENTRIES, '/theme-hub style ', '', 17, STYLES)).toEqual([
    { text: 'check', label: 'check', description: 'List every problem in one style or all, without switching' },
    { text: 'off', label: 'off', description: 'Turn the style off' },
    ...styleRows,
  ])
  expect(suggestionRows(ENTRIES, '/theme-hub style check ', '', 23, STYLES)).toEqual(styleRows)
})

test('suggestions describe every theme and every subcommand word', () => {
  const themeRows = [
    { text: 'ember-light', label: 'ember-light', description: 'Ember Light, light, bundled' },
    { text: 'my-light', label: 'my-light', description: 'My Light, light, user' },
  ]

  expect(suggestionRows(ENTRIES.slice(1), '/theme-hub ', '', 11, [])).toEqual([
    ...themeRows,
    { text: 'check', label: 'check', description: 'List every problem in one theme or all, without switching' },
    { text: 'reload', label: 'reload', description: 'Rescan the theme and style folders' },
    { text: 'style', label: 'style', description: 'List the styles, switch, turn off or check them' },
  ])
  expect(suggestionRows(ENTRIES.slice(1), '/theme-hub check ', '', 17, [])).toEqual(themeRows)
})

test('suggestions stay silent for other text, the command word itself and a third word', () => {
  expect(suggestionRows(ENTRIES, '/theme-hubx e', 'e', 12, [])).toEqual([])
  expect(suggestionRows(ENTRIES, '/other e', 'e', 7, [])).toEqual([])
  expect(suggestionRows(ENTRIES, '/theme-hub', '/theme-hub', 0, [])).toEqual([])
  expect(suggestionRows(ENTRIES, 'say /theme-hub e', 'e', 15, [])).toEqual([])
  // The cursor at the start of the line: the token is empty and lies before the command word.
  expect(suggestionRows(ENTRIES, '/theme-hub e', '', 0, [])).toEqual([])
  expect(textsFor('/theme-hub ember-light m', 'm')).toEqual([])
  expect(textsFor('/theme-hub check ember-light m', 'm')).toEqual([])
  // An empty token matches every row, so these show that none is offered.
  expect(textsFor('/theme-hub ember-light ', '')).toEqual([])
  expect(textsFor('/theme-hub reload ', '')).toEqual([])
})

test('suggestions match the start of an id in any case', () => {
  const loud = parseThemeFile('Loud', 'Loud.json', 'user', '{ nope')

  expect(textsFor('/theme-hub E', 'E')).toEqual(['ember-light'])
  expect(suggestionRows([loud], '/theme-hub l', 'l', 11, []).map(row => row.text)).toEqual(['Loud'])
})

test('the catalogue merge: user over bundled, sorted by id, a missing folder skipped', async () => {
  const { fs } = memoryFs({
    '/plugin/bundled-themes': { 'a.json': MOCHA.replace('catppuccin-mocha', 'a'), 'z.json': MOCHA.replace('catppuccin-mocha', 'z') },
    '/data/themes': { 'a.json': '{ nope' },
  })
  const merged = (await scanCatalogue(fs, '/plugin', async () => '/data')).themes

  expect(merged.map(entry => `${entry.id}:${entry.origin}`)).toEqual(['a:user', 'z:bundled'])
  expect(merged[0]?.value).toBeUndefined()
  expect((await scanCatalogue(fs, '/plugin', async () => '/gone')).themes.map(entry => entry.origin)).toEqual(['bundled', 'bundled'])
})
