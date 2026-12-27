import { createHash } from 'node:crypto'
import { isBotGroupMemberSession } from '../../shared/bots/bot-group'
import {
  isBotGroupVoiceDelta,
  isBotGroupVoiceItem,
  readBotGroupVoiceDelta,
  readFinalBotGroupVoiceTranscript,
  type BotGroupVoiceRole
} from '../../shared/bots/bot-group-voice-transcript'
import { isCodexHistoricalReplay } from '../codex/structured/launch/codex-auth-retirement'
import type { CodexSession } from '../codex/structured/session-lifecycle/codex-structured-session-state'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botGroupRoomOfSession, runtimeBotGroups } from './bot-group-runtime'

let boundRuntime: OrcaRuntimeService | null = null

const deltas = new Map<string, { role: BotGroupVoiceRole | null; text: string }>()
/** Calls that send each line as an item with its own id. Their `transcript/done` repeats an item. */
const itemized = new Set<string>()
const seenEvents = new Set<string>()

export function bindBotGroupVoiceSync(runtime: OrcaRuntimeService): void {
  boundRuntime = runtime
  deltas.clear()
  itemized.clear()
  seenEvents.clear()
}

function stableId(
  sessionId: string,
  eventId: string | null,
  role: BotGroupVoiceRole,
  text: string,
  salt: string
): string {
  const source = eventId ?? `${role}:${text}:${salt}`
  const digest = createHash('sha256').update(`${sessionId}\n${source}`).digest('hex').slice(0, 24)
  return `voice-${digest}`
}

function remember(eventKey: string): boolean {
  if (seenEvents.has(eventKey)) {
    return false
  }
  seenEvents.add(eventKey)
  if (seenEvents.size > 4000) {
    const oldest = seenEvents.values().next().value
    if (oldest) {
      seenEvents.delete(oldest)
    }
  }
  return true
}

function storeLine(input: {
  sessionId: string
  line: { role: BotGroupVoiceRole; text: string; eventId: string | null }
  observedAt?: number
  salt: string
}): void {
  const runtime = boundRuntime
  if (!runtime) {
    return
  }
  try {
    const room = botGroupRoomOfSession(runtime, input.sessionId)
    if (!room) {
      return
    }
    const groups = runtimeBotGroups(runtime)
    const id = stableId(
      input.sessionId,
      input.line.eventId,
      input.line.role,
      input.line.text,
      input.salt
    )
    if (groups.store.message(id)) {
      return
    }
    const bot = runtime.bots.list().find((entry) => entry.id === room.member.botId)
    const stored = groups.store.append({
      id,
      groupId: room.group.id,
      ...(room.threadId ? { threadId: room.threadId } : {}),
      author:
        input.line.role === 'owner'
          ? { kind: 'owner' }
          : {
              kind: 'bot',
              id: room.member.botId,
              name: bot?.name ?? room.member.botId
            },
      text: input.line.text,
      createdAt: input.observedAt ?? Date.now(),
      turns: [],
      fromVoice: true
    })
    groups.store.setLatest(
      room.group.id,
      {
        authorName: stored.author.kind === 'bot' ? stored.author.name : null,
        text: stored.text,
        at: stored.createdAt
      },
      { post: stored.sequence }
    )
    groups.changed(room.group.id)
  } catch (error) {
    console.warn('[bot-groups] could not store a voice transcript', error)
  }
}

/** Copy one finished group voice line into the member's room. Home and private chats are left alone. */
export function syncBotGroupVoiceTranscript(input: {
  sessionId: string
  session: Pick<CodexSession, 'threadId' | 'voice' | 'connection'>
  method: string
  params: unknown
  observedAt?: number
}): void {
  const runtime = boundRuntime
  if (!runtime || !isBotGroupMemberSession(input.sessionId)) {
    return
  }
  if (!input.session.voice || isCodexHistoricalReplay(input.session)) {
    return
  }
  const frame =
    typeof input.params === 'object' && input.params !== null
      ? (input.params as Record<string, unknown>)
      : {}
  if (frame.threadId !== undefined && frame.threadId !== input.session.threadId) {
    return
  }

  if (input.method === 'thread/realtime/started') {
    itemized.delete(input.sessionId)
    return
  }
  if (isBotGroupVoiceItem(input.method, input.params)) {
    itemized.add(input.sessionId)
  } else if (input.method === 'thread/realtime/transcript/done' && itemized.has(input.sessionId)) {
    // The two texts can differ by a space, so the item's id decides, never its words.
    return
  }

  if (isBotGroupVoiceDelta(input.method)) {
    const delta = readBotGroupVoiceDelta(input.params)
    if (!delta) {
      return
    }
    const key = `${input.sessionId}:${delta.role ?? 'unknown'}`
    const previous = deltas.get(key)
    deltas.set(key, {
      role: delta.role ?? previous?.role ?? null,
      text: `${previous?.text ?? ''}${delta.text}`
    })
    return
  }

  let line = readFinalBotGroupVoiceTranscript(input.method, input.params)
  if (!line && input.method === 'thread/realtime/transcript/done') {
    const pending =
      deltas.get(`${input.sessionId}:owner`) ??
      deltas.get(`${input.sessionId}:bot`) ??
      deltas.get(`${input.sessionId}:unknown`)
    if (pending?.role && pending.text.trim()) {
      line = { role: pending.role, text: pending.text.trim(), eventId: null }
    }
  }
  if (!line) {
    return
  }
  deltas.delete(`${input.sessionId}:${line.role}`)
  deltas.delete(`${input.sessionId}:unknown`)

  const observedAt = input.observedAt === undefined ? {} : { observedAt: input.observedAt }
  const salt = line.eventId ?? String(input.observedAt ?? line.text)
  if (!remember(`${input.sessionId}:${line.role}:${line.eventId ?? `${line.text}:${salt}`}`)) {
    return
  }
  storeLine({ sessionId: input.sessionId, line, ...observedAt, salt })
}
