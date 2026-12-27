import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { BotGroupSend } from '../../shared/bots/bot-group'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { room, setup } from './bot-group-recovery.test-fixture'

const SESSION = 'bot-group-member-scout'

it('rejects a voice command, another addressee or a replaced Pi session before storing the post', async () => {
  const bots = ['scout', 'sage'].map((id) => ({ id, name: id, agent: 'pi', hostId: 'local' }))
  const { groups, store } = setup({ bots: { assertEnabled() {}, list: () => bots } })
  const group = room('voice')
  group.members = bots.map(({ id }) => ({ botId: id, sessionId: `bot-group-member-${id}` }))
  store.put(group)
  for (const [text, piTalkSessionId, local = true] of [
    ['@scout /compact', SESSION],
    ['@sage 你好', SESSION],
    ['@everyone 早安', SESSION],
    ['@scout 你好', SESSION, false],
    ['@scout 你好', 'bot-group-member-replaced']
  ] as const) {
    const post = BotGroupSend.parse({
      groupId: group.id,
      revision: group.revision,
      messageId: randomUUID(),
      text,
      piTalkSessionId
    })
    await expect(groups.send(post, { local })).rejects.toBeInstanceOf(BotFailureError)
    expect(store.message(post.messageId)).toBeFalsy()
  }
})
