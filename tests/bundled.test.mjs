// Tests of the files that ship with the mod: the bundled themes and the bundled styles.
// Run: node --test tests/bundled.test.mjs
// `claude plugin test` runs only *.test.ts and *.test.tsx, so it skips this file. That the
// themes pass the Validator is in validate-theme.test.mjs.

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { bundled, bundledDir, files, readJson, runScript } from './script-kit.mjs'

const inMod = path => fileURLToPath(new URL(`../${path}`, import.meta.url))
const THEMES = files(bundledDir).map(name => readJson(bundled(name)))

test('the default theme in hooks/session.ts is a bundled theme', () => {
  const id = /^const DEFAULT_THEME_ID = '([^']+)'$/m.exec(readFileSync(inMod('hooks/session.ts'), 'utf8'))?.[1]

  assert.ok(THEMES.some(theme => theme.id === id), id)
})

test('every bundled theme is a library import under its library name, and has terminal colors', () => {
  for (const { id, source, computed, terminal } of THEMES) {
    assert.match(source, new RegExp(`^claude-themes-library/${id}@\\d+\\.\\d+\\.\\d+$`), id)
    assert.ok(computed !== undefined && terminal !== undefined, id)
  }
})

test('the notices name every bundled theme file', () => {
  const notices = readFileSync(inMod('THIRD_PARTY_NOTICES.md'), 'utf8')

  for (const { id } of THEMES) {
    assert.ok(notices.includes(`\`${id}.json\``), id)
  }
})

test('every bundled style passes the style Validator, and there is at least one', () => {
  assert.ok(files(inMod('bundled-styles')).length > 0)
  const result = runScript(inMod('scripts/validate-style.mjs'), [inMod('bundled-styles')])

  assert.equal(result.status, 0, result.out)
})
