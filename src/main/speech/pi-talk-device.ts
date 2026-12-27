import { accessSync, constants, mkdtempSync, realpathSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { spawnProcess } from '@orca/process-host'
import { signalProcessTree } from '@orca/process-host/process-tree-termination'
import type { PiTalkEvent } from '../../shared/speech/pi-talk'

export function readPiTalkEvent(line: string): PiTalkEvent | null {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return null
  }
  switch (message?.ev) {
    case 'ready':
    case 'error':
      return { kind: message.ev }
    case 'heard':
      return typeof message.text === 'string' && message.text.trim() && message.text.length <= 8000
        ? { kind: 'heard', text: message.text.trim() }
        : null
    case 'state':
      if (['listening', 'hearing', 'thinking', 'speaking'].includes(message.s)) {
        return { kind: 'state', state: message.s }
      }
  }
  return null
}

/** Run the audio sidecar beside pi-talk. The launcher itself would open a second Pi session. */
export function openPiTalkDevice(port: number, emit: (event: PiTalkEvent) => void) {
  const home = homedir()
  const folder = dirname(realpathSync(join(home, '.local', 'bin', 'pi-talk')))
  const script = join(folder, 'voice.py')
  accessSync(script, constants.R_OK)
  const helper = join(home, 'orca-custom', 'voice-pi', 'bin', 'voice-io')
  accessSync(helper, constants.X_OK)
  // The helper exits immediately on hangup, skipping Python's temporary clip cleanup.
  const clips = mkdtempSync(join(tmpdir(), 'orca-pi-talk-'))
  const discard = (): void => {
    void rm(clips, { recursive: true, force: true, maxRetries: 2 }).catch(() => {
      console.warn('[pi-talk] Could not remove temporary speech clips.')
    })
  }
  const launch = () =>
    spawnProcess({
      program: '/Library/Frameworks/Python.framework/Versions/3.12/bin/python3',
      args: ['-E', '-P', '-u', script],
      cwd: folder,
      env: {
        HOME: home,
        LANG: 'en_US.UTF-8',
        PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
        SSH_AUTH_SOCK: process.env.SSH_AUTH_SOCK,
        TMPDIR: clips,
        VOICE_HELPER: helper,
        VOICE_TTS_PORT: String(port)
      },
      detached: true,
      stdio: 'pipe'
    })
  let child
  try {
    child = launch()
  } catch (error) {
    discard()
    throw error
  }
  child.once('close', discard)
  let closed = false
  const lines = createInterface({ input: child.stdout })
  const fail = (): void => {
    if (!closed) {
      emit({ kind: 'error' })
    }
  }
  child.on('error', fail)
  child.once('exit', fail)
  child.stdin.on('error', fail)
  child.stdout.on('error', fail)
  child.stderr.on('error', fail)
  child.stderr.resume()
  lines.on('error', fail)
  lines.on('line', (line) => {
    const event = readPiTalkEvent(line)
    if (!closed && event) {
      emit(event)
    }
  })
  return {
    write(text: string | null): void {
      if (!closed) {
        child.stdin.write(`${JSON.stringify(text === null ? { stop: 1 } : { say: text })}\n`)
      }
    },
    close(): void {
      if (closed) {
        return
      }
      closed = true
      lines.close()
      child.stdin.end()
      // The audio helper and any speech tunnel share this call's private process group.
      void signalProcessTree(child, 'SIGTERM')
      const force = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          void signalProcessTree(child, 'SIGKILL')
        }
      }, 1500)
      force.unref()
    }
  }
}
