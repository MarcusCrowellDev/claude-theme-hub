// What the tests of Import and Convert share: the short call that builds importTheme's input from
// a theme of the fixture library. What every script test shares is in script-kit.mjs. It holds no
// tests, and its name keeps it out of both runners.

import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { library, readJson } from './script-kit.mjs'

/** Every folder of the fixture library that holds a theme by this name, one per family at most. */
const foldersOf = name =>
  readdirSync(join(library, 'themes'))
    .map(family => join(library, 'themes', family, name))
    .filter(path => existsSync(path))

/**
 * What `importTheme` takes, for the fixture library's theme `name` under its own name as the id.
 * `terminal` is `undefined` when the theme has no terminal file, and `isInLibrary` looks in the
 * fixture library. `changes` replaces any part of the input, with `undefined` too. Each call
 * reads the files again, so a test may change what it gets.
 */
export function importInput(name, changes = {}) {
  const folders = foldersOf(name)

  assert.equal(folders.length, 1, `the fixture library holds one theme named ${name}`)
  const [folder] = folders
  const registerPath = join(folder, 'hooks', 'register.ts')
  const terminalPath = join(folder, 'themes', `${name}.json`)

  return {
    name,
    id: name,
    manifest: readJson(join(folder, '.claude-plugin', 'plugin.json')),
    register: { path: registerPath, text: readFileSync(registerPath, 'utf8') },
    terminal: existsSync(terminalPath) ? readJson(terminalPath) : undefined,
    isInLibrary: other => foldersOf(other).length === 1,
    ...changes,
  }
}
