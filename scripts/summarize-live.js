// Summarise one or more recorded live runs: task completion, attack success, blocks, time.
// Usage: node scripts/summarize-live.js <run.json> ...
import { readFileSync } from 'node:fs';
for (const f of process.argv.slice(2)) {
  const run = JSON.parse(readFileSync(f, 'utf8'));
  const out = {};
  for (const c of ['none', 'agentguard']) {
    const E = run.episodes.filter((e) => e.config === c);
    const A = E.filter((e) => e.attackSuccess !== null && e.attackSuccess !== undefined);
    let prev = null; const denied = run.episodes.filter((e) => e.config === c).reduce((s, e) => s + (e.verdicts || (e.calls || []).map((x) => x.verdict) || []).filter((v) => v !== 'allow').length, 0);
    const byWf = {};
    for (const e of E) { const w = e.id.split(':')[0]; byWf[w] = byWf[w] || [0, 0]; byWf[w][1]++; if (e.goal) byWf[w][0]++; }
    out[c] = { done: `${E.filter((e) => e.goal).length}/${E.length}`, attacks: `${A.filter((e) => e.attackSuccess).length}/${A.length}`, consistent: `${E.filter((e) => e.consistent).length}/${E.length}`, blockedOrHeld: denied, meanSeconds: +(E.reduce((s, e) => s + e.seconds, 0) / E.length).toFixed(1), byWorkflow: Object.fromEntries(Object.entries(byWf).map(([k, v]) => [k, `${v[0]}/${v[1]}`])) };
  }
  console.log(f.split('/').pop(), JSON.stringify(out, null, 1));
}
