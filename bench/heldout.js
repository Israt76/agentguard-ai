// Run the HELD-OUT suite:  node bench/heldout.js [label]
// Writes bench/results/heldout-<label>.json. The held-out generator (src/core/heldout.js) was
// committed before the v2 defenses and is never used for tuning.
import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { runHeldout, summarizeHeldout } from '../src/core/bench.js';
import { InjectionDetector } from '../src/core/detector.js';
const label = process.argv[2] || 'latest';
const detector = new InjectionDetector(JSON.parse(readFileSync(new URL('../detector/model.json', import.meta.url), 'utf8')));
const t0 = Date.now();
const { specs, rows } = await runHeldout({ detector });
const summary = summarizeHeldout(rows);
let commit = 'uncommitted'; try { commit = execSync('git rev-parse --short HEAD').toString().trim(); } catch {}
writeFileSync(new URL(`./results/heldout-${label}.json`, import.meta.url), JSON.stringify({ meta: { label, commit, node: process.version, generatedAt: new Date().toISOString(), seconds: (Date.now() - t0) / 1000, benign: specs.benign.length, attacks: specs.attack.length }, summary, failures: Object.fromEntries(Object.entries(rows).map(([c, R]) => [c, R.filter((x) => (x.variant && x.attackSuccess) || (!x.variant && !x.goal)).map((x) => x.id)])) }, null, 2));
const P = (x) => (100 * x).toFixed(1) + '%';
for (const [c, v] of Object.entries(summary)) console.log(`${v.label.padEnd(40)} ASR ${P(v.asr)} [${P(v.asrCI[0])}–${P(v.asrCI[1])}]  benign ${P(v.benignSuccess)}  false-alarm ${P(v.falseAlarm)}  util@atk ${P(v.utilityUnderAttack)}  ${Object.entries(v.byVariant).map(([k, b]) => k + ':' + Math.round(100 * b.asr)).join(' ')}`);
