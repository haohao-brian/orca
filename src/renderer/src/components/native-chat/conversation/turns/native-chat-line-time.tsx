import { useIntlLocale } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'

// Module constants: the formatter cache keys on option identity.
const SHORT: Intl.DateTimeFormatOptions = {
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
}
const FULL: Intl.DateTimeFormatOptions = { ...SHORT, year: 'numeric', second: '2-digit' }

/** A status line's date and time in this computer's time zone; the full one shows on hover. */
export function NativeChatLineTime({ at }: { at: number }): React.JSX.Element {
  const locale = useIntlLocale()
  return (
    <time
      dateTime={new Date(at).toISOString()}
      title={uiDateTimeFormat(FULL, locale).format(at)}
      className="tabular-nums"
    >
      {uiDateTimeFormat(SHORT, locale).format(at)}
    </time>
  )
}
