import { expect, it } from 'vitest'
import { createCodexJournalTranslator } from '../../../../codex/structured/journal/codex-structured-journal-translation'
import {
  HOST_TEST_NOW as NOW,
  HOST_TEST_SESSION as SESSION,
  HOST_TEST_THREAD as THREAD
} from './structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from './structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'

it('wakes the same conversation for voice from a view behind its last run, without inventing a turn', async () => {
  let talking = false
  let permission: 'ask' | 'full-access' = 'ask'
  const rig = await createQueuedMessageTestRig({
    restartable: true,
    wrapAdapter: (provider) => ({
      ...provider,
      runningPermissionMode: () => permission,
      hasActiveVoice: () => talking,
      openVoice: () => {
        talking = true
        return () => {
          talking = false
        }
      }
    })
  })
  try {
    const { host, store } = rig
    const voice = host.mutations.voice
    await eventually(() =>
      expect(host.collaboratorsForTests().sessions.get(SESSION)?.child?.phase).toBe('ready')
    )
    const fence = () => store.getRecord(SESSION)!.lease.runtimeFence
    await store.replaceSessionOptions({
      sessionId: SESSION,
      fence: fence(),
      permissionMode: 'ask',
      now: NOW
    })
    const target = () => ({ sessionId: SESSION, fence: fence(), assertAccess: () => {} })
    const stale = target()
    await host.releaseIdleSession(SESSION)
    const idle = target()
    expect(idle.fence).toBeGreaterThan(stale.fence)
    const ahead = { ...idle, fence: idle.fence + 1 }
    await expect(voice.prepare(ahead, 'person')).rejects.toThrow('unavailable')
    const ready = await voice.prepare(stale, 'person')
    expect(ready.fence).toBeGreaterThan(idle.fence)
    expect(ready.fence).toBe(fence())
    await expect(voice.open(idle, 'offer', () => {})).rejects.toThrow('unavailable')
    permission = 'full-access'
    await expect(voice.open(target(), 'offer', () => {})).rejects.toThrow('permissions')
    permission = 'ask'
    const hangUp = await voice.open(target(), 'offer', () => {})
    await host.releaseIdleSession(SESSION)
    expect(host.agentRunning(SESSION)).toBe(true)
    expect((await host.currentWork(SESSION))?.working()).toBe(false)
    hangUp()
    await host.releaseIdleSession(SESSION)
    expect(host.agentRunning(SESSION)).toBe(false)
  } finally {
    await rig.dispose()
  }
})

it('waits for a chat that is still starting before it prepares voice', async () => {
  const rig = await createQueuedMessageTestRig({
    starting: true,
    restartable: true,
    wrapAdapter: (provider) => ({
      ...provider,
      runningPermissionMode: () => 'ask',
      openVoice: () => () => {}
    })
  })
  try {
    const { host, store } = rig
    const { sessions, runtimeState } = host.collaboratorsForTests()
    const fence = () => store.getRecord(SESSION)!.lease.runtimeFence
    const target = () => ({ sessionId: SESSION, fence: fence(), assertAccess: () => {} })
    rig.proveOpen()
    await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
    await store.replaceSessionOptions({
      sessionId: SESSION,
      fence: fence(),
      permissionMode: 'ask',
      now: NOW
    })
    await host.releaseIdleSession(SESSION)

    const woken = host.mutations.voice.prepare(target(), 'person')
    await eventually(() => {
      expect(store.getRecord(SESSION)?.lease.claimStatus).toBe('live')
      expect(runtimeState.startFlights.has(SESSION)).toBe(true)
      expect(sessions.get(SESSION)?.child?.phase).toBe('starting')
    })
    let settled = false
    const joined = host.mutations.voice.prepare(target(), 'person').finally(() => (settled = true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settled).toBe(false)
    rig.proveOpen()
    expect(await joined).toEqual({ fence: fence() })
    expect(await woken).toEqual({ fence: fence() })
  } finally {
    await rig.dispose()
  }
})

it('joins a start whose lease has no proven owner yet', async () => {
  const rig = await createQueuedMessageTestRig({
    restartable: true,
    wrapAdapter: (provider) => ({
      ...provider,
      runningPermissionMode: () => 'ask',
      openVoice: () => () => {}
    })
  })
  try {
    const { host, store } = rig
    const { sessions } = host.collaboratorsForTests()
    const lease = () => store.getRecord(SESSION)!.lease
    const target = () => ({
      sessionId: SESSION,
      fence: lease().runtimeFence,
      assertAccess: () => {}
    })
    await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
    await store.replaceSessionOptions({
      sessionId: SESSION,
      fence: lease().runtimeFence,
      permissionMode: 'ask',
      now: NOW
    })
    await host.releaseIdleSession(SESSION)

    const acquired = rig.holdNextStart()
    const woken = host.mutations.voice.prepare(target(), 'person')
    await eventually(() => expect(lease().handoffStage).toBe('new-owner-proving'))
    const joined = host.mutations.voice.prepare(target(), 'person')
    acquired()
    expect(await joined).toEqual({ fence: lease().runtimeFence })
    expect(await woken).toEqual({ fence: lease().runtimeFence })
  } finally {
    await rig.dispose()
  }
})

for (const committed of [false, true]) {
  it(`keeps a finished run's agent when the next turn ${committed ? 'commits' : 'arrives'} during early release`, async () => {
    let injected = false
    const rig = await createQueuedMessageTestRig()
    let translator: ReturnType<typeof createCodexJournalTranslator> | undefined
    try {
      const { sessions } = rig.host.collaboratorsForTests()
      await eventually(() => expect(sessions.get(SESSION)?.child?.phase).toBe('ready'))
      const events = rig.providerEvents()
      translator = createCodexJournalTranslator({
        sink: events,
        primaryThreadId: () => THREAD,
        sessionId: SESSION,
        now: () => NOW
      })
      const turn = (id: string, completed = false) =>
        translator!.handle({
          type: 'notification',
          sessionId: SESSION,
          threadId: THREAD,
          method: completed ? 'turn/completed' : 'turn/started',
          params: {
            threadId: THREAD,
            turn: { id, status: completed ? 'completed' : 'inProgress' }
          },
          observedAt: NOW
        })
      const run = await rig.workingSend()
      await rig.settleAccepted(run, 'completed-run')
      turn('turn-completed-run')
      turn('turn-completed-run', true)
      expect(await events.written!()).toEqual({ ok: true })
      expect((await rig.host.currentWork(SESSION))?.working()).toBe(false)
      const child = sessions.get(SESSION)!.child!
      const journal = sessions.get(SESSION)!.journal
      const readWork = journal.readWork.bind(journal)
      let workReads = 0
      journal.readWork = async (capture, operation, signal) => {
        const answer = await readWork(capture, operation, signal)
        if (operation.kind === 'child-work' && ++workReads === 2) {
          injected = true
          // The next provider turn reaches the real translator/sink while the last SQL answer is in flight.
          const admitted = turn('provider-wakeup')
          expect(admitted.accepted).toBe(true)
          if (committed) {
            expect(await events.written!()).toEqual({ ok: true })
          }
        }
        return answer
      }

      await rig.host.releaseIdleSession(SESSION)
      expect(injected).toBe(true)
      expect(sessions.get(SESSION)?.child).toBe(child)
      expect(child.close).toBeUndefined()
      expect(await events.written!()).toEqual({ ok: true })
      expect((await rig.host.currentWork(SESSION))?.working()).toBe(true)

      turn('provider-wakeup', true)
      expect(await events.written!()).toEqual({ ok: true })
      await rig.host.releaseIdleSession(SESSION)
      expect(sessions.get(SESSION)?.child).toBeUndefined()
    } finally {
      translator?.dispose()
      await rig.dispose()
    }
  })
}
