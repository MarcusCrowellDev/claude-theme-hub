// Makes a test's own temp file or folder unreadable, on every system.
// Test-only: the .test.mjs files import it.

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'

const isWindows = process.platform === 'win32'

/** The test option that skips a test of something only Windows has. */
export const WINDOWS_ONLY = { skip: !isWindows && 'Windows only' }

/** How the system's reason starts when a read is denied: the first on Windows, the second elsewhere. */
export const DENIED = /^(EPERM|EACCES)/

function icacls(...args) {
  const result = spawnSync('icacls', args, { encoding: 'utf8' })

  assert.equal(result.status, 0, `icacls ${args.join(' ')}: ${result.error ?? result.stdout + result.stderr}`)
}

/**
 * Runs `body` while the current user is denied `rights` on `path`: "(R)" stops a read of a
 * file, "(RD)" a listing of a folder. Off Windows, taking the read permission away does both.
 * The deny is lifted before this returns, so that the test's cleanup can delete `path`.
 */
export function withDenied(path, rights, body) {
  const user = userInfo().username
  const { mode } = statSync(path)

  if (isWindows) {
    icacls(path, '/deny', `${user}:${rights}`)
  } else {
    chmodSync(path, mode & ~0o444)
  }
  try {
    return body()
  } finally {
    if (isWindows) {
      icacls(path, '/remove:d', user)
    } else {
      chmodSync(path, mode)
    }
  }
}

/** Whether a deny stops this account. It doesn't stop root, or the administrator that GitHub runs tests as on Windows. */
function canBeDenied() {
  const folder = mkdtempSync(join(tmpdir(), 'theme-hub-deny-'))
  const file = join(folder, 'probe.txt')

  writeFileSync(file, '')
  try {
    return withDenied(file, '(R)', () => {
      try {
        readFileSync(file)

        return false
      } catch {
        return true
      }
    })
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** The test option that skips a test which needs an unreadable file, for an account that can read every file. */
export const NEEDS_DENY = { skip: !canBeDenied() && 'this account can read files that it is denied' }
