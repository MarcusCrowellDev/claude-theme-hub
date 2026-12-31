// The catalogue: finds theme files and style files, parses them and runs their checks.
// Pure logic: the one scan takes the engine's file calls (`EngineFs`) and nothing else.

import { errorText } from './error-text.js'
import type { StyleFile } from './style-schema.js'
import { checkStyleDocument } from './style-verdict.js'
import { checkThemeFile } from './theme-schema.js'
import type { ThemeFile } from './theme-schema.js'
import { parseThemeText } from './theme-verdict.js'

// Where a theme came from: the plugin folder, or the person's own data folder.
export type ThemeOrigin = 'bundled' | 'user'

/** One theme or one style in the catalogue, as its file stands, valid or not. `T` is its kind's parsed file. */
export type Entry<T> = {
  /** The file name without `.json`. */
  id: string
  /** The file name, with `.json`. */
  file: string
  origin: ThemeOrigin
  /** Changes whenever the file's text or readability does; reload compares it. */
  signature: string
  /** The parsed file, present when the file is valid. */
  value?: T
  /** Empty when the file is valid; else why it is not. */
  problems: string[]
}
export type ValidEntry<T> = Entry<T> & { value: T }
export type ThemeEntry = Entry<ThemeFile>
export type StyleEntry = Entry<StyleFile>

/** Why an invalid entry is invalid: its first problem. */
export const firstProblem = (entry: Pick<Entry<unknown>, 'problems'>): string => entry.problems[0] ?? 'the file is invalid'

/** The engine's file calls that the scan makes. */
export type EngineFs = {
  exists: (path: string) => Promise<boolean>
  list: (path: string) => Promise<readonly { name: string; kind: string }[]>
  read: (path: string) => Promise<unknown>
}

type ParseFile<T> = (id: string, file: string, origin: ThemeOrigin, text: string) => Entry<T>

/** A kind's file parser: the parse step, then that kind's schema check. */
const parserOf = <T>(check: (value: unknown, id: string) => string[]): ParseFile<T> => (id, file, origin, text) => {
  const entry = { id, file, origin, signature: `${origin}:${text}` }
  const parsed = parseThemeText(text)

  if ('error' in parsed) {
    return { ...entry, problems: [parsed.error] }
  }
  const problems = check(parsed.value, id)

  return problems.length === 0 ? { ...entry, value: parsed.value as T, problems } : { ...entry, problems }
}

/** Parses and checks one theme file's text. */
export const parseThemeFile = parserOf<ThemeFile>(checkThemeFile)

/** Parses and checks one style file's text. */
export const parseStyleFile = parserOf<StyleFile>(checkStyleDocument)

/** Reads every `.json` file in a folder; one entry each, valid or not. Never throws. */
async function walkFolder<T>(fs: EngineFs, dir: string, origin: ThemeOrigin, parse: ParseFile<T>): Promise<Entry<T>[]> {
  let names: string[]

  try {
    names = (await fs.list(dir)).filter(entry => entry.kind === 'file').map(entry => entry.name)
  } catch {
    names = []
  }

  return Promise.all(
    names
      .filter(name => name.endsWith('.json'))
      .sort()
      .map(async file => {
        const id = file.slice(0, -'.json'.length)

        try {
          const text = await fs.read(`${dir}/${file}`)

          if (typeof text !== 'string') {
            throw new Error('the file is not text')
          }

          return parse(id, file, origin, text)
        } catch (error) {
          // An unreadable entry has no parsed value.
          return { id, file, origin, signature: `${origin}:unreadable`, problems: [`cannot read the file: ${errorText(error)}`] }
        }
      }),
  )
}

/**
 * One kind's entries: the bundled folder, then the user folder when there is one and it
 * exists (an `exists` that throws counts as missing). A user file replaces the bundled entry
 * with its id even when the user file is invalid: the person's file is the one they meant.
 * Sorted by id.
 */
async function walkKind<T>(fs: EngineFs, bundledDir: string, userDir: string | undefined, parse: ParseFile<T>): Promise<Entry<T>[]> {
  const merged = new Map<string, Entry<T>>()

  for (const entry of await walkFolder(fs, bundledDir, 'bundled', parse)) {
    merged.set(entry.id, entry)
  }
  if (userDir !== undefined && (await folderExists(fs, userDir))) {
    for (const entry of await walkFolder(fs, userDir, 'user', parse)) {
      merged.set(entry.id, entry)
    }
  }

  return [...merged.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

async function folderExists(fs: EngineFs, dir: string): Promise<boolean> {
  try {
    return await fs.exists(dir)
  } catch {
    return false
  }
}

/**
 * The data folder rule: the value when it is a non-empty string, else `undefined`. The scan
 * and the terminal write both ask it, so "is there a data folder" has one answer.
 */
export function dataFolderOf(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

/** Everything on disk: the themes and the styles, each sorted by id, and a notice for the transcript. */
export type Catalogue = {
  themes: ThemeEntry[]
  styles: StyleEntry[]
  /** The no-data-folder line as finished text; absent when the data folder was found. */
  notice?: string
}

/**
 * The catalogue as it is on disk now, read on every call: the bundled themes, the user themes,
 * the bundled styles, the user styles, one after another. The user folders sit under `themes`
 * and `styles` in the data folder. No data folder (a missing, empty or non-text value, or a
 * lookup that rejects) means bundled only, with the reason in `notice`. Never throws and never
 * logs: a folder that can't be listed is empty, a file that can't be read is an invalid entry,
 * and a lookup that rejects gives the second notice. Runs only the parse step and the schema
 * check, no color check. Writes nothing.
 */
export async function scanCatalogue(fs: EngineFs, pluginRoot: string, dataFolder: () => Promise<string | undefined>): Promise<Catalogue> {
  let data: string | undefined
  let notice: string | undefined

  try {
    data = dataFolderOf(await dataFolder())

    if (data === undefined) {
      notice = 'CLAUDE_PLUGIN_DATA is not set, so only the bundled themes and styles were loaded'
    }
  } catch (error) {
    notice = `could not find the plugin data folder, so only the bundled themes and styles were loaded: ${errorText(error)}`
  }
  // Bundled folders are `bundled-themes` and `bundled-styles` under `pluginRoot`.
  const walk = <T>(folder: 'themes' | 'styles', parse: ParseFile<T>) =>
    walkKind(fs, `${pluginRoot}/bundled-${folder}`, data === undefined ? undefined : `${data}/${folder}`, parse)
  const themes = await walk('themes', parseThemeFile)
  const styles = await walk('styles', parseStyleFile)

  return notice === undefined ? { themes, styles } : { themes, styles, notice }
}

/** The file a theme id names, as warnings show it: the id with `.json`. */
export const themeFileName = (id: string): string => `${id}.json`

/** A lookup by id that tells an unknown id from an invalid file. */
export type EntryLookup<T> = { kind: 'unknown' } | { kind: 'invalid'; entry: Entry<T> } | { kind: 'valid'; entry: ValidEntry<T> }

export function lookupEntry<T>(entries: readonly Entry<T>[], id: string): EntryLookup<T> {
  const entry = entries.find(one => one.id === id)

  if (entry === undefined) {
    return { kind: 'unknown' }
  }

  return entry.value === undefined ? { kind: 'invalid', entry } : { kind: 'valid', entry: entry as ValidEntry<T> }
}
