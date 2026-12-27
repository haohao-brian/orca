// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useSyncExternalStore } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type * as BotCatalog from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { makeTestBot } from '#shared/bots/bot.test-fixture'
import type { Bot } from '#shared/bot-types'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'
import type { VoiceCallLink } from './voice-call'

const seen = vi.hoisted(() => ({ calls: [] as { sessionId: string; link: VoiceCallLink }[] }))
const catalog = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  let bots: unknown[] = []
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    read: () => bots,
    set: (next: unknown[]) => {
      bots = next
      listeners.forEach((listener) => listener())
    }
  }
})
vi.mock('./codex-voice-call', () => ({
  callCodex: (chat: { sessionId: string }, _microphone: unknown, link: VoiceCallLink) => {
    seen.calls.push({ sessionId: chat.sessionId, link })
    return Promise.resolve()
  }
}))
vi.mock('@/lib/bot-catalog', async (original) => ({
  ...(await original<typeof BotCatalog>()),
  useBots: () => useSyncExternalStore(catalog.subscribe, catalog.read)
}))

import { useCodexVoicePanel } from './CodexVoice'
import { endVoiceCall } from './voice-call'
import { VoiceCallBar } from './VoiceCallBar'

const ada = makeTestBot({ id: 'ada', name: 'Ada' })
const bob = makeTestBot({ id: 'bob', name: 'Bob' })
const transport = {} as NativeChatStructuredComposerTransport

function Chat({ bot, front = true, fence = 1 }: { bot: Bot; front?: boolean; fence?: number }) {
  const voice = useCodexVoicePanel(front, `tab-${bot.id}`, {
    bot,
    sessionId: `session-${bot.id}`,
    target: { kind: 'local' },
    fence
  })
  return (
    <section>
      <button type="button" onClick={voice.controls?.toggle}>
        Voice {bot.name}
      </button>
      {voice.panel(transport)}
    </section>
  )
}

const bar = () => document.querySelector('[data-voice-call-bar]')
const status = () => screen.queryAllByRole('status').map((node) => node.textContent)
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const hide = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
}

/** The chat on screen, or another page when there is none. */
function show(chat: React.ReactNode) {
  const page = (next: React.ReactNode) => (
    <>
      {next}
      <VoiceCallBar />
    </>
  )
  const view = render(page(chat))
  return (next: React.ReactNode) => view.rerender(page(next))
}

function talk(bot: Bot) {
  press(`Voice ${bot.name}`)
  press('Start voice')
  const call = seen.calls.at(-1)!
  act(() => {
    call.link.connecting()
    call.link.live()
  })
  return call
}

beforeEach(() => {
  seen.calls = []
  catalog.set([ada, bob])
  hide(false)
})
afterEach(() => {
  act(endVoiceCall)
  cleanup()
  useAppStore.setState({ dictationState: 'idle' })
  Reflect.deleteProperty(document, 'hidden')
})

it('keeps the call through a hidden window, another page, and the way back', () => {
  const go = show(<Chat bot={ada} />)
  const call = talk(ada)
  expect(status()).toEqual(['Ada · Codex voice · Mic on'])
  expect(bar()).toBeNull()

  hide(true)
  act(() => void window.dispatchEvent(new Event('blur')))
  expect(call.link.signal.aborted).toBe(false)
  hide(false)

  go(<p>Tasks</p>)
  expect(call.link.signal.aborted).toBe(false)
  expect(bar()?.textContent).toContain('Ada · Codex voice · Mic on')

  go(<Chat bot={ada} fence={2} />)
  expect(bar()).toBeNull()
  expect(status()).toEqual(['Ada · Codex voice · Mic on'])
  expect(call.link.signal.aborted).toBe(false)
  expect(seen.calls).toHaveLength(1)

  press('End voice')
  expect(call.link.signal.aborted).toBe(true)
  expect(status()).toEqual([])
})

it('never moves the call to another chat', () => {
  const go = show(<Chat bot={ada} />)
  const call = talk(ada)
  go(<Chat key="bob" bot={bob} />)
  press('Voice Bob')
  expect(screen.queryByRole('button', { name: 'Start voice' })).toBeNull()
  expect(status()).toContain('Bob · You are talking to Ada. End that call first.')
  expect(bar()?.textContent).toContain('Ada')
  expect(call.link.signal.aborted).toBe(false)
  expect(seen.calls.map((c) => c.sessionId)).toEqual(['session-ada'])

  press('End voice')
  expect(call.link.signal.aborted).toBe(true)
  expect(bar()).toBeNull()
  press('Start voice')
  expect(seen.calls.map((c) => c.sessionId)).toEqual(['session-ada', 'session-bob'])
})

it('releases the microphone from the bar on another page', () => {
  const go = show(<Chat bot={ada} />)
  const call = talk(ada)
  go(<p>Settings</p>)
  press('End voice')
  expect(call.link.signal.aborted).toBe(true)
  expect(bar()).toBeNull()
})

it('says so when the call drops while its chat is out of sight', () => {
  const go = show(<Chat bot={ada} />)
  const call = talk(ada)
  go(<p>Settings</p>)
  act(() => call.link.fail())
  expect(call.link.signal.aborted).toBe(true)
  expect(bar()?.textContent).toContain('Voice ended.')
  press('Close')
  expect(bar()).toBeNull()
})

it('shows why Codex ended the call', () => {
  show(<Chat bot={ada} />)
  const call = talk(ada)
  act(() => call.link.fail('Usage limit reached. Try again at 9:48 PM.'))
  expect(status()).toEqual([
    'Ada · Voice ended. Codex says: Usage limit reached. Try again at 9:48 PM.'
  ])
  press('Start voice')
  expect(seen.calls).toHaveLength(2)
  expect(status()).toEqual(['Ada · Getting Codex ready…'])
})

it.each([
  ['dictation starts', () => useAppStore.setState({ dictationState: 'starting' })],
  ['the window goes away', () => void window.dispatchEvent(new Event('pagehide'))]
])('ends the call when %s', (_name, happen) => {
  show(<Chat bot={ada} />)
  const call = talk(ada)
  act(happen)
  expect(call.link.signal.aborted).toBe(true)
})

it('ends the call when its bot is paused, wherever the user is', () => {
  const go = show(<Chat bot={ada} />)
  const call = talk(ada)
  go(<p>Tasks</p>)
  act(() => catalog.set([ada, { ...bob, paused: true }]))
  expect(call.link.signal.aborted).toBe(false)
  act(() => catalog.set([{ ...ada, paused: true }, bob]))
  expect(call.link.signal.aborted).toBe(true)
})

it('closes an unused panel when its chat leaves the screen', () => {
  const go = show(<Chat bot={ada} />)
  press('Voice Ada')
  go(<Chat bot={ada} front={false} />)
  go(<Chat bot={ada} />)
  expect(status()).toEqual([])
  expect(seen.calls).toEqual([])
})
