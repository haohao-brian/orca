/** The time a member's status line shows: its end, its start while it runs, or when it queued. Undefined when the
 *  record holds none, so nothing is made up. */
export function botGroupTurnLineTime({
  turn,
  settled,
  startedAt,
  working,
  finished,
  waiting,
  queued,
  submission
}: {
  turn: { completedAt?: number; requestedAt?: number }
  /** The loaded journal's ended turn row. */
  settled: { completedAt?: number } | null
  startedAt: number | undefined
  working: boolean
  finished: boolean
  waiting: boolean
  /** The client still holds a queued card for the member. */
  queued: boolean
  submission:
    | {
        dispatchState?: string
        handoverRecorded?: boolean
        handedOverAt?: number | null
        submittedAt?: number
      }
    | null
    | undefined
}): number | undefined {
  const inQueue =
    waiting &&
    (queued ||
      Boolean(
        submission?.dispatchState !== 'unknown' &&
        submission?.handoverRecorded &&
        !submission.handedOverAt
      ))
  const queuedAt = inQueue ? (submission?.submittedAt ?? turn.requestedAt) : undefined
  if (queuedAt !== undefined) {
    return queuedAt
  }
  if (settled) {
    return settled.completedAt ?? turn.completedAt
  }
  if (working) {
    return startedAt
  }
  return finished ? turn.completedAt : undefined
}
