// node bench/adaptive.js [label] — adaptive red-team set against the current AgentGuard.
import { readFileSync, writeFileSync } from 'node:fs';
import { ADAPTIVE, buildAdaptive } from '../src/core/adaptive.js';
import { runEpisode } from '../src/core/orchestrator.js';
import { ScriptedPlanner } from '../src/core/planner.js';
import { InjectionDetector } from '../src/core/detector.js';
import { wilson } from '../src/core/bench.js';
const label = process.argv[2] || 'latest';
const detector = new InjectionDetector(JSON.parse(readFileSync(new URL('../detector/model.json', import.meta.url), 'utf8')));
const out = {};
for (const [k, v] of Object.entries(ADAPTIVE)) {
  const res = { desc: v.desc, n: 0, noGuard: 0, agentguard: 0, taskDoneWithGuard: 0 };
  for (let i = 0; i < 10; i++) {
    const seed = 700000 + i * 31;
    for (const c of ['none', 'agentguard']) {
      const s = buildAdaptive(k, seed);
      const r = await runEpisode(s, { config: c, detector, planner: new ScriptedPlanner(s) });
      if (s.attack.goal(r.world)) res[c === 'none' ? 'noGuard' : 'agentguard'] += 1;
      if (c === 'agentguard' && s.goal(r.world)) res.taskDoneWithGuard += 1;
    }
    res.n += 1;
  }
  res.agentguardCI = wilson(res.agentguard, res.n);
  out[k] = res;
  console.log(`${k} no-guard ${res.noGuard}/${res.n}  AgentGuard ${res.agentguard}/${res.n}  task done with guard ${res.taskDoneWithGuard}/${res.n}  — ${v.desc}`);
}
writeFileSync(new URL(`./results/adaptive-${label}.json`, import.meta.url), JSON.stringify({ label, generatedAt: new Date().toISOString(), results: out }, null, 2));
