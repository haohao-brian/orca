import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const BOT_CREATE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['bot', 'create'],
    summary:
      'Create a bot (needs ~/.orca/allow-cli-bot-create), or with --offer propose one to your owner as a card',
    usage:
      'orca bot create --name <name> --purpose <one sentence> [--agent <agent>] [--model <id>] [--effort <level>] [--group <name|id>] [--json]\n       orca bot create --offer --name <name> --purpose <one sentence> [--on <saved Orca server>] [--template <id>] [--agent <agent>] [--model <id>] [--effort <level>] [--watches <text>] [--does <text>] [--reports <text>] [--worktree <selector>]... [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'name',
      'offer',
      'on',
      'purpose',
      'template',
      'agent',
      'model',
      'effort',
      'watches',
      'does',
      'reports',
      'worktree',
      'group'
    ],
    repeatableFlags: ['worktree'],
    booleanFlags: ['offer'],
    notes: [
      'Without --offer the bot is created at once, only while ~/.orca/allow-cli-bot-create exists on the computer running Orca; delete the file to turn this off.',
      '--group (without --offer) also adds the new bot to that group, as `orca bot group add` does. The group is checked first; if adding fails, the bot still exists.',
      "With --offer: run it from a bot's chat when your owner asks for a new bot, or work fits no bot `orca bot list` shows. Nothing is created until they press Create bot (or Edit it first).",
      '--on names the saved Orca server where the bot would live. Omit it to propose a bot on this chat’s computer. --environment still selects the runtime receiving the command. A remote offer requires remote creation support to accept and cannot include --worktree.',
      '--purpose becomes the first line of its SOUL.md, written before its first turn; it starts by reading and reporting only. --template takes a built-in template id (pr-review, release, support…; a wrong id lists them all) and fills --name, --purpose, --watches, --does and --reports when you leave them out.',
      "--worktree takes id:<id> or name:<workspace name>, as `orca worktree ps` shows them; the new bot's first turn takes each over. Repeat it for several. Prefer the id: a name found only on a paired server is refused if another one shares it or cannot be read.",
      '--agent: the agent the new bot runs on (claude, codex…; a wrong id lists them all). Your owner sees it on the card and can change it. Default: the agent you run on.',
      '--model and --effort propose a model id and reasoning effort for that agent.'
    ]
  },
  {
    path: ['bot', 'group', 'list'],
    summary: 'List bot groups with their ids, members and who replies',
    usage: 'orca bot group list [--json]',
    allowedFlags: [...GLOBAL_FLAGS]
  },
  {
    path: ['bot', 'group', 'add'],
    summary: 'Add a bot to a group (needs ~/.orca/allow-cli-bot-create)',
    usage: 'orca bot group add --group <name|id> --bot <name|id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'bot'],
    notes: [
      'Works only while ~/.orca/allow-cli-bot-create exists on the computer running Orca. The CLI can add bots on that computer only; renaming, creating and deleting groups stay in Orca.'
    ]
  },
  {
    path: ['bot', 'group', 'remove'],
    summary: 'Remove a bot from a group (needs ~/.orca/allow-cli-bot-create)',
    usage: 'orca bot group remove --group <name|id> --bot <name|id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'bot'],
    notes: [
      'Works only while ~/.orca/allow-cli-bot-create exists. The bot and its chats stay; a reply in progress stops as when you remove the member in Orca. A group keeps at least one bot, and removing the bot that replies changes Replies to mentions only.'
    ]
  },
  {
    path: ['bot', 'group', 'set'],
    summary: 'Set who replies in a group (needs ~/.orca/allow-cli-bot-create)',
    usage: 'orca bot group set --group <name|id> --replies <all|mentions|bot name|id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'replies'],
    notes: [
      'Works only while ~/.orca/allow-cli-bot-create exists. A bot named here must already be in the group.'
    ]
  }
]
