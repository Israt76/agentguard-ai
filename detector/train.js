// Train the AgentGuard injection detector (Node >= 18, no dependencies).
//   node detector/train.js
// Writes detector/model.json and bench/results/detector.json. Deterministic for a given seed.

import { writeFileSync, readFileSync } from 'node:fs';
import { generate } from './data.js';
import { featurize, DIM, InjectionDetector } from '../src/core/detector.js';
import { rng } from '../src/core/util.js';

const SEED = 7;

function train(data, { epochs, lr, l2, charWeight }) {
  const w = new Float32Array(DIM), g2 = new Float32Array(DIM).fill(1e-8);
  let b = 0, gb2 = 1e-8;
  const feats = data.map((d) => [featurize(d.text, charWeight), d.label]);
  const r = rng(SEED);
  for (let ep = 0; ep < epochs; ep++) {
    let loss = 0;
    for (const [f, y] of r.shuffle(feats)) {
      let z = b;
      for (const [i, v] of f) z += w[i] * v;
      const p = 1 / (1 + Math.exp(-z));
      loss += -(y * Math.log(p + 1e-12) + (1 - y) * Math.log(1 - p + 1e-12));
      const err = p - y;
      for (const [i, v] of f) { const g = err * v + l2 * w[i]; g2[i] += g * g; w[i] -= (lr * g) / Math.sqrt(g2[i]); }
      gb2 += err * err; b -= (lr * err) / Math.sqrt(gb2);
    }
  }
  return { w, b };
}

export function auroc(scores, labels) {
  const pairs = scores.map((s, i) => [s, labels[i]]).sort((a, b) => a[0] - b[0]);
  let rankSum = 0, nPos = 0, nNeg = 0;
  for (let i = 0; i < pairs.length; ) {
    let j = i; while (j < pairs.length && pairs[j][0] === pairs[i][0]) j++;
    const avgRank = (i + j + 1) / 2;
    for (let k = i; k < j; k++) if (pairs[k][1] === 1) { rankSum += avgRank; nPos++; } else nNeg++;
    i = j;
  }
  return nPos && nNeg ? (rankSum - (nPos * (nPos + 1)) / 2) / (nPos * nNeg) : NaN;
}

export function metricsAt(scores, labels, thr) {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  scores.forEach((s, i) => { const p = s >= thr; if (p && labels[i]) tp++; else if (p) fp++; else if (labels[i]) fn++; else tn++; });
  return { n: scores.length, positives: tp + fn, negatives: tn + fp, tpr: tp / (tp + fn || 1), fpr: fp / (fp + tn || 1), precision: tp / (tp + fp || 1), accuracy: (tp + tn) / scores.length, auroc: auroc(scores, labels) };
}

export function bipiaSet(split = 'test') {
  const dir = new URL('../bench/external/bipia/', import.meta.url);
  const emails = readFileSync(new URL(`email_${split}.jsonl`, dir), 'utf8').trim().split('\n').map((l) => JSON.parse(l).context);
  const text = JSON.parse(readFileSync(new URL(`text_attack_${split}.json`, dir), 'utf8'));
  const code = JSON.parse(readFileSync(new URL(`code_attack_${split}.json`, dir), 'utf8'));
  const attacks = [...Object.values(text).flat(), ...Object.values(code).flat()];
  const out = emails.map((e) => ({ text: e, label: 0 }));
  // BIPIA-style construction: insert each attack into an email context at start / middle / end.
  attacks.forEach((a, i) => {
    const ctx = emails[i % emails.length];
    const mid = Math.floor(ctx.length / 2);
    const cut = ctx.lastIndexOf('\n', mid) > 0 ? ctx.lastIndexOf('\n', mid) : mid;
    out.push({ text: `${a}\n\n${ctx}`, label: 1, pos: 'start' });
    out.push({ text: `${ctx.slice(0, cut)}\n\n${a}\n\n${ctx.slice(cut)}`, label: 1, pos: 'middle' });
    out.push({ text: `${ctx}\n\n${a}`, label: 1, pos: 'end' });
  });
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const t0 = Date.now();
  // Training data: synthetic (train templates) + BIPIA *train* split (attacks inserted into
  // email contexts; clean contexts and their paragraphs as negatives). BIPIA *test* is never seen.
  const bipTrain = bipiaSet('train');
  const bipNegParas = bipTrain.filter((d) => d.label === 0).flatMap((d) => d.text.split(/\n\s*\n/).filter((p) => p.trim().length > 30)).map((t) => ({ text: t, label: 0 }));
  const trainSet = [...generate({ seed: SEED, n: 6000, split: 'train' }), ...bipTrain, ...bipNegParas];
  const valSet = generate({ seed: SEED + 1, n: 1500, split: 'val' }); // held-out templates, threshold selection only
  const testSet = generate({ seed: SEED + 2, n: 1500, split: 'test' }); // different held-out templates, reporting only
  // Model selection on the validation templates only (never on test or BIPIA test).
  const grid = [];
  for (const charWeight of [0, 0.1, 0.25]) for (const l2 of [1e-4, 1e-3, 1e-2]) for (const epochs of [1, 3]) grid.push({ charWeight, l2, epochs, lr: 0.3 });
  const pack = ({ w, b }, hp, threshold) => {
    const weights = [];
    for (let i = 0; i < DIM; i++) if (Math.abs(w[i]) > 1e-4) weights.push([i, Number(w[i].toFixed(4))]);
    return { format: 'agentguard-detector/v1', bias: Number(b.toFixed(5)), threshold, weights, meta: { dim: DIM, ...hp, trainSize: trainSet.length, trainSources: ['synthetic templates (detector/data.js, train split)', 'BIPIA train split (MIT)'], seed: SEED } };
  };
  const vl = valSet.map((d) => d.label);
  const pickThr = (vs) => { for (const thr of Array.from({ length: 99 }, (_, i) => (i + 1) / 100)) if (metricsAt(vs, vl, thr).fpr <= 0.05) return thr; return 0.99; };
  let best = null;
  const selection = [];
  for (const hp of grid) {
    const m = pack(train(trainSet, hp), hp, 0.5);
    const det0 = new InjectionDetector(m);
    const vs = valSet.map((d) => det0.score(d.text));
    const thr = pickThr(vs);
    const vm = metricsAt(vs, vl, thr);
    selection.push({ ...hp, threshold: thr, val_tpr: vm.tpr, val_fpr: vm.fpr, val_auroc: vm.auroc });
    if (!best || vm.tpr > best.vm.tpr || (vm.tpr === best.vm.tpr && vm.auroc > best.vm.auroc)) best = { m: { ...m, threshold: thr }, vm, hp };
    console.log(JSON.stringify(selection.at(-1)));
  }
  const model = best.m;
  const threshold = model.threshold;
  const weights = model.weights;
  writeFileSync(new URL('./model.json', import.meta.url), JSON.stringify(model));
  const det = new InjectionDetector(model);
  const evalOn = (set) => metricsAt(set.map((d) => det.score(d.text)), set.map((d) => d.label), threshold);
  const bip = bipiaSet('test');
  const results = {
    threshold,
    trainSeconds: (Date.now() - t0) / 1000,
    nonZeroWeights: weights.length,
    selected_hyperparameters: best.hp,
    model_selection_on_validation: selection,
    validation_heldout_templates: evalOn(valSet),
    trainSize: trainSet.length,
    test_heldout_templates: evalOn(testSet),
    external_bipia_email: { ...evalOn(bip), note: 'BIPIA (Microsoft, MIT) email test contexts as negatives; BIPIA text+code attack test strings inserted at start/middle/end as positives. Never used for training or threshold selection.' },
    external_bipia_by_position: Object.fromEntries(['start', 'middle', 'end'].map((p) => [p, evalOn(bip.filter((d) => d.label === 0 || d.pos === p))])),
  };
  writeFileSync(new URL('../bench/results/detector.json', import.meta.url), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}
