import { describe, expect, it } from 'vitest'
import {
  readBotGroupVoiceDelta,
  readFinalBotGroupVoiceTranscript
} from './bot-group-voice-transcript'
import { startsBotGroupRequest } from './bot-group-schema'
import { isBotGroupPersonPost } from './bot-group-turn-takeovers'

describe('final group voice transcripts', () => {
  it('reads the real v3 done and completed transcript fields', () => {
    expect(
      readFinalBotGroupVoiceTranscript('thread/realtime/transcript/done', {
        threadId: 't1',
        role: 'user',
        text: '聽得到嗎'
      })
    ).toEqual({ role: 'owner', text: '聽得到嗎', eventId: null })
    expect(
      readFinalBotGroupVoiceTranscript('thread/realtime/item/completed', {
        threadId: 't1',
        item: {
          id: 'item-2',
          realtimeSessionId: 'rt-1',
          type: 'transcriptSegment',
          role: 'assistant',
          text: '聽得到'
        }
      })
    ).toEqual({ role: 'bot', text: '聽得到', eventId: 'item-2' })
  })

  it('ignores session items, deltas, empty text, and unknown roles', () => {
    expect(
      readFinalBotGroupVoiceTranscript('thread/realtime/item/completed', {
        threadId: 't1',
        item: { id: 'start-1', realtimeSessionId: 'rt-1', type: 'realtimeSessionStarted' }
      })
    ).toBeNull()
    expect(
      readFinalBotGroupVoiceTranscript('thread/realtime/transcript/delta', {
        threadId: 't1',
        role: 'user',
        delta: '聽'
      })
    ).toBeNull()
    expect(readBotGroupVoiceDelta({ threadId: 't1', role: 'user', delta: '聽' })).toEqual({
      role: 'owner',
      text: '聽'
    })
    expect(
      readFinalBotGroupVoiceTranscript('thread/realtime/transcript/done', {
        role: 'user',
        text: '   '
      })
    ).toBeNull()
    expect(
      readFinalBotGroupVoiceTranscript('thread/realtime/transcript/done', {
        role: 'system',
        text: 'hidden'
      })
    ).toBeNull()
  })

  it('does not treat a voice line as a request that wakes the room', () => {
    expect(
      startsBotGroupRequest({
        author: { kind: 'owner' },
        fromVoice: true
      })
    ).toBe(false)
    expect(
      isBotGroupPersonPost({
        author: { kind: 'owner' },
        fromVoice: true
      })
    ).toBe(false)
    expect(startsBotGroupRequest({ author: { kind: 'owner' } })).toBe(true)
  })
})
