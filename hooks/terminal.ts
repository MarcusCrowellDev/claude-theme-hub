// The terminal file: theme-hub owns ~/.claude/themes/theme-hub.json, in the CLI theme
// format (name, base, overrides). The builder is pure; the writer takes lambdas, so a
// test and the hooks module share one path. theme-hub never writes a settings file.

import { dataFolderOf } from './catalogue.js'
import { errorText } from './error-text.js'
import type { ThemeFile } from './theme-schema.js'

/** The file name, and the `name` the CLI picker shows for it. */
export const TERMINAL_FILE = 'theme-hub.json'
export const TERMINAL_NAME = 'theme-hub'

/** One line, shown once, when the themes folder was new. */
export const RESTART_LINE = 'The CLI needs one restart before /theme lists theme-hub. After it, pick "theme-hub" in /theme once; later switches repaint the terminal live.'

/**
 * The Claude config folder, from the plugin data folder (`<config>/plugins/data/<id>`).
 * Undefined when the path has another shape.
 */
export function configDirFromData(dataDir: string): string | undefined {
  const match = /^(.*)[\\/]plugins[\\/]data[\\/][^\\/]+[\\/]?$/.exec(dataDir)

  return match === null ? undefined : match[1]
}

/** The file text: the theme's terminal block, or its mode as the base with no overrides. */
export function terminalFileText(theme: Pick<ThemeFile, 'mode' | 'terminal'>): string {
  const block = theme.terminal
  const file = {
    name: TERMINAL_NAME,
    base: block === undefined ? theme.mode : block.base,
    overrides: block === undefined ? {} : { ...block.overrides },
  }

  return `${JSON.stringify(file, null, 2)}\n`
}

/** The engine calls behind the writer. */
export type TerminalDeps = {
  /** `CLAUDE_PLUGIN_DATA`, or undefined when it is not set. May reject. */
  dataDir: () => Promise<string | undefined>
  exists: (path: string) => Promise<boolean>
  write: (path: string, text: string) => Promise<unknown>
}

export type TerminalResult =
  | { kind: 'written'; path: string; isNewFolder: boolean }
  | { kind: 'failed'; reason: string }
  /** The config folder could not be found, so no write was tried. A debug-log line only: a missing data variable is already logged by the scan. */
  | { kind: 'skipped'; reason: string }

/**
 * Writes the terminal file for a theme. `$.fs.write` makes a missing folder, so this
 * only asks whether the folder was there. Never throws: a failure is a result.
 */
export async function writeTerminalFile(deps: TerminalDeps, theme: Pick<ThemeFile, 'mode' | 'terminal'>): Promise<TerminalResult> {
  try {
    const data = dataFolderOf(await deps.dataDir())

    if (data === undefined) {
      return { kind: 'skipped', reason: 'CLAUDE_PLUGIN_DATA is not set, so the Claude config folder is unknown' }
    }
    const configDir = configDirFromData(data)

    if (configDir === undefined) {
      return { kind: 'skipped', reason: `the Claude config folder is not above the data folder ${data}` }
    }
    const folder = `${configDir}/themes`
    const existed = await deps.exists(folder)
    const path = `${folder}/${TERMINAL_FILE}`

    await deps.write(path, terminalFileText(theme))

    return { kind: 'written', path, isNewFolder: !existed }
  } catch (error) {
    return { kind: 'failed', reason: errorText(error) }
  }
}

/** The reply lines a switch adds for a write result. */
export function terminalReplyLines(result: TerminalResult): string[] {
  if (result.kind === 'skipped') {
    return []
  }
  if (result.kind === 'failed') {
    return [`Warning: the terminal theme file was not written, so the CLI keeps its old colors: ${result.reason}.`]
  }

  return result.isNewFolder ? [RESTART_LINE] : []
}
