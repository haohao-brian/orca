import { AudioLines } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { voiceDescription } from './voice-command'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'

export function CodexVoiceButton({
  voice
}: {
  voice: NonNullable<NativeChatStructuredComposerTransport['voice']>
}) {
  const t = useTranslate()
  const label = voiceDescription(voice.command ?? 'voice', t)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={voice.expanded ? 'secondary' : 'chat-ghost'}
          size="icon-sm"
          className="pointer-coarse:size-11"
          aria-label={label}
          aria-expanded={voice.expanded}
          onClick={voice.toggle}
        >
          <AudioLines className="size-4" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
