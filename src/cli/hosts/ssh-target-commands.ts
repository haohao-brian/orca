import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import type { RuntimeClient } from '../runtime/client'
import { rejectLocalPairingStoreRetargeting, requireSshHostFlag } from './environment'
import { fetchSshTargetSummaries, type SshTargetSummary } from './host-selector-alternatives'

// Long enough for a first server install over a slow link.
const SSH_CONNECT_TIMEOUT_MS = 15 * 60_000

async function requireKnownSshTarget(
  client: RuntimeClient,
  flags: Map<string, string | boolean>
): Promise<SshTargetSummary> {
  const targetId = requireSshHostFlag(flags)
  // Unlike listSshTargets, this keeps runtime_unavailable instead of reporting an unknown target.
  const { targets } = await fetchSshTargetSummaries<SshTargetSummary>(client)
  const target = targets.find((candidate) => candidate.id === targetId)
  if (!target) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Unknown SSH target in --host ssh:${targetId}: this Orca host has no SSH target with that id.`,
      {
        knownSshTargets: targets,
        nextSteps: ['Run `orca host list` to see each SSH target and its --host ssh:<id> flag.']
      }
    )
  }
  return target
}

/** The commands that act on one saved SSH target of this machine's Orca. */
export const SSH_TARGET_HANDLERS: Record<string, CommandHandler> = {
  'host rm': async ({ client, flags, json }) => {
    rejectLocalPairingStoreRetargeting(
      flags,
      '`orca host rm`. It removes an SSH target from this machine\u2019s own Orca runtime, the same one `orca host list` reads.',
      'Run `orca host rm` on that machine to remove an SSH target registered there.'
    )
    const target = await requireKnownSshTarget(client, flags)
    // Same RPC as the UI: the runtime tombstones the alias so the ~/.ssh/config import skips it.
    const response = await client.call('ssh.removeTarget', { targetId: target.id })
    const removed = { kind: 'ssh' as const, name: target.label, id: target.id }
    printResult(
      { ...response, result: { removed } },
      json,
      (result: { removed: typeof removed }) =>
        `Removed SSH target ${result.removed.name} (${result.removed.id}).`
    )
  },
  'host connect': async ({ client, flags, json }) => {
    rejectLocalPairingStoreRetargeting(
      flags,
      '`orca host connect`. It connects an SSH target from this machine\u2019s own Orca runtime, the same one `orca host list` reads.',
      'Run `orca host connect` on that machine to connect an SSH target registered there.'
    )
    const target = await requireKnownSshTarget(client, flags)
    // Same RPC as the UI; connecting also resumes an unfinished server install, which can take minutes.
    const response = await client.call<{ state: { status: string } | null }>(
      'ssh.connect',
      { targetId: target.id },
      { timeoutMs: SSH_CONNECT_TIMEOUT_MS }
    )
    const status = response.result.state?.status ?? 'disconnected'
    if (status !== 'connected') {
      throw new RuntimeClientError(
        'ssh_connect_failed',
        `SSH target ${target.label} (${target.id}) did not connect: ${status}.`
      )
    }
    const connected = { kind: 'ssh' as const, name: target.label, id: target.id, status }
    printResult(
      { ...response, result: { connected } },
      json,
      (result: { connected: typeof connected }) =>
        `Connected to SSH target ${result.connected.name} (${result.connected.id}).`
    )
  }
}
