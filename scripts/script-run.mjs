// How each of the Node scripts ends: the one rule for what a script prints to stderr and the
// code it exits with, and the errors that choose between them. A plain ES module among the
// scripts. It imports nothing and keeps nothing between calls.
//
//   the work           stderr                                             exit
//   finishes           nothing added                                      the code it answers
//   UsageError         its message when it has one, then the usage text   64
//   Refusal            <script>: <message>                                1
//   a system fault     <script>: <message>                                1
//   anything else      <script>: the script failed. ..., then the         70
//                      error's stack, or its text when it has none
//
// A system fault is an error the operating system raised, such as a folder that cannot be
// listed. Anything else is a crash: a bug in the script. A crash can come after a write, so its
// message does not say that nothing was written.

/** The work is done; a Validator found no errors and no warnings. */
export const EXIT_OK = 0
/** The script refused or a system fault stopped it; a Validator found errors or gave no verdict. */
export const EXIT_REFUSED = 1
/** The theme Validator found warnings only. */
export const EXIT_WARNINGS = 2
/** Bad command line. */
export const EXIT_USAGE = 64
/** The script crashed. */
export const EXIT_CRASHED = 70

/** A stop of the work a script refuses to do: the message is for the person. */
export class Refusal extends Error {}

/** Bad command line: the message, when there is one, is for the person; the usage text follows it. */
export class UsageError extends Error {}

/** A thrown value as text: an Error's message, else the value itself. */
export const errorText = error => (error instanceof Error ? error.message : String(error))

/** A singular or plural count, such as `1 file` or `3 themes`. */
export const count = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Lines indented by two spaces and joined with newlines. */
export const indented = items => items.map(item => `  ${item}`).join('\n')

/** Marks a boolean flag in `readOptions`. */
export const FLAG = Symbol('flag')

/** Stores an option's text value verbatim in `readOptions`. */
export const TEXT = value => value

/**
 * Splits `argv` by `readers`: an option name to `FLAG`, or to a function of its value and the
 * value already stored. The first fault from the left throws a `UsageError`. `where` ends the
 * unknown-option message.
 */
export function readOptions(argv, readers, where = '') {
  const options = {}
  const positional = []

  for (let at = 0; at < argv.length; at++) {
    const arg = argv[at]

    if (!arg.startsWith('--')) {
      positional.push(arg)
      continue
    }
    if (!Object.hasOwn(readers, arg)) {
      throw new UsageError(`unknown option "${arg}"${where}`)
    }
    const reader = readers[arg]
    const key = arg.slice(2)

    if (reader === FLAG) {
      options[key] = true
      continue
    }
    const value = argv[at + 1]

    if (value === undefined || value.startsWith('--')) {
      throw new UsageError(`${arg} needs a value`)
    }
    options[key] = reader(value, options[key])
    at++
  }

  return { positional, options }
}

/** True for a Refusal and for a system fault, which Node marks with the name of the failed system call. */
export const isRefusal = error => error instanceof Refusal || (error instanceof Error && error.syscall !== undefined)

/**
 * Runs a script's `work`, a function that answers the exit code, and sets the process's exit
 * code by the rule above. `script` is the script's file name without .mjs, `usage` its usage
 * text. It never calls process.exit, which can cut off printed lines.
 */
export function runMain(script, usage, work) {
  try {
    process.exitCode = work()
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(error.message === '' ? usage : `${error.message}\n${usage}`)
      process.exitCode = EXIT_USAGE
    } else if (isRefusal(error)) {
      console.error(`${script}: ${errorText(error)}`)
      process.exitCode = EXIT_REFUSED
    } else {
      console.error(`${script}: the script failed. This is a bug in theme-hub, not a fault in your theme or your command.\n${error?.stack ?? errorText(error)}`)
      process.exitCode = EXIT_CRASHED
    }
  }
}
