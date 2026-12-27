import { useSyncExternalStore } from 'react'
import { createListenerSet } from '../../../../../shared/collections/listener-set'
import type { Translate } from '@/i18n/use-translate'
import type { PiTalkState } from '../../bots/pi-talk-call'
import type { VoiceCallPhase } from './voice-call'

export const PI_TALK_PREFIX = 'pi-talk:'

// The floating bar and the group panel can trade places while the microphone stays open.
const listeners = createListenerSet()
let activity: PiTalkState = 'listening'

export function showPiTalkActivity(next: PiTalkState): void {
  if (activity !== next) {
    activity = next
    listeners.notify()
  }
}

const snapshot = () => activity

export function usePiTalkStatus(t: Translate, phase: VoiceCallPhase): string {
  const state = useSyncExternalStore(listeners.subscribe, snapshot)
  switch (phase === 'live' ? state : phase) {
    case 'preparing':
      return t('components.native-chat.piTalk.preparing', 'Checking the Pi group chat…')
    case 'connecting':
      return t('components.native-chat.piTalk.connecting', 'Starting Pi Talk on this Mac…')
    case 'listening':
      return t('components.native-chat.piTalk.listening', 'Mic on · Listening')
    case 'hearing':
      return t('components.native-chat.piTalk.hearing', 'Mic on · Hearing you')
    case 'thinking':
      return t('components.native-chat.piTalk.thinking', 'Mic on · Transcribing')
    case 'waiting':
      return t('components.native-chat.piTalk.waiting', 'Mic on · Waiting for Pi')
    case 'speaking':
      return t('components.native-chat.piTalk.speaking', 'Mic on · Pi is speaking')
    case 'unavailable':
      return t(
        'components.native-chat.piTalk.unavailable',
        'Check the Pi group chat and microphone permission.'
      )
    case 'error':
      return t(
        'components.native-chat.piTalk.error',
        'Voice ended. Check Pi Talk on this Mac and the Mac Studio speech service.'
      )
  }
}
