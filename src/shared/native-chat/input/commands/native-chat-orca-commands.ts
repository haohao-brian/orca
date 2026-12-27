// Built-in command rows shared by desktop and phone. Each client supplies its own descriptions.

import type { SlashCommandSuggestion } from './native-chat-slash-commands'

export const NATIVE_CHAT_RESUME_COMMAND = 'resume'

/** Replace the agent's /resume and only the other commands this chat supports. */
export function withNativeChatOrcaCommands(
  commands: readonly SlashCommandSuggestion[],
  copy: {
    resume: string
    resumeArgumentHint?: string
    usage?: string
    fork?: string
    voice?: string
    talk?: string
  }
): SlashCommandSuggestion[] {
  const resume: SlashCommandSuggestion = {
    name: NATIVE_CHAT_RESUME_COMMAND,
    description: copy.resume,
    ...(copy.resumeArgumentHint ? { argumentHint: copy.resumeArgumentHint } : {}),
    // OpenCode's session picker is /sessions; chats reach theirs through this row.
    aliases: ['sessions'],
    orcaOwned: true
  }
  let rows = [...commands]
  for (const name of ['usage', 'fork', 'voice', 'talk'] as const) {
    const description = copy[name]
    if (description !== undefined) {
      rows = [
        { name, description, orcaOwned: true },
        ...rows.filter((command) => command.name !== name)
      ]
    }
  }
  const at = rows.findIndex(({ name }) => name === NATIVE_CHAT_RESUME_COMMAND)
  return at === -1 ? [...rows, resume] : [...rows.slice(0, at), resume, ...rows.slice(at)]
}
