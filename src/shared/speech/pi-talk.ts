/** The local Pi Talk audio process only. Group messages use the existing owner RPC. */
export type PiTalkCommand = { kind: 'start' | 'stop' | 'quiet' } | { kind: 'say'; text: string }

export type PiTalkEvent =
  | { kind: 'ready' | 'error' }
  | { kind: 'heard'; text: string }
  | { kind: 'state'; state: 'listening' | 'hearing' | 'thinking' | 'speaking' }

export type PiTalkApi = {
  send: (id: string, command: PiTalkCommand) => Promise<void>
  listen: (id: string, callback: (event: PiTalkEvent) => void) => () => void
}
