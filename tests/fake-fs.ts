// A fake set of engine file calls for the scan's tests; test-only. It answers from a map of
// folders to file names and texts, and records every `exists` call.

import type { EngineFs } from '../hooks/catalogue'

/** Folder path to file name to text. An `undefined` text is a file that reads back as non-text. */
export type Files = Record<string, Record<string, string | undefined>>

/** Paths to fail on: a folder whose listing rejects, a file whose read rejects. */
export type Fails = { list?: readonly string[]; read?: readonly string[] }

/**
 * `exists` is true for a folder in the map. `list` rejects for a folder not in the map or named
 * in `fails.list`; `read` rejects for a path named in `fails.read` and answers `undefined` for
 * a file not in the map.
 */
export function memoryFs(folders: Files, fails: Fails = {}): { fs: EngineFs; exists: string[] } {
  const exists: string[] = []
  const fs: EngineFs = {
    exists: async path => {
      exists.push(path)

      return path in folders
    },
    list: async path => {
      if (!(path in folders) || (fails.list ?? []).includes(path)) {
        throw new Error('no such folder')
      }

      return Object.keys(folders[path] ?? {}).map(name => ({ name, kind: 'file' }))
    },
    read: async path => {
      if ((fails.read ?? []).includes(path)) {
        throw new Error('read broke')
      }
      const slash = path.lastIndexOf('/')
      const name = path.slice(slash + 1)

      return folders[path.slice(0, slash)]?.[name]
    },
  }

  return { fs, exists }
}
