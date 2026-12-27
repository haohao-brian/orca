import { systemPreferences, type IpcMainInvokeEvent } from 'electron'
import type { PiTalkCommand, PiTalkEvent } from '../../shared/speech/pi-talk'
import { openPiTalkDevice } from '../speech/pi-talk-device'
import { reserveLocalForwardPort } from '../ssh/system-transport/forwarding/system-ssh-forward-port-reservation'
import { isFullTrustRendererSender } from './renderer-requests/main-renderer-sender-trust'
import { abortWhenRendererGone } from './renderer-requests/renderer-lifetime-abort'

type Call = {
  id: string
  sender: Electron.WebContents
  device?: ReturnType<typeof openPiTalkDevice>
  stop: () => void
}

let current: Call | null = null

async function start(id: string, sender: Electron.WebContents): Promise<void> {
  if (current || systemPreferences.getMediaAccessStatus('microphone') !== 'granted') {
    throw new Error('Pi Talk needs an available microphone.')
  }
  const lifetime = abortWhenRendererGone(sender)
  const stop = (): void => {
    if (current?.stop !== stop) {
      return
    }
    const { device } = current
    current = null
    lifetime.dispose()
    device?.close()
  }
  const emit = (event: PiTalkEvent): void => {
    if (current?.stop !== stop) {
      return
    }
    if (event.kind === 'error') {
      stop()
    }
    if (!sender.isDestroyed() && !lifetime.signal.aborted) {
      sender.send('speech:piTalkEvent', id, event)
    }
  }
  const call: Call = { id, sender, stop }
  current = call
  lifetime.signal.addEventListener('abort', stop, { once: true })
  try {
    // A different app may already own pi-talk's default port. Give this call its own forward.
    const port = await reserveLocalForwardPort(0)
    if (current === call && !lifetime.signal.aborted) {
      call.device = openPiTalkDevice(port, emit)
    }
  } catch {
    stop()
    throw new Error('Cannot open the local Pi Talk audio helper.')
  }
}

export async function handlePiTalk(
  event: IpcMainInvokeEvent,
  id: string,
  command: PiTalkCommand
): Promise<void> {
  const { sender, senderFrame } = event
  if (
    process.platform !== 'darwin' ||
    !isFullTrustRendererSender(sender) ||
    !senderFrame ||
    senderFrame !== sender.mainFrame ||
    typeof id !== 'string' ||
    !id ||
    id.length > 128
  ) {
    throw new Error('Pi Talk is only available in a local Mac app window.')
  }
  if (command?.kind === 'start') {
    await start(id, sender)
    return
  }
  if (current?.sender !== sender || current.id !== id) {
    return
  }
  switch (command?.kind) {
    case 'stop':
      current.stop()
      break
    case 'quiet':
      current.device?.write(null)
      break
    case 'say':
      if (
        typeof command.text === 'string' &&
        command.text.length > 0 &&
        command.text.length <= 4000
      ) {
        current.device?.write(command.text)
      }
  }
}
