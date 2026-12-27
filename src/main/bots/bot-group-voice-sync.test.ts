import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from './bot-group-runtime'
import { bindBotGroupVoiceSync, syncBotGroupVoiceTranscript } from './bot-group-voice-sync'

const SESSION = 'bot-group-member-codexia'
const HOME = 'home-codexia'

function room() {
  const directory = mkdtempSync(join(tmpdir(), 'orca-room-voice-sync-'))
  const path = join(directory, 'orchestration.db')
  const db = new OrchestrationDb(path)
  onTestFinished(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const runtime = {
    getOrchestrationDb: () => db,
    getExistingOrchestrationDbForReceipts: () => db,
    bots: {
      assertEnabled: () => {},
      enabled: () => true,
      list: () => [{ id: 'bot-0', name: 'codexia', avatar: null, agent: 'codex' }]
    },
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: voice sync only uses these runtime ports.
  const groups = runtimeBotGroups(runtime as unknown as OrcaRuntimeService)
  bindBotGroupVoiceSync(runtime as unknown as OrcaRuntimeService)
  groups.store.put({
    id: 'room-1',
    name: 'voice-sync-isolated',
    hostId: 'local',
    revision: 1,
    folder: '/work/voice-sync-isolated',
    folderWorkspaceId: 'folder:voice-sync-isolated',
    createdAt: 0,
    members: [{ botId: 'bot-0', sessionId: SESSION }],
    replyMode: { kind: 'bot', botId: 'bot-0' }
  })
  return { groups, runtime, path }
}

const live = {
  threadId: 'thread-1',
  voice: { active: true },
  connection: {}
} as Parameters<typeof syncBotGroupVoiceTranscript>[0]['session']

function speak(input: {
  sessionId?: string
  role: 'user' | 'assistant'
  text: string
  doneText?: string
  itemId: string
  at: number
}) {
  const sessionId = input.sessionId ?? SESSION
  syncBotGroupVoiceTranscript({
    sessionId,
    session: live,
    method: 'thread/realtime/transcript/delta',
    params: { threadId: 'thread-1', role: input.role, delta: input.text },
    observedAt: input.at
  })
  syncBotGroupVoiceTranscript({
    sessionId,
    session: live,
    method: 'thread/realtime/item/transcript/delta',
    params: { threadId: 'thread-1', itemId: input.itemId, delta: input.text },
    observedAt: input.at
  })
  syncBotGroupVoiceTranscript({
    sessionId,
    session: live,
    method: 'thread/realtime/item/completed',
    params: {
      threadId: 'thread-1',
      item: {
        id: input.itemId,
        realtimeSessionId: 'rt-1',
        type: 'transcriptSegment',
        role: input.role,
        text: input.text
      }
    },
    observedAt: input.at + 1
  })
  syncBotGroupVoiceTranscript({
    sessionId,
    session: live,
    method: 'thread/realtime/transcript/done',
    params: { threadId: 'thread-1', role: input.role, text: input.doneText ?? input.text },
    observedAt: input.at + 1
  })
}

it('stores each finished group voice line once, with roles, and starts no turn', () => {
  const { groups } = room()
  speak({ role: 'user', text: '第一輪', itemId: 'ask-1', at: 10 })
  speak({ role: 'user', text: '第一輪', itemId: 'ask-1', at: 10 })
  speak({ role: 'assistant', text: '收到第一輪', itemId: 'answer-1', at: 12 })
  speak({ role: 'user', text: '第一輪', itemId: 'ask-2', at: 14 })
  speak({ role: 'assistant', text: '收到第二輪', itemId: 'answer-2', at: 16 })

  const stored = groups.store.roomMessages('room-1', undefined, 20)
  expect(
    stored.map((message) => [message.author, message.text, message.turns, message.fromVoice])
  ).toEqual([
    [{ kind: 'owner' }, '第一輪', [], true],
    [{ kind: 'bot', id: 'bot-0', name: 'codexia' }, '收到第一輪', [], true],
    [{ kind: 'owner' }, '第一輪', [], true],
    [{ kind: 'bot', id: 'bot-0', name: 'codexia' }, '收到第二輪', [], true]
  ])
  expect(groups.store.pending()).toEqual([])
  expect(groups.store.memberOf(SESSION)?.group.id).toBe('room-1')
  expect(groups.store.memberOf(SESSION)?.member.sessionId).toBe(SESSION)
})

it('stores a line once when its two finished texts differ', () => {
  const { groups } = room()
  speak({ role: 'user', text: '請介紹你自己', doneText: '請介紹你 自己', itemId: 'ask-1', at: 10 })
  speak({ role: 'assistant', text: '我是 codexia', itemId: 'answer-1', at: 12 })
  expect(groups.store.roomMessages('room-1', undefined, 20).map((message) => message.text)).toEqual(
    ['請介紹你自己', '我是 codexia']
  )
  expect(groups.store.listing()[0]?.latest).toMatchObject({
    authorName: 'codexia',
    text: '我是 codexia'
  })
})

it('stores the finished text of a call that sends no items', () => {
  const { groups } = room()
  const done = (text: string, at: number) =>
    syncBotGroupVoiceTranscript({
      sessionId: SESSION,
      session: live,
      method: 'thread/realtime/transcript/done',
      params: { threadId: 'thread-1', role: 'user', text },
      observedAt: at
    })
  done('只有完稿', 10)
  done('只有完稿', 10)
  done('只有完稿', 20)
  expect(groups.store.roomMessages('room-1', undefined, 20)).toHaveLength(2)
})

it('does not copy a Home or private chat into the group', () => {
  const { groups } = room()
  speak({
    sessionId: HOME,
    role: 'user',
    text: '私聊不要進群',
    itemId: 'home-1',
    at: 20
  })
  expect(groups.store.roomMessages('room-1', undefined, 20)).toEqual([])
})

it('keeps writing the original group member session after a page change', () => {
  const { groups } = room()
  speak({ role: 'user', text: '切頁仍寫原群組', itemId: 'stay-1', at: 24 })
  expect(groups.store.roomMessages('room-1', undefined, 20).map((message) => message.text)).toEqual(
    ['切頁仍寫原群組']
  )
  expect(groups.store.memberOf(HOME)).toBeNull()
})

it('keeps the stored lines after the room database is reopened', () => {
  const directory = mkdtempSync(join(tmpdir(), 'orca-room-voice-reopen-'))
  const path = join(directory, 'orchestration.db')
  let db = new OrchestrationDb(path)
  onTestFinished(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const runtime = {
    getOrchestrationDb: () => db,
    getExistingOrchestrationDbForReceipts: () => db,
    bots: {
      assertEnabled: () => {},
      enabled: () => true,
      list: () => [{ id: 'bot-0', name: 'codexia', avatar: null, agent: 'codex' }]
    },
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: voice sync only uses these runtime ports.
  let groups = runtimeBotGroups(runtime as unknown as OrcaRuntimeService)
  bindBotGroupVoiceSync(runtime as unknown as OrcaRuntimeService)
  groups.store.put({
    id: 'room-1',
    name: 'voice-sync-isolated',
    hostId: 'local',
    revision: 1,
    folder: '/work/voice-sync-isolated',
    folderWorkspaceId: 'folder:voice-sync-isolated',
    createdAt: 0,
    members: [{ botId: 'bot-0', sessionId: SESSION }],
    replyMode: { kind: 'bot', botId: 'bot-0' }
  })
  speak({ role: 'user', text: '重開還在', itemId: 'keep-1', at: 30 })
  db.close()
  db = new OrchestrationDb(path)
  groups = runtimeBotGroups(runtime as unknown as OrcaRuntimeService)
  expect(groups.store.roomMessages('room-1', undefined, 20).map((message) => message.text)).toEqual(
    ['重開還在']
  )
})
