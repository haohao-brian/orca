import { describe, expect, it } from 'vitest'
import { RuntimeClientError } from '../runtime/connection/types'
import { addBotToGroup, findBotGroup, removeBotFromGroup, setGroupReplies } from './bot-group'

const group = (id: string, revision: number, botIds: string[], name = '讀書會') => ({
  id,
  name,
  revision,
  members: botIds.map((botId) => ({ botId }))
})

/** A host whose first update finds the group changed underneath it. */
function racingClient() {
  const sent: unknown[] = []
  let current = group('g', 1, ['a'])
  const call = async (method: string, params?: unknown) => {
    if (method === 'bots.groups.list') {
      return { result: { groups: [current] } }
    }
    sent.push(params)
    if (sent.length === 1) {
      current = group('g', 2, ['a', 'c'])
      throw new RuntimeClientError('runtime_error', 'changed', {
        botFailure: { code: 'groupChanged' }
      })
    }
    return { result: {} }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only client.call is used.
  return { client: { call } as never, sent }
}

describe('adding a bot to a group from the CLI', () => {
  it('rereads a changed group, so a member who just joined is kept', async () => {
    const { client, sent } = racingClient()
    expect(await addBotToGroup(client, 'g', 'b')).toBe(true)
    expect(sent.at(-1)).toEqual({ groupId: 'g', revision: 2, botIds: ['a', 'c', 'b'] })
  })

  it('refuses a name that fits two groups', async () => {
    const call = async () => ({ result: { groups: [group('g1', 1, []), group('g2', 1, [])] } })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only client.call is used.
    await expect(findBotGroup({ call } as never, '讀書會')).rejects.toThrow('g1, g2')
  })
})

/** A host holding one group, `a` replying, that records each update sent. */
function host(botIds = ['a', 'b']) {
  const sent: unknown[] = []
  const bots = [
    { id: 'a', name: 'claw' },
    { id: 'b', name: 'kyle' },
    { id: 'c', name: 'twin' },
    { id: 'd', name: 'twin' }
  ]
  const call = async (method: string, params?: unknown) => {
    if (method === 'bots.groups.list') {
      const current = { ...group('g', 4, botIds), replyMode: { kind: 'bot', botId: 'a' } }
      return { result: { groups: [current] } }
    }
    if (method === 'bots.list') {
      return { result: { bots } }
    }
    sent.push(params)
    return { result: {} }
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only client.call is used.
  return { client: { call } as never, sent }
}

describe('removing a bot from a group from the CLI', () => {
  it('sends the members who stay', async () => {
    const { client, sent } = host()
    expect(await removeBotFromGroup(client, 'g', { id: 'b', name: 'kyle' })).toBe(true)
    expect(sent).toEqual([{ groupId: 'g', revision: 4, botIds: ['a'] }])
  })

  it('refuses the last member and ignores a bot that is not one', async () => {
    const { client, sent } = host(['a'])
    await expect(removeBotFromGroup(client, 'g', { id: 'a', name: 'claw' })).rejects.toThrow(
      'only member'
    )
    expect(await removeBotFromGroup(client, 'g', { id: 'b', name: 'kyle' })).toBe(false)
    expect(sent).toEqual([])
  })
})

describe('setting who replies from the CLI', () => {
  it.each([
    ['all', { kind: 'all' }],
    ['mentions', { kind: 'mentions' }],
    ['kyle', { kind: 'bot', botId: 'b' }]
  ])('sets %s', async (replies, replyMode) => {
    const { client, sent } = host()
    expect((await setGroupReplies(client, 'g', replies)).changed).toBe(true)
    expect(sent).toEqual([{ groupId: 'g', revision: 4, replyMode }])
  })

  it('refuses a bot outside the group and a name two bots share', async () => {
    const { client, sent } = host()
    await expect(setGroupReplies(client, 'g', 'c')).rejects.toThrow('not in group')
    await expect(setGroupReplies(client, 'g', 'twin')).rejects.toThrow('c, d')
    expect(sent).toEqual([])
  })
})
