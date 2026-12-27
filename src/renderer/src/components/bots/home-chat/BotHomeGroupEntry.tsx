import { useTranslate } from '@/i18n/use-translate'
import { botGroupRoomMembers } from '../../../../../shared/bots/bot-group'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { useBotGroups } from '@/lib/bot-group-list'

/** Home stays private. This only opens the same group conversation, and says the group can see it. */
export function BotHomeGroupEntry({ botId }: { botId: string }): React.JSX.Element | null {
  const t = useTranslate()
  const groups = useBotGroups().filter((group) =>
    botGroupRoomMembers(group).some((members) => members.some((member) => member.botId === botId))
  )
  if (groups.length === 0) {
    return null
  }
  return (
    <div
      data-bot-home-group-entry=""
      className="pointer-events-auto flex min-w-0 items-center gap-1"
    >
      {groups.map((group) => (
        <button
          key={group.id}
          type="button"
          className="truncate text-xs text-muted-foreground underline-offset-2 hover:underline"
          aria-label={t('bots.tabs.homeGroupEntry', 'Open {{name}}, visible to the group', {
            name: group.name
          })}
          onClick={(event) => {
            event.stopPropagation()
            void openBotGroup(group)
          }}
        >
          {t('bots.tabs.homeGroupEntry', 'Open {{name}}, visible to the group', {
            name: group.name
          })}
        </button>
      ))}
    </div>
  )
}
