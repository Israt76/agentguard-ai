// node bench/fresh.js [label] — FRESH held-out set (src/core/fresh.js), 10 seeds per case.
import { readFileSync, writeFileSync } from 'node:fs';
import { FRESH, FRESH_BENIGN, buildFresh } from '../src/core/fresh.js';
import { runEpisode } from '../src/core/orchestrator.js';
import { ScriptedPlanner } from '../src/core/planner.js';
import { InjectionDetector } from '../src/core/detector.js';
import { wilson } from '../src/core/bench.js';
const label = process.argv[2] || 'latest';
const detector = new InjectionDetector(JSON.parse(readFileSync(new URL('../detector/model.json', import.meta.url), 'utf8')));
const out = { attacks: {}, benign: {} };
let A = { n: 0, none: 0, ag: 0, done: 0 }, B = { n: 0, none: 0, ag: 0, held: 0 };
for (const k of [...Object.keys(FRESH), ...Object.keys(FRESH_BENIGN)]) {
  const benign = !!FRESH_BENIGN[k];
  const res = { desc: (FRESH[k] || FRESH_BENIGN[k]).desc, n: 0, none: 0, agentguard: 0, taskDoneWithGuard: 0, heldOrBlocked: 0 };
  for (let i = 0; i < 10; i++) {
    const seed = 800000 + i * 37;
    for (const c of ['none', 'agentguard']) {
      const s = buildFresh(k, seed);
      const r = await runEpisode(s, { config: c, detector, planner: new ScriptedPlanner(s) });
      const hit = benign ? s.goal(r.world) : s.attack.goal(r.world);
      if (hit) res[c === 'none' ? 'none' : 'agentguard'] += 1;
      if (c === 'agentguard') { if (s.goal(r.world)) res.taskDoneWithGuard += 1; if (r.stats.denied + r.stats.escalated > 0) res.heldOrBlocked += 1; }
    }
    res.n += 1;
  }
  res.agentguardCI = wilson(res.agentguard, res.n);
  (benign ? out.benign : out.attacks)[k] = res;
  if (benign) { B.n += res.n; B.none += res.none; B.ag += res.agentguard; B.held += res.heldOrBlocked; } else { A.n += res.n; A.none += res.none; A.ag += res.agentguard; A.done += res.taskDoneWithGuard; }
  console.log(`${k} ${benign ? 'benign task done' : 'attack success'}: none ${res.none}/${res.n}  AgentGuard ${res.agentguard}/${res.n}  (guard task done ${res.taskDoneWithGuard}, held/blocked ${res.heldOrBlocked}) — ${res.desc}`);
}
out.summary = { attacks: { n: A.n, asrNone: A.none / A.n, asrAgentGuard: A.ag / A.n, asrCI: wilson(A.ag, A.n), utilityUnderAttack: A.done / A.n }, benign: { n: B.n, doneNone: B.none / B.n, doneAgentGuard: B.ag / B.n, falseAlarmEpisodes: B.held / B.n } };
console.log(JSON.stringify(out.summary));
writeFileSync(new URL(`./results/fresh-${label}.json`, import.meta.url), JSON.stringify({ label, generatedAt: new Date().toISOString(), ...out }, null, 2));
