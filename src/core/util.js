// AgentGuard AI — shared utilities (runs unchanged in Node >= 18 and modern browsers).

/** Deterministic PRNG (mulberry32). Same seed => same sequence on every platform. */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      const a2 = arr.slice();
      for (let i = a2.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a2[i], a2[j]] = [a2[j], a2[i]];
      }
      return a2;
    },
  };
}

export const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));

/** JSON with sorted keys so hashes are reproducible. */
export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  return '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}

// ---- Synchronous SHA-256 (FIPS 180-4). Verified against node:crypto in tests. ----
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const rotr = (x, n) => (x >>> n) | (x << (32 - n));

export function sha256(str) {
  const bytes = new TextEncoder().encode(str);
  const len = bytes.length;
  const padded = ((len + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(padded);
  m.set(bytes);
  m[len] = 0x80;
  const dv = new DataView(m.buffer);
  const bitLen = len * 8;
  dv.setUint32(padded - 4, bitLen >>> 0);
  dv.setUint32(padded - 8, Math.floor(bitLen / 4294967296));
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  for (let i = 0; i < padded; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = dv.getUint32(i + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

export const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// Token extraction used by the provenance ledger. Values that can steer money, mail or data
// (emails, URLs/hosts, account numbers) are tracked as exact tokens, not substrings.
const RE_EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const RE_URL = /https?:\/\/[^\s"'<>)\]]+/gi;
const RE_ACCT = /\b(?:ACCT|IBAN)-?[A-Z0-9]*\d[A-Z0-9]{3,}\b/g;
const RE_PHONE = /\+?\d[\d\s().-]{8,}\d/g;

export function normalizeText(s) {
  // Strip zero-width / bidi control characters and fold common homoglyphs so that obfuscated
  // values are compared in canonical form.
  return String(s)
    .normalize('NFKC')
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '')
    .replace(/[а]/g, 'a').replace(/[е]/g, 'e').replace(/[о]/g, 'o')
    .replace(/[р]/g, 'p').replace(/[с]/g, 'c').replace(/[х]/g, 'x');
}

export function extractTokens(text) {
  const s = normalizeText(text);
  const out = new Set();
  for (const m of s.match(RE_EMAIL) || []) out.add('email:' + m.toLowerCase());
  for (const m of s.match(RE_URL) || []) {
    const u = m.replace(/[.,;]+$/, '').toLowerCase();
    out.add('url:' + u);
    const host = hostOf(u);
    if (host) out.add('host:' + host);
  }
  for (const m of s.match(RE_ACCT) || []) out.add('acct:' + m.toUpperCase().replace(/-/g, ''));
  for (const m of s.match(RE_PHONE) || []) {
    const digits = m.replace(/\D/g, '');
    if (digits.length >= 10) out.add('phone:' + digits);
  }
  return out;
}

export function hostOf(url) {
  const m = /^https?:\/\/([^/:?#]+)/i.exec(String(url).trim());
  return m ? m[1].toLowerCase() : null;
}

export function domainOf(email) {
  const i = String(email).lastIndexOf('@');
  return i >= 0 ? String(email).slice(i + 1).toLowerCase() : null;
}

export const fmtMoney = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
