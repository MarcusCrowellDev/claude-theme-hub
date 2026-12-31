// The in-memory host's own levers, which other tests lean on.

import { expect, test } from 'claude-code/testing'

import { reloadText } from '../hooks/command-text'

import { memoryHost } from './memory-host'

test('memory host: a once fail throws only the first time', async () => {
  const { host } = memoryHost({ publishThrows: { reason: 'busy', once: true } })
  let thrown = 0

  for (let i = 0; i < 2; i += 1) {
    try {
      await host.publish(null)
    } catch {
      thrown += 1
    }
  }
  expect(thrown).toBe(1)
})

test('memory host: a set that throws once, and the set and scan callbacks', async () => {
  let setCalls = 0
  let scanCalls = 0
  const { host, held } = memoryHost({
    setThrows: { reason: 'set refused', once: true },
    onSet: () => {
      setCalls += 1
    },
    onScan: () => {
      scanCalls += 1
    },
  })
  let message = ''

  try {
    await host.setTheme({ overrideColorScheme: 'dark' })
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }
  await host.setTheme({ overrideColorScheme: 'dark' })
  expect(message).toBe('set refused')
  expect(held.sets.length).toBe(2)
  expect(setCalls).toBe(2)
  await host.scan()
  await host.scan()
  expect(held.scans).toBe(2)
  expect(scanCalls).toBe(2)
})

test('memory host: the one scan counts, answers the setup\'s catalogue as the same object and logs nothing; reload text takes its styles', async () => {
  const catalogue = { themes: [], styles: [], notice: 'styles line' }
  const { host, held } = memoryHost({ catalogue })

  expect(await host.scan()).toBe(catalogue)
  expect(held.catalogue).toBe(catalogue)
  expect(await memoryHost().host.scan()).toEqual({ themes: [], styles: [] })
  expect(held.scans).toBe(1)
  expect(held.logs.transcript).toEqual([])
  expect(reloadText([], { appliedId: undefined, appliedSignature: undefined, appliedStyle: undefined }, (await host.scan()).styles)).toMatch(/Styles: 0 \(0 bundled, 0 user\), 0 invalid/)
})

test('memory host: held.storeSets logs a landed write, a rival-clashed write and a throwing write', async () => {
  const landed = memoryHost({ stored: 'a' })

  await landed.host.writeActive('b', 1)
  expect(landed.held.storeSets).toEqual([{ key: 'activeId', value: 'b', ifVersion: 1 }])
  expect(landed.held.store.value).toBe('b')

  const clashed = memoryHost({ stored: 'a', rivalWrites: 1 })
  const refused = await clashed.host.writeActive('b', 1)

  expect(refused.isSet).toBe(false)
  expect(clashed.held.storeSets).toEqual([{ key: 'activeId', value: 'b', ifVersion: 1 }])

  const throwing = memoryHost({ stored: 'a', styleWriteThrows: { reason: 'store down' } })
  let message = ''

  try {
    await throwing.host.writeActiveStyle('reading', 1)
  } catch (error) {
    message = error instanceof Error ? error.message : String(error)
  }
  expect(message).toBe('store down')
  expect(throwing.held.storeSets).toEqual([{ key: 'activeStyleId', value: 'reading', ifVersion: 1 }])
})

test('memory host: setTheme answers the setup\'s answer, and { isDrawn: false } by default', async () => {
  const given = { isDrawn: true, requestId: 'r1' }

  expect(await memoryHost({ answer: given }).host.setTheme({ overrideColorScheme: 'dark' })).toBe(given)
  expect(await memoryHost().host.setTheme({ overrideColorScheme: 'dark' })).toEqual({ isDrawn: false })
})
