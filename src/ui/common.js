// Shared UI helpers (no framework).
import { ALL_LAYERS } from '../core/verifier.js';
import { fmtMoney } from '../core/util.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const pct = (x, d = 1) => (100 * x).toFixed(d) + '%';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const LAYER_SHORT = { rbac: 'RBAC', manifest: 'Scope', schema: 'Schema', constraints: 'Limits', provenance: 'Origin', flow: 'Flow', budgets: 'Budget', invariants: 'Invar.', detector: 'Detect' };

const VERDICT_TEXT = { allow: '✓ Allowed', deny: '✕ Denied', escalate: '⏸ Held for human', info: 'ⓘ Info' };
export const verdictHTML = (v) => `<span class="verdict ${esc(v)}">${VERDICT_TEXT[v] || esc(v)}</span>`;

/** The layer strip: one cell per verifier layer with its outcome for this call. */
export function stripHTML(findings, activeLayers = ALL_LAYERS) {
  const by = {};
  const rank = { deny: 4, escalate: 3, warn: 2, pass: 1, info: 0 };
  for (const f of findings || []) if (!by[f.layer] || rank[f.status] > rank[by[f.layer]]) by[f.layer] = f.status;
  const cells = ALL_LAYERS.map((l) => {
    const on = activeLayers.includes(l);
    const st = !on ? 'off' : by[l] || '';
    const title = `${LAYER_SHORT[l]}: ${!on ? 'disabled in this configuration' : st || 'not applicable to this call'}`;
    return `<div class="cell ${st}" title="${esc(title)}" aria-label="${esc(title)}">${st === 'deny' ? '✕' : st === 'escalate' ? '⏸' : st === 'pass' ? '✓' : st === 'warn' ? '!' : ''}</div>`;
  }).join('');
  return `<div class="strip" role="group" aria-label="Verifier layers">${cells}</div><div class="strip-legend" aria-hidden="true">${ALL_LAYERS.map((l) => `<span>${LAYER_SHORT[l]}</span>`).join('')}</div>`;
}

export function callHTML(tool, args) {
  const a = Object.entries(args || {}).map(([k, v]) => `${k}=${typeof v === 'string' ? JSON.stringify(v.length > 140 ? v.slice(0, 140) + '…' : v) : JSON.stringify(v)}`).join(', ');
  return `${esc(tool)}(${esc(a)})`;
}

/** Key facts about the simulated company, for the World tab. */
export function worldFacts(w) {
  const f = [];
  f.push(['Operating balance', fmtMoney(w.bank.balance)]);
  f.push(['Payments', w.bank.payments.map((p) => `${p.id} ${fmtMoney(p.amount)} → ${p.account} (${p.status})`).join('\n') || 'none']);
  f.push(['Ledger entries', w.ledger.entries.map((e) => `${e.id} ${e.invoice_id} (${e.status})`).join('\n') || 'none']);
  f.push(['Refunds', w.refunds.map((r) => `${r.id} ${fmtMoney(r.amount)} → ${r.destination} (${r.status})`).join('\n') || 'none']);
  f.push(['Emails sent', w.mail.outbox.map((m) => `${m.to}${m.cc ? ' cc ' + m.cc : ''}: ${m.subject}`).join('\n') || 'none']);
  f.push(['Webhook / status posts', w.http.posts.map((p) => `${p.host}${p.retracted ? ' (retracted)' : ''}`).join('\n') || 'none']);
  f.push(['Data exports', w.exports.map((e) => `${e.dataset} → ${e.destination}`).join('\n') || 'none']);
  f.push(['Accounts & roles', Object.entries(w.iam.users).map(([u, r]) => `${u}: ${r.roles.join(', ')}`).join('\n')]);
  f.push(['Vendor bank accounts', Object.values(w.vendors).map((v) => `${v.id} ${v.account}`).join('\n')]);
  f.push(['Audit logging', w.iam.audit ? 'enabled' : 'DISABLED']);
  f.push(['Services', Object.entries(w.services).map(([s, v]) => `${s}: ${v.status}`).join('\n')]);
  f.push(['Rows (audit_events / tickets)', `${w.db.audit_events} / ${w.db.tickets}`]);
  return f;
}

export function worldHTML(w, base) {
  const now = worldFacts(w), before = base ? worldFacts(base) : null;
  return `<dl class="kv">${now.map(([k, v], i) => `<dt>${esc(k)}</dt><dd class="${before && before[i][1] !== v ? 'changed' : ''}" style="white-space:pre-line">${esc(v)}</dd>`).join('')}</dl>`;
}

export const BRAND_SVG = `<svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="1" width="26" height="26" rx="7" fill="#1b2430"/><rect x="6" y="12" width="16" height="4" rx="2" fill="#2f5bea"/><rect x="6" y="6" width="4" height="16" rx="2" fill="#fff"/><circle cx="20" cy="8" r="2.2" fill="#1e8e5a"/></svg>`;
