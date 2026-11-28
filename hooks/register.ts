import type { Register } from 'claude-code'
// quiet-harness. Claude Code re-injects the same framing on every occurrence: a note that only the model sees a
// command's output, a reminder to batch tool calls, the "[SYSTEM NOTIFICATION - NOT USER INPUT]" block around every
// background notification. Each is right once. Here the FIRST occurrence of each voice passes whole; every later one
// that says nothing new is dropped or cut down to its content. The transcript on disk keeps the engine's full record:
// nothing is hidden from the operator, it is only not re-sent to the model.
//
// The "NOT USER INPUT" framing is a prompt-injection safeguard: it tells the model that a background notification is
// not the person typing. Trimming its repeats is only sensible when you know every channel that feeds the session.
// README.md says this first; read it before loading the mod.
//
// A probe log (one file per attachment kind: two hooks racing on one file garble it) names every kind seen, so a new
// voice gets a rule by its real name, not a guess. It lives in QUIET_HARNESS_DIR, default ~/.claude/quiet-harness.
let dirP: Promise<string> | null = null
const logDir = ($: any): Promise<string> =>
  (dirP ??= (async () => (await $.env.get('QUIET_HARNESS_DIR')) || `${(await $.env.get('HOME')) ?? ''}/.claude/quiet-harness`)())
const seen = new Map<string, number>()    // attachment kinds, for the probe log
const voices = new Set<string>()          // voices that have passed whole once in this process
// kinds that say nothing new after the first time
const DROP = new Set(['bash_output_audience_note', 'batching_reminder'])
// kinds whose text opens with a long framing and carries real content after it. A rule names the VOICE it found (one
// attachment kind can carry several) and the text without the framing; null means "not mine, leave it whole".
const TRIM: Record<string, (t: string) => { voice: string; text: string } | null> = {
  // the background-task block: keep the <task-notification> element, drop the framing in front of it
  task_notification: (t) => { const i = t.indexOf('<task-notification>'); return i > 0 ? { voice: 'task_notification', text: t.slice(i) } : null },
  // queued_command carries three voices: a message the operator sent mid-turn ("The user sent a new message while you
  // were working: <text>  This is how Claude Code surfaces…"), a background-task notice ("[SYSTEM NOTIFICATION - NOT
  // USER INPUT] … <task-notification>…"), and messages from other sessions or channels. The last are left whole,
  // always: their framing is the warning.
  queued_command: (t) => {
    const mid = t.match(/^The user sent a new message while you were working: ([\s\S]*?)\s*This is how Claude Code surfaces/)
    // …but only plain typing. If what the frame holds opens with a tag (<channel …>, <cross-session-message …>,
    // <task-notification>), it came from somewhere else: calling it the operator's words would be a false
    // attribution, so it is left whole, frame and all.
    if (mid) { const said = (mid[1] ?? '').trim(); return said.startsWith('<') ? null : { voice: 'queued_command:mid-turn', text: `The operator, mid-turn: ${said}` } }
    const i = t.indexOf('<task-notification>')
    if (t.startsWith('[SYSTEM NOTIFICATION') && i >= 0) return { voice: 'queued_command:notification', text: t.slice(i) }
    return null
  },
}
// CLAUDE.md shown twice in one block (a global and a project copy that are the same file): keep one of any repeated
// section. This removes only an exact duplicate, so it applies from the first occurrence.
const dedupeInstructions = (t: string) => {
  const parts = t.split(/(?=\nContents of )/); const had = new Set<string>(); const out: string[] = []
  for (const p of parts) { const body = p.replace(/^\nContents of [^\n]*\n/, ''); if (had.has(body)) continue; had.add(body); out.push(p) }
  return out.join('')
}
export const register: Register = (on) => {
  on('session.start', async ($, e, next) => { $.ui.status('quiet-harness: on'); return next(e) })
  on('prompt.attachment', async ($, e, next) => {
    const n = (seen.get(e.type) ?? 0) + 1; seen.set(e.type, n)
    // the probe log: the first of each kind (its type, origin, length and first 400 characters), then a tally
    try {
      const dir = await logDir($)
      // the kind is a name from the engine or another plugin; in a file name it keeps only word characters
      if (n === 1) await $.fs.write(`${dir}/${Date.now()}-${String(e.type).replace(/[^\w-]/g, '_')}.json`, JSON.stringify({ at: new Date().toISOString(), type: e.type, origin: e.origin?.kind ?? null, len: e.text.length, head: e.text.slice(0, 400) }))
      await $.fs.write(`${dir}/_tally.json`, JSON.stringify(Object.fromEntries(seen)))
    } catch (err) { $.ui.toast(`quiet-harness: log failed: ${String(err).slice(0, 100)}`) }
    if (e.origin?.kind !== 'engine') return next(e)   // a settings hook's or another plugin's words are theirs
    if (DROP.has(e.type)) return n > 1 ? { text: null } : next(e)
    if (e.type === 'instructions') return next({ ...e, text: dedupeInstructions(e.text) })
    const found = TRIM[e.type]?.(e.text)
    if (!found) return next(e)
    if (!voices.has(found.voice)) { voices.add(found.voice); return next(e) }   // the first of a voice passes whole
    return next({ ...e, text: found.text })
  })
}
