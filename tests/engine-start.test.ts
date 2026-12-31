import { expect, test } from 'claude-code/testing'

import { START, mocha, engine } from './fixture'

const MOCHA = JSON.stringify(mocha)

test('first run: one theme.set with the 101 slots of catppuccin-mocha, dark', async ($, on) => {
  const seen = engine(on, { files: { 'catppuccin-mocha.json': MOCHA } })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  const call = seen.sets[0]
  expect(call.overrideColorScheme).toBe('dark')
  expect(call.colors.v).toBe(1)
  expect(call.colors.id).toBe('catppuccin-mocha')
  expect(call.colors.label).toBe('Catppuccin Mocha')
  expect(Object.keys(call.colors.inputs)).toEqual(['dark'])
  expect(Object.keys(call.colors.inputs.dark).length).toBe(101)
  // The mocha theme has no codeTheme and no contrast: the keys stay out, never undefined.
  expect('codeTheme' in call.colors).toBe(false)
  expect('contrast' in call.colors).toBe(false)
  expect(seen.statuses).toEqual([undefined])
})

test('with no data folder, start logs the no-data-folder line once', async ($, on) => {
  const seen = engine(on, { files: { 'catppuccin-mocha.json': MOCHA }, stored: 'catppuccin-mocha', dataDir: null })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.logs.filter(line => line.startsWith('CLAUDE_PLUGIN_DATA is not set'))).toEqual([
    'CLAUDE_PLUGIN_DATA is not set, so only the bundled themes and styles were loaded',
  ])
})

test('codeTheme becomes { dark: name } and contrast passes through', async ($, on) => {
  const withCode = { ...mocha, codeTheme: 'nord', contrast: 'more' }
  const seen = engine(on, { files: { 'catppuccin-mocha.json': JSON.stringify(withCode) } })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.sets[0].colors.codeTheme).toEqual({ dark: 'nord' })
  expect(seen.sets[0].colors.contrast).toBe('more')
})

test('the theme file is missing: nothing applied, a status line names the file', async ($, on) => {
  const seen = engine(on, { files: {} })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)
  expect(seen.statuses[0]).toMatch(/catppuccin-mocha\.json/)
  expect(seen.statuses[0]).toMatch(/not found/)
  expect(seen.logs.some(line => line === seen.statuses[0])).toBe(true)
})

test('the theme file is invalid: nothing applied, the status line names the file and the problem', async ($, on) => {
  const broken = { ...mocha, computed: { ...mocha.computed, 'gray-0': 'not-a-color' } }
  const seen = engine(on, { files: { 'catppuccin-mocha.json': JSON.stringify(broken) } })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses.length).toBe(1)
  expect(seen.statuses[0]).toMatch(/catppuccin-mocha\.json/)
  expect(seen.statuses[0]).toMatch(/gray-0/)
  expect(seen.logs.some(line => line === seen.statuses[0])).toBe(true)
})

test('a file that is not JSON is invalid too', async ($, on) => {
  const seen = engine(on, { files: { 'catppuccin-mocha.json': '{ nope' } })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses[0]).toMatch(/catppuccin-mocha\.json.*JSON/)
})

test('a theme the host would refuse is invalid: unreadable text paints nothing', async ($, on) => {
  // Every slot one gray: text on surface is under 3:1, so Desktop won't paint it.
  const flat = Object.fromEntries(Object.keys(mocha.computed).map(name => [name, '#808080']))
  const seen = engine(on, { files: { 'catppuccin-mocha.json': JSON.stringify({ ...mocha, computed: flat }) } })

  await $.session.start(START)

  expect(seen.sets.length).toBe(0)
  expect(seen.statuses[0]).toMatch(/catppuccin-mocha\.json/)
  expect(seen.statuses[0]).toMatch(/Desktop won't paint/)
})

test('isDrawn: false at session start is normal and warns about nothing', async ($, on) => {
  const seen = engine(on, {
    files: { 'catppuccin-mocha.json': MOCHA },
    answer: { isDrawn: false, reason: 'no attached desktop or mobile client draws themes yet' },
  })

  await $.session.start(START)

  expect(seen.sets.length).toBe(1)
  expect(seen.statuses).toEqual([undefined])
  // The sample theme has contrast warnings, so a summary line is logged; none of it is about isDrawn.
  expect(seen.logs.every(line => /contrast warning/.test(line))).toBe(true)
  expect(seen.logs.join(' ')).not.toMatch(/isDrawn|no attached/)
})

test('theme-hub never calls theme.clear or config.set', async ($, on) => {
  const good = engine(on, { files: { 'catppuccin-mocha.json': MOCHA } })
  await $.session.start(START)

  expect(good.clears).toBe(0)
  expect(good.configSets).toBe(0)
})

test('theme-hub never calls theme.clear or config.set when the theme is missing', async ($, on) => {
  const bad = engine(on, { files: {} })
  await $.session.start(START)

  expect(bad.clears).toBe(0)
  expect(bad.configSets).toBe(0)
})
