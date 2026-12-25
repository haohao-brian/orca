import { describe, expect, it } from 'vitest'
import { RuntimeClientError } from '../runtime/connection/types'
import { addBotToGroup, findBotGroup } from './bot-group'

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
