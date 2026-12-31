// Makes a test's own temp file or folder unreadable, which chmod does not do on Windows.
// Test-only: the .test.mjs files import it.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { userInfo } from 'node:os'

/** The test option that skips a test which needs icacls. */
export const WINDOWS_ONLY = { skip: process.platform !== 'win32' && 'icacls is Windows only' }

function icacls(...args) {
  const result = spawnSync('icacls', args, { encoding: 'utf8' })

  assert.equal(result.status, 0, `icacls ${args.join(' ')}: ${result.error ?? result.stdout + result.stderr}`)
}

/**
 * Runs `body` while the current user is denied `rights` on `path`: "(R)" stops a read of a
 * file, "(RD)" a listing of a folder. The deny is lifted before this returns, so that the
 * test's cleanup can delete `path`.
 */
export function withDenied(path, rights, body) {
  const user = userInfo().username

  icacls(path, '/deny', `${user}:${rights}`)
  try {
    return body()
  } finally {
    icacls(path, '/remove:d', user)
  }
}
