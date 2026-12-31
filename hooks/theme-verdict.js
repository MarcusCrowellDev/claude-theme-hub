// The one verdict on a theme: can it apply, and what should its maker know. A plain ES
// module, so the mod and the Node scripts load the same file. It reads no file and
// makes no host call. Six exports: parseThemeText (text to value), themeVerdict
// (value to verdict), textVerdict (both in a row), themeVerdictReport (the Verdict
// report, which `/theme-hub check` and the Validator print), faultReason (a byte order
// mark or a parse fault in words, which script-files.mjs shares) and ratio (the contrast
// math, which `inspect` shares).

import { checkColors } from './make-colors.js'
import { buildColors } from './theme-build.js'
import { checkThemeFile } from './theme-schema.js'

// checkColors starts the one line that makes the host refuse the whole theme with this
// text. Its shape lines say one of the three phrases below; every other line is a
// contrast warning.
const WONT_PAINT = "Desktop won't paint"
const SHAPE_LINE = /nothing paints|paints nothing|theme\.set refuses/

// The app holds the four message colors to 3:1 (look.md) and draws the message in its
// own colors when the pair fails.
const LEAST_BUBBLE_CONTRAST = 3

// The stops a bubble default reads, per mode. They come from make-colors.js:
// text-primary, the surface planes (surface-0 to surface-3) and neutral-900, which
// alpha-1 (the stock bg-user-message, through bg-neutral) lays over a plane at 5%.
const DEFAULTS = {
  light: { text: 'gray-900', planes: ['gray-20', 'gray-10', 'gray-0', 'gray-0'], ink: 'gray-900' },
  dark: { text: 'gray-50', planes: ['gray-900', 'gray-850', 'gray-830', 'gray-800'], ink: 'gray-0' },
}
const ALPHA_1 = 0.05

const BOM_REASON = 'the file starts with a byte order mark; save it as UTF-8 without BOM'

const errorText = error => (error instanceof Error ? error.message : String(error))

const rgb = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16))

function luminance([r, g, b]) {
  const channel = value => {
    const s = value / 255

    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }

  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** The WCAG contrast ratio of two colors, each `[r, g, b]` in 0-255; always 1 or more. */
export function ratio(a, b) {
  const [la, lb] = [luminance(a), luminance(b)]

  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

const over = (top, alpha, under) => top.map((value, at) => value * alpha + under[at] * (1 - alpha))
const toHex = color => `#${color.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')}`
const isHex = value => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)

/**
 * One bubble pair: text on background, each the theme's own or the app's default.
 * Answers a warning line when the pair is under 3:1, else undefined. A default
 * background that is see-through (the user bubble) counts at its lowest ratio over the
 * four surface planes, as checkColors does.
 */
function bubblePair({ name, text, bg, inputs, mode }) {
  const stops = DEFAULTS[mode]
  const stop = key => rgb(inputs[key])
  const hasStops = [stops.text, stops.ink, ...stops.planes].every(key => isHex(inputs[key]))

  if (text === undefined && bg === undefined) {
    return undefined
  }
  if (text === undefined || bg === undefined) {
    if (!hasStops) {
      return undefined
    }
  }
  const ink = text === undefined ? stop(stops.text) : rgb(text)
  let grounds

  if (bg !== undefined) {
    grounds = [rgb(bg)]
  } else if (name === 'user') {
    grounds = stops.planes.map(plane => over(stop(stops.ink), ALPHA_1, stop(plane)))
  } else {
    grounds = [stop(stops.planes[0])]
  }
  const worst = grounds.map(ground => ({ ground, value: ratio(ink, ground) })).reduce((low, next) => (next.value < low.value ? next : low))

  if (worst.value >= LEAST_BUBBLE_CONTRAST) {
    return undefined
  }
  const textLabel = `text-${name}-message ${text === undefined ? `(default ${toHex(ink)})` : text}`
  const bgLabel = `bg-${name}-message ${bg === undefined ? `(default ${toHex(worst.ground)})` : bg}`

  return `bubbles: ${textLabel} on ${bgLabel} is ${worst.value.toFixed(2)}:1, under ${LEAST_BUBBLE_CONTRAST}:1, so the app draws that message in its own colors`
}

/** The bubble contrast warnings for a theme whose colors built. */
function bubbleWarnings(theme, colors) {
  const bubbles = theme.bubbles ?? {}
  const inputs = colors.inputs[theme.mode]

  return ['user', 'assistant']
    .map(name => bubblePair({ name, text: bubbles[`text-${name}-message`], bg: bubbles[`bg-${name}-message`], inputs, mode: theme.mode }))
    .filter(line => line !== undefined)
}

/**
 * What is wrong with a file's text, on one line with no "not valid JSON" opening: the
 * advice for a byte order mark when the text starts with one, else the reason in `error`
 * (what `JSON.parse` threw, when it did), cut when it is long. With neither, `undefined`.
 */
export function faultReason(text, error) {
  if (text.charCodeAt(0) === 0xfeff) {
    return BOM_REASON
  }
  if (error === undefined) {
    return undefined
  }
  // Node's message can quote the text around the fault over several lines: keep one short line.
  const reason = errorText(error).replace(/\s+/g, ' ')

  return reason.length > 160 ? `${reason.slice(0, 157)}...` : reason
}

/**
 * Parses a theme file's text. Answers `{ value }`, or `{ error }` with one line. It
 * never strips a byte order mark and does not run the schema check.
 */
export function parseThemeText(text) {
  try {
    return { value: JSON.parse(text) }
  } catch (error) {
    return { error: `not valid JSON: ${faultReason(text, error)}` }
  }
}

/**
 * The verdict on a parsed theme: `{ errors, warnings, colors? }`. It stops at the first
 * stage that fails: the schema check, the color build, then the color check. `fileName`
 * is the file's name without `.json` when the id must match it, else undefined.
 */
export function themeVerdict(value, fileName) {
  const problems = checkThemeFile(value, fileName)

  if (problems.length > 0) {
    return { errors: problems, warnings: [] }
  }
  let colors

  try {
    colors = buildColors(value)
  } catch (error) {
    return { errors: [`makeColors refused the colors: ${errorText(error)}`], warnings: [] }
  }
  const lines = checkColors(colors)
  const wontPaint = lines.filter(line => line.startsWith(WONT_PAINT))
  const shape = lines.filter(line => !line.startsWith(WONT_PAINT) && SHAPE_LINE.test(line))
  const warnings = lines.filter(line => !line.startsWith(WONT_PAINT) && !SHAPE_LINE.test(line))

  return { errors: [...wontPaint, ...shape], warnings: [...warnings, ...bubbleWarnings(value, colors)], colors }
}

/** The verdict on a theme file's text: the parse step, then the value verdict. */
export function textVerdict(text, fileName) {
  const parsed = parseThemeText(text)

  return 'error' in parsed ? { errors: [parsed.error], warnings: [] } : themeVerdict(parsed.value, fileName)
}

const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`

/**
 * The Verdict report of one theme: a head line with both counts, then the error lines,
 * then the warning lines, with no newline at the end. `name` is printed as given. With
 * `isSummary`, the warning lines are dropped and their count stays.
 */
export function themeVerdictReport(name, { errors, warnings }, isSummary = false) {
  const word = errors.length > 0 ? 'invalid' : warnings.length > 0 ? 'ok with warnings' : 'ok'

  return [
    `${name}: ${word}, ${count(errors.length, 'error')}, ${count(warnings.length, 'warning')}`,
    ...errors.map(line => `  error: ${line}`),
    ...(isSummary ? [] : warnings.map(line => `  warning: ${line}`)),
  ].join('\n')
}
