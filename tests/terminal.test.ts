import { expect, mock, test } from 'claude-code/testing'

import { configDirFromData, terminalFileText, writeTerminalFile } from '../hooks/terminal'
import { checkThemeFile } from '../hooks/theme-schema'
import type { Setup } from './fixture'
import { START, darkColors, mocha, engine, lightColors } from './fixture'

// A data folder shaped like the real one, so the config folder is found above it.
const DATA = '/home/x/.claude/plugins/data/theme-hub-marcusmods'
const FILE = '/home/x/.claude/themes/theme-hub.json'

const WITH_BLOCK = JSON.stringify({ ...mocha, terminal: { base: 'dark', overrides: { claude: '#89b971', promptBorder: '#89b971' } } })
// No terminal block: a light theme, so the plain base must be `light`.
const NO_BLOCK_LIGHT = JSON.stringify({ ...lightColors, id: 'ember-light', label: 'Ember Light' })
const NO_BLOCK_DARK = JSON.stringify({ ...darkColors, id: 'plain-dark', label: 'Plain Dark' })
const FILES: Setup['files'] = { 'catppuccin-mocha.json': WITH_BLOCK, 'ember-light.json': NO_BLOCK_LIGHT, 'plain-dark.json': NO_BLOCK_DARK }
const BASE: Setup = { files: FILES, dataDir: DATA }

// The stub engine puts a drive letter and backslashes on a path, so paths are compared folded.
const norm = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
const run = ($: any, args: string) => $.command.run({ command: 'theme-hub', args })
const last = (seen: { written: { text: string }[] }) => {
  const entry = seen.written[seen.written.length - 1]
  if (entry === undefined) throw new Error('no file was written')
  return JSON.parse(entry.text)
}

test('the file for a theme with a terminal block carries that block, named theme-hub', () => {
  const file = JSON.parse(terminalFileText({ mode: 'dark', terminal: { base: 'dark-ansi', overrides: { claude: '#112233' } } }))

  expect(file).toEqual({ name: 'theme-hub', base: 'dark-ansi', overrides: { claude: '#112233' } })
})

test('the file for a theme without one sets the base to its mode, with no overrides', () => {
  expect(JSON.parse(terminalFileText({ mode: 'light' }))).toEqual({ name: 'theme-hub', base: 'light', overrides: {} })
  expect(JSON.parse(terminalFileText({ mode: 'dark' }))).toEqual({ name: 'theme-hub', base: 'dark', overrides: {} })
})

test('configDirFromData finds the config folder above the data folder', () => {
  expect(configDirFromData('C:\\Users\\x\\.claude\\plugins\\data\\theme-hub-marcusmods')).toBe('C:\\Users\\x\\.claude')
  expect(configDirFromData('/home/x/.claude/plugins/data/theme-hub-marcusmods/')).toBe('/home/x/.claude')
  expect(configDirFromData('/somewhere/else')).toBeUndefined()
})

test('the schema accepts the six CLI bases and refuses any other', () => {
  const check = (base: string) => checkThemeFile({ ...lightColors, id: 'plain', terminal: { base, overrides: {} } }, 'plain').join(' ')

  for (const base of ['dark', 'light', 'dark-daltonized', 'light-daltonized', 'dark-ansi', 'light-ansi']) {
    expect(check(base)).toBe('')
  }
  expect(check('solarized')).toMatch(/terminal\.base must be one of/)
  expect(check('')).toMatch(/terminal\.base must be one of/)
})

test('session start writes the file from the applied theme, with its terminal block', async ($, on) => {
  const seen = engine(on, BASE)

  await $.session.start(START)

  expect(seen.written.map(w => norm(w.path))).toEqual([FILE])
  expect(last(seen)).toEqual({ name: 'theme-hub', base: 'dark', overrides: { claude: '#89b971', promptBorder: '#89b971' } })
})

test('a stored theme with no terminal block writes the plain base of its mode', async ($, on) => {
  const seen = engine(on, { ...BASE, stored: 'ember-light' })

  await $.session.start(START)

  expect(last(seen)).toEqual({ name: 'theme-hub', base: 'light', overrides: {} })
})

test('a switch writes the file after the store write, for a theme with a block and one without', async ($, on) => {
  const seen = engine(on, BASE)

  await $.session.start(START)
  await run($, 'ember-light')
  expect(seen.storeSets.length).toBe(1)
  expect(last(seen)).toEqual({ name: 'theme-hub', base: 'light', overrides: {} })

  await run($, 'catppuccin-mocha')
  expect(last(seen).overrides).toEqual({ claude: '#89b971', promptBorder: '#89b971' })
  expect(seen.written.length).toBe(3)
})

test('a new themes folder adds the restart line to the switch reply and the start log, an old one does not', async ($, on) => {
  const fresh = engine(on, BASE)

  await $.session.start(START)
  expect(fresh.logs.filter(line => /needs one restart/.test(line)).length).toBe(1)
  expect((await run($, 'ember-light')).text).toMatch(/needs one restart before \/theme lists theme-hub/)
})

test('an existing themes folder gives no restart line', async ($, on) => {
  const seen = engine(on, { ...BASE, terminalFolderExists: true })

  await $.session.start(START)
  expect(seen.logs.filter(line => /restart/.test(line))).toEqual([])
  expect((await run($, 'ember-light')).text).not.toMatch(/restart/)
})

test('a failed write at a switch is a warning in the reply, and the switch stands', async ($, on) => {
  const seen = engine(on, { ...BASE, terminalWriteThrows: 'EISDIR: a folder is in the way' })

  await $.session.start(START)
  const reply = (await run($, 'ember-light')).text as string

  expect(reply).toMatch(/Switched to Ember Light/)
  expect(reply).toMatch(/Warning: the terminal theme file was not written.*EISDIR/)
  expect(seen.sets.length).toBe(2)
  expect(seen.store.value).toBe('ember-light')
})

test('a failed write at session start logs a warning and the theme is still applied', async ($, on) => {
  const seen = engine(on, { ...BASE, terminalWriteThrows: 'EACCES' })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.logs.join('\n')).toMatch(/terminal theme file was not written.*EACCES/)
})

test('a data folder with no config folder above it writes nothing and logs to debug', async ($, on) => {
  const seen = engine(on, { ...BASE, dataDir: '/data' })

  await $.session.start(START)

  expect(seen.writes).toEqual([])
  expect(seen.debugLogs.join('\n')).toMatch(/config folder is not above the data folder/)
  expect(seen.logs.join('\n')).not.toMatch(/terminal/)
  expect(seen.sets.length).toBe(1)
})

test('no write on a refused switch: unknown, invalid, or a theme the app refuses', async ($, on) => {
  const seen = engine(on, { ...BASE, files: { ...FILES, 'broken.json': '{"schema":1}' } })

  await $.session.start(START)
  const before = seen.written.length

  await run($, 'nope')
  await run($, 'broken')
  expect(seen.written.length).toBe(before)

})

test('no write when the app refuses the theme', async ($, on) => {
  const seen = engine(on, { ...BASE, setThrows: 'no' })

  await $.session.start(START)
  await run($, 'ember-light')
  expect(seen.written.length).toBe(0)
})

test('no write when the store write does not set', async ($, on) => {
  const seen = engine(on, { ...BASE, rivalWrites: 5 })

  await $.session.start(START)
  const before = seen.written.length

  const reply = (await run($, 'ember-light')).text as string

  expect(reply).toMatch(/not saved/)
  expect(seen.written.length).toBe(before)
})

test('no write at a stepped-aside start', async ($, on) => {
  const seen = engine(on, BASE)

  on('state.get', () => ({ value: { value: { plugin: 'other-mod', action: 'set' }, version: 1 } }))
  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.writes).toEqual([])
})

test('a poll reapply writes no file', async ($, on) => {
  const clock = mock.clock(on)
  const seen = engine(on, BASE)

  await $.session.start(START)
  const before = seen.written.length

  seen.otherSession('ember-light')
  await clock.advance(10000)

  expect(seen.sets.length).toBe(2)
  expect(seen.written.length).toBe(before)
})

test('theme-hub never calls config.set and writes no settings.json', async ($, on) => {
  const seen = engine(on, BASE)

  await $.session.start(START)
  await run($, 'ember-light')
  await run($, 'catppuccin-mocha')

  expect(seen.configSets).toBe(0)
  expect(seen.writes.filter(path => /settings\.json$/.test(path))).toEqual([])
  expect(seen.writes.every(path => norm(path) === FILE)).toBe(true)
})

test('the writer finds the config folder from the data folder, not from HOME', async () => {
  const calls: string[] = []
  const result = await writeTerminalFile(
    {
      dataDir: async () => 'C:\\Users\\x\\.claude\\plugins\\data\\theme-hub-marcusmods',
      exists: async path => {
        calls.push(`exists ${path}`)

        return true
      },
      write: async path => {
        calls.push(`write ${path}`)
      },
    },
    { mode: 'dark' },
  )

  expect(result).toEqual({ kind: 'written', path: 'C:\\Users\\x\\.claude/themes/theme-hub.json', isNewFolder: false })
  expect(calls).toEqual(['exists C:\\Users\\x\\.claude/themes', 'write C:\\Users\\x\\.claude/themes/theme-hub.json'])
})

// The writer takes the data-folder rule from the catalogue module: a lookup that answers no text skips, a lookup that rejects fails.
const NOT_SET_REASON = 'CLAUDE_PLUGIN_DATA is not set, so the Claude config folder is unknown'
const untouched = { exists: async () => true, write: async () => undefined }

for (const [label, dataDir] of [
  ['undefined', async () => undefined],
  ['empty', async () => ''],
  ['not text', async () => 42 as unknown as string],
] as const) {
  test(`the writer skips with the not-set reason when the data folder lookup answers ${label}`, async () => {
    const result = await writeTerminalFile({ dataDir, ...untouched }, { mode: 'dark' })

    expect(result).toEqual({ kind: 'skipped', reason: NOT_SET_REASON })
  })
}

test('the writer fails, and does not throw, when the data folder lookup rejects', async () => {
  const dataDir = async (): Promise<string | undefined> => {
    throw new Error('env broke')
  }

  const result = await writeTerminalFile({ dataDir, ...untouched }, { mode: 'dark' })

  expect(result).toEqual({ kind: 'failed', reason: 'env broke' })
})
