import { callBotRpc } from '@/lib/bot-hosts'
import { onBotsChanged } from '@/lib/bots-changed-window-event'
import type { Bot } from '../../../../shared/bot-types'
import { botGroupRoomConcerned } from '../../../../shared/bots/bot-change-scope'
import { botGroupReplyDraft } from '../../../../shared/bots/bot-group-mentions'
import {
  botGroupTurnHasSavedEnd,
  type BotGroup,
  type BotGroupMessage
} from '../../../../shared/bots/bot-group'
import type { BotGroupTranscript } from '../../../../shared/bots/bot-group-transcript'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'

export type PiTalkRoom = {
  group: BotGroup
  threadId?: string
  bot: Bot
  bots: readonly Bot[]
  sessionId: string
}

type Pending = { id: string; operationId: string; sequence: number }

/** Follow the accepted post even if the room pane unmounts during the call. */
export async function openPiTalkRoom(
  room: PiTalkRoom,
  signal: AbortSignal,
  answer: (reply: string | null) => void,
  fail: () => void
) {
  const { group, threadId, bot, bots, sessionId } = room
  const address = { groupId: group.id, threadId }
  let pending: Pending | undefined
  let generation = 0
  let readId = 0

  const read = async (): Promise<void> => {
    const request = ++readId
    const post = pending
    const page = await callBotRpc<BotGroupTranscript>(
      group,
      'bots.groups.read',
      { ...address, ...(post && { beforeSequence: post.sequence + 1 }) },
      { signal, abortableLocal: true }
    )
    if (signal.aborted || request !== readId) {
      return
    }
    if (
      page.group.id !== group.id ||
      page.group.revision !== group.revision ||
      !page.group.members.some((seat) => seat.botId === bot.id && seat.sessionId === sessionId)
    ) {
      throw new Error('Pi group membership changed.')
    }
    if (!post || pending !== post) {
      return
    }
    const message = page.messages.find((item) => item.id === post.id && item.threadId === threadId)
    const turn = message?.turns.find((item) => item.operationId === post.operationId)
    if (
      !turn ||
      turn.sessionId !== sessionId ||
      turn.botId !== bot.id ||
      turn.revoked ||
      turn.error ||
      turn.failure
    ) {
      throw new Error('The Pi turn is unavailable.')
    }
    if (botGroupTurnHasSavedEnd(turn)) {
      pending = undefined
      answer(turn.outcome && turn.outcome !== 'success' ? null : (turn.reply ?? null))
    }
  }

  await read()
  signal.throwIfAborted()
  const unsubscribe = onBotsChanged(
    (_host, scope) => {
      if (!signal.aborted && botGroupRoomConcerned(scope, group.id)) {
        void read().catch(fail)
      }
    },
    group.hostId,
    { kinds: ['groups'] }
  )
  signal.addEventListener('abort', unsubscribe, { once: true })

  let sending = Promise.resolve()
  const interrupt = (): void => {
    generation++
    pending = undefined
  }
  const heard = (words: string): void => {
    interrupt()
    const utterance = generation
    const text =
      group.replyMode.kind === 'bot' && group.replyMode.botId === bot.id
        ? words
        : botGroupReplyDraft(bot.id, words, group, bots)
    // Keep speech in arrival order. Never steer into unrelated work already running in this session.
    sending = sending
      .then(async () => {
        if (signal.aborted) {
          return
        }
        const id = createBrowserUuid()
        const { message } = await callBotRpc<{ message: BotGroupMessage }>(
          group,
          'bots.groups.send',
          {
            ...address,
            messageId: id,
            revision: group.revision,
            followUps: 'queue',
            piTalkSessionId: sessionId,
            text
          },
          { signal, abortableLocal: true }
        )
        if (signal.aborted || utterance !== generation) {
          return
        }
        const [turn] = message.turns
        if (
          message.id !== id ||
          message.threadId !== threadId ||
          turn?.sessionId !== sessionId ||
          turn.botId !== bot.id ||
          turn.agent !== 'pi' ||
          message.turns.length !== 1
        ) {
          throw new Error('Pi did not accept this voice turn.')
        }
        pending = { id, operationId: turn.operationId, sequence: message.sequence }
        // The group can announce a quick reply before the send promise resolves.
        void read().catch(fail)
      })
      .catch(fail)
  }
  return { heard, interrupt }
}
