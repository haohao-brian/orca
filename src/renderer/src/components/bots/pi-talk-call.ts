import type { PiTalkCommand, PiTalkEvent } from '../../../../shared/speech/pi-talk'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { openPiTalkRoom, type PiTalkRoom } from './pi-talk-room'
import type { VoiceCallLink } from '../native-chat/voice/voice-call'

export type PiTalkState = 'waiting' | Extract<PiTalkEvent, { kind: 'state' }>['state']

// Stop the audio only. A voice interruption must not cancel other work in the group.
const QUIET = /^(stop|stop talking|be quiet|安靜|停止|不要說了|停下來|閉嘴)[\s.!。！]*$/i

function spokenSentences(reply: string): string[] {
  const prose = reply.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  return (prose.match(/[^\n。！？]+[。！？]?/gu) ?? [])
    .map((part) => part.trim())
    .filter((part) => /[\p{L}\p{N}]/u.test(part))
}

export async function connectPiTalk(
  room: PiTalkRoom,
  { signal, connecting, live, fail }: VoiceCallLink,
  show: (state: PiTalkState) => void
): Promise<void> {
  const device = window.api.speech?.piTalk
  if (!device || room.group.hostId !== 'local' || room.bot.agent !== 'pi' || room.bot.paused) {
    fail()
    return
  }
  const id = createBrowserUuid()
  const failed = (): void => {
    if (!signal.aborted) {
      fail()
    }
  }
  const send = (command: PiTalkCommand): void => {
    if (!signal.aborted) {
      void device.send(id, command).catch(failed)
    }
  }

  try {
    const conversation = await openPiTalkRoom(
      room,
      signal,
      (reply) => {
        const sentences = reply ? spokenSentences(reply) : []
        if (!sentences.length) {
          show('listening')
        }
        for (const text of sentences) {
          send({ kind: 'say', text })
        }
      },
      failed
    )
    if (signal.aborted) {
      return
    }
    const permission = await window.api.developerPermissions.request({ id: 'microphone' })
    if (signal.aborted) {
      return
    }
    if (permission.status !== 'granted') {
      failed()
      return
    }
    connecting()
    const startup = setTimeout(failed, 75_000)
    let ready = false
    const unsubscribe = device.listen(id, (event) => {
      if (signal.aborted) {
        return
      }
      if (event.kind === 'error') {
        failed()
      } else if (event.kind === 'ready') {
        clearTimeout(startup)
        ready = true
        live()
        show('listening')
      } else if (ready && event.kind === 'state') {
        show(event.state)
      } else if (ready && event.kind === 'heard') {
        if (QUIET.test(event.text) || /^\/(?:talk|voice)\s*$/i.test(event.text)) {
          conversation.interrupt()
          send({ kind: 'quiet' })
          show('listening')
          return
        }
        show('waiting')
        conversation.heard(event.text)
      }
    })
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(startup)
        unsubscribe()
        void device.send(id, { kind: 'stop' }).catch(() => {})
      },
      { once: true }
    )
    send({ kind: 'start' })
  } catch {
    failed()
  }
}
