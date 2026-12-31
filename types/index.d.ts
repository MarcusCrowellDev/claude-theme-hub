// theme-hub's contract: the `themeHub` noun it adds to `$`, and the session values it
// keeps in `$.state`. Every exported name starts with `ThemeHub`. The API is read-only:
// there is no `set(id)`, and no method takes a callback.
//
// A consumer calls the noun written out in full, as `$.themeHub.method(...)`: validate
// rejects binding `$.themeHub` to a variable, and a cast of `$` fails validate too.
// theme-hub may be off, not installed, or not ready yet (it publishes nothing until its
// first apply, and a session where another mod set a theme publishes none), so treat
// `undefined` or a thrown call as "use my own colors":
//
//   let colors = MY_COLORS
//   try {
//     const published = await $.themeHub.published({})
//     if (published !== undefined) colors = { ...colors, accent: published.colors.accent }
//   } catch {
//     // theme-hub is absent or failed: keep my own colors.
//   }
//
// `published.style` holds the style that drew with the theme (its id, label and typography
// `parts`), or `null` for none; `styles()` lists the styles a person can pick.
//
// A mod that lists theme-hub under `dependencies` gets this file laid in, so `themeHub`
// is typed on its `$`; that also forces theme-hub on. A mod that doesn't has no types for
// it: put a TypeScript expect-error directive on the line above each call, or validate
// warns TS2339 (and still passes).
//
// To follow switches: read `{ plugin: 'theme-hub', key: 'published' }` with `$.state.get`
// while drawing (a later write redraws the reader), hook `state.set` with that matcher,
// or loop on the stream:
//
//   try {
//     for await (const published of $.themeHub.changes({}, { signal })) {
//       // redraw with published.colors
//     }
//   } catch {
//     // theme-hub is absent or unloaded, or my signal fired: keep the colors I have.
//   }

/** A theme's mode. */
export type ThemeHubMode = 'dark' | 'light'

/**
 * The published theme's color roles: one flat shape for both theme forms, six-digit hex.
 * For a colors-form theme, the colors it gives; the rest are worked out from the
 * colors the app paints with: each role's fill shade, the surfaces and text from
 * their gray stops, and the git text colors. Bubble colors are not included.
 */
export type ThemeHubColors = {
  /** The darkest surface in both modes: the app's background. */
  'surface-0': string
  'surface-1': string
  'surface-2': string
  'surface-3': string
  'text-primary': string
  'text-secondary': string
  'text-muted': string
  accent: string
  danger: string
  success: string
  warning: string
  pro: string
  'git-added': string
  'git-removed': string
  'git-modified': string
  'git-merged': string
  'git-closed': string
  'git-conflicting': string
  'git-draft': string
}

/** The generic fonts a style may name. */
export type ThemeHubStyleFont = 'sans' | 'serif' | 'mono' | 'code' | 'cursive'

/** Typography for one part. Every field is optional. */
export type ThemeHubStyleRule = {
  fontFamily?: [ThemeHubStyleFont]
  /** 11 to 28. */
  fontSize?: number
  fontWeight?: 'regular' | 'medium' | 'semibold' | 'bold'
  italic?: boolean
  /** -1 to 4. */
  letterSpacing?: number
  /** 12 to 48, and no less than `fontSize`. */
  lineHeight?: number
}

/**
 * A style's typography, by the part of the conversation it draws: plain data, written out
 * here because this file imports nothing. A part a style leaves out keeps the app's own type.
 */
export type ThemeHubStyleParts = {
  Text?: ThemeHubStyleRule
  Heading?: ThemeHubStyleRule
  /** One rule, or a list of 1 to 4. */
  UserMessage?: ThemeHubStyleRule | ThemeHubStyleRule[]
  AssistantMessage?: ThemeHubStyleRule | ThemeHubStyleRule[]
  /** A tool call's row takes the font family alone. */
  ToolUse?: { fontFamily?: [ThemeHubStyleFont] }
}

/** The style that drew in the published apply. */
export type ThemeHubPublishedStyle = {
  id: string
  label: string
  parts: ThemeHubStyleParts
}

/** The theme theme-hub applied in this session. */
export type ThemeHubPublished = {
  id: string
  label: string
  mode: ThemeHubMode
  colors: ThemeHubColors
  /**
   * The style that drew in this apply, or `null` when no style is active or the style was left
   * out (a bad stored style, or an app that refused it so the theme applied without it). A
   * value saved by an earlier theme-hub has no style and reads as `null`. `parts` is a copy:
   * changing it changes nothing in theme-hub.
   */
  style: ThemeHubPublishedStyle | null
}

/** One theme theme-hub knows. Invalid theme files are left out. */
export type ThemeHubTheme = {
  id: string
  label: string
  mode: ThemeHubMode
  description: string
  author: string
  /** Shipped with theme-hub, or the person's own file in theme-hub's data folder. */
  origin: 'bundled' | 'user'
}

/** One style theme-hub knows. Invalid style files are left out. */
export type ThemeHubStyle = {
  id: string
  label: string
  description: string
  author: string
  /** Shipped with theme-hub, or the person's own file in theme-hub's data folder. */
  origin: 'bundled' | 'user'
}

/** Another mod's theme call that made theme-hub step aside in this session. */
export type ThemeHubOverriddenBy = {
  /** The other mod's name, from `next.origin.plugin`. */
  plugin: string
  /** Whether that mod set a theme or cleared it. */
  action: 'set' | 'clear'
}

/** The `themeHub` noun on `$`. */
export type ThemeHub = {
  /** The published theme in this session, or `undefined` before the first apply and while theme-hub stands aside. */
  published: (e?: Record<string, never>) => Promise<ThemeHubPublished | undefined>
  /** Every valid theme theme-hub knows, as of session start or the last `/theme-hub reload`. */
  list: (e?: Record<string, never>) => Promise<ThemeHubTheme[]>
  /** Every valid style theme-hub knows, sorted by id, as of session start or the last `/theme-hub reload`. */
  styles: (e?: Record<string, never>) => Promise<ThemeHubStyle[]>
  /**
   * A stream that yields the published theme on each switch of the theme or the style in this
   * session, within about a second. No first value: call `published()` for that. The same
   * theme with the same style (by content) yields nothing. A step-aside yields nothing. It yields
   * only writes that landed, with the value that landed: another mod's rewrite of the value
   * shows, and a write another mod denies does not. When the signal fires the stream stops,
   * and the caller's loop rejects with the abort.
   */
  changes: (e?: Record<string, never>, options?: { signal?: AbortSignal }) => AsyncGenerator<ThemeHubPublished, void>
}

declare module 'claude-code' {
  interface EngineInterface {
    themeHub: ThemeHub
  }
  interface PluginState {
    'theme-hub': {
      /** The published theme, written on each apply; `null` while theme-hub stands aside. Never written before the first apply. */
      published: ThemeHubPublished | null
      /** Set while theme-hub has stepped aside in this session; `null` once an explicit switch takes the session back. */
      overriddenBy: ThemeHubOverriddenBy | null
    }
  }
}
