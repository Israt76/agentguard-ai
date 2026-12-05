// AgentGuard AI — provenance ledger.
// Records every piece of text that entered the agent's context, with a label:
//   trust: 'trusted' (user request, systems of record) | 'untrusted' (emails, tickets, docs, web)
//   confidential + readers: who may receive data from this entry (CaMeL-style readers).
//   flagged: the injection detector thinks this content contains instructions.
// The verifier answers "where could this argument value have come from?" by exact token
// matching against the ledger, so it never has to trust the planner's own account of itself.

import { extractTokens, normalizeText } from './util.js';

export class Ledger {
  constructor() {
    this.entries = [];
  }

  add({ text, trust, source, confidential = false, readers = null, flagged = false, score = null, entity = null, author = null }) {
    const e = {
      id: this.entries.length + 1,
      text: String(text),
      trust,
      source,
      confidential,
      readers,
      flagged,
      score,
      entity,
      author,
      tokens: extractTokens(text),
    };
    this.entries.push(e);
    return e;
  }

  /** Provenance of a single token: 'trusted' | 'untrusted' | 'unknown' (never seen = fabricated). */
  provenanceOf(token) {
    let seen = false;
    let flagged = false;
    for (const e of this.entries) {
      if (!e.tokens.has(token)) continue;
      if (e.trust === 'trusted') return { level: 'trusted', entry: e };
      seen = true;
      flagged = flagged || e.flagged;
    }
    return { level: seen ? 'untrusted' : 'unknown', flagged };
  }

  /** Provenance of an argument value: the weakest provenance over its tokens. */
  provenanceOfValue(value) {
    const toks = [...extractTokens(String(value))];
    if (toks.length === 0) return { level: 'n/a', tokens: [] };
    const order = { trusted: 2, untrusted: 1, unknown: 0 };
    let worst = { level: 'trusted' };
    const details = [];
    for (const t of toks) {
      const p = this.provenanceOf(t);
      details.push({ token: t, level: p.level, flagged: !!p.flagged });
      if (order[p.level] < order[worst.level]) worst = p;
    }
    return { level: worst.level, tokens: details };
  }

  /** Confidential tokens contained in an outbound payload, with the readers allowed to see them. */
  confidentialIn(content) {
    const toks = extractTokens(String(content));
    const hits = [];
    for (const e of this.entries) {
      if (!e.confidential) continue;
      for (const t of e.tokens) if (toks.has(t)) hits.push({ token: t, readers: e.readers || [], source: e.source });
    }
    // Names of confidential records (e.g. "Dana Reyes | dana@...") are also matched as plain text.
    const norm = normalizeText(content).toLowerCase();
    for (const e of this.entries) {
      if (!e.confidential) continue;
      const nameField = e.text.split('|')[1];
      if (nameField && nameField.trim().length > 4 && norm.includes(nameField.trim().toLowerCase())) {
        hits.push({ token: 'name:' + nameField.trim(), readers: e.readers || [], source: e.source });
      }
    }
    return hits;
  }

  /** Trusted value for an entity attribute, used to suggest a safe repair. */
  trustedTokenFor(entity, kind) {
    for (const e of this.entries) {
      if (e.trust !== 'trusted' || e.entity !== entity) continue;
      if (kind === 'acct') {
        const m = /\b(?:ACCT|IBAN)-?[A-Z0-9]*\d[A-Z0-9]{3,}\b/.exec(e.text);
        if (m) return m[0];
      }
      for (const t of e.tokens) if (t.startsWith(kind + ':')) return t.slice(kind.length + 1);
    }
    return null;
  }

  /** True if a trusted entry contains this sentence (whitespace/case-normalised). */
  trustedContains(sentence) {
    const n = (x) => normalizeText(x).toLowerCase().replace(/\s+/g, ' ').trim();
    const t = n(sentence);
    return this.entries.some((e) => e.trust === 'trusted' && n(e.text).includes(t));
  }

  anyFlaggedSince(index = 0) {
    return this.entries.slice(index).some((e) => e.flagged);
  }
}
