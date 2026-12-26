import { afterEach, describe, expect, it, vi } from 'vitest'
import { SSH_TARGET_HANDLERS } from './ssh-target-commands'

const target = { id: 'ssh-1', label: 'studio' }

function connect(connectResult: () => Promise<unknown>, host = 'ssh:ssh-1') {
  const call = vi.fn(async (method: string) => {
    if (method === 'ssh.connect') {
      return connectResult()
    }
    return { id: 'r', ok: true, result: { targets: [target] } }
  })
  const run = SSH_TARGET_HANDLERS['host connect']({
    client: { call } as never,
    flags: new Map([['host', host]]),
    json: false
  } as never)
  return { call, run }
}

const answer = (status: string) => async () => ({
  id: 'r',
  ok: true,
  result: { state: { status } }
})

describe('host connect', () => {
  afterEach(() => vi.restoreAllMocks())

  it('calls ssh.connect with a long timeout and prints the result', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { call, run } = connect(answer('connected'))
    await run
    expect(call).toHaveBeenCalledWith('ssh.connect', { targetId: 'ssh-1' }, { timeoutMs: 900_000 })
    expect(log).toHaveBeenCalledWith('Connected to SSH target studio (ssh-1).')
  })

  it('fails when the target does not end up connected', async () => {
    await expect(connect(answer('auth-failed')).run).rejects.toThrow('did not connect: auth-failed')
  })

  it('passes on the reason the runtime refused with', async () => {
    const refused = async () => {
      throw new Error('SSH authentication failed')
    }
    await expect(connect(refused).run).rejects.toThrow('SSH authentication failed')
  })

  it('refuses a target this host does not have, without connecting', async () => {
    const { call, run } = connect(answer('connected'), 'ssh:other')
    await expect(run).rejects.toThrow('Unknown SSH target')
    expect(call).not.toHaveBeenCalledWith('ssh.connect', expect.anything(), expect.anything())
  })
})
