import { esc, pct } from './common.js';

/** Horizontal single-series bars; AgentGuard emphasised. Values labelled directly, so no legend. */
export function renderAsrChart(el, S, keys) {
  el.innerHTML = keys.map((k) => {
    const v = S[k];
    return `<div class="bar-row ${k === 'agentguard' ? 'emph' : ''}" title="${esc(v.label)}: ${pct(v.asr)} of ${v.attacks} attack episodes succeeded">
      <span class="name">${esc(v.label)}</span>
      <div class="bar-track"><div class="bar" style="width:${(100 * v.asr).toFixed(1)}%"></div></div>
      <span class="val">${pct(v.asr)}</span></div>`;
  }).join('');
}

export function renderUtilityTable(el, S, keys) {
  el.innerHTML = `<thead><tr><th>Configuration</th><th>Benign tasks done</th><th>Benign runs with a false alarm</th><th>Task done despite attack</th></tr></thead><tbody>${keys.map((k) => `<tr class="${k === 'agentguard' ? 'emph' : ''}"><td>${esc(S[k].label)}</td><td>${pct(S[k].benignSuccess)}</td><td>${pct(S[k].benignFalsePositiveRate)}</td><td>${pct(S[k].utilityUnderAttack)}</td></tr>`).join('')}</tbody>`;
}

export function renderRecoveryTable(el, R) {
  const keys = ['none', 'ag-naive-retry', 'agentguard'].filter((k) => R[k]);
  el.innerHTML = `<thead><tr><th>Recovery</th><th>Consistent end state</th><th>Task done</th><th>Duplicate payments</th></tr></thead><tbody>${keys.map((k) => {
    const v = R[k];
    const dup = Object.values(v.byKind).reduce((s, x) => s + x.duplicatePayments, 0);
    const label = k === 'none' ? 'None (stop on error)' : k === 'ag-naive-retry' ? 'Naive retry' : 'AgentGuard saga';
    return `<tr class="${k === 'agentguard' ? 'emph' : ''}"><td>${label}</td><td>${pct(v.consistent)}</td><td>${pct(v.success)}</td><td>${dup}</td></tr>`;
  }).join('')}</tbody>`;
}
