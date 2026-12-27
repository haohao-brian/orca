// The window's one voice call. It belongs to the chat it was started in, not to that chat's view, so
// switching pages, tabs or apps leaves it running until someone ends it or the chat itself ends it.
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { createListenerSet } from '#shared/collections/listener-set'

export type VoiceCallPhase = 'preparing' | 'connecting' | 'live' | 'unavailable' | 'error'
export type VoiceCallChat = {
  /** The conversation, whichever view shows it. */
  key: string
  name: string
  /** Its bot (`botRefKey`): pausing the bot ends the call. */
  bot: string
}
export type VoiceCall = VoiceCallChat & {
  phase: VoiceCallPhase
  /** Why it ended, in the provider's words, when it gave any. */
  reason?: string
}

/** What a provider reports while it connects. Aborting `signal` must release the microphone. */
export type VoiceCallLink = {
  signal: AbortSignal
  connecting: () => void
  live: () => void
  fail: (reason?: string) => void
}

const listeners = createListenerSet()
let call: VoiceCall | null = null
let running: AbortController | null = null
let panels = 0

function publish(next: VoiceCall | null): void {
  call = next
  listeners.notify()
}

export function voiceCallActive(current: VoiceCall | null): current is VoiceCall {
  return current !== null && current.phase !== 'unavailable' && current.phase !== 'error'
}

/** Starts a call unless one is already running: the microphone never moves to another chat by itself. */
export function startVoiceCall(
  chat: VoiceCallChat,
  connect: (link: VoiceCallLink) => Promise<void>
): void {
  if (running) {
    return
  }
  const controller = new AbortController()
  running = controller
  let phase: VoiceCallPhase = 'preparing'
  const move = (next: VoiceCallPhase, reason?: string): void => {
    if (running === controller) {
      phase = next
      publish({ ...chat, phase, reason })
    }
  }
  const fail = (reason?: string): void => {
    if (running === controller) {
      move(phase === 'preparing' ? 'unavailable' : 'error', reason)
      running = null
      controller.abort()
    }
  }
  move(phase)
  void connect({
    signal: controller.signal,
    connecting: () => move('connecting'),
    live: () => move('live'),
    fail
  }).catch((error: unknown) => {
    if (!controller.signal.aborted) {
      console.warn('[voice] The call could not start:', error)
      fail()
    }
  })
}

/** Ends the call, or clears the notice a failed one left. */
export function endVoiceCall(): void {
  const controller = running
  running = null
  controller?.abort()
  if (call) {
    publish(null)
  }
}

export function useVoiceCall(): VoiceCall | null {
  return useSyncExternalStore(listeners.subscribe, () => call)
}

/** A panel that shows the call stands in for the floating bar. */
export function useShowsVoiceCall(shows: boolean): void {
  useLayoutEffect(() => {
    if (!shows) {
      return
    }
    panels += 1
    listeners.notify()
    return () => {
      panels -= 1
      listeners.notify()
    }
  }, [shows])
}

export function useVoiceCallPanelShown(): boolean {
  return useSyncExternalStore(listeners.subscribe, () => panels > 0)
}
