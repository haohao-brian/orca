import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useOrcaTeamFeatureBlocked } from '@/lib/orca-team-policy'
import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '#shared/orca-profiles/orca-cloud-team-policy'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { connectCodexVoice, type VoiceChat } from './codex-voice-call'
import type { Bot } from '#shared/bot-types'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'
import type { useStructuredAgentSessionHostExecution } from '../session/status/structured-agent-session-status-hooks'

type Destination = Omit<VoiceChat, 'fence'> & { name: string; fence: number | null }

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
          name: bot.name,
          sessionId: pane.sessionId,
          target: pane.target,
          fence: execution.stopping ? null : fence
        }
      : null
  )
}

export function useCodexVoicePanel(front: boolean, view: string, destination: Destination | null) {
  const key = destination ? JSON.stringify([view, destination.sessionId, destination.target]) : null
  const [opened, setOpened] = useState<string | null>(null)
  const visible = front && key !== null && opened === key
  const close = useCallback(() => setOpened(null), [])
  useLayoutEffect(() => {
    if (opened !== null && !visible) {
      close()
    }
  }, [opened, visible, close])
  const controls = useMemo(
    () =>
      key === null
        ? undefined
        : {
            toggle: () => setOpened((shown) => (shown === key ? null : key)),
            expanded: visible
          },
    [key, visible]
  )
  const panel = (transport: NativeChatStructuredComposerTransport) => {
    if (!visible || !destination) {
      return null
    }
    const unavailable =
      transport.sessionPending || (transport.sendBlockedReason && !transport.sendOut)
    return (
      <CodexVoice
        key={key}
        {...destination}
        fence={unavailable ? null : destination.fence}
        onClose={close}
      />
    )
  }
  return { controls, panel }
}

function CodexVoice({
  name,
  sessionId,
  target,
  fence,
  onClose
}: Destination & {
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const blocked = useOrcaTeamFeatureBlocked(ORCA_CLOUD_TEAM_POLICY_FLAGS.cloudVoice)
  const dictating = useAppStoreKey(
    'dictationState',
    (s) => s === 'starting' || s === 'listening' || s === 'stopping'
  )
  const microphone = useAppStoreKey('settings', (s) => s?.voice)
  const call = useRef<{ controller: AbortController; fence: number | null } | null>(null)
  const [state, setState] = useState<
    'ready' | 'preparing' | 'unavailable' | 'connecting' | 'live' | 'error'
  >('ready')
  const unavailable = blocked || dictating || fence === null

  useLayoutEffect(() => {
    const stop = (): void => {
      call.current?.controller.abort()
      call.current = null
    }
    const hide = (): void => {
      if (document.hidden) {
        stop()
        onClose()
      }
    }
    if (unavailable) {
      stop()
      setState('ready')
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [unavailable, onClose])

  useLayoutEffect(() => {
    // During wake-up the view can still be catching up to the newly acquired fence.
    const active = call.current
    if (active && active.fence !== null && fence !== null && fence > active.fence) {
      active.controller.abort()
      call.current = null
      setState('unavailable')
    }
  }, [fence, state])

  const start = async (): Promise<void> => {
    if (unavailable || document.hidden || call.current) {
      return
    }
    const controller = new AbortController()
    call.current = { controller, fence: null }
    setState('preparing')
    const fail = (): void => {
      if (!controller.signal.aborted) {
        controller.abort()
        call.current = null
        setState('error')
      }
    }
    try {
      const ready = await callRuntimeRpc<{ fence: number }>(
        target,
        'agentSession.prepareCodexVoice',
        { sessionId, fence },
        { signal: controller.signal, abortableLocal: true, timeoutMs: 40_000 }
      )
      if (controller.signal.aborted || call.current?.controller !== controller) {
        return
      }
      if (!Number.isSafeInteger(ready.fence) || ready.fence < fence) {
        throw new Error('Invalid voice session.')
      }
      call.current.fence = ready.fence
      setState('connecting')
      void connectCodexVoice(
        { sessionId, target, fence: ready.fence },
        microphone,
        controller.signal,
        () => {
          if (!controller.signal.aborted) {
            setState('live')
          }
        },
        fail
      ).catch(fail)
    } catch {
      if (!controller.signal.aborted) {
        controller.abort()
        call.current = null
        setState('unavailable')
      }
    }
  }

  const active = state === 'preparing' || state === 'connecting' || state === 'live'
  const label = blocked
    ? t('components.native-chat.voice.blocked', 'Your team has disabled cloud voice.')
    : dictating
      ? t('components.native-chat.voice.dictating', 'End dictation first.')
      : fence === null || state === 'unavailable'
        ? t(
            'components.native-chat.voice.offline',
            'Codex is not ready. Check the chat connection and permissions, then try again.'
          )
        : state === 'preparing'
          ? t('components.native-chat.voice.preparing', 'Getting Codex ready…')
          : state === 'error'
            ? t(
                'components.native-chat.voice.error',
                'Voice ended. Check your microphone and connection, then try again.'
              )
            : state === 'connecting'
              ? t('components.native-chat.voice.connecting', 'Connecting to Codex…')
              : state === 'live'
                ? t('components.native-chat.voice.live', 'Codex voice · Mic on')
                : t(
                    'components.native-chat.voice.notice',
                    'Codex voice sends your audio to OpenAI.'
                  )

  return (
    <div className="mx-auto w-full max-w-(--chat-content-max-width) shrink-0 px-3 pt-2 sm:px-4">
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 py-1 pr-1 pl-3 text-sm">
        <span role="status" className="min-w-0 flex-1 break-words">
          <strong className="font-medium">{name}</strong> · {label}
        </span>
        {!active && !unavailable && (
          <Button type="button" size="sm" onClick={() => void start()}>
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
