// Which bot changes an agent's CLI may not make; the owner's Orca and phone make them all.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { InvalidArgumentError, type RpcContext } from '../core'
import { isAgentRpcCaller } from '../callers/rpc-caller-identity'
import { teamSharingOn } from '../../../bots/team-share/team-sharing-switch'

const SHARING_OFF = 'Sharing with teammates is not on for this Orca account.'

/** Buttons in the owner's Orca; an agent's CLI never presses them. */
export function ownerOnly(context: RpcContext, refusal: string): void {
  if (isAgentRpcCaller(context.caller)) {
    throw new InvalidArgumentError(refusal)
  }
}

/** The owner let this computer's CLI create bots and manage group members; never a paired agent. */
export function ownerAllowsLocalCli(context: Pick<RpcContext, 'caller'>): boolean {
  return (
    context.caller?.kind === 'local-cli' &&
    existsSync(join(homedir(), '.orca', 'allow-cli-bot-create'))
  )
}

/** Refuses team-sharing RPCs while the account's team-sharing switch is off. */
export function requireTeamSharing(): void {
  if (!teamSharingOn()) {
    throw new InvalidArgumentError(SHARING_OFF)
  }
}
