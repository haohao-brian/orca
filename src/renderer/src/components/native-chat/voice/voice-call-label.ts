import { useTranslate } from '@/i18n/use-translate'
import { useOrcaTeamFeatureBlocked } from '@/lib/orca-team-policy'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '#shared/orca-profiles/orca-cloud-team-policy'
import { useVoiceCall, type VoiceCallPhase } from './voice-call'
import { PI_TALK_PREFIX, usePiTalkStatus } from './pi-talk-status'

/** What in this window rules a call out, wherever its chat is. */
export function useVoiceHeldBack(): 'blocked' | 'dictating' | null {
  const blocked = useOrcaTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.cloudVoice)
  const dictating = useAppStoreKey(
    'dictationState',
    (s) => s === 'starting' || s === 'listening' || s === 'stopping'
  )
  return blocked ? 'blocked' : dictating ? 'dictating' : null
}

export function useVoiceCallLabel(phase: VoiceCallPhase, reason?: string): string {
  const t = useTranslate()
  const current = useVoiceCall()
  const piStatus = usePiTalkStatus(t, phase)
  if (current?.key.startsWith(PI_TALK_PREFIX)) {
    return piStatus
  }
  switch (phase) {
    case 'preparing':
      return t('components.native-chat.voice.preparing', 'Getting Codex ready…')
    case 'connecting':
      return t('components.native-chat.voice.connecting', 'Connecting to Codex…')
    case 'live':
      return t('components.native-chat.voice.live', 'Codex voice · Mic on')
    case 'unavailable':
      return t(
        'components.native-chat.voice.offline',
        'Codex is not ready. Check the chat connection and permissions, then try again.'
      )
    case 'error':
      return reason
        ? t('components.native-chat.voice.refused', 'Voice ended. Codex says: {{reason}}', {
            reason
          })
        : t(
            'components.native-chat.voice.error',
            'Voice ended. Check your microphone and connection, then try again.'
          )
  }
}
