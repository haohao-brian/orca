import { useCallback, useLayoutEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { botRefKey } from '@/lib/bot-hosts'
import type { NativeChatStructuredComposerTransport } from '../native-chat/composer/submit/native-chat-structured-composer-transport'
import { PI_TALK_PREFIX, showPiTalkActivity } from '../native-chat/voice/pi-talk-status'
import {
  endVoiceCall,
  startVoiceCall,
  useShowsVoiceCall,
  useVoiceCall,
  voiceCallActive
} from '../native-chat/voice/voice-call'
import { useVoiceCallLabel, useVoiceHeldBack } from '../native-chat/voice/voice-call-label'
import { connectPiTalk } from './pi-talk-call'
import type { PiTalkRoom } from './pi-talk-room'

export function usePiTalkPanel(
  front: boolean,
  draftScope: string,
  room: PiTalkRoom | null,
  held: boolean
) {
  const current = useVoiceCall()
  const scope = `${PI_TALK_PREFIX}${JSON.stringify(draftScope)}:`
  const key = room && `${scope}${room.sessionId}`
  const [opened, setOpened] = useState<string | null>(null)
  const calling = current?.key === key
  const visible = front && key !== null && (opened === key || calling)
  const close = useCallback(() => {
    setOpened(null)
    if (calling) {
      endVoiceCall()
    }
  }, [calling])
  useLayoutEffect(() => {
    if (opened && !visible) {
      setOpened(null)
    }
    // A hidden pane defers to the call bar. Changing the audience in this room ends its call.
    if (front && current?.key.startsWith(scope) && !calling) {
      endVoiceCall()
    }
  }, [calling, current, front, opened, scope, visible])
  const controls = useMemo(
    () =>
      key === null
        ? undefined
        : {
            command: 'talk' as const,
            toggle: () => (visible ? close() : setOpened(key)),
            expanded: visible
          },
    [key, visible, close]
  )
  const panel = (transport: NativeChatStructuredComposerTransport) => {
    if (!visible || !room || !key) {
      return null
    }
    const unavailable = held || !!transport.sessionPending || !!transport.sendBlockedReason
    return <PiTalkPanel key={key} room={room} chat={key} held={unavailable} onClose={close} />
  }
  return { controls, panel }
}

function PiTalkPanel({
  room,
  chat,
  held,
  onClose
}: {
  room: PiTalkRoom
  chat: string
  held: boolean
  onClose: () => void
}) {
  const t = useTranslate()
  const heldBack = useVoiceHeldBack()
  const current = useVoiceCall()
  const call = current?.key === chat ? current : null
  const active = voiceCallActive(call)
  const elsewhere = !call && voiceCallActive(current) ? current.name : null
  const phaseLabel = useVoiceCallLabel(call?.phase ?? 'unavailable', call?.reason)
  useShowsVoiceCall(call !== null)
  const start = (): void => {
    if (document.hidden || held || heldBack || elsewhere !== null) {
      return
    }
    const { bot } = room
    startVoiceCall({ key: chat, name: bot.name, bot: botRefKey(bot) }, (link) =>
      connectPiTalk(room, link, showPiTalkActivity)
    )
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
          : held
            ? t('components.native-chat.piTalk.wait', 'Waiting for the group chat to be ready…')
            : call
              ? phaseLabel
              : undefined
  return (
    <PiTalkControls
      name={room.bot.name}
      label={label}
      active={active}
      onStart={!active && !held && !heldBack && elsewhere === null ? start : undefined}
      onClose={onClose}
    />
  )
}

export function PiTalkControls({
  name,
  label,
  active,
  onStart,
  onClose
}: {
  name: string
  label?: string
  active: boolean
  onStart?: () => void
  onClose: () => void
}) {
  const t = useTranslate()
  const notice = t(
    'components.native-chat.piTalk.notice',
    'This Mac transcribes your speech and posts it to the group. Mac Studio reads Pi’s replies aloud.'
  )
  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width) shrink-0 px-3 pt-2 sm:px-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-muted/30 py-1 pr-1 pl-3 text-sm">
        <span role="status" className="min-w-0 flex-1 basis-52 break-words py-1">
          <strong className="font-medium">{name}</strong> · {label ?? notice}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {onStart && (
            <Button type="button" size="sm" onClick={onStart}>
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
    </div>
  )
}
