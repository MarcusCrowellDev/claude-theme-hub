/** The generic fonts a style may name. */
export type StyleFont = 'sans' | 'serif' | 'mono' | 'code' | 'cursive'

/** Typography for one part: the six fields a theme-hub style takes, every one optional. */
export type StyleTypeRule = {
  fontFamily?: readonly [StyleFont]
  /** 11 to 28. */
  fontSize?: number
  fontWeight?: 'regular' | 'medium' | 'semibold' | 'bold'
  italic?: boolean
  /** -1 to 4. */
  letterSpacing?: number
  /** 12 to 48, and no less than `fontSize`. Points, not a multiple. */
  lineHeight?: number
}

/** A tool call's row takes the font family alone. */
export type StyleToolRule = { fontFamily?: readonly [StyleFont] }

/**
 * A theme-hub style: typography only, generic fonts only. It is the `parts` of a style
 * file. Every value fits the host's `ThemeStyle`.
 */
export type ThemeFileStyle = {
  Text?: StyleTypeRule
  Heading?: StyleTypeRule
  /** One rule, or a list of 1 to 4. */
  UserMessage?: StyleTypeRule | readonly StyleTypeRule[]
  AssistantMessage?: StyleTypeRule | readonly StyleTypeRule[]
  ToolUse?: StyleToolRule
}

/** A style file: the header and the `parts` it applies. */
export type StyleFile = {
  schema: 1
  id: string
  label: string
  description: string
  author: string
  source?: string
  parts: ThemeFileStyle
}

/** Ids the style commands use as words. */
export const RESERVED_STYLE_IDS: readonly string[]

/**
 * Checks a parts object and pushes one line per problem onto `problems`. `prefix` starts
 * each path (such as `'parts'` in a style file).
 */
export function checkStyle(style: unknown, prefix: string, problems: string[]): void
