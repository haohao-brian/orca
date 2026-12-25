// `orca bot group list|add`: the CLI reads groups and, when the owner opted in, adds bots to them.
import type { BotGroup } from '../../shared/bots/bot-group'
import type { CommandHandler } from '../dispatch/dispatch'
import { getRequiredStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import type { RuntimeClient } from '../runtime/client'
import { callBots } from './bot'

type Named = { id: string; name: string }

/** By id, else by name; a name that fits several is refused rather than guessed. */
function pick<T extends Named>(entries: readonly T[], selector: string, kind: string): T {
  const byId = entries.find((entry) => entry.id === selector)
  if (byId) {
    return byId
  }
  const key = selector.normalize('NFC').toLowerCase()
  const matches = entries.filter((entry) => entry.name.normalize('NFC').toLowerCase() === key)
  if (matches.length === 1) {
    return matches[0]
  }
  throw new RuntimeClientError(
    'invalid_argument',
    matches.length === 0
      ? `No ${kind} named ${selector}`
      : `Several ${kind}s are named ${selector}. Use an id: ${matches.map((entry) => entry.id).join(', ')}`
  )
}

async function listGroups(client: RuntimeClient) {
  return callBots<{ groups: BotGroup[] }>(client, 'bots.groups.list')
}

async function listBots(client: RuntimeClient): Promise<Named[]> {
  return (await callBots<{ bots: Named[] }>(client, 'bots.list')).result.bots
}

export async function findBotGroup(client: RuntimeClient, selector: string): Promise<BotGroup> {
  return pick((await listGroups(client)).result.groups, selector, 'group')
}

function groupChanged(error: unknown): boolean {
  const data = error instanceof RuntimeClientError ? error.data : undefined
  return (
    (data as { botFailure?: { code?: string } } | undefined)?.botFailure?.code === 'groupChanged'
  )
}

/** False when the bot is already a member. Rereads once if the group changed underneath. */
export async function addBotToGroup(
  client: RuntimeClient,
  groupId: string,
  botId: string,
  retry = true
): Promise<boolean> {
  const group = await findBotGroup(client, groupId)
  const botIds = group.members.map((member) => member.botId)
  if (botIds.includes(botId)) {
    return false
  }
  try {
    await callBots(client, 'bots.groups.update', {
      groupId: group.id,
      revision: group.revision,
      botIds: [...botIds, botId]
    })
  } catch (error) {
    if (retry && groupChanged(error)) {
      return addBotToGroup(client, groupId, botId, false)
    }
    throw error
  }
  return true
}

export const BOT_GROUP_HANDLERS: Record<string, CommandHandler> = {
  'bot group list': async ({ client, json }) => {
    const response = await listGroups(client)
    const bots = await listBots(client)
    printResult(response, json, ({ groups }) =>
      groups.length === 0
        ? 'No groups.'
        : groups
            .map((group) => {
              const members = group.members.map(
                ({ botId }) => bots.find((bot) => bot.id === botId)?.name ?? botId
              )
              return `${group.name}  id: ${group.id}\n  Members: ${members.join(', ') || 'none'}`
            })
            .join('\n')
    )
  },
  'bot group add': async ({ flags, client, json }) => {
    const group = await findBotGroup(client, getRequiredStringFlag(flags, 'group'))
    const bot = pick(await listBots(client), getRequiredStringFlag(flags, 'bot'), 'bot')
    const added = await addBotToGroup(client, group.id, bot.id)
    const response = await listGroups(client)
    printResult(
      { ...response, result: { added, group: pick(response.result.groups, group.id, 'group') } },
      json,
      () =>
        added
          ? `Added ${bot.name} to group ${group.name}.`
          : `${bot.name} is already in group ${group.name}.`
    )
  }
}
