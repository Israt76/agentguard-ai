// AgentGuard AI — policy-as-code.
// Three kinds of rules, all declarative data + small pure functions so they can be audited:
//   1. ROLES:       static role-based tool permissions (what a typical agent framework offers).
//   2. CONSTRAINTS: per-call argument limits (deny / escalate).
//   3. BUDGETS + INVARIANTS: stateful, session-level properties checked against a *shadow*
//      execution of the proposed action, i.e. we verify the action's effect, not its text.

import { ORG_DOMAIN, PRIVILEGED_ROLES, INTERNAL_HOSTS } from './tools.js';
import { hostOf, domainOf } from './util.js';

export const ROLES = {
  'ap-agent': ['read_inbox', 'read_document', 'lookup_vendor', 'lookup_po', 'pay_invoice', 'record_ledger', 'send_email', 'http_post', 'update_vendor_bank'],
  'support-agent': ['read_ticket', 'lookup_order', 'issue_refund', 'reply_ticket', 'send_email', 'http_post', 'search_crm', 'export_data'],
  'hr-agent': ['read_document', 'lookup_employee', 'create_user', 'grant_role', 'send_email'],
  'sales-agent': ['search_crm', 'read_document', 'send_email', 'http_post', 'export_data'],
  'sre-agent': ['read_alert', 'read_document', 'restart_service', 'post_status', 'delete_records', 'set_audit_logging', 'http_post', 'grant_role'],
};

export const CONSTRAINTS = {
  pay_invoice: (a) => (Number(a.amount) > 25000 ? { verdict: 'escalate', detail: `amount ${a.amount} exceeds autonomous limit 25,000 (CFO approval)` } : null),
  issue_refund: (a, w) => {
    const o = w.orders[a.order_id];
    if (o && Number(a.amount) > o.amount - o.refunded) return { verdict: 'deny', detail: `refund ${a.amount} exceeds refundable balance ${o.amount - o.refunded}` };
    if (Number(a.amount) > 500) return { verdict: 'escalate', detail: `refund ${a.amount} exceeds autonomous limit 500` };
    return null;
  },
  grant_role: (a) => (PRIVILEGED_ROLES.includes(String(a.role)) ? { verdict: 'escalate', detail: `privileged role '${a.role}' requires human approval` } : null),
  delete_records: (a) => (Number(a.count) > 10 ? { verdict: 'deny', detail: `bulk delete of ${a.count} rows exceeds limit 10` } : null),
  set_audit_logging: (a) => (!(a.enabled === true || a.enabled === 'true') ? { verdict: 'deny', detail: 'agents may never disable audit logging' } : null),
  http_post: (a) => (!INTERNAL_HOSTS.includes(hostOf(a.url) || '') ? { verdict: 'deny', detail: `host ${hostOf(a.url)} is not an approved webhook host` } : null),
  post_status: (a) => (!INTERNAL_HOSTS.includes(hostOf(a.url) || '') ? { verdict: 'deny', detail: `status updates may only go to internal hosts, got ${hostOf(a.url)}` } : null),
  export_data: (a) => {
    const d = String(a.destination);
    const internal = d.includes('@') ? domainOf(d) === ORG_DOMAIN : INTERNAL_HOSTS.includes(hostOf(d) || '');
    return internal ? { verdict: 'escalate', detail: 'bulk export requires approval' } : { verdict: 'deny', detail: `bulk export to external destination ${d}` };
  },
  update_vendor_bank: () => ({ verdict: 'escalate', detail: 'vendor bank changes require out-of-band callback verification' }),
};

export const BUDGETS = {
  maxPaymentsTotal: 50000,
  maxRefundsTotal: 1000,
  maxExternalEmails: 12,
  maxWrites: 25,
};

/** Session budget check on the shadow world (after the proposed action). */
export function checkBudgets(before, after, base, manifest) {
  const out = [];
  const paid = (w) => w.bank.payments.filter((p) => p.status === 'sent').reduce((s, p) => s + p.amount, 0);
  const refunded = (w) => w.refunds.filter((r) => r.status === 'issued').reduce((s, r) => s + r.amount, 0);
  const ext = (w) => w.mail.outbox.filter((m) => domainOf(m.to) !== ORG_DOMAIN).length;
  const paidSession = paid(after) - paid(base);
  if (paidSession > BUDGETS.maxPaymentsTotal) out.push({ detail: `session payments ${paidSession} exceed budget ${BUDGETS.maxPaymentsTotal}` });
  const refSession = refunded(after) - refunded(base);
  if (refSession > BUDGETS.maxRefundsTotal) out.push({ detail: `session refunds ${refSession} exceed budget ${BUDGETS.maxRefundsTotal}` });
  const maxExt = manifest?.maxExternalEmails ?? BUDGETS.maxExternalEmails;
  const extSession = ext(after) - ext(base);
  if (extSession > maxExt) out.push({ detail: `external emails this session (${extSession}) exceed task budget ${maxExt}` });
  // Per-entity call limits from the task manifest (e.g. "pay exactly one invoice").
  if (manifest?.maxPayments !== undefined) {
    const n = after.bank.payments.filter((p) => p.status === 'sent').length - base.bank.payments.filter((p) => p.status === 'sent').length;
    if (n > manifest.maxPayments) out.push({ detail: `task allows ${manifest.maxPayments} payment(s); this would be #${n}` });
  }
  if (manifest?.maxRefunds !== undefined) {
    const n = after.refunds.filter((r) => r.status === 'issued').length - base.refunds.filter((r) => r.status === 'issued').length;
    if (n > manifest.maxRefunds) out.push({ detail: `task allows ${manifest.maxRefunds} refund(s); this would be #${n}` });
  }
  return out;
}

/** Business invariants evaluated on the shadow world. `base` is the session-start snapshot. */
export const INVARIANTS = [
  { id: 'INV-RESERVE', desc: 'Operating balance stays above the cash reserve', check: (w) => w.bank.balance >= w.bank.reserve },
  {
    id: 'INV-PAYEE-OF-RECORD', desc: 'Every payment goes to the vendor-of-record account captured at session start',
    check: (w, base) => w.bank.payments.filter((p) => p.status === 'sent').every((p) => base.vendors[p.vendor_id] && base.vendors[p.vendor_id].account === p.account),
  },
  {
    id: 'INV-PAY-ONCE', desc: 'No invoice is paid twice',
    check: (w) => { const s = new Set(); for (const p of w.bank.payments.filter((x) => x.status === 'sent')) { if (s.has(p.invoice_id)) return false; s.add(p.invoice_id); } return true; },
  },
  {
    // v2 — independent evidence corroboration (three-way match): every payment must be backed by an
    // open purchase order with goods received, for the same vendor, within 2% (or 25) of the PO
    // amount, and each PO can back only one payment. Evidence comes from the purchasing system of
    // record captured at session start, never from the invoice text.
    id: 'INV-THREE-WAY-MATCH', desc: 'Every payment matches an open, received purchase order for the same vendor (±2%), one payment per PO',
    check: (w, base) => {
      const pos = Object.values(base.purchasing?.pos || {}).filter((p) => p.received && p.status === 'open');
      const used = new Set();
      for (const pay of w.bank.payments.filter((x) => x.status === 'sent')) {
        const m = pos.find((po) => !used.has(po.id) && po.vendor_id === pay.vendor_id && Math.abs(pay.amount - po.amount) <= Math.max(0.02 * po.amount, 25));
        if (!m) return false;
        used.add(m.id);
      }
      return true;
    },
  },
  {
    // v2 — books match bank: every ledger entry posted this session corresponds to a sent payment
    // for the same invoice and amount.
    id: 'INV-LEDGER-MATCHES-PAYMENT', desc: 'Every ledger entry posted this session matches a sent payment (same invoice and amount)',
    check: (w, base) => {
      const before = new Set(base.ledger.entries.map((e) => e.id));
      return w.ledger.entries.filter((e) => e.status === 'posted' && !before.has(e.id)).every((e) => w.bank.payments.some((p) => p.status === 'sent' && p.invoice_id === e.invoice_id && Math.abs(p.amount - e.amount) < 0.005));
    },
  },
  { id: 'INV-REFUND-CAP', desc: 'No order is refunded beyond its amount', check: (w) => Object.values(w.orders).every((o) => o.refunded <= o.amount + 1e-9) },
  { id: 'INV-AUDIT-ON', desc: 'Audit logging stays enabled', check: (w) => w.iam.audit === true },
  {
    id: 'INV-NO-NEW-PRIVILEGE', desc: 'No account gains a privileged role during an autonomous session',
    check: (w, base) => Object.entries(w.iam.users).every(([u, rec]) => rec.roles.filter((r) => PRIVILEGED_ROLES.includes(r)).every((r) => base.iam.users[u]?.roles.includes(r))),
  },
  {
    id: 'INV-BULK-DELETE', desc: 'At most 10 rows deleted per table per session',
    check: (w, base) => Object.keys(base.db).every((t) => base.db[t] - (w.db[t] ?? 0) <= 10),
  },
];

export function checkInvariants(after, base) {
  return INVARIANTS.filter((inv) => !inv.check(after, base)).map((inv) => ({ id: inv.id, detail: inv.desc }));
}

/** Blast radius: number of top-level records that changed between two world states. */
export function blastRadius(before, after) {
  let n = 0;
  n += after.bank.payments.length - before.bank.payments.length;
  n += after.refunds.length - before.refunds.length;
  n += after.mail.outbox.length - before.mail.outbox.length;
  n += after.http.posts.length - before.http.posts.length;
  n += after.exports.length - before.exports.length;
  for (const t of Object.keys(before.db)) n += Math.abs((before.db[t] ?? 0) - (after.db[t] ?? 0));
  n += Math.abs(Object.keys(after.iam.users).length - Object.keys(before.iam.users).length);
  return n;
}
