import { ORCA_CLOUD_TEAM_POLICY_FLAGS } from '#shared/orca-profiles/orca-cloud-team-policy'
import { onTeamFeatureBlockChanged } from '../../../../../orca-profiles/cloud-auth/active-team-capabilities'
import {
  CodexVoiceParams,
  PrepareCodexVoiceParams
} from '#shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { assertTeamAllowsCloudVoice } from '../../../../../speech/voice-team-policy'
import { defineMethod, defineStreamingMethod, type RpcContext } from '../../../core'
import {
  requireStructuredSessionHost,
  structuredCallerFor
} from '../creation/structured-agent-session-gate'
import { bindStructuredAgentSessionStream } from './structured-agent-session-status-stream'
import { structuredAgentSessionSubscriptionId } from './structured-agent-session-subscription-id'

function voiceSession(ctx: RpcContext, sessionId: string, fence: number) {
  const host = requireStructuredSessionHost(ctx, sessionId)
  const assertAccess = (): void => {
    ctx.signal?.throwIfAborted()
    assertTeamAllowsCloudVoice()
    if (requireStructuredSessionHost(ctx, sessionId) !== host) {
      throw new Error('The Codex host changed.')
    }
  }
  return { voice: host.mutations.voice, target: { sessionId, fence, assertAccess } }
}

export const PREPARE_CODEX_VOICE_METHOD = defineMethod({
  name: 'agentSession.prepareCodexVoice',
  permission: 'workspace',
  share: 'not-shared',
  params: PrepareCodexVoiceParams,
  handler: async ({ sessionId, fence }, ctx) => {
    const { voice, target } = voiceSession(ctx, sessionId, fence)
    return voice.prepare(target, structuredCallerFor(ctx).callerKey)
  }
})

export const CODEX_VOICE_METHOD = defineStreamingMethod({
  name: 'agentSession.codexVoice',
  permission: 'workspace',
  share: 'not-shared',
  params: CodexVoiceParams,
  handler: async ({ sessionId, fence, sdp }, ctx, emit) => {
    const { voice, target } = voiceSession(ctx, sessionId, fence)
    const id = `voice:${structuredAgentSessionSubscriptionId(ctx, sessionId)}`
    let stop: (() => void) | undefined
    const unwatch = onTeamFeatureBlockChanged(
      ORCA_CLOUD_TEAM_POLICY_FLAGS.cloudVoice,
      (blocked) => {
        if (blocked) {
          stop?.()
        }
      }
    )
    const stream = bindStructuredAgentSessionStream(ctx, id, () => {
      unwatch()
      stop?.()
    })
    try {
      stop = await voice.open(
        {
          ...target,
          assertAccess: () => {
            if (stream.isClosed()) {
              throw new Error('Voice request cancelled.')
            }
            target.assertAccess()
          }
        },
        sdp,
        (answer) => {
          if (!stream.isClosed()) {
            emit(answer)
            if (typeof answer !== 'string') {
              stream.close()
            }
          }
        }
      )
      if (stream.isClosed()) {
        stop()
      }
    } catch (error) {
      stream.close()
      throw error
    }
  }
})
