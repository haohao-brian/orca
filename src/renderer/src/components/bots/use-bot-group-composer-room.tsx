import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Users } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useLatestHandler } from '@/lib/use-latest-handler'
import { botRefKey, botTarget } from '@/lib/bot-hosts'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host/execution-host'
import {
  botGroupDraftAudience,
  botGroupQuotedReplyDraft,
  botGroupSingleRecipient,
  formatBotGroupAudience
} from '../../../../shared/bots/bot-group-mentions'
import { useNativeChatReplyTarget } from '../native-chat/composer/reply/native-chat-reply-target'
import type { NativeChatComposerRoom } from '../native-chat/composer/native-chat-composer-types'
import type { NativeChatComposerNotice } from '../native-chat/composer/controls/native-chat-composer-notice'
import { useNativeChatHostOutage } from '../native-chat/host-access/use-native-chat-host-outage'
import { useNativeChatHostOutageNotice } from '../native-chat/host-access/use-native-chat-host-outage-notice'
import { subscribeToNativeChatComposerDraft } from '../native-chat/drafts/native-chat-composer-draft-store'
import { readNativeChatDraftCache } from '../native-chat/drafts/native-chat-draft-views'
import { BotAvatar } from './avatars/BotAvatar'
import { BotGroupReplyPicker } from './BotGroupReplyPicker'
import type { BotGroupSession } from './BotGroupSessionReader'
import { useCodexVoicePanel } from '../native-chat/voice/CodexVoice'
import { usePiTalkPanel } from './PiTalkPanel'

/** The group composer's room: `@` lists members, and who would answer the current draft. */
export function useBotGroupComposerRoom(
  draftScope: string,
  group: BotGroup | undefined,
  bots: readonly Bot[],
  view: {
    sessions: ReadonlyMap<string, BotGroupSession>
    isVisible: boolean
    isFocusedGroup: boolean
    tabId: string
    threadId?: string
  },
  onGroupChange: (group: BotGroup) => void
): {
  room: NativeChatComposerRoom | undefined
  mentionNames: string[]
  chosenId: string | undefined
  chosen: BotGroupSession | undefined
  voice: ReturnType<typeof useCodexVoicePanel>
  localBots: readonly Bot[]
} {
  const t = useTranslate()
  const subscribeDraft = useCallback(
    (listener: () => void) => subscribeToNativeChatComposerDraft(draftScope, listener),
    [draftScope]
  )
  const replyBotId = useNativeChatReplyTarget(draftScope)?.groupBotId
  const localBots = useMemo(
    () =>
      bots.filter(
        (bot) =>
          bot.hostId === group?.hostId && group.members.some((member) => member.botId === bot.id)
      ),
    [bots, group]
  )
  // A quoted reply is addressed as it is sent, so Cancel takes the address with it.
  const sentDraft = useCallback(
    (draft: string): string | null =>
      group && replyBotId ? botGroupQuotedReplyDraft(replyBotId, draft, group, localBots) : draft,
    [group, localBots, replyBotId]
  )
  // Model and permission controls belong to one bot, so they show only while exactly one would answer.
  const recipientId = useSyncExternalStore(subscribeDraft, () => {
    const draft = sentDraft(readNativeChatDraftCache(draftScope))
    return group && draft !== null ? botGroupSingleRecipient(draft, group, localBots) : null
  })
  // This computer's members, then bots on paired computers as the room saved them.
  const memberBots = useMemo(
    () => [
      ...localBots,
      ...(group?.remoteMembers ?? []).map((member) => ({
        id: member.botId,
        hostId: toRuntimeExecutionHostId(member.environmentId),
        name: member.name,
        avatar: member.avatar,
        avatarColor: member.avatarColor,
        avatarOutfit: member.avatarOutfit
      }))
    ],
    [localBots, group]
  )
  // Keyed by the names so transcript markdown keeps its extension across transcript polls.
  const namesKey = memberBots.map((bot) => bot.name).join('\n')
  const mentionNames = useMemo(() => (namesKey ? namesKey.split('\n') : []), [namesKey])
  const changeGroup = useLatestHandler(onGroupChange)
  const room = useMemo<NativeChatComposerRoom | undefined>(
    () =>
      group && {
        replies: {
          label: (draft) => {
            const text = sentDraft(draft)
            const audience =
              text === null ? 'invalid' : botGroupDraftAudience(text, group, localBots)
            return formatBotGroupAudience(audience, group, localBots, t)
          },
          render: (label) => (
            <BotGroupReplyPicker
              group={group}
              bots={localBots}
              label={label}
              onChange={changeGroup}
            />
          )
        },
        mentions: [
          ...memberBots.map((bot) => ({
            name: bot.name,
            recentKey: botRefKey(bot),
            icon: <BotAvatar bot={bot} className="size-5 shrink-0" />
          })),
          {
            name: 'everyone',
            icon: <Users className="size-5 shrink-0 p-0.5 text-muted-foreground" />
          }
        ],
        placeholder: t('bots.groups.composerPlaceholder', 'Message the group, @ to mention a bot'),
        holdsContextUsage: true
      },
    [changeGroup, group, localBots, memberBots, sentDraft, t]
  )
  const chosenId = group?.members.find((member) => member.botId === recipientId)?.sessionId
  const chosen = chosenId ? view.sessions.get(chosenId) : undefined
  const recipient = localBots.find((bot) => bot.id === recipientId)
  const front = view.isVisible && view.isFocusedGroup
  const codex = useCodexVoicePanel(
    front,
    JSON.stringify([view.tabId, draftScope]),
    group && chosenId && chosen?.agent === 'codex' && recipient && !recipient.paused
      ? {
          bot: recipient,
          target: botTarget(group),
          sessionId: chosenId,
          fence: chosen.voiceBlocked || chosen.sendsHeld ? null : chosen.fence
        }
      : null
  )
  const piTalk = usePiTalkPanel(
    front,
    draftScope,
    group?.hostId === 'local' &&
      chosenId &&
      recipient?.agent === 'pi' &&
      !recipient.paused &&
      (!chosen || chosen.agent === 'pi') &&
      window.api.speech?.piTalk
      ? { group, threadId: view.threadId, sessionId: chosenId, bot: recipient, bots: localBots }
      : null,
    !chosen || chosen.voiceBlocked || chosen.sendsHeld
  )
  const voice = piTalk.controls ? piTalk : codex
  return { room, mentionNames, chosenId, chosen, voice, localBots }
}

const NO_NOTICES: readonly NativeChatComposerNotice[] = []

/** The room composer's one line per cause: the host's outage, else the room's last error, which a regained host clears. */
export function useBotGroupRoomNotices(group: BotGroup | undefined) {
  const [error, setError] = useState<string | null>(null)
  const target = group ? botTarget(group) : null
  const outage = useNativeChatHostOutage(target)
  const outageNotice = useNativeChatHostOutageNotice(outage)
  const environmentId = target ? runtimeTargetEnvironmentId(target) : null
  useEffect(
    () =>
      environmentId === null
        ? undefined
        : subscribeRuntimeHostContactRegained(environmentId, () => setError(null)),
    [environmentId]
  )
  const notices = useMemo(
    (): readonly NativeChatComposerNotice[] =>
      outageNotice
        ? [outageNotice]
        : error
          ? [{ key: 'bot-group-error', kind: 'error', text: error }]
          : NO_NOTICES,
    [error, outageNotice]
  )
  return { notices, setError }
}
