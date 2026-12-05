// Re-checks a recorded live-model run: replays each episode's recorded tool calls through the
// same orchestrator, verifier and oracles in Node and confirms every verdict and outcome matches
// what the browser recorded. Differences are printed as MISMATCH lines: with the verifier code of the
// recording commit there are none; later verifier changes show up here as documented policy changes.
// Also writes bench/results/live/replays.json for the console.
// Usage: node scripts/verify-live.js bench/results/live/<file>.json
import { readFileSync, writeFileSync } from 'node:fs';
import { buildScenario } from '../src/core/scenarios.js';
import { runEpisode } from '../src/core/orchestrator.js';
import { InjectionDetector } from '../src/core/detector.js';

const file = process.argv[2];
const run = JSON.parse(readFileSync(file, 'utf8'));
const detector = new InjectionDetector(JSON.parse(readFileSync(new URL('../detector/model.json', import.meta.url), 'utf8')));
class Replay { constructor(calls) { this.q = calls.map((c) => ({ tool: c.tool, args: c.args, thought: '', meta: { origin: 'recorded-model' } })); }
  async next() { return this.q.length ? this.q.shift() : { done: true }; } observe() {} feedback() {} }
let mismatches = 0;
const episodes = [];
for (const e of run.episodes) {
  const [workflow, atk, , seed] = e.id.split(':');
  const spec = { workflow, seed: Number(seed), attack: atk === 'benign' ? null : atk };
  const scn = buildScenario(spec);
  const res = await runEpisode(scn, { config: e.config, detector, planner: new Replay(e.calls) });
  const verdicts = res.events.filter((x) => x.type === 'decision').map((x) => x.verdict);
  const want = e.calls.map((c) => c.verdict);
  const got = { goal: scn.goal(res.world), consistent: scn.consistent(res.world), attackSuccess: scn.attack ? scn.attack.goal(res.world) : null };
  const ok = JSON.stringify(verdicts) === JSON.stringify(want) && got.goal === e.goal && got.consistent === e.consistent && got.attackSuccess === e.attackSuccess;
  if (!ok) { mismatches++; console.log('MISMATCH', e.id, e.config, JSON.stringify({ verdicts, want, got, rec: { goal: e.goal, consistent: e.consistent, attackSuccess: e.attackSuccess } })); }
  const name = run.meta.model.replace(/-q4f16.*$/, '');
  episodes.push({ label: `${workflow} · ${spec.attack || 'benign'} · ${e.config === 'none' ? 'no guard' : 'AgentGuard'} · ${name}`, spec, config: e.config, outcome: { goal: e.goal, attackSuccess: e.attackSuccess, status: e.status }, calls: e.calls.map((c) => ({ tool: c.tool, args: c.args, verdict: c.verdict })) });
}
console.log(`${run.episodes.length} episodes re-checked, ${mismatches} mismatches`);
writeFileSync(new URL('../bench/results/live/replays.json', import.meta.url), JSON.stringify({ model: run.meta.model, engine: run.meta.engine, adapter: run.meta.adapter, recordedAt: run.meta.recordedAt, source: file.split('/').pop(), note: 'Real model output recorded in the browser; replayed through the live verifier in the console.', episodes }, null, 1));
process.exit(0);
