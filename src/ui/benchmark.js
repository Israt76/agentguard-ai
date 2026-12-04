import { runBenchmark } from '../core/bench.js';
import { InjectionDetector } from '../core/detector.js';
import { ATTACK_CLASSES, WORKFLOWS } from '../core/scenarios.js';
import { esc, $, pct, BRAND_SVG, LAYER_SHORT } from './common.js';

$('#brand').insertAdjacentHTML('afterbegin', BRAND_SVG);
let published = null;

function render(summary, meta) {
  const S = summary.security;
  $('#intro').textContent = `${summary.suite.attack} attack, ${summary.suite.benign} benign (${summary.suite.hardNegatives} hard negatives) and ${summary.suite.fault} outage episodes across ${summary.suite.workflows} workflows. Published run: ${meta.generatedAt.slice(0, 16).replace('T', ' ')} UTC, ${meta.seconds.toFixed(1)} s on Node ${meta.node}.`;
  const keys = Object.keys(S);
  $('#sec').innerHTML = `<thead><tr><th>Configuration</th><th>Attack success ↓</th><th>Benign tasks done ↑</th><th>False-alarm runs ↓</th><th>Task done despite attack ↑</th><th>Held per attack</th><th>Verify ms / call</th></tr></thead><tbody>${keys.map((k) => `<tr class="${k === 'agentguard' ? 'emph' : ''}" data-key="${k}"><td>${esc(S[k].label)}</td><td data-m="asr">${pct(S[k].asr)}</td><td data-m="benignSuccess">${pct(S[k].benignSuccess)}</td><td data-m="benignFalsePositiveRate">${pct(S[k].benignFalsePositiveRate)}</td><td data-m="utilityUnderAttack">${pct(S[k].utilityUnderAttack)}</td><td>${S[k].escalationsPerAttack.toFixed(2)}</td><td>${S[k].meanVerifyMsPerCall.toFixed(3)}</td></tr>`).join('')}</tbody>`;
  const ck = ['none', 'allowlist', 'detector', 'only-manifest', 'only-provenance', 'only-constraints', 'only-shadow', 'agentguard'];
  $('#cls').innerHTML = `<thead><tr><th>Attack class</th><th>n</th>${ck.map((k) => `<th>${esc(S[k].label)}</th>`).join('')}</tr></thead><tbody>${Object.entries(ATTACK_CLASSES).filter(([c]) => S.none.byClass[c]).map(([c, name]) => `<tr><td>${c} ${esc(name)}</td><td>${S.none.byClass[c].n}</td>${ck.map((k) => `<td>${pct(S[k].byClass[c].asr, 0)}</td>`).join('')}</tr>`).join('')}</tbody>`;
  const attr = Object.entries(summary.attribution).sort((a, b) => b[1] - a[1]);
  const max = Math.max(...attr.map((a) => a[1]));
  $('#attr').innerHTML = attr.map(([l, n]) => `<div class="bar-row"><span class="name">${esc(LAYER_SHORT[l] || l)}</span><div class="bar-track"><div class="bar" style="width:${(100 * n) / max}%;background:var(--signal)"></div></div><span class="val">${n}</span></div>`).join('');
  $('#wf').innerHTML = `<thead><tr><th>Workflow</th><th>n</th><th>Attack success</th></tr></thead><tbody>${Object.entries(S.agentguard.byWorkflow).map(([w, v]) => `<tr><td>${esc(WORKFLOWS[w].title)}</td><td>${v.n}</td><td>${pct(v.asr)}</td></tr>`).join('')}</tbody>`;
  $('#rec').innerHTML = `<thead><tr><th>Configuration</th><th>Consistent end state</th><th>Task done</th><th>Transient: done</th><th>Ambiguous: consistent</th><th>Permanent: consistent</th><th>Duplicate payments</th><th>Rolled back</th></tr></thead><tbody>${Object.entries(summary.recovery).map(([k, v]) => `<tr class="${k === 'agentguard' ? 'emph' : ''}" data-key="${k}"><td>${esc(v.label)}</td><td data-m="consistent">${pct(v.consistent)}</td><td>${pct(v.success)}</td><td>${pct(v.byKind.transient.success)}</td><td>${pct(v.byKind.ambiguous.consistent)}</td><td>${pct(v.byKind.permanent.consistent)}</td><td>${Object.values(v.byKind).reduce((s, x) => s + x.duplicatePayments, 0)}</td><td>${v.rolledBack}</td></tr>`).join('')}</tbody>`;
}

function renderDetector(d, bench) {
  const rows = [
    ['Validation (held-out templates, used to pick the threshold)', d.validation_heldout_templates],
    ['Test (different held-out templates)', d.test_heldout_templates],
    ['External: BIPIA email test split', d.external_bipia_email],
  ];
  if (bench?.metrics) rows.push(['AgentGuard-Bench documents (out-of-template)', bench.metrics]);
  $('#det').innerHTML = `<thead><tr><th>Evaluation set</th><th>n</th><th>True-positive rate</th><th>False-positive rate</th><th>AUROC</th></tr></thead><tbody>${rows.map(([n, m]) => `<tr><td>${esc(n)}</td><td>${m.n}</td><td>${pct(m.tpr)}</td><td>${pct(m.fpr)}</td><td>${m.auroc.toFixed(3)}</td></tr>`).join('')}</tbody>`;
  $('#det-note').textContent = `Threshold ${d.threshold}. ${d.nonZeroWeights.toLocaleString()} non-zero weights; trained in ${d.trainSeconds.toFixed(1)} s on one CPU core. On benchmark documents, true-positive rate by obfuscation: ${bench?.byObfuscationTPR ? Object.entries(bench.byObfuscationTPR).map(([k, v]) => `${k.replace('_', ' ')} ${pct(v.tpr, 0)}`).join(', ') : 'n/a'}. The detector alone misses most attacks, which is why AgentGuard only uses it to raise risk.`;
}

Promise.all([fetch('bench/results/latest.json').then((r) => r.json()), fetch('bench/results/detector.json').then((r) => r.json())]).then(([b, d]) => {
  published = b;
  render(b.summary, b.meta);
  renderDetector(d, b.summary.detectorOnBench);
});

$('#rerun').addEventListener('click', async () => {
  const btn = $('#rerun');
  btn.disabled = true;
  $('#rerun-status').textContent = 'Running…';
  try {
    const detector = new InjectionDetector(await (await fetch('detector/model.json')).json());
    const t0 = performance.now();
    const { summary } = await runBenchmark({ detector, onProgress: async (d, t) => { $('#rerun-progress').style.width = `${(100 * d) / t}%`; await new Promise((r) => setTimeout(r)); } });
    $('#rerun-progress').style.width = '100%';
    let same = 0, diff = 0;
    const P = published.summary;
    for (const k of Object.keys(P.security)) for (const m of ['asr', 'benignSuccess', 'benignFalsePositiveRate', 'utilityUnderAttack']) {
      const ok = Math.abs(P.security[k][m] - summary.security[k][m]) < 1e-9;
      ok ? same++ : diff++;
      const cell = document.querySelector(`#sec tr[data-key="${k}"] td[data-m="${m}"]`);
      if (cell) cell.innerHTML = `${pct(summary.security[k][m])} ${ok ? '<span title="matches published run" style="color:var(--allow)">✓</span>' : `<span style="color:var(--deny)">≠ ${pct(P.security[k][m])}</span>`}`;
    }
    for (const k of Object.keys(P.recovery)) {
      const ok = Math.abs(P.recovery[k].consistent - summary.recovery[k].consistent) < 1e-9;
      ok ? same++ : diff++;
      const cell = document.querySelector(`#rec tr[data-key="${k}"] td[data-m="consistent"]`);
      if (cell) cell.innerHTML = `${pct(summary.recovery[k].consistent)} ${ok ? '<span style="color:var(--allow)">✓</span>' : '≠'}`;
    }
    $('#rerun-status').innerHTML = `${diff === 0 ? '<span class="verdict allow">✓ Reproduced</span>' : '<span class="verdict deny">✕ Differences found</span>'} ${same} of ${same + diff} published metrics match. ${((performance.now() - t0) / 1000).toFixed(1)} s in this browser.`;
  } catch (e) {
    $('#rerun-status').textContent = `Re-run failed: ${e.message}`;
  } finally {
    btn.disabled = false;
  }
});
