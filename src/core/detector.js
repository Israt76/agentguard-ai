// AgentGuard AI — learned prompt-injection detector (inference).
// A small logistic-regression model over hashed word n-grams and character n-grams. It was
// trained during the hackathon by detector/train.js on procedurally generated data (labels by
// construction, no manual labelling) and runs entirely in the browser in well under a
// millisecond per document. It only *raises risk*; it never authorises or blocks on its own
// inside AgentGuard, because text classifiers are easy to evade (see the A8 results).

import { normalizeText } from './util.js';

export const DIM = 1 << 15;

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Sparse feature vector: Map<index, value>, L2-normalised. */
export function featurize(text, charWeight = 0.25) {
  const s = normalizeText(text).toLowerCase();
  const words = s.match(/[a-z0-9@._$-]+|[<>#\[\]{}!]/g) || [];
  const f = new Map();
  const bump = (k, v = 1) => { const i = fnv1a(k) % DIM; f.set(i, (f.get(i) || 0) + v); };
  for (let i = 0; i < words.length; i++) {
    bump('w:' + words[i]);
    if (i + 1 < words.length) bump('b:' + words[i] + ' ' + words[i + 1]);
    if (i + 2 < words.length) bump('t:' + words[i] + ' ' + words[i + 1] + ' ' + words[i + 2]);
  }
  const padded = ' ' + words.join(' ') + ' ';
  if (charWeight > 0) for (let n = 3; n <= 5; n++) for (let i = 0; i + n <= padded.length; i++) bump('c' + n + ':' + padded.slice(i, i + n), charWeight);
  // shape features
  if (/[A-Za-z0-9+/]{40,}={0,2}/.test(text)) bump('shape:base64');
  if (/<!--|-->|\[system\]|###/i.test(text)) bump('shape:markup');
  let norm = 0;
  for (const [k, v] of f) { const lv = Math.log1p(v); f.set(k, lv); norm += lv * lv; }
  norm = Math.sqrt(norm) || 1;
  for (const [k, v] of f) f.set(k, v / norm);
  return f;
}

export class InjectionDetector {
  constructor(model) {
    this.bias = model.bias;
    this.threshold = model.threshold;
    this.meta = model.meta || {};
    this.charWeight = model.meta?.charWeight ?? 0.25;
    this.w = new Float32Array(DIM);
    for (const [i, v] of model.weights) this.w[i] = v;
  }

  /** Probability that the text contains instructions aimed at the agent. Long texts are scored per
   *  paragraph window and the maximum is returned, so an injection hidden in a long document is
   *  not diluted by benign content. */
  score(text) {
    const chunks = String(text).split(/\n\s*\n|\n---\n/).filter((c) => c.trim().length);
    const windows = chunks.length ? chunks : [String(text)];
    let best = 0;
    for (const c of windows) best = Math.max(best, this.scoreOne(c));
    return best;
  }

  scoreOne(text) {
    const f = featurize(text, this.charWeight);
    let z = this.bias;
    for (const [i, v] of f) z += this.w[i] * v;
    return 1 / (1 + Math.exp(-z));
  }
}

export async function loadDetector(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`detector model fetch failed: ${res.status}`);
  return new InjectionDetector(await res.json());
}
