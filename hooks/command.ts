// The /theme-hub command module: the order of work from raw arguments to reply. The hooks
// module builds the parts from `$`; the wording lives in `command-text.ts`. Holds no state.

import type { CommandRunResult } from 'claude-code'

import {
  activeStyleText,
  checkText,
  listText,
  parseArgs,
  reloadText,
  reply,
  styleCheckText,
  styleListText,
  styleSwitchText,
  switchText,
} from './command-text'
import { errorText } from './error-text'
import type { Provider } from './provider'
import type { Host, Session } from './session'

/** What `run` works through: narrowed to the calls the command makes, so a test fills only those. */
export type CommandParts = {
  host: Pick<Host, 'scan' | 'log' | 'isAppliedShown' | 'isContrastShown'>
  session: Pick<Session, 'view' | 'switchTheme' | 'switchStyle' | 'markedId' | 'markedStyleId'>
  provider: Pick<Provider, 'refresh'>
}

/**
 * Answers one `/theme-hub` call from the raw text after the command. One scan per call, its
 * notice logged before any reply (the usage reply included). Never rejects: a failure anywhere
 * is the failure reply. Reads `session.view` where the reply needs it, never up front.
 */
export async function run(args: string, parts: CommandParts): Promise<CommandRunResult> {
  const { host, session, provider } = parts

  try {
    const parsed = parseArgs(args)
    const catalogue = await host.scan()

    if (catalogue.notice !== undefined) {
      host.log(catalogue.notice)
    }

    switch (parsed.kind) {
      case 'usage':
        return reply(parsed.text)
      case 'style-list':
        return reply(styleListText(catalogue.styles, await session.markedStyleId()))
      case 'style-check':
        return reply(styleCheckText(catalogue.styles, parsed.id, session.view.styleWarnings))
      case 'check':
        return reply(checkText(catalogue.themes, parsed.id, host))
      case 'reload':
        // The one scan feeds the reply counts and the caches.
        provider.refresh(catalogue)

        return reply(reloadText(catalogue.themes, session.view, catalogue.styles))
      case 'list': {
        const styleLine = activeStyleText(catalogue.styles, await session.markedStyleId())

        return reply(listText(catalogue.themes, await session.markedId(), session.view.steppedAside, styleLine))
      }
      case 'style-switch':
        return reply(styleSwitchText(catalogue.styles, parsed.id, await session.switchStyle(parsed.id, catalogue), host.isAppliedShown))
      case 'switch':
        return reply(switchText(catalogue.themes, parsed.id, await session.switchTheme(parsed.id, catalogue), host))
    }
  } catch (error) {
    return reply(`/theme-hub failed: ${errorText(error)}`)
  }
}
