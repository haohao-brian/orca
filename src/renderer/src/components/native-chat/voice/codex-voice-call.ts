import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import type { VoiceSettings } from '#shared/speech/speech-types'
import {
  buildAudioCaptureConstraints,
  listVoiceMicrophoneDevices,
  resolveMicrophoneDevice
} from '@/components/dictation/microphone-devices'
import type { VoiceCallLink } from './voice-call'

export type VoiceChat = { target: RuntimeClientTarget; sessionId: string; fence: number }

// A changed network or a waking Mac drops the connection for a moment; WebRTC usually restores it.
const RECONNECT_MS = 15_000

/** Wakes the chat's Codex if it is idle, then connects the microphone and speaker to it. */
export async function callCodex(
  chat: VoiceChat,
  microphone: VoiceSettings | undefined,
  link: VoiceCallLink
): Promise<void> {
  const ready = await callRuntimeRpc<{ fence: number }>(
    chat.target,
    'agentSession.prepareCodexVoice',
    { sessionId: chat.sessionId, fence: chat.fence },
    { signal: link.signal, abortableLocal: true, timeoutMs: 40_000 }
  )
  if (link.signal.aborted) {
    return
  }
  if (!Number.isSafeInteger(ready.fence) || ready.fence < chat.fence) {
    throw new Error('Invalid voice session.')
  }
  link.connecting()
  await connectCodexVoice({ ...chat, fence: ready.fence }, microphone, link)
}

function refusal(answer: unknown): string | undefined {
  const error = typeof answer === 'object' && answer && 'error' in answer ? answer.error : null
  return typeof error === 'string' ? error.trim().slice(0, 300) : undefined
}

async function connectCodexVoice(
  chat: VoiceChat,
  microphone: VoiceSettings | undefined,
  { signal, live, fail }: VoiceCallLink
): Promise<void> {
  const drop = (): void => fail()
  const permission = await window.api.developerPermissions.request({ id: 'microphone' })
  if (signal.aborted) {
    return
  }
  if (permission.status !== 'granted' && permission.status !== 'unsupported') {
    throw new Error('Microphone access denied')
  }

  const devices = microphone?.microphoneDeviceId
    ? await navigator.mediaDevices.enumerateDevices().then(listVoiceMicrophoneDevices, () => null)
    : null
  const input = resolveMicrophoneDevice({
    devices,
    preferredDeviceId: microphone?.microphoneDeviceId,
    preferredDeviceLabel: microphone?.microphoneDeviceLabel
  })
  if (signal.aborted) {
    return
  }
  if (input.kind === 'missing') {
    throw new Error('Selected microphone is unavailable')
  }
  const stream = await navigator.mediaDevices.getUserMedia(
    buildAudioCaptureConstraints(input.deviceId)
  )
  const release = (): void => stream.getTracks().forEach((track) => track.stop())
  if (signal.aborted) {
    release()
    return
  }
  signal.addEventListener('abort', release, { once: true })
  const mic = stream.getAudioTracks()[0]
  if (!mic || mic.readyState === 'ended') {
    throw new Error('No microphone')
  }
  mic.onended = drop

  const peer = new RTCPeerConnection()
  const audio = new Audio()
  const timeout = setTimeout(drop, 25000)
  let reconnecting: ReturnType<typeof setTimeout> | undefined
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timeout)
      clearTimeout(reconnecting)
      peer.close()
      audio.pause()
      audio.srcObject = null
    },
    { once: true }
  )
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === 'connected') {
      clearTimeout(timeout)
      clearTimeout(reconnecting)
      live()
    } else if (peer.connectionState === 'disconnected') {
      clearTimeout(reconnecting)
      reconnecting = setTimeout(drop, RECONNECT_MS)
    } else if (peer.connectionState === 'failed') {
      fail()
    }
  }
  peer.ontrack = ({ track }) => {
    if (!signal.aborted && track.kind === 'audio') {
      track.onended = drop
      audio.srcObject = new MediaStream([track])
      void audio.play().catch(drop)
    }
  }
  peer.addTrack(mic, stream)
  peer.createDataChannel('oai-events')
  const offer = await peer.createOffer()
  await peer.setLocalDescription(offer)
  if (signal.aborted) {
    return
  }
  const subscription = await subscribeRuntimeRpc(
    chat.target,
    'agentSession.codexVoice',
    { sessionId: chat.sessionId, fence: chat.fence, sdp: offer.sdp },
    {
      onEvent: (answer) => {
        if (typeof answer !== 'string') {
          fail(refusal(answer))
        } else if (!signal.aborted) {
          void peer.setRemoteDescription({ type: 'answer', sdp: answer }).catch(drop)
        }
      },
      onClose: drop,
      onError: drop
    }
  )
  if (signal.aborted) {
    subscription.unsubscribe()
  } else {
    signal.addEventListener('abort', () => subscription.unsubscribe(), { once: true })
  }
}
