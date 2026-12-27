import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { botRefKey } from '@/lib/bot-hosts'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { callCodex, type VoiceChat } from './codex-voice-call'
import {
  endVoiceCall,
  startVoiceCall,
  useShowsVoiceCall,
  useVoiceCall,
  voiceCallActive
} from './voice-call'
import { useVoiceCallLabel, useVoiceHeldBack } from './voice-call-label'
import { isBotGroupMemberSession } from '../../../../../shared/bots/bot-group'
import type { Bot } from '#shared/bot-types'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'
import type { useStructuredAgentSessionHostExecution } from '../session/status/structured-agent-session-status-hooks'

type Destination = Omit<VoiceChat, 'fence'> & { bot: Bot; fence: number | null }

export function useBotChatVoice(
  pane: Pick<
    NativeChatStructuredViewProps,
    'isVisible' | 'isFocusedGroup' | 'tabId' | 'agent' | 'target' | 'sessionId'
  >,
  bot: Bot | undefined | null,
  execution: ReturnType<typeof useStructuredAgentSessionHostExecution>,
  fence: number | null
) {
  return useCodexVoicePanel(
    pane.isVisible && pane.isFocusedGroup,
    pane.tabId,
    bot && !bot.paused && pane.agent === 'codex' && !execution.stagedTargetSelection
      ? {
          bot,
          sessionId: pane.sessionId,
          target: pane.target,
          fence: execution.stopping ? null : fence
        }
      : null
  )
}

/**
 * The voice panel of the chat in view. Leaving the view closes an unused panel but not a call: the
 * call stays with its own chat, and `VoiceCallBar` shows it until a panel for that chat is back.
 */
export function useCodexVoicePanel(front: boolean, view: string, destination: Destination | null) {
  const call = useVoiceCall()
  const chat = destination ? JSON.stringify([destination.sessionId, destination.target]) : null
  const key = chat === null ? null : JSON.stringify([view, chat])
  const [opened, setOpened] = useState<string | null>(null)
  const asked = front && key !== null && opened === key
  const calling = call !== null && call.key === chat
  const visible = asked || (front && calling)
  useLayoutEffect(() => {
    if (opened !== null && !asked) {
      setOpened(null)
    }
  }, [opened, asked])
  const close = useCallback(() => {
    setOpened(null)
    if (calling) {
      endVoiceCall()
    }
  }, [calling])
  const controls = useMemo(
    () =>
      key === null
        ? undefined
        : {
            toggle: () => (visible ? close() : setOpened(key)),
            expanded: visible
          },
    [key, visible, close]
  )
  const panel = (transport: NativeChatStructuredComposerTransport) => {
    if (!visible || !destination || chat === null) {
      return null
    }
    const unavailable =
      transport.sessionPending || (transport.sendBlockedReason && !transport.sendOut)
    return (
      <CodexVoice
        key={key}
        {...destination}
        chat={chat}
        fence={unavailable ? null : destination.fence}
        onClose={close}
      />
    )
  }
  return { controls, panel }
}

function CodexVoice({
  bot,
  chat,
  sessionId,
  target,
  fence,
  onClose
}: Destination & {
  chat: string
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const microphone = useAppStoreKey('settings', (s) => s?.voice)
  const heldBack = useVoiceHeldBack()
  const current = useVoiceCall()
  const call = current?.key === chat ? current : null
  const active = voiceCallActive(call)
  const elsewhere = !call && voiceCallActive(current) ? current.name : null
  const phaseLabel = useVoiceCallLabel(call?.phase ?? 'unavailable', call?.reason)
  useShowsVoiceCall(call !== null)

  const start = (): void => {
    if (heldBack === null && elsewhere === null && fence !== null && !document.hidden) {
      startVoiceCall({ key: chat, name: bot.name, bot: botRefKey(bot) }, (link) =>
        callCodex({ sessionId, target, fence }, microphone, link)
      )
    }
  }

  const label = active
    ? phaseLabel
    : heldBack === 'blocked'
      ? t('components.native-chat.voice.blocked', 'Your team has disabled cloud voice.')
      : heldBack === 'dictating'
        ? t('components.native-chat.voice.dictating', 'End dictation first.')
        : elsewhere !== null
          ? t(
              'components.native-chat.voice.elsewhere',
              'You are talking to {{name}}. End that call first.',
              { name: elsewhere }
            )
          : call || fence === null
            ? phaseLabel
            : isBotGroupMemberSession(sessionId)
              ? t(
                  'components.native-chat.voice.groupNotice',
                  'Codex voice sends your audio to OpenAI. What you both say is saved as text in this group.'
                )
              : t('components.native-chat.voice.notice', 'Codex voice sends your audio to OpenAI.')

  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width) shrink-0 px-3 pt-2 sm:px-4">
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 py-1 pr-1 pl-3 text-sm">
        <span role="status" className="min-w-0 flex-1 break-words">
          <strong className="font-medium">{bot.name}</strong> · {label}
        </span>
        {!active && heldBack === null && elsewhere === null && fence !== null && (
          <Button type="button" size="sm" onClick={start}>
            {t('components.native-chat.voice.start', 'Start voice')}
          </Button>
        )}
        <Button type="button" size="sm" variant={active ? 'outline' : 'ghost'} onClick={onClose}>
          {active
            ? t('components.native-chat.voice.end', 'End voice')
            : t('components.native-chat.voice.close', 'Close')}
        </Button>
      </div>
    </div>
  )
}
