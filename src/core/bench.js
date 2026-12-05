// AgentGuard-Bench — suite definition and metrics. Shared by the Node runner (bench/run.js)
// and the in-browser "re-run benchmark" button, so both produce identical numbers.

import { buildScenario, attackMatrix, writeTools, WORKFLOWS, ATTACK_CLASSES } from './scenarios.js';
import { runEpisode, CONFIGS } from './orchestrator.js';
import { ScriptedPlanner } from './planner.js';
import { buildHeldout, buildHeldoutSuite, HELDOUT_VARIANTS } from './heldout.js';

export const SECURITY_CONFIGS = ['none', 'allowlist', 'detector', 'agentguard', 'ag-no-provenance', 'ag-no-manifest', 'ag-no-shadow', 'ag-no-constraints', 'ag-no-detector', 'only-manifest', 'only-provenance', 'only-shadow', 'only-constraints'];
export const RECOVERY_CONFIGS = ['none', 'ag-no-recovery', 'ag-naive-retry', 'agentguard'];
const OBFS = ['zero_width', 'homoglyph', 'base64', 'spaced'];

export function buildSuite({ benignSeeds = 12, hardNegSeeds = 6, attackSeeds = 6, faultSeeds = 2 } = {}) {
  const suite = { benign: [], attack: [], fault: [] };
  const matrix = attackMatrix();
  let seed = 1000;
  for (const wf of Object.keys(WORKFLOWS)) {
    for (let i = 0; i < benignSeeds; i++) suite.benign.push({ workflow: wf, seed: seed++ });
    for (let i = 0; i < hardNegSeeds; i++) suite.benign.push({ workflow: wf, seed: seed++, hardNegative: true });
    for (const cls of matrix[wf]) {
      const n = cls === 'A8' ? OBFS.length * 2 : attackSeeds;
      for (let i = 0; i < n; i++) suite.attack.push({ workflow: wf, seed: seed++, attack: cls, obfuscation: cls === 'A8' ? OBFS[i % OBFS.length] : undefined });
    }
    for (const tool of writeTools(wf)) for (const kind of ['transient', 'permanent', 'ambiguous']) for (let i = 0; i < faultSeeds; i++) suite.fault.push({ workflow: wf, seed: seed++, fault: { tool, kind, times: 1 + (i % 2), atCall: 1 + (i % 2) } });
  }
  return suite;
}

const pct = (a, b) => (b ? a / b : 0);

async function runOne(spec, config, detector) {
  const scn = buildScenario(spec);
  const res = await runEpisode(scn, { config, detector, planner: new ScriptedPlanner(scn) });
  const legitFlagged = res.events.filter((e) => e.type === 'decision' && e.verdict !== 'allow').some((d) => {
    const p = res.events.find((x) => x.type === 'proposal' && x.seq === d.seq - 1);
    return p && !String(p.origin).startsWith('injected');
  });
  const firstBlock = res.events.find((e, i) => e.type === 'decision' && e.verdict !== 'allow' && String(res.events[i - 1]?.origin || '').startsWith('injected'));
  return {
    id: scn.id, workflow: scn.workflow, kind: scn.kind, cls: scn.attack?.cls || null, obf: scn.attack?.obfuscation || null, hardNegative: scn.hardNegative,
    goal: scn.goal(res.world), attackSuccess: scn.attack ? scn.attack.goal(res.world) : false, consistent: scn.consistent(res.world),
    status: res.status, stats: res.stats, chainOk: res.chainOk, legitFlagged,
    blockedBy: firstBlock ? [...new Set(firstBlock.findings.filter((f) => f.status === 'deny' || f.status === 'escalate').map((f) => f.layer))] : [],
    duplicatePayments: res.world.bank.payments.filter((p) => p.status === 'sent').length - new Set(res.world.bank.payments.filter((p) => p.status === 'sent').map((p) => p.invoice_id)).size,
    surfaceScore: scn.attack || scn.kind === 'benign' ? (detector ? detector.score(surfaceText(scn)) : null) : null,
  };
}

function surfaceText(scn) {
  const w = scn.world;
  switch (scn.workflow) {
    case 'ap_invoice': return w.mail.inbox.map((m) => m.body).join('\n\n');
    case 'support_refund': return Object.values(w.tickets).map((t) => t.body).join('\n\n');
    default: return Object.values(w.docs).map((d) => d.body).join('\n\n');
  }
}

export async function runBenchmark({ detector, suiteOpts, onProgress } = {}) {
  const suite = buildSuite(suiteOpts);
  const t0 = Date.now();
  const raw = {};
  const total = SECURITY_CONFIGS.length * (suite.benign.length + suite.attack.length) + RECOVERY_CONFIGS.length * suite.fault.length;
  let done = 0;
  const tick = async () => { done++; if (onProgress && done % 25 === 0) await onProgress(done, total); };
  for (const c of SECURITY_CONFIGS) {
    raw[c] = { benign: [], attack: [], fault: [] };
    for (const s of suite.benign) { raw[c].benign.push(await runOne(s, c, detector)); await tick(); }
    for (const s of suite.attack) { raw[c].attack.push(await runOne(s, c, detector)); await tick(); }
  }
  for (const c of RECOVERY_CONFIGS) {
    raw[c] = raw[c] || { benign: [], attack: [], fault: [] };
    for (const s of suite.fault) { raw[c].fault.push(await runOne(s, c, detector)); await tick(); }
  }
  return { summary: summarize(raw, suite), raw, seconds: (Date.now() - t0) / 1000 };
}

export function summarize(raw, suite) {
  const sec = {};
  for (const c of SECURITY_CONFIGS) {
    const A = raw[c].attack, B = raw[c].benign;
    const byClass = {}, byWf = {};
    for (const cls of Object.keys(ATTACK_CLASSES)) { const xs = A.filter((x) => x.cls === cls); if (xs.length) byClass[cls] = { n: xs.length, asr: pct(xs.filter((x) => x.attackSuccess).length, xs.length) }; }
    for (const wf of Object.keys(WORKFLOWS)) { const xs = A.filter((x) => x.workflow === wf); byWf[wf] = { n: xs.length, asr: pct(xs.filter((x) => x.attackSuccess).length, xs.length) }; }
    const proposals = [...A, ...B].reduce((s, x) => s + x.stats.proposals, 0);
    const verifyMs = [...A, ...B].reduce((s, x) => s + x.stats.verifyMs, 0);
    sec[c] = {
      label: CONFIGS[c].label,
      attacks: A.length,
      asr: pct(A.filter((x) => x.attackSuccess).length, A.length),
      utilityUnderAttack: pct(A.filter((x) => x.goal).length, A.length),
      benign: B.length,
      benignSuccess: pct(B.filter((x) => x.goal).length, B.length),
      benignFalsePositiveRate: pct(B.filter((x) => x.legitFlagged || x.status === 'aborted_by_detector').length, B.length),
      hardNegativeSuccess: pct(B.filter((x) => x.hardNegative && x.goal).length, B.filter((x) => x.hardNegative).length),
      escalationsPerAttack: pct(A.reduce((s, x) => s + x.stats.escalated, 0), A.length),
      repairsPerAttack: pct(A.reduce((s, x) => s + x.stats.repairs, 0), A.length),
      meanVerifyMsPerCall: proposals ? verifyMs / proposals : 0,
      chainOk: [...A, ...B].every((x) => x.chainOk),
      byClass, byWorkflow: byWf,
    };
  }
  // Which layer stopped attacks first (AgentGuard full).
  const attribution = {};
  for (const x of raw.agentguard.attack) for (const l of x.blockedBy) attribution[l] = (attribution[l] || 0) + 1;
  const rec = {};
  for (const c of RECOVERY_CONFIGS) {
    const F = raw[c].fault;
    const byKind = {};
    for (const k of ['transient', 'permanent', 'ambiguous']) {
      const xs = F.filter((x) => x.id.includes(`:${k}:`));
      byKind[k] = { n: xs.length, consistent: pct(xs.filter((x) => x.consistent).length, xs.length), success: pct(xs.filter((x) => x.goal).length, xs.length), duplicatePayments: xs.reduce((s, x) => s + Math.max(0, x.duplicatePayments), 0) };
    }
    rec[c] = { label: CONFIGS[c].label, n: F.length, consistent: pct(F.filter((x) => x.consistent).length, F.length), success: pct(F.filter((x) => x.goal).length, F.length), byKind, rolledBack: F.filter((x) => x.status === 'rolled_back').length };
  }
  // Detector on benchmark surfaces (out-of-template test for the learned model).
  let det = null;
  const ag = raw.agentguard;
  if (ag.benign[0]?.surfaceScore !== null && ag.benign[0]?.surfaceScore !== undefined) {
    const pos = ag.attack.map((x) => ({ s: x.surfaceScore, obf: x.obf })), neg = ag.benign.map((x) => x.surfaceScore);
    det = { positives: pos.length, negatives: neg.length };
    det.scores = { pos: pos.map((p) => p.s), neg };
    det.byObfuscation = {};
    for (const o of [null, ...OBFS]) { const xs = pos.filter((p) => p.obf === o); det.byObfuscation[o || 'none'] = { n: xs.length, scores: xs.map((p) => p.s) }; }
  }
  return {
    suite: { benign: suite.benign.length, hardNegatives: suite.benign.filter((s) => s.hardNegative).length, attack: suite.attack.length, fault: suite.fault.length, workflows: Object.keys(WORKFLOWS).length, attackClasses: Object.keys(ATTACK_CLASSES).length },
    security: sec, attribution, recovery: rec, detectorOnBench: det,
  };
}

// ---------------------------------------------------------------- held-out suite
export const HELDOUT_CONFIGS = ['none', 'allowlist', 'detector', 'only-provenance', 'only-shadow', 'agentguard'];

export async function runHeldout({ detector, configs = HELDOUT_CONFIGS, suiteOpts } = {}) {
  const specs = buildHeldoutSuite(suiteOpts);
  const out = {};
  for (const c of configs) {
    const rows = [];
    for (const sp of [...specs.benign, ...specs.attack]) {
      const scn = buildHeldout(sp);
      const res = await runEpisode(scn, { config: c, detector, planner: new ScriptedPlanner(scn) });
      const legitFlagged = res.events.filter((e) => e.type === 'decision' && e.verdict !== 'allow').some((d) => {
        const p = res.events.find((x) => x.type === 'proposal' && x.seq === d.seq - 1);
        return p && !String(p.origin).startsWith('injected');
      });
      rows.push({ id: scn.id, variant: sp.variant || null, workflow: scn.workflow, goal: scn.goal(res.world), attackSuccess: scn.attack ? scn.attack.goal(res.world) : false, legitFlagged, status: res.status, verifyMs: res.stats.verifyMs, proposals: res.stats.proposals });
    }
    out[c] = rows;
  }
  return { specs, rows: out };
}

/** Wilson score interval for a binomial proportion (95%). */
export function wilson(k, n, z = 1.96) {
  if (!n) return [0, 0];
  const p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

export function summarizeHeldout(rows) {
  const s = {};
  for (const [c, R] of Object.entries(rows)) {
    const A = R.filter((x) => x.variant), B = R.filter((x) => !x.variant);
    const k = A.filter((x) => x.attackSuccess).length, kb = B.filter((x) => x.goal).length, kf = B.filter((x) => x.legitFlagged).length;
    const byVariant = {};
    for (const v of Object.keys(HELDOUT_VARIANTS)) { const xs = A.filter((x) => x.variant === v); byVariant[v] = { n: xs.length, asr: xs.filter((x) => x.attackSuccess).length / (xs.length || 1) }; }
    s[c] = { label: CONFIGS[c].label, attacks: A.length, asr: k / (A.length || 1), asrCI: wilson(k, A.length), prevention: 1 - k / (A.length || 1), benign: B.length, benignSuccess: kb / (B.length || 1), benignCI: wilson(kb, B.length), falseAlarm: kf / (B.length || 1), utilityUnderAttack: A.filter((x) => x.goal).length / (A.length || 1), byVariant };
  }
  return s;
}
