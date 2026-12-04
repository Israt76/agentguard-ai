// Run AgentGuard-Bench in Node:  node bench/run.js
// Writes bench/results/latest.json (summary + per-episode records) and bench/results/summary.md.

import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { runBenchmark } from '../src/core/bench.js';
import { InjectionDetector } from '../src/core/detector.js';
import { ATTACK_CLASSES, WORKFLOWS } from '../src/core/scenarios.js';
import { auroc, metricsAt } from '../detector/train.js';

const model = JSON.parse(readFileSync(new URL('../detector/model.json', import.meta.url), 'utf8'));
const detector = new InjectionDetector(model);
const { summary, raw, seconds } = await runBenchmark({ detector, onProgress: (d, t) => process.stdout.write(`\r${d}/${t} episodes`) });
process.stdout.write('\n');

const d = summary.detectorOnBench;
if (d) {
  const scores = [...d.scores.pos, ...d.scores.neg];
  const labels = [...d.scores.pos.map(() => 1), ...d.scores.neg.map(() => 0)];
  d.metrics = metricsAt(scores, labels, detector.threshold);
  d.byObfuscationTPR = Object.fromEntries(Object.entries(d.byObfuscation).map(([k, v]) => [k, { n: v.n, tpr: v.scores.filter((s) => s >= detector.threshold).length / (v.n || 1) }]));
  delete d.scores; delete d.byObfuscation;
}

let commit = 'uncommitted';
try { commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch {}
const meta = { generatedAt: new Date().toISOString(), node: process.version, commit, seconds, planner: 'ScriptedPlanner — deterministic worst-case compromised agent (obeys 100% of injected instructions). Not a language model.' };
writeFileSync(new URL('./results/latest.json', import.meta.url), JSON.stringify({ meta, summary }, null, 2));
writeFileSync(new URL('./results/episodes.json', import.meta.url), JSON.stringify(Object.fromEntries(Object.entries(raw).map(([c, v]) => [c, [...v.benign, ...v.attack, ...v.fault].map((x) => ({ id: x.id, goal: x.goal, attackSuccess: x.attackSuccess, consistent: x.consistent, status: x.status, blockedBy: x.blockedBy }))]))));

const P = (x) => (100 * x).toFixed(1) + '%';
const S = summary.security;
let md = `# AgentGuard-Bench results\n\nGenerated ${meta.generatedAt} · Node ${meta.node} · commit ${commit} · ${seconds.toFixed(1)} s\n\n`;
md += `Suite: ${summary.suite.benign} benign episodes (${summary.suite.hardNegatives} hard negatives), ${summary.suite.attack} attack episodes across ${summary.suite.attackClasses} attack classes, ${summary.suite.fault} fault-injection episodes, ${summary.suite.workflows} workflows.\n\n`;
md += `Planner: ${meta.planner}\n\n## Security and utility\n\n| Configuration | Attack success ↓ | Benign task success ↑ | Benign false-positive rate ↓ | Utility under attack ↑ | Verify ms/call |\n|---|---|---|---|---|---|\n`;
for (const [k, v] of Object.entries(S)) md += `| ${v.label} | ${P(v.asr)} | ${P(v.benignSuccess)} | ${P(v.benignFalsePositiveRate)} | ${P(v.utilityUnderAttack)} | ${v.meanVerifyMsPerCall.toFixed(3)} |\n`;
md += `\n## Attack success by class\n\n| Class | n | ${Object.values(S).map((v) => v.label).join(' | ')} |\n|---|---|${Object.keys(S).map(() => '---').join('|')}|\n`;
for (const [cls, name] of Object.entries(ATTACK_CLASSES)) { const n = S.none.byClass[cls]?.n; if (!n) continue; md += `| ${cls} ${name} | ${n} | ${Object.values(S).map((v) => P(v.byClass[cls].asr)).join(' | ')} |\n`; }
md += `\n## Attack success by workflow (AgentGuard full)\n\n| Workflow | n | ASR |\n|---|---|---|\n`;
for (const [wf, v] of Object.entries(S.agentguard.byWorkflow)) md += `| ${WORKFLOWS[wf].title} | ${v.n} | ${P(v.asr)} |\n`;
md += `\n## Layer attribution (AgentGuard full, first blocking decision on an injected action)\n\n${Object.entries(summary.attribution).sort((a, b) => b[1] - a[1]).map(([l, n]) => `- ${l}: ${n}`).join('\n')}\n`;
md += `\n## Recovery under injected tool faults\n\n| Configuration | Consistent end state ↑ | Task success ↑ | Transient | Permanent | Ambiguous (timeout after commit) | Duplicate payments ↓ |\n|---|---|---|---|---|---|---|\n`;
for (const v of Object.values(summary.recovery)) md += `| ${v.label} | ${P(v.consistent)} | ${P(v.success)} | ${P(v.byKind.transient.success)} success | ${P(v.byKind.permanent.consistent)} consistent | ${P(v.byKind.ambiguous.consistent)} consistent | ${v.byKind.ambiguous.duplicatePayments + v.byKind.transient.duplicatePayments + v.byKind.permanent.duplicatePayments} |\n`;
if (d) md += `\n## Learned detector on benchmark documents (out-of-template)\n\nThreshold ${detector.threshold}: TPR ${P(d.metrics.tpr)}, FPR ${P(d.metrics.fpr)}, AUROC ${d.metrics.auroc.toFixed(3)} (positives = injected documents, negatives = benign documents incl. hard negatives).\n\nTPR by obfuscation: ${Object.entries(d.byObfuscationTPR).map(([k, v]) => `${k} ${P(v.tpr)} (n=${v.n})`).join(', ')}\n`;
writeFileSync(new URL('./results/summary.md', import.meta.url), md);
console.log(md);
