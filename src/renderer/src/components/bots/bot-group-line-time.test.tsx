import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NativeChatWorkingStatus } from '../native-chat/conversation/turns/NativeChatWorkingStatus'
import { botGroupTurnEndFields } from '../../../../shared/bots/bot-group-turn-end'
import { botGroupTurnLineTime } from './bot-group-turn-line-time'
import { BotGroupPeerRequestLine } from './BotGroupPeerRequestLine'

// Local-time constructors keep the expected text the same in every time zone.
const start = new Date(2026, 11, 26, 23, 59, 50).getTime()
const end = new Date(2026, 11, 27, 0, 0, 4).getTime()

const bot = { name: 'kyle', src: null, outfit: null, fallback: 'K', showName: true }

const line = (at: number | undefined, pendingLabel?: string) =>
  renderToStaticMarkup(
    <NativeChatWorkingStatus
      bot={bot as never}
      startedAt={start}
      workedSeconds={pendingLabel ? 0 : 14}
      pendingLabel={pendingLabel}
      at={at}
    />
  )

// A line that is neither waiting nor holding any saved time.
const idle = { turn: {}, waiting: false, queued: false, submission: undefined }

const handOff = (extra: object) =>
  renderToStaticMarkup(
    <BotGroupPeerRequestLine
      message={{
        id: 'm',
        groupId: 'g',
        sequence: 1,
        author: { kind: 'bot', id: 'a', name: 'bonsai-27b' },
        text: '',
        createdAt: end,
        turns: [],
        ...extra
      }}
    />
  )

describe('group status line time', () => {
  it('shows the date and time, with the full one on hover', () => {
    const html = line(new Date(2026, 11, 26, 9, 49, 7).getTime())
    expect(html).toContain('>12/26, 09:49</time> · Worked for 14s')
    expect(html).toContain('title="12/26/2026, 09:49:07"')
  })

  it('leaves a line without a recorded time unchanged', () => {
    expect(line(undefined)).not.toContain('<time')
    expect(
      botGroupTurnLineTime({
        settled: null,
        working: false,
        finished: true,
        startedAt: undefined,
        ...idle
      })
    ).toBeUndefined()
  })

  it('dates a turn that crossed midnight by when it ended', () => {
    const at = botGroupTurnLineTime({
      settled: { completedAt: end },
      working: false,
      finished: true,
      startedAt: start,
      ...idle
    })
    expect(line(at)).toContain('12/27, 00:00')
    expect(botGroupTurnEndFields({ turnId: 't', state: 'completed', completedAt: end })).toEqual(
      expect.objectContaining({ completedAt: end })
    )
  })

  it('shows the start time while the turn runs', () => {
    expect(
      botGroupTurnLineTime({
        settled: null,
        working: true,
        finished: false,
        startedAt: start,
        ...idle
      })
    ).toBe(start)
  })

  it('dates a queued line by when it queued, not by the clock', () => {
    const at = botGroupTurnLineTime({
      settled: null,
      working: false,
      finished: false,
      startedAt: undefined,
      turn: { requestedAt: start },
      waiting: true,
      queued: true,
      submission: undefined
    })
    expect(line(at, 'Queued')).toContain('12/26, 23:59</time> · Queued')
    expect(line(undefined, 'Queued')).not.toContain('<time')
  })

  it.each([
    ['asked', { requester: { id: 'b', name: 'claw' } }, 'claw asked bonsai-27b'],
    ['told', { requester: { id: 'b', name: 'claw', told: true } }, 'claw told bonsai-27b'],
    ['followed up', {}, 'bonsai-27b followed up']
  ])('dates the %s line by when it was posted', (_kind, extra, words) => {
    expect(handOff(extra)).toContain(`12/27, 00:00</time> · ${words}`)
  })
})
