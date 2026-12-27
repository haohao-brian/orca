import { useEffect } from 'react'
import { AudioLines } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { cn } from '@/lib/class-names'
import { useVoiceCallLabel, useVoiceHeldBack } from './voice-call-label'
import {
  endVoiceCall,
  useVoiceCall,
  useVoiceCallPanelShown,
  voiceCallActive,
  type VoiceCall
} from './voice-call'

/** Keeps the running call in sight, with its End button, wherever its chat is not on screen. */
export function VoiceCallBar(): React.JSX.Element | null {
  const call = useVoiceCall()
  return call ? <RunningVoiceCall call={call} /> : null
}

function RunningVoiceCall({ call }: { call: VoiceCall }): React.JSX.Element | null {
  const t = useTranslate()
  const label = useVoiceCallLabel(call.phase, call.reason)
  const heldBack = useVoiceHeldBack() !== null
  const paused = useBots().some((bot) => bot.paused && botRefKey(bot) === call.bot)
  const active = voiceCallActive(call)
  const panelShown = useVoiceCallPanelShown()

  useEffect(() => {
    if (active && (heldBack || paused)) {
      endVoiceCall()
    }
  }, [active, heldBack, paused])
  useEffect(() => {
    window.addEventListener('pagehide', endVoiceCall)
    return () => window.removeEventListener('pagehide', endVoiceCall)
  }, [])

  if (panelShown) {
    return null
  }
  return (
    <div
      data-voice-call-bar=""
      className="fixed top-20 left-1/2 z-50 flex max-w-[min(440px,calc(100vw-2rem))] -translate-x-1/2 items-center gap-2 rounded-[20px] border border-border bg-popover/95 py-1 pr-1 pl-3 text-sm text-popover-foreground shadow-floating backdrop-blur"
    >
      <AudioLines
        aria-hidden
        className={cn('size-4 shrink-0', active ? 'text-destructive' : 'text-muted-foreground')}
      />
      <span role="status" className="min-w-0 flex-1 break-words">
        <strong className="font-medium">{call.name}</strong> · {label}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="rounded-full"
        onClick={endVoiceCall}
      >
        {active
          ? t('components.native-chat.voice.end', 'End voice')
          : t('components.native-chat.voice.close', 'Close')}
      </Button>
    </div>
  )
}
