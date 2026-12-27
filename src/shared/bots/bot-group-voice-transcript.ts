/** Finalized Codex realtime transcript lines that a group room can store as reviewable text. */

export type BotGroupVoiceRole = 'owner' | 'bot'

export type BotGroupVoiceTranscript = {
  role: BotGroupVoiceRole
  text: string
  eventId: string | null
}

const FINAL_METHODS = new Set(['thread/realtime/transcript/done', 'thread/realtime/item/completed'])

const DELTA_METHODS = new Set(['thread/realtime/transcript/delta'])

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}

function textOf(value: unknown): string | null {
  if (typeof value === 'string') {
    const text = value.trim()
    return text ? text : null
  }
  return null
}

function roleOf(value: unknown): BotGroupVoiceRole | null {
  if (typeof value !== 'string') {
    return null
  }
  const role = value.trim().toLowerCase()
  if (role === 'user' || role === 'human' || role === 'owner') {
    return 'owner'
  }
  if (role === 'assistant' || role === 'bot' || role === 'agent' || role === 'model') {
    return 'bot'
  }
  return null
}

function idOf(source: Record<string, unknown>): string | null {
  for (const key of ['itemId', 'item_id', 'id']) {
    const value = source[key]
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return null
}

function readDone(params: unknown): BotGroupVoiceTranscript | null {
  const frame = record(params)
  const role = roleOf(frame.role)
  const text = textOf(frame.text)
  if (!role || !text) {
    return null
  }
  return { role, text, eventId: null }
}

function readCompletedSegment(params: unknown): BotGroupVoiceTranscript | null {
  const item = record(record(params).item)
  if (item.type !== undefined && item.type !== 'transcriptSegment') {
    return null
  }
  const role = roleOf(item.role)
  const text = textOf(item.text)
  if (!role || !text) {
    return null
  }
  return { role, text, eventId: idOf(item) }
}

/** Whether this notification is about one spoken line that carries its own id. */
export function isBotGroupVoiceItem(method: string, params: unknown): boolean {
  return (
    method.startsWith('thread/realtime/item/') &&
    record(record(params).item).type === 'transcriptSegment'
  )
}

export function isBotGroupVoiceDelta(method: string): boolean {
  return DELTA_METHODS.has(method)
}

export function readBotGroupVoiceDelta(
  params: unknown
): { role: BotGroupVoiceRole | null; text: string } | null {
  const frame = record(params)
  const text = textOf(frame.delta)
  if (!text) {
    return null
  }
  return {
    role: roleOf(frame.role),
    text
  }
}

/** A completed transcript, or null when this notification is not a finished spoken line. */
export function readFinalBotGroupVoiceTranscript(
  method: string,
  params: unknown
): BotGroupVoiceTranscript | null {
  if (!FINAL_METHODS.has(method)) {
    return null
  }
  if (method === 'thread/realtime/transcript/done') {
    return readDone(params)
  }
  return readCompletedSegment(params)
}
