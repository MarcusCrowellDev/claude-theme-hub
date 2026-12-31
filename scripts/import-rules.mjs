// The rules of an Import and a Convert: makes the new theme from what the script read, or
// refuses, and answers it with what the report says about it. It also answers the modes of a
// library theme for `list`. A plain ES module among the scripts, and pure: import-theme.mjs does
// the file work, the command line and the printing. Every refusal is thrown.
//
// importTheme: cuts the LOOK object out of the library theme's code file, hooks/register.ts, and
// makes a computed-form theme: the one mode, its 101 slots verbatim, the code theme for that
// mode, contrast, the terminal block from the library theme's terminal file, and source
// "claude-themes-library/<name>@<version>". A two-mode theme (github-auto) is refused with the
// names of its single-mode siblings. It runs the full verdict on the new theme: any error
// refuses, listing every error line. The answer holds the Flat text note when the theme has Flat
// text.
//
// convertTheme: makes a colors-form copy under a new id, with the label it is given or
// "Converted from <the given theme's label>". Surfaces, text and git colors come
// back exactly; the five roles (accent, danger, success, warning, pro) are estimates
// seeded from each role's fill shade. It runs the colors back through the mod's own
// mapping and makeColors, and refuses a theme that does not round-trip.

import { checkThemeFile, paintedColors, ROLE_NAMES } from '../hooks/theme-schema.js'
import { themeVerdict } from '../hooks/theme-verdict.js'
import { newTheme, newThemeVerdict } from './new-theme.mjs'
import { Refusal, errorText, indented } from './script-run.mjs'
import { flatTextNote } from './theme-reading.mjs'

const MODES = ['light', 'dark']

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The modes a library theme's `colors.inputs` holds, in MODES order. */
const modesIn = inputs => MODES.filter(mode => Object.hasOwn(inputs, mode))

/** Cuts the LOOK object out of the text of register.ts and parses it. Answers the `colors` object. */
function readLook({ path, text: stored }) {
  const text = stored.replace(/\r\n/g, '\n')
  const start = text.indexOf('const LOOK: ThemeSetArgs = ')
  const end = text.indexOf('\n\nexport const register')

  if (start < 0 || end < start) {
    throw new Refusal(`${path} has no "const LOOK: ThemeSetArgs = " object before "export const register"`)
  }
  const cut = text.slice(start + 'const LOOK: ThemeSetArgs = '.length, end)
  const quoted = cut.replace(/^\s*\{\s*colors\s*:/, '{ "colors":')
  let look

  try {
    look = JSON.parse(quoted)
  } catch (error) {
    throw new Refusal(`the LOOK object in ${path} is not JSON once "colors" is quoted: ${errorText(error).slice(0, 160)}`)
  }
  if (!isObject(look) || !isObject(look.colors) || !isObject(look.colors.inputs)) {
    throw new Refusal(`the LOOK object in ${path} has no colors.inputs`)
  }

  return look.colors
}

/**
 * The modes of a library theme, light before dark, from its code file as `{ path, text }`; an
 * empty list when it holds neither. Throws a Refusal for a code file it cannot parse.
 */
export function libraryModes(register) {
  return modesIn(readLook(register).inputs)
}

/** The refusal for a theme with both modes, naming the single-mode themes the library holds. */
function twoModeRefusal(name, colors, isInLibrary) {
  const siblings = MODES.flatMap(mode => {
    const sibling = colors.codeTheme?.[mode]

    return typeof sibling === 'string' && isInLibrary(sibling) ? [`${sibling} (${mode})`] : []
  })
  const advice =
    siblings.length > 0
      ? `Import one of its single-mode themes instead: ${siblings.join(' or ')}.`
      : 'The library has no single-mode theme to import in its place.'

  return new Refusal(`${name} has a light and a dark mode, and a theme-hub theme has one. ${advice}`)
}

/**
 * Makes the user theme `id` from the library theme `name`. `manifest` and `terminal` are the
 * parsed plugin manifest and terminal file; `terminal` is `undefined` only when the library theme
 * has no terminal file. `register` is its code file as `{ path, text }`, the path for refusals.
 * `isInLibrary(name)` says whether the library holds exactly one theme by that name; only a
 * two-mode theme asks. Answers `{ theme, warnings, notes, flatText }`, `flatText` `undefined` when
 * the theme has none. Throws a Refusal.
 */
export function importTheme({ name, id, manifest: plugin, register, terminal: terminalFile, isInLibrary }) {
  if (typeof plugin?.version !== 'string' || plugin.version === '') {
    throw new Refusal(`the plugin manifest of ${name} has no version`)
  }
  const colors = readLook(register)
  const modes = modesIn(colors.inputs)

  if (modes.length === 2) {
    throw twoModeRefusal(name, colors, isInLibrary)
  }
  if (modes.length === 0) {
    throw new Refusal(`${name} has neither a light nor a dark mode in its colors.inputs`)
  }
  const [mode] = modes
  const theme = newTheme({
    schema: 1,
    id,
    label: colors.label,
    mode,
    description: plugin.description,
    author: plugin.author?.name,
    source: `claude-themes-library/${name}@${plugin.version}`,
    computed: colors.inputs[mode],
    codeTheme: colors.codeTheme?.[mode],
    contrast: colors.contrast,
    // A file that holds `null` is still a given file: the schema refuses its missing parts.
    terminal: terminalFile === undefined ? undefined : { base: terminalFile?.base, overrides: terminalFile?.overrides },
  })
  // The full verdict, as Recolor's: it checks the schema, builds the colors and checks them.
  const verdict = newThemeVerdict(theme, 'imported')

  return {
    theme,
    warnings: verdict.warnings,
    notes: terminalFile === undefined ? [`${name} has no terminal theme file, so the theme has no terminal block.`] : [],
    flatText: flatTextNote(theme, verdict.colors),
  }
}

/** The colors form of a computed-form theme's painted colors: exact anchors and git colors, estimated roles. */
function colorsFormOf({ anchors, roles, git }) {
  const hexes = group => Object.fromEntries(Object.entries(group).map(([name, { hex }]) => [name, hex]))

  return { ...hexes(anchors), ...hexes(roles), git: hexes(git) }
}

/**
 * The slots of the anchors and git colors that `built` does not give back exactly, case
 * aside, as `<slot>: <given> became <built>` lines with both hexes as stored. Each slot is
 * listed once: two light anchors share one.
 */
function inexactSlots(given, built) {
  const off = ['anchors', 'git'].flatMap(group =>
    Object.entries(given[group])
      .filter(([name, { hex }]) => built[group][name].hex?.toLowerCase() !== hex.toLowerCase())
      .map(([name, { slot, hex }]) => `${slot}: ${hex} became ${built[group][name].hex}`),
  )

  return [...new Set(off)]
}

/**
 * Makes the colors-form theme `id` from a computed-form theme: `theme` is the file's parsed value
 * and `path` its path, for refusals. With no `label` the new one is `Converted from <old label>`.
 * Answers `{ theme, warnings, notes }`. Throws a Refusal.
 */
export function convertTheme({ path: file, theme: input, id, label }) {
  const problems = checkThemeFile(input)

  if (problems.length > 0) {
    throw new Refusal(`${file} is not a valid theme file:\n${indented(problems)}`)
  }
  if (input.computed === undefined) {
    throw new Refusal(`${file} is not in the computed form, so there is nothing to convert`)
  }
  const { mode } = input
  const painted = paintedColors(input.computed, mode)
  // The colors form of the given theme: every key but the id and the label stays.
  const theme = newTheme({ ...input, id, label: label ?? `Converted from ${input.label}`, computed: undefined, colors: colorsFormOf(painted) })
  const outProblems = checkThemeFile(theme, id)

  if (outProblems.length > 0) {
    throw new Refusal(`the converted theme is not valid:\n${indented(outProblems)}`)
  }
  // The verdict builds the colors and checks them in one call. The exact-slot check comes
  // first when the colors built, so a refusal keeps its old order.
  const verdict = themeVerdict(theme, id)
  const built = verdict.colors

  if (built === undefined) {
    throw new Refusal(`makeColors refused the converted colors:\n${indented(verdict.errors)}`)
  }
  const off = inexactSlots(painted, paintedColors(built.inputs[mode], mode))

  if (off.length > 0) {
    throw new Refusal(`the colors form does not give back these slots exactly, so ${file} cannot be converted:\n${indented(off)}`)
  }
  if (verdict.errors.length > 0) {
    throw new Refusal(
      `the converted colors would not paint, so ${file} cannot be converted. A role color sets hue and chroma only; its lightness comes from the app's stock ramp:\n${indented(verdict.errors)}`,
    )
  }

  return {
    theme,
    warnings: verdict.warnings,
    notes: [
      `surfaces, text and git colors are exact; ${ROLE_NAMES.join(', ')} are estimates read from each role's fill shade, so they may shift a little.`,
    ],
  }
}
