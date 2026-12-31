import type { ThemeColors } from 'claude-code'

/** The verdict on one theme. `errors` empty means the theme can apply. */
export type ThemeVerdict = {
  /** Error lines: the schema's lines, or one build line, or every won't-paint line then every shape line. */
  errors: string[]
  /** The color check's contrast warnings, then the bubble warnings. Empty before the color check stage. */
  warnings: string[]
  /** The built colors: present whenever the color build succeeded, even with errors; absent otherwise. */
  colors?: ThemeColors
}

/** The parse step's answer: the parsed value, or one error line. */
export type ParsedTheme = { value: unknown } | { error: string }

/**
 * What is wrong with a file's text, with no "not valid JSON" opening: the byte order mark's
 * advice when it starts with one, else the reason in `error` (what `JSON.parse` threw), else
 * `undefined`.
 */
export function faultReason(text: string, error?: unknown): string | undefined

/** Parses a theme file's text. Never strips a byte order mark; does not run the schema check. */
export function parseThemeText(text: string): ParsedTheme

/** The verdict on a parsed value. `fileName` (without `.json`) makes the id match it when given. */
export function themeVerdict(value: unknown, fileName?: string): ThemeVerdict

/** The WCAG contrast ratio of two colors, each `[r, g, b]` in 0-255; always 1 or more. */
export function ratio(a: readonly [number, number, number], b: readonly [number, number, number]): number

/** The verdict on a theme file's text: the parse step, then the value verdict. */
export function textVerdict(text: string, fileName?: string): ThemeVerdict

/**
 * The Verdict report of one theme, with no newline at the end: a head line with both counts,
 * then the error and warning lines. `name` is printed as given. `isSummary` drops the warning lines.
 */
export function themeVerdictReport(name: string, verdict: ThemeVerdict, isSummary?: boolean): string
