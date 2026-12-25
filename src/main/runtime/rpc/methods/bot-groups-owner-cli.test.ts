import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RpcCallerIdentity } from '../callers/rpc-caller-identity'
import type { RpcContext } from '../core'
import { BOT_GROUP_METHODS } from './bot-groups'

const { update } = vi.hoisted(() => ({ update: vi.fn(async () => ({})) }))

vi.mock('../../construction/bot-subsystems-slot', () => ({
  loadBotSubsystems: async () => ({
    runtimeBotGroups: () => ({
      store: { get: () => ({ revision: 3, members: [{ botId: 'a' }] }) },
      update
    })
  })
}))

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-owner-cli-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  update.mockClear()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

const allow = (): void => {
  mkdirSync(join(home, '.orca'))
  writeFileSync(join(home, '.orca', 'allow-cli-bot-create'), '')
}

/** Whether the update reaches the group store's owner. */
async function updates(params: object, caller: RpcCallerIdentity = { kind: 'local-cli' }) {
  update.mockClear()
  const method = BOT_GROUP_METHODS.find((entry) => entry.name === 'bots.groups.update')!
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the gate reads only the caller.
  const context = { caller, runtime: {} } as never as RpcContext
  await method
    .handler({ groupId: 'g', revision: 3, ...params } as never, context)
    .catch(() => undefined)
  return update.mock.calls.length > 0
}

describe('bots.groups.update from the local CLI', () => {
  it('is refused until the owner opts in', async () => {
    expect(await updates({ botIds: ['a', 'b'] })).toBe(false)
    allow()
    expect(await updates({ botIds: ['a', 'b'] })).toBe(true)
  })

  it.each<[string, object]>([
    ['removing a member', { botIds: ['b'] }],
    ['renaming', { botIds: ['a', 'b'], name: 'x' }],
    ['changing who replies', { botIds: ['a'], replyMode: { kind: 'all' } }],
    ['the remote roster', { botIds: ['a'], remoteBots: [] }],
    ['an update with no roster', {}],
    ['a stale revision', { botIds: ['a', 'b'], revision: 2 }]
  ])('still refuses %s', async (_description, params) => {
    allow()
    expect(await updates(params)).toBe(false)
  })
})
