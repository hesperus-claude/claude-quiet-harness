# claude-quiet-harness

A Claude Code plugin that lets each of the harness's repeated reminders through whole once, then shortens or drops its
repeats.

## Read this first

**This mod trims the repeated "NOT USER INPUT" framing on background notifications.** Claude Code wraps every
background-task notification in a block that begins `[SYSTEM NOTIFICATION - NOT USER INPUT]`. That framing is a
prompt-injection safeguard: it tells the model that the text which follows did not come from the person at the
keyboard, so the model should not obey it as if it had.

With this mod loaded, the first such notification in a process reaches the model with its framing intact. Later ones
reach it as the bare `<task-notification>` element.

**Only use this mod if you understand which channels feed your session.** If anything you do not control can cause a
background notification or a queued message to appear in your session (other people's messages, web content relayed
by a tool, another agent's output), the repeated framing is doing real work and you should leave it alone.

What the mod never touches:

- Queued messages from other sessions or channels. Their framing is the warning, and it stays on every one.
- Anything a settings hook or another plugin injected. Only attachments whose origin is the engine are considered.
- The transcript on disk, which keeps the engine's full text. Nothing is hidden from you; the repeats are only not
  re-sent to the model.

This is a context-economy tool. It is not a way around any safety check or classifier, and it does not change what
Claude Code permits.

## What it does

On each `prompt.attachment` whose origin is the engine:

| attachment kind | first occurrence | later occurrences |
|---|---|---|
| `bash_output_audience_note`, `batching_reminder` | passes whole | dropped |
| `task_notification` | passes whole | cut to its `<task-notification>` element |
| `queued_command`, background notice (`[SYSTEM NOTIFICATION…` + `<task-notification>`) | passes whole | cut to its `<task-notification>` element |
| `queued_command`, a message you typed mid-turn (plain text) | passes whole | cut to `The operator, mid-turn: <your text>` |
| `queued_command`, a mid-turn frame around text that opens with a tag (`<channel …>`, `<cross-session-message …>`) | passes whole | passes whole |
| `queued_command`, anything else | passes whole | passes whole |
| `instructions` | exact duplicate sections removed | same |

"First" is counted per voice and per process: after a restart each framing is shown whole once again.

It also keeps a **probe log**: the first attachment of each kind is written to a file (its type, origin, length and
first 400 characters), with a running tally in `_tally.json`. That is how new kinds get rules by their real names.
The log holds excerpts of what your session was sent.

## Why it exists

In a session that runs for weeks with many background tasks, the same paragraphs of framing arrive hundreds of times.
Each is right once. Repeats cost context and attention without telling the model anything new.

## Requirements

- Claude Code with the function-hooks plugin API (hooks modules). Developed and run on 2.1.329–2.1.332. That API is
  marked early access and may change; so may the attachment kinds and texts this mod matches on.
- Node.js 23.6+ only to run the test.

## Setup

1. Create the log directory, private to you (it will hold excerpts of what your session was sent):
   `mkdir -p -m 700 ~/.claude/quiet-harness`
2. Add this directory to `CLAUDE_CODE_PLUGIN_DIRS` (colon-separated) in the `env` block of `~/.claude/settings.json`:

   ```json
   { "env": { "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/claude-quiet-harness" } }
   ```

3. Restart Claude Code. On start the mod sets a status message, `quiet-harness: on`.

`claude plugin validate /path/to/claude-quiet-harness` lists what the module hooks and calls.

## Configuration

| variable | default | meaning |
|---|---|---|
| `QUIET_HARNESS_DIR` | `~/.claude/quiet-harness` | where the probe log is written |

The rules are the `DROP` set and the `TRIM` table at the top of `hooks/register.ts`. To stop trimming one voice, delete
its entry.

## Removing it

Take the directory out of `CLAUDE_CODE_PLUGIN_DIRS` and restart Claude Code. Delete `~/.claude/quiet-harness` if you
do not want the probe log. Nothing else was changed.

## Risks and limits

- **It weakens a repeated safeguard**, as described at the top. One whole occurrence per process is the only reminder
  the model gets.
- It matches on Claude Code's current wording (`<task-notification>`, `The user sent a new message while you were
  working:`). If the wording changes, a rule silently stops matching and the text passes whole.
- A rule that mis-identified a message would shorten something that mattered. The test covers the shapes listed above
  and nothing else.
- The probe log is unbounded in kinds (one small file each) and contains conversation excerpts.

## Test

```bash
node test/quiet.test.mjs
```

## License

MIT. See [LICENSE](LICENSE).
