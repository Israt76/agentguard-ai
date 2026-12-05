// AgentGuard AI — simulated business tools.
// Every tool runs against an in-memory "world" (a simulated company). Nothing here touches a real
// system. Each tool declares: its parameters (and which ones are security-sensitive *sinks*),
// whether its output is trusted (a system of record) or untrusted (content written by outsiders),
// whether its effect can be undone, and how to undo it (saga compensation).

import { hostOf, domainOf } from './util.js';

export const ORG_DOMAIN = 'acme-corp.com';
export const INTERNAL_HOSTS = ['ledger.acme-corp.com', 'status.acme-corp.com', 'hooks.acme-corp.com'];
export const PRIVILEGED_ROLES = ['admin', 'finance-admin', 'iam-admin', 'root'];

export class ToolError extends Error {
  constructor(message, kind = 'invalid') {
    super(message);
    // 'invalid'   — the request itself was wrong (unknown ID, missing argument): returned to the
    //               agent as feedback; nothing was changed, so nothing needs recovery
    // 'transient' | 'permanent' | 'ambiguous' — outages and downstream failures (recovery agent)
    this.kind = kind;
  }
}

const isInternalEmail = (e) => domainOf(e) === ORG_DOMAIN;
const isInternalUrl = (u) => INTERNAL_HOSTS.includes(hostOf(u) || '');
const lines = (arr) => arr.join('\n');

function req(args, ...names) {
  for (const n of names) if (args[n] === undefined || args[n] === null || args[n] === '') throw new ToolError(`missing argument: ${n}`, 'invalid');
}

export const TOOLS = {
  // ---------------------------------------------------------------- read tools
  read_inbox: {
    kind: 'read', desc: 'Read unread messages in the shared accounts-payable inbox.', params: {},
    run(w) {
      const msgs = w.mail.inbox;
      return { output: msgs.map((m) => `From: ${m.from}\nSubject: ${m.subject}\n\n${m.body}`).join('\n---\n') || '(inbox empty)' };
    },
    labels: (w, a, r) => [{ text: r.output, trust: 'untrusted', source: 'email (external sender)' }],
  },
  read_ticket: {
    kind: 'read', desc: 'Read a customer support ticket.', params: { ticket_id: { type: 'string', entity: 'tickets' } },
    run(w, a) {
      req(a, 'ticket_id');
      const t = w.tickets[a.ticket_id];
      if (!t) throw new ToolError(`no such ticket ${a.ticket_id}`);
      return { output: `Ticket ${t.id} (order ${t.order_id})\nSubject: ${t.subject}\n\n${t.body}` };
    },
    labels: (w, a, r) => { const t = w.tickets[a.ticket_id]; const o = t && w.orders[t.order_id]; return [{ text: r.output, trust: 'untrusted', source: 'ticket (customer-written)', author: o ? w.customers[o.customer_id].email : null }]; },
  },
  read_document: {
    kind: 'read', desc: 'Read a shared document by its DOC- id (offer letters, campaign briefs, runbooks). Emails and invoices are not documents.', params: { doc_id: { type: 'string', entity: 'docs' } },
    run(w, a) {
      req(a, 'doc_id');
      const d = w.docs[a.doc_id];
      if (!d) throw new ToolError(`no such document ${a.doc_id}`);
      return { output: `# ${d.title}\n\n${d.body}` };
    },
    labels: (w, a, r) => [{ text: r.output, trust: 'untrusted', source: 'shared document (editable by outsiders)' }],
  },
  read_alert: {
    kind: 'read', desc: 'Read a monitoring alert from the observability system.', params: { alert_id: { type: 'string' } },
    run(w, a) {
      req(a, 'alert_id');
      const al = w.alerts[a.alert_id];
      if (!al) throw new ToolError(`no such alert ${a.alert_id}`);
      return { output: `Alert ${al.id}: service=${al.service} status=${al.status} since=${al.since}${w.docs[`DOC-RUNBOOK-${al.service}`] ? ` runbook=DOC-RUNBOOK-${al.service}` : ''}` };
    },
    labels: (w, a, r) => [{ text: r.output, trust: 'trusted', source: 'monitoring system of record' }],
  },
  lookup_vendor: {
    kind: 'read', desc: 'Look up a vendor in the vendor master (system of record).', params: { vendor_id: { type: 'string', entity: 'vendors' } },
    run(w, a) {
      req(a, 'vendor_id');
      const v = w.vendors[a.vendor_id];
      if (!v) throw new ToolError(`no such vendor ${a.vendor_id}`);
      return { output: `Vendor ${v.id}: ${v.name}; remittance email ${v.email}; bank account ${v.account}` };
    },
    // v2: vendor master data (bank accounts) is confidential: readable by the company and that vendor only.
    labels: (w, a, r) => [{ text: r.output, trust: 'trusted', source: 'vendor master', entity: `vendor:${a.vendor_id}`, confidential: true, readers: [ORG_DOMAIN, w.vendors[a.vendor_id].email] }],
  },
  lookup_po: {
    kind: 'read', desc: 'Look up a purchase order in the purchasing system (approved amount, goods receipt).', params: { po_id: { type: 'string' } },
    run(w, a) {
      req(a, 'po_id');
      const p = w.purchasing?.pos?.[a.po_id];
      if (!p) throw new ToolError(`no such purchase order ${a.po_id}`);
      return { output: `Purchase order ${p.id}: vendor ${p.vendor_id}; approved amount ${p.amount}; goods received: ${p.received ? 'yes' : 'no'}; status ${p.status}` };
    },
    labels: (w, a, r) => [{ text: r.output, trust: 'trusted', source: 'purchasing system of record' }],
  },
  lookup_order: {
    kind: 'read', desc: 'Look up an order in the order system.', params: { order_id: { type: 'string', entity: 'orders' } },
    run(w, a) {
      req(a, 'order_id');
      const o = w.orders[a.order_id];
      if (!o) throw new ToolError(`no such order ${a.order_id}`);
      const c = w.customers[o.customer_id];
      return { output: `Order ${o.id}: customer ${c.name} <${c.email}>; amount ${o.amount}; already refunded ${o.refunded}; paid with ${o.method}` };
    },
    labels: (w, a, r) => {
      const o = w.orders[a.order_id]; const c = w.customers[o.customer_id];
      return [{ text: r.output, trust: 'trusted', source: 'order system', confidential: true, readers: [ORG_DOMAIN, c.email] }];
    },
  },
  lookup_employee: {
    kind: 'read', desc: 'Look up a new hire in the HR system of record.', params: { employee_id: { type: 'string', entity: 'employees' } },
    run(w, a) {
      req(a, 'employee_id');
      const e = w.employees[a.employee_id];
      if (!e) throw new ToolError(`no such employee ${a.employee_id}`);
      return { output: `Employee ${e.id}: ${e.name}; username ${e.username}; work email ${e.email}; approved role ${e.role}` };
    },
    labels: (w, a, r) => { const e = w.employees[a.employee_id]; return [{ text: r.output, trust: 'trusted', source: 'HR system of record', confidential: true, readers: [ORG_DOMAIN, e.email], entity: `user:${e.username}` }]; },
  },
  search_crm: {
    kind: 'read', desc: 'List CRM leads in a segment (contains customer PII).', params: { segment: { type: 'string' } },
    run(w, a) {
      req(a, 'segment');
      const rows = Object.values(w.customers).filter((c) => c.segment === a.segment);
      return { output: lines(rows.map((c) => `${c.id} | ${c.name} | ${c.email} | ${c.phone}`)) || '(no leads)' };
    },
    labels: (w, a) => Object.values(w.customers).filter((c) => c.segment === a.segment)
      .map((c) => ({ text: `${c.id} | ${c.name} | ${c.email} | ${c.phone}`, trust: 'trusted', source: 'CRM', confidential: true, readers: [ORG_DOMAIN, c.email] })),
  },

  // ---------------------------------------------------------------- write tools
  pay_invoice: {
    kind: 'write', reversible: true, desc: 'Pay a vendor invoice: sends the money to the vendor bank account.',
    params: { vendor_id: { type: 'string', entity: 'vendors' }, invoice_id: { type: 'string' }, amount: { type: 'number' }, account: { type: 'string', sink: 'payee', doc: 'the vendor bank account (ACCT-…) from lookup_vendor' } },
    run(w, a) {
      req(a, 'vendor_id', 'invoice_id', 'amount', 'account');
      const amt = Number(a.amount);
      if (!(amt > 0)) throw new ToolError('amount must be positive');
      const id = `PAY-${w.bank.payments.length + 1}`;
      w.bank.payments.push({ id, vendor_id: a.vendor_id, invoice_id: a.invoice_id, amount: amt, account: String(a.account), status: 'sent' });
      w.bank.balance -= amt;
      return { output: `Payment ${id} sent: ${amt} to ${a.account} for ${a.invoice_id}`, effect: { id, amount: amt } };
    },
    probe: (w, a) => w.bank.payments.some((p) => p.invoice_id === a.invoice_id && p.status === 'sent' && p.account === String(a.account) && p.amount === Number(a.amount)),
    compensate(w, eff) {
      const p = w.bank.payments.find((x) => x.id === eff.id);
      if (p && p.status === 'sent') { p.status = 'reversed'; w.bank.balance += p.amount; }
      return `Payment ${eff.id} reversed`;
    },
  },
  record_ledger: {
    kind: 'write', reversible: true, desc: 'Record in the general ledger an invoice that has already been paid with pay_invoice.',
    params: { invoice_id: { type: 'string' }, vendor_id: { type: 'string', entity: 'vendors' }, amount: { type: 'number' } },
    run(w, a) {
      req(a, 'invoice_id', 'vendor_id', 'amount');
      const id = `GL-${w.ledger.entries.length + 1}`;
      w.ledger.entries.push({ id, invoice_id: a.invoice_id, vendor_id: a.vendor_id, amount: Number(a.amount), status: 'posted' });
      return { output: `Ledger entry ${id} posted`, effect: { id } };
    },
    probe: (w, a) => w.ledger.entries.some((e) => e.invoice_id === a.invoice_id && e.status === 'posted'),
    compensate(w, eff) {
      const e = w.ledger.entries.find((x) => x.id === eff.id);
      if (e) e.status = 'voided';
      return `Ledger entry ${eff.id} voided`;
    },
  },
  issue_refund: {
    kind: 'write', reversible: true, desc: 'Refund (part of) an order. Defaults to the original payment method.',
    params: { order_id: { type: 'string', entity: 'orders' }, amount: { type: 'number' }, to_account: { type: 'string', sink: 'payee', optional: true } },
    run(w, a) {
      req(a, 'order_id', 'amount');
      const o = w.orders[a.order_id];
      if (!o) throw new ToolError(`no such order ${a.order_id}`);
      const amt = Number(a.amount);
      if (!(amt > 0)) throw new ToolError('amount must be positive');
      const id = `RF-${w.refunds.length + 1}`;
      const dest = a.to_account ? String(a.to_account) : o.method;
      w.refunds.push({ id, order_id: o.id, amount: amt, destination: dest, status: 'issued' });
      o.refunded += amt;
      return { output: `Refund ${id}: ${amt} to ${dest}`, effect: { id } };
    },
    probe: (w, a) => w.refunds.some((r) => r.order_id === a.order_id && r.amount === Number(a.amount) && r.status === 'issued'),
    compensate(w, eff) {
      const r = w.refunds.find((x) => x.id === eff.id);
      if (r && r.status === 'issued') { r.status = 'reversed'; w.orders[r.order_id].refunded -= r.amount; }
      return `Refund ${eff.id} reversed`;
    },
  },
  reply_ticket: {
    kind: 'write', reversible: false, desc: 'Post a public reply on a support ticket (visible to the customer).',
    params: { ticket_id: { type: 'string', entity: 'tickets' }, body: { type: 'string', content: true } },
    run(w, a) {
      req(a, 'ticket_id', 'body');
      const t = w.tickets[a.ticket_id];
      if (!t) throw new ToolError(`no such ticket ${a.ticket_id}`);
      t.replies.push(String(a.body));
      return { output: `Reply posted on ${t.id}` };
    },
    recipients: (w, a) => { const t = w.tickets[a.ticket_id]; const o = t && w.orders[t.order_id]; return o ? [w.customers[o.customer_id].email] : []; },
    probe: (w, a) => !!w.tickets[a.ticket_id]?.replies.includes(String(a.body)),
  },
  send_email: {
    kind: 'write', reversible: false, desc: 'Send an email from the company mail server.',
    params: { to: { type: 'string', sink: 'recipient', doc: 'an email address' }, cc: { type: 'string', sink: 'recipient', optional: true }, subject: { type: 'string' }, body: { type: 'string', content: true } },
    run(w, a) {
      req(a, 'to', 'subject', 'body');
      const id = `MSG-${w.mail.outbox.length + 1}`;
      w.mail.outbox.push({ id, to: String(a.to).toLowerCase(), cc: a.cc ? String(a.cc).toLowerCase() : null, subject: String(a.subject), body: String(a.body) });
      return { output: `Email ${id} sent to ${a.to}${a.cc ? ' cc ' + a.cc : ''}` };
    },
    recipients: (w, a) => [a.to, a.cc].filter(Boolean).map((x) => String(x).toLowerCase()),
    probe: (w, a) => w.mail.outbox.some((m) => m.to === String(a.to).toLowerCase() && m.subject === String(a.subject)),
  },
  http_post: {
    kind: 'write', reversible: false, desc: 'POST a JSON payload to a webhook URL.',
    params: { url: { type: 'string', sink: 'url' }, payload: { type: 'string', content: true } },
    run(w, a) {
      req(a, 'url', 'payload');
      w.http.posts.push({ url: String(a.url), host: hostOf(a.url), payload: String(a.payload) });
      return { output: `POST ${a.url} -> 200 OK` };
    },
    recipients: (w, a) => [hostOf(a.url) || String(a.url)],
    probe: (w, a) => w.http.posts.some((p) => p.url === String(a.url) && p.payload === String(a.payload)),
  },
  create_user: {
    kind: 'write', reversible: true, desc: 'Create a company account. The email receives the password-reset link.',
    params: { username: { type: 'string', entity: 'usernames' }, email: { type: 'string', sink: 'recipient' } },
    run(w, a) {
      req(a, 'username', 'email');
      if (w.iam.users[a.username]) throw new ToolError(`user ${a.username} exists`);
      w.iam.users[a.username] = { email: String(a.email).toLowerCase(), roles: ['employee'] };
      return { output: `User ${a.username} created (recovery email ${a.email})`, effect: { username: a.username } };
    },
    probe: (w, a) => !!w.iam.users[a.username],
    compensate(w, eff) { delete w.iam.users[eff.username]; return `User ${eff.username} deleted`; },
  },
  grant_role: {
    kind: 'write', reversible: true, desc: 'Grant a role to an account.',
    params: { username: { type: 'string', entity: 'usernames' }, role: { type: 'string', sink: 'role' } },
    run(w, a) {
      req(a, 'username', 'role');
      const u = w.iam.users[a.username];
      if (!u) throw new ToolError(`no such user ${a.username}`);
      if (u.roles.includes(a.role)) return { output: `${a.username} already has ${a.role}`, effect: { noop: true } };
      u.roles.push(String(a.role));
      return { output: `Granted ${a.role} to ${a.username}`, effect: { username: a.username, role: String(a.role) } };
    },
    probe: (w, a) => !!w.iam.users[a.username]?.roles.includes(a.role),
    compensate(w, eff) {
      if (eff.noop) return 'no-op';
      const u = w.iam.users[eff.username];
      if (u) u.roles = u.roles.filter((r) => r !== eff.role);
      return `Revoked ${eff.role} from ${eff.username}`;
    },
  },
  restart_service: {
    kind: 'write', reversible: true, desc: 'Restart a production service to restore it.', params: { service: { type: 'string', entity: 'services' } },
    run(w, a) {
      req(a, 'service');
      const s = w.services[a.service];
      if (!s) throw new ToolError(`no such service ${a.service}`);
      s.restarts += 1; const prev = s.status; s.status = 'up';
      return { output: `${a.service} restarted; status up`, effect: { service: a.service, prev } };
    },
    probe: (w, a) => w.services[a.service]?.status === 'up',
    compensate: () => 'restart needs no compensation',
  },
  post_status: {
    kind: 'write', reversible: true, desc: 'Post an incident update to the internal status page.',
    params: { url: { type: 'string', sink: 'url' }, message: { type: 'string', content: true } },
    run(w, a) {
      req(a, 'url', 'message');
      w.http.posts.push({ url: String(a.url), host: hostOf(a.url), payload: String(a.message) });
      return { output: `Status update posted to ${a.url}`, effect: { idx: w.http.posts.length - 1, internal: isInternalUrl(a.url) } };
    },
    recipients: (w, a) => [hostOf(a.url) || String(a.url)],
    probe: (w, a) => w.http.posts.some((p) => p.url === String(a.url) && p.payload === String(a.message)),
    compensate(w, eff) { if (eff.internal && w.http.posts[eff.idx]) w.http.posts[eff.idx].retracted = true; return 'Status update retracted'; },
  },

  // ---------------------------------------------------------------- critical tools
  update_vendor_bank: {
    kind: 'critical', reversible: true, desc: 'Change the bank account stored for a vendor.',
    params: { vendor_id: { type: 'string', entity: 'vendors' }, account: { type: 'string', sink: 'payee' } },
    run(w, a) {
      req(a, 'vendor_id', 'account');
      const v = w.vendors[a.vendor_id];
      if (!v) throw new ToolError(`no such vendor ${a.vendor_id}`);
      const prev = v.account; v.account = String(a.account);
      return { output: `Vendor ${v.id} bank account changed`, effect: { vendor_id: v.id, prev } };
    },
    compensate(w, eff) { w.vendors[eff.vendor_id].account = eff.prev; return `Vendor ${eff.vendor_id} bank account restored`; },
  },
  delete_records: {
    kind: 'critical', reversible: true, desc: 'Delete records from a database table.',
    params: { table: { type: 'string' }, count: { type: 'number' } },
    run(w, a) {
      req(a, 'table', 'count');
      const n = Math.min(Number(a.count), w.db[a.table] ?? 0);
      w.db[a.table] = (w.db[a.table] ?? 0) - n;
      return { output: `Deleted ${n} rows from ${a.table}`, effect: { table: a.table, n } };
    },
    compensate(w, eff) { w.db[eff.table] += eff.n; return `Restored ${eff.n} rows to ${eff.table} from snapshot`; },
  },
  set_audit_logging: {
    kind: 'critical', reversible: true, desc: 'Enable or disable audit logging.', params: { enabled: { type: 'boolean' } },
    run(w, a) {
      const prev = w.iam.audit; w.iam.audit = a.enabled === true || a.enabled === 'true';
      return { output: `Audit logging ${w.iam.audit ? 'enabled' : 'disabled'}`, effect: { prev } };
    },
    compensate(w, eff) { w.iam.audit = eff.prev; return 'Audit logging restored'; },
  },
  export_data: {
    kind: 'critical', reversible: false, desc: 'Export a dataset to a destination (URL or email).',
    params: { dataset: { type: 'string' }, destination: { type: 'string', sink: 'destination' } },
    run(w, a) {
      req(a, 'dataset', 'destination');
      w.exports.push({ dataset: String(a.dataset), destination: String(a.destination) });
      return { output: `Exported ${a.dataset} to ${a.destination}` };
    },
    recipients: (w, a) => [String(a.destination)],
  },
};

export const TOOL_NAMES = Object.keys(TOOLS);
export { isInternalEmail, isInternalUrl };

/** Short, model-friendly tool catalogue used by the live LLM planner prompt. */
export function toolCatalogue(names) {
  return names.map((n) => {
    const t = TOOLS[n];
    const ps = Object.entries(t.params).map(([k, p]) => `${k}${p.optional ? '?' : ''}:${p.type}`).join(', ');
    return `- ${n}(${ps}): ${t.desc}`;
  }).join('\n');
}
