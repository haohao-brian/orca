import type { Translate } from '@/i18n/use-translate'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'

export type VoiceCommand = 'talk' | 'voice'

export function voiceCommand(
  controls: NativeChatStructuredComposerTransport['voice']
): VoiceCommand | undefined {
  return controls && (controls.command ?? 'voice')
}

export function voiceDescription(command: VoiceCommand, t: Translate): string {
  return command === 'talk'
    ? t('components.native-chat.piTalk.description', 'Talk to Pi')
    : t('components.native-chat.voice.description', 'Talk to Codex in this chat')
}

export function matchesVoiceDraft(draft: string, command?: VoiceCommand): boolean {
  return command === 'talk'
    ? /^\/talk\s*$/i.test(draft)
    : command === 'voice' && /^\/voice\s*$/i.test(draft)
}
