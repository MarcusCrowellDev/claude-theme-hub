// Validates theme-hub style files: one file, or every .json file in a folder.
//
//   node validate-style.mjs <file-or-folder> [--check-name]
//
// It asks the shared verdict module (hooks/style-verdict.js) for each file's errors, the
// same verdict the mod gives, and prints them. A style has no warnings.
//
// Exit code: 0 valid, 1 errors or no verdict (missing path, bad JSON, empty folder), 64 bad
// usage, 70 the script crashed (script-run.mjs).

import { styleTextVerdict, styleVerdictReport } from '../hooks/style-verdict.js'
import { filesToCheck } from './script-files.mjs'
import { EXIT_OK, EXIT_REFUSED, UsageError, count, runMain } from './script-run.mjs'

const USAGE = 'usage: node validate-style.mjs <style file or folder> [--check-name]'

/** The path and the flag. Throws a UsageError with no message, so only the usage text prints. */
function parseArgs(argv) {
  const paths = argv.filter(arg => !arg.startsWith('--'))
  const flags = argv.filter(arg => arg.startsWith('--'))

  if (paths.length !== 1 || flags.some(flag => flag !== '--check-name')) {
    throw new UsageError()
  }

  return { path: paths[0], isCheckName: flags.length > 0 }
}

function main(argv) {
  const args = parseArgs(argv)
  const { reason, files } = filesToCheck(args.path, args.isCheckName)

  if (reason !== undefined) {
    console.log(`${args.path}: no verdict, 1 error\n  error: ${reason}`)

    return EXIT_REFUSED
  }
  const results = files.map(({ label, name, text, readFault }) =>
    readFault === undefined ? { label, ...styleTextVerdict(text, name) } : { label, errors: [`cannot read the file: ${readFault}`] },
  )
  const failed = results.filter(result => result.errors.length > 0).length

  console.log(results.map(result => styleVerdictReport(result.label, result)).join('\n\n'))
  console.log(`\nChecked ${count(results.length, 'file')}: ${failed} invalid, ${results.length - failed} ok.`)

  return failed > 0 ? EXIT_REFUSED : EXIT_OK
}

runMain('validate-style', USAGE, () => main(process.argv.slice(2)))
