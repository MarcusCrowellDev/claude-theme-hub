// Tests for tests/script-kit.mjs: what every script test leans on without looking.
// Run: node --test tests/script-kit.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file.

import assert from 'node:assert/strict'
import { existsSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { jsonFile, readJson, runScript, temp } from './script-kit.mjs'

// A script that prints where it runs: its home folder, what that holds, and its working folder.
const where = jsonFile(
  `import { readdirSync } from 'node:fs'
import { homedir } from 'node:os'

console.log(JSON.stringify({ home: homedir(), held: readdirSync(homedir()), cwd: process.cwd() }))
`,
  'where.mjs',
)

/** A run of the script above: what it printed, and the working folder the run answered. */
function whereRuns(options) {
  const result = runScript(where, [], options)

  assert.equal(result.status, 0, result.err)

  return { ...JSON.parse(result.out), answered: result.cwd }
}

// The system can spell one folder two ways, so both sides are resolved.
const assertSameFolder = (path, expected) => assert.equal(realpathSync.native(path), realpathSync.native(expected))

test('a run with no home folder given gets a fresh empty one, and works in the temp folder', () => {
  const first = whereRuns()
  const second = whereRuns()

  assert.deepEqual([first.held, second.held], [[], []])
  assert.notEqual(first.home, second.home)
  assertSameFolder(first.cwd, tmpdir())
  assert.equal(first.answered, tmpdir())
})

test('a run takes the home folder and the working folder the test gives', () => {
  const home = temp()
  const cwd = temp()
  const ran = whereRuns({ home, cwd })

  assertSameFolder(ran.home, home)
  assertSameFolder(ran.cwd, cwd)
  assert.equal(ran.answered, cwd)
})

test('a test file\'s temp folders are removed when its tests end', () => {
  const record = join(temp(), 'made.json')
  // A real test file makes many folders, so this one makes three, over two tests and from both
  // helpers, and records where they are.
  const testFile = jsonFile(
    `import { writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { test } from 'node:test'

import { jsonFile, temp } from '${new URL('./script-kit.mjs', import.meta.url)}'

const made = []

test('makes two temp folders', () => made.push(temp(), dirname(jsonFile({}))))

test('makes a third one', () => {
  made.push(temp())
  writeFileSync(process.argv[2], JSON.stringify(made))
})
`,
    'makes-three.mjs',
  )
  const result = runScript(testFile, [record])

  assert.equal(result.status, 0, result.err + result.out)

  const made = readJson(record)

  assert.equal(new Set(made).size, 3)
  assert.deepEqual(made.filter(path => existsSync(path)), [])
})
