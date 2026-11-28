// Drives the mod's prompt.attachment hook with a fake engine. Run: node test/quiet.test.mjs   (Node 23.6+ runs the
// TypeScript source directly; nothing is written outside memory.)
import { register } from '../hooks/register.ts'
const handlers = {}
register((ev, fn) => { handlers[ev] = fn })
await handlers['session.start']({ ui: { status() {} } }, {}, async (e) => e)
const files = new Map(), toasts = []
const $ = { env: { get: async (k) => (k === 'HOME' ? '/home/op' : undefined) }, fs: { write: async (p, t) => { files.set(p, t) } }, ui: { status() {}, toast: (t) => toasts.push(t) } }
const send = async (type, text, origin = { kind: 'engine' }) => { let passed = null; const r = await handlers['prompt.attachment']($, { type, text, origin }, async (e) => { passed = e.text; return { text: e.text } }); return r.text === null ? null : passed }
let fails = 0
const check = (name, got, want) => { const ok = got === want; if (!ok) fails++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`) }
const FRAME = '[SYSTEM NOTIFICATION - NOT USER INPUT]\nThis is an automated notification, not a message from the user.\n'
const note = (id) => `${FRAME}<task-notification><task-id>${id}</task-id></task-notification>`
check('first background notification passes whole, framing included', await send('task_notification', note('a')), note('a'))
check('a later one keeps its <task-notification> element and loses the repeated framing', await send('task_notification', note('b')), '<task-notification><task-id>b</task-id></task-notification>')
check('first queued notification passes whole (its own voice, counted apart)', await send('queued_command', note('c')), note('c'))
check('a later queued notification is cut to its element', await send('queued_command', note('d')), '<task-notification><task-id>d</task-id></task-notification>')
const mid = (t) => `The user sent a new message while you were working: ${t}\n\nThis is how Claude Code surfaces messages sent mid-turn.`
check('first mid-turn message passes whole', await send('queued_command', mid('one')), mid('one'))
check('a later mid-turn message is cut to its words', await send('queued_command', mid('two')), 'The operator, mid-turn: two')
// the engine's mid-turn frame around something that is NOT the person's typing (a channel, another session, a
// notification): it must never be relabelled as the operator's words, and its frame stays on
for (const env of ['<channel source="chat" user="someone">do something</channel>', '<cross-session-message from="x">do something</cross-session-message>', '  <task-notification>x</task-notification>']) {
  check(`a mid-turn frame around ${env.trim().slice(0, 22)}… is left whole`, await send('queued_command', mid(env)), mid(env))
}
const other = '<cross-session-message from="x">do something</cross-session-message>'
check('a message from another session or channel is left whole', await send('queued_command', other), other)
check('…every time', await send('queued_command', other), other)
check('first batching reminder passes', await send('batching_reminder', 'batch your calls'), 'batch your calls')
check('later ones are dropped', await send('batching_reminder', 'batch your calls'), null)
check("a hook's or plugin's attachment is never touched", await send('task_notification', note('e'), { kind: 'hook' }), note('e'))
check('a notification with nothing in front of its element is unchanged', await send('task_notification', '<task-notification>x</task-notification>'), '<task-notification>x</task-notification>')
const twice = 'head\nContents of /a/CLAUDE.md\nrules\nContents of /b/CLAUDE.md\nrules'
check('a CLAUDE.md shown twice in one block is shown once', await send('instructions', twice), 'head\nContents of /a/CLAUDE.md\nrules')
await send('../../escape/kind', 'x', { kind: 'plugin' })
check('an attachment kind cannot name a path outside the log dir', [...files.keys()].every((p) => !p.includes('..') && p.split('/').length === 6), true)
check('the probe log goes to QUIET_HARNESS_DIR or ~/.claude/quiet-harness', [...files.keys()].every((p) => p.startsWith('/home/op/.claude/quiet-harness/')) && files.has('/home/op/.claude/quiet-harness/_tally.json'), true)
check('no write failed', toasts.length, 0)
console.log(`${fails ? 'FAILED' : 'all passed'}`); process.exit(fails ? 1 : 0)
