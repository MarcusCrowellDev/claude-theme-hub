import { expect, test } from 'claude-code/testing'

import { dataFolderOf, lookupEntry, parseStyleFile, scanCatalogue } from '../hooks/catalogue'
import { mocha, lightColors } from './fixture'
import { memoryFs } from './fake-fs'
import type { Files } from './fake-fs'

const MOCHA = JSON.stringify(mocha)
const LIGHT = JSON.stringify({ ...lightColors, id: 'ember-light', label: 'Ember Light' })
const MINE = JSON.stringify({ ...mocha, label: 'My Mocha' })
const MY_LIGHT = JSON.stringify({ ...lightColors, id: 'my-light', label: 'My Light' })

const style = (id: string, label: string) =>
  JSON.stringify({ schema: 1, id, label, description: 'A test style.', author: 'Tester', parts: { Text: { fontFamily: ['serif'], fontSize: 16 } } })

const ROOT = '/plugin'
const BUNDLED_DIR = `${ROOT}/bundled-themes`
const BUNDLED_STYLES_DIR = `${ROOT}/bundled-styles`
const DATA = '/data'
const USER_DIR = `${DATA}/themes`
const USER_STYLES_DIR = `${DATA}/styles`

// Listed out of id order, so a scan that does not sort fails.
const BUNDLED: Files = { [BUNDLED_DIR]: { 'ember-light.json': LIGHT, 'catppuccin-mocha.json': MOCHA } }
const STYLES: Files = { [BUNDLED_STYLES_DIR]: { 'compact.json': style('compact', 'Compact'), 'reading.json': style('reading', 'Reading') } }
const BOTH: Files = { ...BUNDLED, ...STYLES }

const idsOf = (entries: readonly { id: string; origin: string }[]) => entries.map(entry => `${entry.id}:${entry.origin}`)

const NOT_SET = 'CLAUDE_PLUGIN_DATA is not set, so only the bundled themes and styles were loaded'

test('scan with a data folder: user themes and styles join the bundled ones, one exists call on each user folder, no notice', async () => {
  const { fs, exists } = memoryFs({ ...BOTH, [USER_DIR]: { 'my-light.json': MY_LIGHT }, [USER_STYLES_DIR]: { 'mine.json': style('mine', 'Mine') } })

  const catalogue = await scanCatalogue(fs, ROOT, async () => DATA)

  expect(idsOf(catalogue.themes)).toEqual(['catppuccin-mocha:bundled', 'ember-light:bundled', 'my-light:user'])
  expect(idsOf(catalogue.styles)).toEqual(['compact:bundled', 'mine:user', 'reading:bundled'])
  expect(catalogue.notice).toBeUndefined()
  expect(exists).toEqual([USER_DIR, USER_STYLES_DIR])
})

// The data folder as the lookup answers it, with the notice each case gives.
const NO_FOLDER: [string, () => Promise<string | undefined>, string][] = [
  ['missing', async () => undefined, NOT_SET],
  ['empty', async () => '', NOT_SET],
  ['non-text', async () => 42 as unknown as string, NOT_SET],
  [
    'a lookup that rejects',
    async () => {
      throw new Error('env broke')
    },
    'could not find the plugin data folder, so only the bundled themes and styles were loaded: env broke',
  ],
]

for (const [label, lookup, notice] of NO_FOLDER) {
  test(`scan with a data folder that is ${label}: bundled themes and styles only, the notice, no folder check`, async () => {
    const { fs, exists } = memoryFs(BOTH)

    const catalogue = await scanCatalogue(fs, ROOT, lookup)

    expect(idsOf(catalogue.themes)).toEqual(['catppuccin-mocha:bundled', 'ember-light:bundled'])
    expect(idsOf(catalogue.styles)).toEqual(['compact:bundled', 'reading:bundled'])
    expect(catalogue.notice).toBe(notice)
    expect(exists).toEqual([])
  })
}

test('dataFolderOf answers a non-empty string and nothing else', () => {
  expect(dataFolderOf('/data')).toBe('/data')
  expect(dataFolderOf('')).toBeUndefined()
  expect(dataFolderOf(undefined)).toBeUndefined()
  expect(dataFolderOf(null)).toBeUndefined()
  expect(dataFolderOf(42)).toBeUndefined()
})

test('scan: each half comes back sorted by id, a user id that sorts first included', async () => {
  const { fs } = memoryFs({
    ...BOTH,
    [USER_DIR]: { 'aaa-first.json': JSON.stringify({ ...lightColors, id: 'aaa-first', label: 'First' }) },
    [USER_STYLES_DIR]: { 'aaa-first.json': style('aaa-first', 'First') },
  })

  const catalogue = await scanCatalogue(fs, ROOT, async () => DATA)

  expect(idsOf(catalogue.themes)).toEqual(['aaa-first:user', 'catppuccin-mocha:bundled', 'ember-light:bundled'])
  expect(idsOf(catalogue.styles)).toEqual(['aaa-first:user', 'compact:bundled', 'reading:bundled'])
})

test('scan: a user file replaces the bundled entry with its id, for themes and styles, even when invalid', async () => {
  const { fs } = memoryFs({
    ...BOTH,
    [USER_DIR]: { 'catppuccin-mocha.json': MINE, 'ember-light.json': '{ nope' },
    [USER_STYLES_DIR]: { 'reading.json': style('reading', 'My Reading'), 'compact.json': '{ nope' },
  })

  const catalogue = await scanCatalogue(fs, ROOT, async () => DATA)

  expect(idsOf(catalogue.themes)).toEqual(['catppuccin-mocha:user', 'ember-light:user'])
  expect(catalogue.themes[0]?.value?.label).toBe('My Mocha')
  expect(catalogue.themes[1]?.value).toBeUndefined()
  expect(catalogue.themes[1]?.problems.length).toBe(1)
  expect(idsOf(catalogue.styles)).toEqual(['compact:user', 'reading:user'])
  expect(catalogue.styles[0]?.value).toBeUndefined()
  expect(catalogue.styles[0]?.problems.length).toBe(1)
  expect(catalogue.styles[1]?.value?.label).toBe('My Reading')
})

test('scan never throws: a listing that rejects is empty, a read that rejects is an invalid entry', async () => {
  const { fs } = memoryFs(
    {
      ...BOTH,
      [USER_DIR]: { 'my-light.json': MY_LIGHT },
      [USER_STYLES_DIR]: { 'mine.json': style('mine', 'Mine'), 'broken.json': style('broken', 'Broken') },
    },
    { list: [BUNDLED_DIR], read: [`${USER_STYLES_DIR}/broken.json`] },
  )

  const catalogue = await scanCatalogue(fs, ROOT, async () => DATA)

  // The bundled themes folder lists as empty; the user theme still loads.
  expect(idsOf(catalogue.themes)).toEqual(['my-light:user'])
  expect(idsOf(catalogue.styles)).toEqual(['broken:user', 'compact:bundled', 'mine:user', 'reading:bundled'])
  const broken = catalogue.styles[0]

  expect(broken?.value).toBeUndefined()
  expect(broken?.problems).toEqual(['cannot read the file: read broke'])
  expect(broken?.signature).toBe('user:unreadable')
  expect(catalogue.notice).toBeUndefined()
})

test('scan: a file that reads as non-text is an invalid entry', async () => {
  const { fs } = memoryFs({ ...BOTH, [BUNDLED_DIR]: { 'catppuccin-mocha.json': undefined } })

  const catalogue = await scanCatalogue(fs, ROOT, async () => undefined)
  const entry = catalogue.themes.find(one => one.id === 'catppuccin-mocha')

  expect(entry?.problems).toEqual(['cannot read the file: the file is not text'])
  expect(entry?.signature).toBe('bundled:unreadable')
})

test('scan: an exists that rejects counts as a missing user folder', async () => {
  const { fs } = memoryFs({ ...BOTH, [USER_DIR]: { 'my-light.json': MY_LIGHT } })

  const catalogue = await scanCatalogue({ ...fs, exists: async () => Promise.reject(new Error('exists broke')) }, ROOT, async () => DATA)

  expect(idsOf(catalogue.themes)).toEqual(['catppuccin-mocha:bundled', 'ember-light:bundled'])
  expect(catalogue.notice).toBeUndefined()
})

test('scan: a style.json in the data folder has no effect and no notice', async () => {
  const withFile = memoryFs({ ...BOTH, [USER_DIR]: { 'my-light.json': MY_LIGHT }, [DATA]: { 'style.json': JSON.stringify({ Text: { fontSize: 18 } }) } })
  const without = memoryFs({ ...BOTH, [USER_DIR]: { 'my-light.json': MY_LIGHT } })

  const a = await scanCatalogue(withFile.fs, ROOT, async () => DATA)
  const b = await scanCatalogue(without.fs, ROOT, async () => DATA)

  expect(a).toEqual(b)
  expect(a.notice).toBeUndefined()
})

test('scan: a user theme with a style key is an invalid entry with the refusal text', async () => {
  const styled = JSON.stringify({ ...mocha, id: 'styled', label: 'Styled', style: { Text: { fontSize: 18 } } })
  const { fs } = memoryFs({ ...BOTH, [USER_DIR]: { 'styled.json': styled } })

  const { themes } = await scanCatalogue(fs, ROOT, async () => DATA)
  const entry = themes.find(one => one.id === 'styled')

  expect(entry?.origin).toBe('user')
  expect(entry?.value).toBeUndefined()
  expect(entry?.problems).toEqual(['style moved out of themes: put it in a style file'])
})

test('style scan: bundled styles, user over bundled, an invalid file kept with its problem, and lookupEntry on each', async () => {
  const { fs } = memoryFs({
    ...BOTH,
    [USER_STYLES_DIR]: { 'reading.json': style('reading', 'My Reading'), 'bad.json': '{ nope', 'wrong.json': style('other', 'Wrong') },
  })
  const { styles } = await scanCatalogue(fs, ROOT, async () => DATA)

  expect(idsOf(styles)).toEqual(['bad:user', 'compact:bundled', 'reading:user', 'wrong:user'])
  expect(styles[2]?.value?.label).toBe('My Reading')
  expect(styles[0]?.value).toBeUndefined()
  expect(styles[0]?.problems.length).toBe(1)
  expect(styles[3]?.problems.join(' ')).toMatch(/id/)
  expect(lookupEntry(styles, 'compact').kind).toBe('valid')
  expect(lookupEntry(styles, 'bad').kind).toBe('invalid')
  expect(lookupEntry(styles, 'nope').kind).toBe('unknown')
  // Part of an id, or an id with more after it, is not the id.
  expect(lookupEntry(styles, 'compac').kind).toBe('unknown')
  expect(lookupEntry(styles, 'ompact').kind).toBe('unknown')
  expect(lookupEntry(styles, 'compact-2').kind).toBe('unknown')
})

test('scan: a user file with the text of the bundled file it replaces has another signature, for themes and styles', async () => {
  const bundled = await scanCatalogue(memoryFs(BOTH).fs, ROOT, async () => DATA)
  const copied = await scanCatalogue(
    memoryFs({ ...BOTH, [USER_DIR]: { 'ember-light.json': LIGHT }, [USER_STYLES_DIR]: { 'compact.json': style('compact', 'Compact') } }).fs,
    ROOT,
    async () => DATA,
  )

  expect(idsOf(copied.themes)).toEqual(['catppuccin-mocha:bundled', 'ember-light:user'])
  expect(copied.themes[0]?.signature).toBe(bundled.themes[0]?.signature)
  expect(copied.themes[1]?.signature).not.toBe(bundled.themes[1]?.signature)
  expect(idsOf(copied.styles)).toEqual(['compact:user', 'reading:bundled'])
  expect(copied.styles[0]?.signature).not.toBe(bundled.styles[0]?.signature)
  expect(copied.styles[1]?.signature).toBe(bundled.styles[1]?.signature)
})

test('theme scan: lookupEntry answers the valid or invalid entry with that id, and unknown for an id no file has', async () => {
  const { fs } = memoryFs({ ...BOTH, [USER_DIR]: { 'wrong.json': '{ nope' } })
  const { themes } = await scanCatalogue(fs, ROOT, async () => DATA)

  expect(idsOf(themes)).toEqual(['catppuccin-mocha:bundled', 'ember-light:bundled', 'wrong:user'])
  expect(lookupEntry(themes, 'catppuccin-mocha')).toEqual({ kind: 'valid', entry: themes[0] })
  expect(lookupEntry(themes, 'wrong')).toEqual({ kind: 'invalid', entry: themes[2] })
  expect(lookupEntry(themes, 'nope')).toEqual({ kind: 'unknown' })
})

test('parseStyleFile: a file that is not JSON has the parse problem and no value', () => {
  const entry = parseStyleFile('bad', 'bad.json', 'user', '{ nope')

  expect(entry.value).toBeUndefined()
  expect(entry.problems.length).toBe(1)
  // The reason after the colon is the JavaScript engine's, so only the opening is matched.
  expect(entry.problems[0]).toMatch(/^not valid JSON: /)
})

test('style scan: a style and a theme with one id do not meet', async () => {
  const { fs } = memoryFs({ ...BOTH, [BUNDLED_DIR]: { ...BUNDLED[BUNDLED_DIR], 'compact.json': MOCHA } })
  const { themes, styles } = await scanCatalogue(fs, ROOT, async () => undefined)

  expect(idsOf(styles)).toEqual(['compact:bundled', 'reading:bundled'])
  expect(idsOf(themes)).toEqual(['catppuccin-mocha:bundled', 'compact:bundled', 'ember-light:bundled'])
})

test('style scan: a missing user styles folder is skipped without a notice', async () => {
  const { fs } = memoryFs(BOTH)
  const catalogue = await scanCatalogue(fs, ROOT, async () => DATA)

  expect(idsOf(catalogue.styles)).toEqual(['compact:bundled', 'reading:bundled'])
  expect(catalogue.notice).toBeUndefined()
})
