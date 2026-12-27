import { useTranslate } from '@/i18n/use-translate'
import type { BotGroupMessage } from '../../../../shared/bots/bot-group'
import { MessageRow } from '../native-chat/messages/rows/NativeChatMessageRow'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'

/** A spoken line saved in the room: the owner's question or the member's reply, with no new turn. */
export function BotGroupVoiceLine({
  message,
  onScrollMessageToTop
}: {
  message: BotGroupMessage
  onScrollMessageToTop: (row: HTMLElement, edge?: 'start' | 'end', inset?: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  const speaker =
    message.author.kind === 'owner' ? t('bots.groups.voiceOwner', 'You') : message.author.name
  const row: NativeChatMessage = {
    id: message.id,
    role: message.author.kind === 'owner' ? 'user' : 'assistant',
    blocks: message.text ? [{ type: 'text', text: message.text }] : [],
    timestamp: message.createdAt,
    source: 'transcript'
  }
  return (
    <div data-group-voice-line="" data-group-voice-role={message.author.kind}>
      <p className="text-xs text-chat-foreground-faint">
        {t('bots.groups.voiceLine', '{{speaker}} · voice, visible to this group', { speaker })}
      </p>
      <MessageRow
        message={row}
        expandSignal={false}
        structuredAttachments
        runtimeContext={null}
        onScrollMessageToTop={onScrollMessageToTop}
      />
    </div>
  )
}
