// `orca bot group …`: the CLI reads groups and, when the owner opted in, changes members and replies.
import type { BotGroup, BotGroupReplyMode } from '../../shared/bots/bot-group'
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

type GroupChange = { botIds: string[] } | { replyMode: BotGroupReplyMode }

/** Sends what `plan` makes of the group as it stands; null means there is nothing to change.
 *  Rereads once if the group changed underneath. */
async function changeGroup(
  client: RuntimeClient,
  groupId: string,
  plan: (group: BotGroup) => GroupChange | null,
  retry = true
): Promise<boolean> {
  const group = await findBotGroup(client, groupId)
  const change = plan(group)
  if (!change) {
    return false
  }
  try {
    await callBots(client, 'bots.groups.update', {
      groupId: group.id,
      revision: group.revision,
      ...change
    })
  } catch (error) {
    if (retry && groupChanged(error)) {
      return changeGroup(client, groupId, plan, false)
    }
    throw error
  }
  return true
}

const memberIds = (group: BotGroup): string[] => group.members.map((member) => member.botId)

/** False when the bot is already a member. */
export function addBotToGroup(
  client: RuntimeClient,
  groupId: string,
  botId: string
): Promise<boolean> {
  return changeGroup(client, groupId, (group) =>
    memberIds(group).includes(botId) ? null : { botIds: [...memberIds(group), botId] }
  )
}

/** False when the bot is not a member. The bot and its chats stay. */
export function removeBotFromGroup(
  client: RuntimeClient,
  groupId: string,
  bot: Named
): Promise<boolean> {
  return changeGroup(client, groupId, (group) => {
    const rest = memberIds(group).filter((id) => id !== bot.id)
    if (rest.length === group.members.length) {
      return null
    }
    if (rest.length === 0) {
      throw new RuntimeClientError(
        'invalid_argument',
        `${bot.name} is the only member of group ${group.name}; a group keeps at least one.`
      )
    }
    return { botIds: rest }
  })
}

/** `all`, `mentions`, or a member who answers messages that name nobody. */
export async function setGroupReplies(
  client: RuntimeClient,
  groupId: string,
  replies: string
): Promise<{ changed: boolean; label: string }> {
  const bots = await listBots(client)
  const word = replies.toLowerCase()
  const bot = word === 'all' || word === 'mentions' ? null : pick(bots, replies, 'bot')
  const replyMode: BotGroupReplyMode = bot
    ? { kind: 'bot', botId: bot.id }
    : { kind: word === 'all' ? 'all' : 'mentions' }
  const changed = await changeGroup(client, groupId, (group) => {
    if (bot && !memberIds(group).includes(bot.id)) {
      throw new RuntimeClientError(
        'invalid_argument',
        `${bot.name} is not in group ${group.name}. Add it first with orca bot group add.`
      )
    }
    const now = group.replyMode
    const same =
      now.kind === replyMode.kind &&
      (now.kind !== 'bot' || (replyMode.kind === 'bot' && now.botId === replyMode.botId))
    return same ? null : { replyMode }
  })
  return { changed, label: repliesLabel(replyMode, bots) }
}

function repliesLabel(mode: BotGroupReplyMode, bots: readonly Named[]): string {
  if (mode.kind !== 'bot') {
    return mode.kind === 'all' ? 'all' : 'mentions only'
  }
  return bots.find((bot) => bot.id === mode.botId)?.name ?? mode.botId
}

async function groupAndBot(client: RuntimeClient, flags: Parameters<CommandHandler>[0]['flags']) {
  const group = await findBotGroup(client, getRequiredStringFlag(flags, 'group'))
  const bot = pick(await listBots(client), getRequiredStringFlag(flags, 'bot'), 'bot')
  return { group, bot }
}

/** The group as it now stands, for --json. */
async function reread(client: RuntimeClient, groupId: string) {
  const response = await listGroups(client)
  return { response, group: pick(response.result.groups, groupId, 'group') }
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
              const replies = repliesLabel(group.replyMode, bots)
              return `${group.name}  id: ${group.id}\n  Members: ${members.join(', ') || 'none'}\n  Replies: ${replies}`
            })
            .join('\n')
    )
  },
  'bot group add': async ({ flags, client, json }) => {
    const { group, bot } = await groupAndBot(client, flags)
    const added = await addBotToGroup(client, group.id, bot.id)
    const after = await reread(client, group.id)
    printResult({ ...after.response, result: { added, group: after.group } }, json, () =>
      added
        ? `Added ${bot.name} to group ${group.name}.`
        : `${bot.name} is already in group ${group.name}.`
    )
  },
  'bot group remove': async ({ flags, client, json }) => {
    const { group, bot } = await groupAndBot(client, flags)
    const removed = await removeBotFromGroup(client, group.id, bot)
    const after = await reread(client, group.id)
    // Orca turns a removed default replier into mentions only.
    const lostReplier =
      removed && group.replyMode.kind === 'bot' && group.replyMode.botId === bot.id
    printResult({ ...after.response, result: { removed, group: after.group } }, json, () =>
      removed
        ? `Removed ${bot.name} from group ${group.name}.${lostReplier ? ' Replies are now mentions only.' : ''}`
        : `${bot.name} is not in group ${group.name}.`
    )
  },
  'bot group set': async ({ flags, client, json }) => {
    const group = await findBotGroup(client, getRequiredStringFlag(flags, 'group'))
    const replies = getRequiredStringFlag(flags, 'replies')
    const { changed, label } = await setGroupReplies(client, group.id, replies)
    const after = await reread(client, group.id)
    printResult({ ...after.response, result: { changed, group: after.group } }, json, () =>
      changed
        ? `Replies in group ${group.name}: ${label}.`
        : `Replies in group ${group.name} are already ${label}.`
    )
  }
}
