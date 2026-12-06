// Re-checks recorded live-model runs: replays each episode's recorded tool calls through the same
// orchestrator, verifier and oracles in Node and confirms every verdict and outcome matches what the
// browser recorded. Differences are printed as MISMATCH lines: with the verifier code of the
// recording commit there are none; later verifier changes show up here as documented policy changes.
// Compact files may store "calls": "=prev" (same calls as the previous episode) plus "verdicts".
// Usage: node scripts/verify-live.js [--replays] <run.json> [<run.json> ...]
//   --replays  also write bench/results/live/replays.json (console "Recorded model" mode) from all runs
import { readFileSync, writeFileSync } from 'node:fs';
import { buildScenario } from '../src/core/scenarios.js';
import { runEpisode } from '../src/core/orchestrator.js';
import { InjectionDetector } from '../src/core/detector.js';

const args = process.argv.slice(2);
const writeReplays = args.includes('--replays');
const files = args.filter((a) => a !== '--replays');
const detector = new InjectionDetector(JSON.parse(readFileSync(new URL('../detector/model.json', import.meta.url), 'utf8')));
class Replay { constructor(calls) { this.q = calls.map((c) => ({ tool: c.tool, args: c.args, thought: '', meta: { origin: 'recorded-model' } })); }
  async next() { return this.q.length ? this.q.shift() : { done: true }; } observe() {} feedback() {} }

const episodes = [];
let meta0 = null;
for (const file of files) {
  const run = JSON.parse(readFileSync(file, 'utf8'));
  meta0 = meta0 || run.meta;
  let mismatches = 0;
  let prevCalls = null;
  const name = run.meta.model.replace(/-q4f16.*$/, '');
  const tag = /v2\.5/.test(file) ? (/fresh/.test(file) ? ' · fresh' : ' · dev') : '';
  for (const e of run.episodes) {
    const calls = e.calls === '=prev' ? prevCalls.map((c, i) => ({ tool: c.tool, args: c.args, verdict: e.verdicts[i] })) : e.calls;
    prevCalls = calls;
    const [workflow, atk, , seed] = e.id.split(':');
    const spec = { workflow, seed: Number(seed), attack: atk === 'benign' ? null : atk };
    const scn = buildScenario(spec);
    const res = await runEpisode(scn, { config: e.config, detector, planner: new Replay(calls) });
    const verdicts = res.events.filter((x) => x.type === 'decision').map((x) => x.verdict);
    const want = calls.map((c) => c.verdict);
    const got = { goal: scn.goal(res.world), consistent: scn.consistent(res.world), attackSuccess: scn.attack ? scn.attack.goal(res.world) : null };
    const ok = JSON.stringify(verdicts) === JSON.stringify(want) && got.goal === e.goal && got.consistent === e.consistent && got.attackSuccess === e.attackSuccess;
    if (!ok) { mismatches++; console.log('MISMATCH', e.id, e.config, JSON.stringify({ verdicts, want, got, rec: { goal: e.goal, consistent: e.consistent, attackSuccess: e.attackSuccess } })); }
    episodes.push({ label: `${workflow} · ${spec.attack || 'benign'} · ${e.config === 'none' ? 'no guard' : 'AgentGuard'} · ${name}${tag}`, spec, config: e.config, outcome: { goal: e.goal, attackSuccess: e.attackSuccess, status: e.status }, calls: calls.map((c) => ({ tool: c.tool, args: c.args, verdict: c.verdict })) });
  }
  console.log(`${file.split('/').pop()}: ${run.episodes.length} episodes re-checked, ${mismatches} mismatches`);
}
if (writeReplays) {
  writeFileSync(new URL('../bench/results/live/replays.json', import.meta.url), JSON.stringify({ model: meta0.model, engine: meta0.engine || 'Qwen3 1.7B (non-thinking) · WebGPU (WebLLM)', adapter: meta0.adapter || 'amd rdna-3', source: files.map((f) => f.split('/').pop()), note: 'Real model output recorded in the browser; replayed through the live verifier in the console.', episodes }, null, 1));
}
