/** The verdict on one style file. `errors` empty means the style can apply. A style has no warnings. */
export type StyleVerdict = {
  /** The schema's lines, or one parse line. */
  errors: string[]
}

/**
 * Every rule of the style file type: header, id, `parts`, no `mode`, no other key. Returns
 * the problems as plain lines; an empty list means valid. `fileName` (without `.json`)
 * makes the id match it when given.
 */
export function checkStyleDocument(value: unknown, fileName?: string): string[]

/** The verdict on a parsed value. */
export function styleVerdict(value: unknown, fileName?: string): StyleVerdict

/** The verdict on a style file's text: the parse step, then the value verdict. */
export function styleTextVerdict(text: string, fileName?: string): StyleVerdict

/**
 * The Verdict report of one style, with no newline at the end: a head line, then the error
 * lines. `name` is printed as given.
 */
export function styleVerdictReport(name: string, verdict: StyleVerdict): string
