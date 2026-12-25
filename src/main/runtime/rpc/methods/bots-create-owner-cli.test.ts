import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RpcCallerIdentity } from '../callers/rpc-caller-identity'
import type { RpcContext } from '../core'
import { BOT_CREATE_METHOD } from './bots-create'

let home: string

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'orca-owner-cli-'))
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

/** Whether `caller` gets past the gate to the bot store. */
async function creates(caller: RpcCallerIdentity): Promise<boolean> {
  const create = vi.fn().mockRejectedValue(new Error('reached the store'))
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the gate and a plain create use only these.
  const context = {
    caller,
    runtime: { bots: { assertEnabled() {}, create } }
  } as never as RpcContext
  await BOT_CREATE_METHOD.handler({ name: 'Ledger' }, context).catch(() => undefined)
  return create.mock.calls.length > 0
}

const allow = (): void => {
  mkdirSync(join(home, '.orca'))
  writeFileSync(join(home, '.orca', 'allow-cli-bot-create'), '')
}

describe('bots.create from an agent caller', () => {
  it('refuses the local CLI until the owner opts in', async () => {
    expect(await creates({ kind: 'local-cli' })).toBe(false)
    allow()
    expect(await creates({ kind: 'local-cli' })).toBe(true)
  })

  it('still refuses a paired agent after the owner opts in', async () => {
    allow()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only kind and agent are read.
    expect(await creates({ kind: 'paired-device', agent: true } as RpcCallerIdentity)).toBe(false)
  })
})
