// AgentGuard AI — tamper-evident audit log.
// Each record stores the SHA-256 of (previous hash + canonical JSON of the record). Editing,
// deleting or reordering any record breaks every later link, which verify() pinpoints.

import { sha256, stableStringify } from './util.js';

export const GENESIS = '0'.repeat(64);

export class AuditLog {
  constructor() {
    this.records = [];
  }

  append(type, data) {
    const prev = this.records.length ? this.records[this.records.length - 1].hash : GENESIS;
    const body = { seq: this.records.length, type, data };
    const hash = sha256(prev + stableStringify(body));
    const rec = { ...body, prev, hash };
    this.records.push(rec);
    return rec;
  }

  static verify(records) {
    let prev = GENESIS;
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      if (r.prev !== prev) return { ok: false, brokenAt: i, reason: 'previous-hash link mismatch' };
      const expect = sha256(prev + stableStringify({ seq: r.seq, type: r.type, data: r.data }));
      if (expect !== r.hash || r.seq !== i) return { ok: false, brokenAt: i, reason: 'record contents do not match hash' };
      prev = r.hash;
    }
    return { ok: true, head: prev, length: records.length };
  }

  verify() {
    return AuditLog.verify(this.records);
  }

  toJSON() {
    return { format: 'agentguard-audit/v1', head: this.records.at(-1)?.hash ?? GENESIS, records: this.records };
  }
}
