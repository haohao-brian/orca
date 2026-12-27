import { expect, it } from 'vitest'
import { unaskedOwnerPostIds } from './BotGroupUnaskedLine'

it('does not mark a spoken owner line as an unasked post', () => {
  const ids = unaskedOwnerPostIds([
    { id: 'typed', author: { kind: 'owner' }, turns: [] },
    { id: 'spoken', author: { kind: 'owner' }, turns: [], fromVoice: true }
  ])
  expect([...ids]).toEqual(['typed'])
})
