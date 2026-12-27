import { nextAgentSessionFence } from '../../../../shared/agent-session/lifecycle/leases/agent-session-next-fence'
import { structuredAgentSessionImmediatePermission } from '../options/structured-agent-session-launch-permission'
import { waitForStructuredAgentSessionStart } from '../startup/structured-agent-session-start-readiness'
import type { CodexVoiceAnswer } from '../providers/structured-agent-session-adapter-account'
import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'
import { selectStructuredAgentSessionOperationChild } from './structured-agent-session-operation-child'
import { rewindInDoubt } from './structured-agent-session-send-preparation'

type VoiceTarget = {
  sessionId: string
  fence: number
  assertAccess: () => void
}

function voiceTarget(context: StructuredAgentSessionMutationContext, target: VoiceTarget) {
  const { sessionId, fence } = target
  target.assertAccess()
  const { deps } = context
  const record = deps.store.requireWritableRecord(sessionId)
  const { adapter } = deps
  if (
    !record ||
    record.provider !== 'codex' ||
    !deps.agents.registration(record.provider) ||
    !adapter.openVoice ||
    deps.isReadOnlySession?.(sessionId) ||
    record.lease.runtimeFence !== fence ||
    record.lease.handoffStage ||
    record.lease.unreconciled ||
    rewindInDoubt(record)
  ) {
    throw new Error('Codex voice is unavailable for this chat.')
  }
  return { record, adapter, open: adapter.openVoice }
}

/** A view can trail a run that just ended. The person asked for this chat, not for that run. */
function currentTarget(
  context: StructuredAgentSessionMutationContext,
  target: VoiceTarget
): VoiceTarget {
  const lease = context.deps.store.getRecord(target.sessionId)?.lease
  return { ...target, fence: Math.max(target.fence, lease?.runtimeFence ?? 0) }
}

function readyVoice(context: StructuredAgentSessionMutationContext, target: VoiceTarget) {
  const { record, adapter, open } = voiceTarget(context, target)
  const current = selectStructuredAgentSessionOperationChild(context, target.sessionId)
  if (
    record.lease.claimStatus !== 'live' ||
    !current.ok ||
    current.child?.fence !== target.fence ||
    current.readiness ||
    adapter.runningPermissionMode?.(target.sessionId) !==
      (structuredAgentSessionImmediatePermission(context.deps, record) ?? 'own')
  ) {
    throw new Error('Codex voice needs the current chat and its current permissions.')
  }
  return open
}

export function structuredAgentSessionVoice(
  getContext: () => StructuredAgentSessionMutationContext
) {
  return {
    async prepare(target: VoiceTarget, callerKey: string) {
      const context = getContext()
      const { sessionId } = target
      const claimed = await context.serialize(sessionId, async () => {
        // A chat still starting has no selectable child, and its lease no proven owner, yet: join that
        // start instead of refusing.
        const starting = context.startFlights.get(sessionId)
        if (starting) {
          target.assertAccess()
          return { start: starting }
        }
        const chat = currentTarget(context, target)
        const { record } = voiceTarget(context, chat)
        if (record.lease.claimStatus === 'live') {
          return { fence: chat.fence }
        }
        if (
          record.lease.claimStatus !== 'released' ||
          !(await context.openConversation(sessionId))
        ) {
          throw new Error('This Codex chat cannot be resumed.')
        }
        // A call may follow only the lease it starts, never a later replacement.
        const { record: current } = voiceTarget(context, chat)
        if (current.lease.claimStatus !== 'released' || context.sessions.get(sessionId)?.child) {
          throw new Error('The Codex chat changed during voice startup.')
        }
        return {
          fence: nextAgentSessionFence(current.lease),
          start: await context.claimAgent(sessionId, callerKey)
        }
      })
      // Start and readiness both need the session lane to make progress.
      if ('start' in claimed && claimed.start) {
        const started = claimed.start.outcome.then((outcome) =>
          outcome.ok ? ('ready' as const) : ('ended' as const)
        )
        if ((await waitForStructuredAgentSessionStart(started, 20_000)) !== 'ready') {
          throw new Error('Could not resume Codex for voice.')
        }
      }
      const fence = claimed.fence ?? currentTarget(context, target).fence
      const current = selectStructuredAgentSessionOperationChild(context, sessionId)
      if (
        !current.ok ||
        !current.child ||
        current.child.fence !== fence ||
        (current.readiness && (await current.readiness.wait(15_000)) !== 'ready')
      ) {
        throw new Error('Codex is not ready for voice.')
      }
      return context.serialize(sessionId, async () => {
        readyVoice(context, { ...target, fence })
        return { fence }
      })
    },
    open(target: VoiceTarget, sdp: string, emit: (answer: CodexVoiceAnswer) => void) {
      const context = getContext()
      return context.serialize(target.sessionId, async () => {
        const open = readyVoice(context, target)
        return open(target.sessionId, target.fence, sdp, emit)
      })
    }
  }
}
