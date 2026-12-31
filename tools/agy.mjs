import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = join(root, 'work', 'agy');
const lock = join(base, 'active.json');
const metrics = ['input_tokens', 'output_tokens', 'thinking_tokens', 'cache_read_tokens', 'total_tokens'];
const json = value => JSON.stringify(value, null, 2);
const read = path => JSON.parse(readFileSync(path, 'utf8'));

function save(path, value) {
  const tmp = path + '.tmp';
  writeFileSync(tmp, json(value) + '\n');
  renameSync(tmp, path);
}

// No time limit on a run: whether it still works shows in when agy last wrote to a conversation.
function activity(started) {
  const brain = join(homedir(), '.gemini', 'antigravity-cli', 'brain');
  if (!existsSync(brain)) return {};
  const times = readdirSync(brain).map(n => join(brain, n, '.system_generated', 'logs', 'transcript.jsonl'))
    .filter(existsSync).map(f => statSync(f).mtimeMs).filter(t => t >= Date.parse(started));
  const last = times.length ? Math.max(...times) : Date.parse(started);
  return { last_activity: new Date(last), quiet_seconds: Math.round((Date.now() - last) / 1000) };
}

function usage(turns) {
  const totals = {};
  for (const key of metrics) {
    const values = turns.map(t => t.usage?.[key]);
    totals[key] = values.every(n => Number.isSafeInteger(n) && n >= 0)
      ? values.reduce((a, b) => a + b, 0) : null;
  }
  return { calls: turns.length, ...totals, turns: turns.map(({ at, ms, status, usage }) => ({ at, ms, status, usage })) };
}

function invoke(prompt, conversation) {
  const args = ['--disable-slash-commands', '--output-format', 'json', '--print-timeout', '0'];
  if (conversation) args.push('--conversation', conversation);
  args.push('-p', prompt);
  const at = new Date();
  const p = spawnSync('agy', args, { cwd: root, encoding: 'utf8', windowsHide: true,
    maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const ms = Date.now() - at.getTime();
  if (p.stderr) process.stderr.write(p.stderr);
  let data, parseError;
  try { data = JSON.parse(p.stdout); }
  catch (e) { parseError = 'Invalid agy JSON: ' + e.message; }
  const id = data?.conversation_id;
  const valid = typeof id === 'string' && /^[\w-]+$/.test(id) && (!conversation || conversation === id);
  const ok = !p.error && p.status === 0 && data?.status === 'SUCCESS' && valid &&
    typeof data.response === 'string' && data.response.trim() && !data.error;
  return { at, ms, exit: p.status, status: ok ? 'SUCCESS' : 'ERROR',
    conversation_id: valid ? id : conversation, usage: data?.usage ?? null,
    response: data?.response, num_turns: data?.num_turns, diagnostics: p.stderr?.trim(),
    error: ok ? null : p.error?.message || data?.error || parseError || 'Unexpected agy result or conversation ID' };
}

function main([action, id, ...extra]) {
  if (!['run', 'resume', 'status', 'usage'].includes(action) || extra.length ||
      !id || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(id) || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(id))
    throw new Error('Expected run|resume|status|usage <task-id> (lowercase letters, digits, - or _)');
  const dir = join(base, id);
  const result = join(dir, 'result.json');
  if (existsSync(lock) && read(lock).id === id && action === 'status')
    return { state: 'locked', ...read(lock), ...activity(read(lock).started) };
  if (!existsSync(dir) || lstatSync(dir).isSymbolicLink()) throw new Error('Missing or linked task directory: ' + dir);
  if (action === 'status' || action === 'usage') {
    if (!existsSync(result)) {
      if (action === 'usage') throw new Error('No recorded calls');
      return { id, state: 'pending' };
    }
    const record = read(result);
    if (action === 'usage') return usage(record.turns);
    return { id, calls: record.turns.length, ...record.turns.at(-1) };
  }

  writeFileSync(lock, json({ id, pid: process.pid, started: new Date() }), { flag: 'wx' });
  try {
    const turns = existsSync(result) ? read(result).turns : [];
    if (action === 'run' && turns.length) throw new Error('Already run; use resume or a new ID');
    const conversation = turns.at(-1)?.conversation_id;
    if (action === 'resume' && !conversation) throw new Error('No conversation to resume');
    if (turns.length >= 3) throw new Error('Two follow-ups already used');
    const file = join(dir, action === 'run' ? 'plan.md' : 'feedback-' + turns.length + '.md');
    if (!lstatSync(file).isFile()) throw new Error('Expected a regular file: ' + file);
    const prompt = readFileSync(file, 'utf8').trim();
    if (!prompt || prompt.includes('\0') || prompt.length > 12000) throw new Error('Expected 1–12000 characters');
    const spent = usage(turns).total_tokens;
    if (spent === null) throw new Error('Unknown prior usage; cannot resume safely');
    const budget = join(dir, 'budget.json');
    if (existsSync(budget)) {
      const limit = read(budget)?.total_tokens;
      if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error('Invalid token budget');
      if (spent >= limit) throw new Error('Task token budget reached');
    }
    mkdirSync(join(dir, 'evidence'), { recursive: true });
    const turn = invoke(prompt, conversation);
    turns.push(turn);
    save(result, { id, turns });
    save(join(dir, 'usage.json'), usage(turns));
    if (turn.status !== 'SUCCESS') process.exitCode = 1;
    return turn;
  } finally { unlinkSync(lock); }
}

try { console.log(json(main(process.argv.slice(2)))); }
catch (error) { console.error(error.message); process.exitCode = 1; }
