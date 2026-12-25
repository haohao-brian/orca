import { describe, expect, it, vi } from 'vitest'
import { BOT_CREATE_HANDLERS } from './bot-create'

async function run(flags: [string, string][]) {
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  const call = vi.fn().mockResolvedValue({ result: { bot: { id: 'b1', name: 'Ledger' } } })
  const failure = await BOT_CREATE_HANDLERS['bot create']({
    flags: new Map(flags),
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a direct create uses only client.call.
    client: { call } as never,
    cwd: '/',
    json: true,
    rawArgs: []
  }).then(
    () => null,
    (error: unknown) => error
  )
  return { call, failure }
}

describe('orca bot create without --offer', () => {
  it('asks the host to create the bot with its purpose and launch choice', async () => {
    const { call, failure } = await run([
      ['name', 'Ledger'],
      ['purpose', 'Keeps the books.'],
      ['agent', 'pi'],
      ['model', 'ollama/qwen2.5:1.5b']
    ])
    expect(failure).toBeNull()
    expect(call.mock.calls).toEqual([
      [
        'bots.create',
        {
          name: 'Ledger',
          seed: { purpose: 'Keeps the books.' },
          agent: 'pi',
          launch: { model: 'ollama/qwen2.5:1.5b' }
        }
      ]
    ])
  })

  it.each<[string, [string, string][]]>([
    ['no purpose', [['name', 'Ledger']]],
    [
      'a model without an agent',
      [
        ['name', 'Ledger'],
        ['purpose', 'p'],
        ['model', 'm']
      ]
    ],
    [
      'an offer-only flag',
      [
        ['name', 'Ledger'],
        ['purpose', 'p'],
        ['does', 'x']
      ]
    ]
  ])('refuses %s before sending', async (_description, flags) => {
    const { call, failure } = await run(flags)
    expect(call).not.toHaveBeenCalled()
    expect(failure).toMatchObject({ code: 'invalid_argument' })
  })
})
