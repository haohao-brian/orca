import type { NativeChatTurnStatus } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type { botGroupSavedTurnStatus } from '../../../../shared/bots/bot-group-turn-end'

/** A member's status line: from the loaded journal's ended turn, else the saved end, else the running turn. */
export function botGroupTurnStatus(
  lifecycle: {
    startedAt?: number
    completedAt?: number
    durationMs?: number
    outcome?: NativeChatTurnStatus['verdict']
  } | null,
  settled: typeof lifecycle,
  saved: ReturnType<typeof botGroupSavedTurnStatus>
): NativeChatTurnStatus {
  if (settled) {
    return {
      thinking: false,
      startedAt: settled.startedAt ?? null,
      workedSeconds:
        (settled.durationMs ??
          (settled.completedAt !== undefined && settled.startedAt !== undefined
            ? settled.completedAt - settled.startedAt
            : 0)) / 1000,
      verdict: settled.outcome
    }
  }
  if (saved && 'workedSeconds' in saved) {
    return {
      thinking: false,
      startedAt: null,
      workedSeconds: saved.workedSeconds,
      verdict: saved.verdict
    }
  }
  return {
    thinking: false,
    startedAt: lifecycle?.startedAt ?? null,
    workedSeconds: null,
    verdict: lifecycle?.outcome
  }
}
