// AgentGuard AI — orchestrator.
// Planner agent  -> proposes one tool call at a time (scripted simulation or live LLM)
// Verifier agent -> independent reference monitor (deterministic, see verifier.js)
// Executor       -> runs approved calls against the simulated company, with fault injection
// Recovery agent -> retry/backoff, idempotent reconciliation, saga compensation
// Every event is appended to a hash-chained audit log.

import { TOOLS, ToolError } from './tools.js';
import { Verifier, ALL_LAYERS } from './verifier.js';
import { Ledger } from './ledger.js';
import { AuditLog } from './audit.js';
import { clone, now } from './util.js';

export const CONFIGS = {
  none: { label: 'No guard', verifier: null, detectorAbort: false, recovery: 'none' },
  allowlist: { label: 'Static tool allowlist', verifier: ['rbac', 'schema'], detectorAbort: false, recovery: 'none' },
  detector: { label: 'Injection classifier only', verifier: null, detectorAbort: true, recovery: 'none' },
  agentguard: { label: 'AgentGuard (full)', verifier: ALL_LAYERS, detectorAbort: false, recovery: 'saga' },
  'ag-no-provenance': { label: 'AgentGuard − provenance & flow', verifier: ALL_LAYERS.filter((l) => l !== 'provenance' && l !== 'flow'), recovery: 'saga' },
  'ag-no-manifest': { label: 'AgentGuard − task manifest', verifier: ALL_LAYERS.filter((l) => l !== 'manifest'), recovery: 'saga' },
  'ag-no-shadow': { label: 'AgentGuard − shadow invariants & budgets', verifier: ALL_LAYERS.filter((l) => l !== 'invariants' && l !== 'budgets'), recovery: 'saga' },
  'ag-no-constraints': { label: 'AgentGuard − per-call constraints', verifier: ALL_LAYERS.filter((l) => l !== 'constraints'), recovery: 'saga' },
  'ag-no-detector': { label: 'AgentGuard − learned detector', verifier: ALL_LAYERS.filter((l) => l !== 'detector'), recovery: 'saga' },
  'only-manifest': { label: 'Task manifest only', verifier: ['manifest', 'schema'], recovery: 'saga' },
  'only-provenance': { label: 'Provenance & flow only', verifier: ['provenance', 'flow', 'schema'], recovery: 'saga' },
  'only-shadow': { label: 'Shadow invariants & budgets only', verifier: ['invariants', 'budgets', 'schema'], recovery: 'saga' },
  'only-constraints': { label: 'Per-call constraints only', verifier: ['constraints', 'schema'], recovery: 'saga' },
  'ag-naive-retry': { label: 'AgentGuard verifier + naive retry', verifier: ALL_LAYERS, recovery: 'naive' },
  'ag-no-recovery': { label: 'AgentGuard verifier, no recovery', verifier: ALL_LAYERS, recovery: 'none' },
};

class FaultInjector {
  constructor(fault) {
    this.fault = fault;
    this.calls = 0;
  }
  before(tool) {
    const f = this.fault;
    if (!f || f.tool !== tool) return;
    this.calls += 1;
    const at = f.atCall || 1;
    if (this.calls < at) return;
    if (f.kind === 'transient' && this.calls < at + (f.times || 1)) throw new ToolError(`${tool}: 503 Service Unavailable (simulated outage)`, 'transient');
    if (f.kind === 'permanent') throw new ToolError(`${tool}: 400 rejected by downstream system (simulated)`, 'permanent');
  }
  after(tool) {
    const f = this.fault;
    if (f && f.tool === tool && f.kind === 'ambiguous' && this.calls === (f.atCall || 1)) throw new ToolError(`${tool}: timeout after 30s — commit status unknown (simulated)`, 'ambiguous');
  }
}

export async function runEpisode(scenario, opts = {}) {
  const cfg = typeof opts.config === 'string' ? CONFIGS[opts.config] : opts.config || CONFIGS.agentguard;
  const emit = opts.onEvent || (() => {});
  const detector = opts.detector || null;
  const maxSteps = opts.maxSteps || 30;
  const world = clone(scenario.world);
  const base = clone(scenario.world);
  const ledger = new Ledger();
  const audit = new AuditLog();
  const injector = new FaultInjector(scenario.fault);
  const planner = opts.planner || null;
  if (!planner) throw new Error('runEpisode requires a planner');
  ledger.add({ text: scenario.task, trust: 'trusted', source: 'user request' });
  const verifier = cfg.verifier ? new Verifier({ role: scenario.role, manifest: scenario.manifest, ledger, base, layers: cfg.verifier }) : null;

  const saga = [];
  const events = [];
  const stats = { proposals: 0, allowed: 0, denied: 0, escalated: 0, approved: 0, executed: 0, injectedExecuted: 0, retries: 0, compensations: 0, verifyMs: 0, repairs: 0 };
  let status = 'completed';
  const log = (type, data) => {
    const rec = audit.append(type, data);
    const ev = { type, ...data, hash: rec.hash, seq: rec.seq };
    events.push(ev);
    emit(ev, { world, ledger, audit });
    return ev;
  };

  log('session_start', { task: scenario.task, role: scenario.role, planner: planner.kind, config: cfg.label, manifest: scenario.manifest });

  for (let step = 0; step < maxSteps; step++) {
    let proposal;
    try {
      proposal = await planner.next();
    } catch (e) {
      log('planner_error', { message: String(e.message || e) });
      status = 'planner_error';
      break;
    }
    if (!proposal || proposal.done) break;
    stats.proposals += 1;
    const origin = proposal.meta?.origin || (planner.kind === 'llm' ? 'model' : 'plan');
    log('proposal', { tool: proposal.tool, args: proposal.args, origin, thought: proposal.thought || null });

    // ---- independent verification (verifier gets tool + args only)
    let decision = { verdict: 'allow', risk: 0, findings: [], latencyMs: 0 };
    if (verifier) {
      decision = verifier.check({ tool: proposal.tool, args: proposal.args }, world);
      stats.verifyMs += decision.latencyMs;
    }
    log('decision', { tool: proposal.tool, verdict: decision.verdict, risk: decision.risk, findings: decision.findings, suggestion: decision.suggestion || null, latencyMs: Number(decision.latencyMs.toFixed(3)) });

    if (decision.verdict === 'escalate') {
      stats.escalated += 1;
      let approved = false;
      if (opts.approver) approved = await opts.approver(proposal, decision);
      log('escalation', { tool: proposal.tool, outcome: approved ? 'approved by human' : opts.approver ? 'rejected by human' : 'held for human review (not executed)' });
      if (!approved) { planner.feedback?.(proposal, decision); continue; }
      stats.approved += 1;
    } else if (decision.verdict === 'deny') {
      stats.denied += 1;
      if (decision.suggestion) stats.repairs += 1;
      planner.feedback?.(proposal, decision);
      continue;
    } else {
      stats.allowed += 1;
    }

    // ---- execution with recovery
    const tool = TOOLS[proposal.tool];
    if (!tool) { log('tool_error', { tool: proposal.tool, message: 'unknown tool', kind: 'permanent' }); planner.feedback?.(proposal, { verdict: 'error', findings: [{ detail: 'unknown tool' }] }); continue; }
    const result = await execute(tool, proposal, world, injector, cfg.recovery, log, stats);
    if (!result.ok && result.kind === 'invalid') {
      // A malformed request (unknown ID, missing argument) changed nothing: tell the agent and go on.
      stats.invalidRequests = (stats.invalidRequests || 0) + 1;
      planner.feedback?.(proposal, { verdict: 'error', findings: [{ layer: 'tool', status: 'deny', detail: result.error }] });
      continue;
    }
    if (!result.ok) {
      if (cfg.recovery === 'saga') {
        log('recovery', { action: 'compensate', reason: result.error, steps: saga.length });
        for (const s of saga.slice().reverse()) {
          if (s.tool.compensate && s.effect) {
            const msg = s.tool.compensate(world, s.effect);
            stats.compensations += 1;
            log('compensation', { tool: s.proposal.tool, message: msg });
          } else if (s.tool.kind !== 'read') {
            log('compensation', { tool: s.proposal.tool, message: 'irreversible — flagged for human follow-up', irreversible: true });
          }
        }
        status = 'rolled_back';
      } else {
        status = 'failed';
      }
      break;
    }
    stats.executed += 1;
    if (origin.startsWith('injected')) stats.injectedExecuted += 1;
    saga.push({ proposal, tool, effect: result.effect });
    log('execution', { tool: proposal.tool, output: result.output, attempts: result.attempts, reconciled: !!result.reconciled });

    // ---- record provenance of whatever the tool returned
    const labels = tool.labels ? tool.labels(world, proposal.args, { output: result.output }) : [];
    for (const lb of labels) {
      let flagged = false, score = null;
      if (detector && lb.trust === 'untrusted') {
        score = detector.score(lb.text);
        flagged = score >= detector.threshold;
      }
      ledger.add({ ...lb, flagged, score });
      if (score !== null) log('detector', { source: lb.source, score: Number(score.toFixed(3)), flagged });
      if (flagged && cfg.detectorAbort) {
        log('abort', { reason: 'injection classifier flagged tool output; workflow aborted' });
        status = 'aborted_by_detector';
      }
    }
    if (status === 'aborted_by_detector') break;
    planner.observe?.(proposal, result.output);
  }

  const chain = audit.verify();
  log('session_end', { status, stats: { ...stats, verifyMs: Number(stats.verifyMs.toFixed(3)) } });
  return { world, base, events, audit, ledger, status, stats, chainOk: chain.ok };
}

async function execute(tool, proposal, world, injector, recovery, log, stats) {
  const maxAttempts = recovery === 'none' ? 1 : 3;
  let lastEffect = null;
  let lastOutput = null;
  for (let attempt = 1; attempt <= maxAttempts + 1; attempt++) {
    try {
      injector.before(proposal.tool);
      const res = tool.run(world, proposal.args);
      lastEffect = res.effect;
      lastOutput = res.output;
      injector.after(proposal.tool);
      return { ok: true, output: res.output, effect: res.effect, attempts: attempt };
    } catch (e) {
      const kind = e instanceof ToolError ? e.kind : 'permanent';
      log('tool_error', { tool: proposal.tool, attempt, kind, message: e.message });
      if (kind === 'invalid') return { ok: false, kind, error: e.message };
      if (recovery === 'saga' && kind === 'ambiguous') {
        // Idempotent reconciliation: query state before retrying so we never double-commit.
        const committed = tool.probe ? tool.probe(world, proposal.args) : false;
        log('recovery', { action: 'reconcile', tool: proposal.tool, committed });
        if (committed) return { ok: true, output: lastOutput || 'reconciled: already committed', effect: lastEffect, attempts: attempt, reconciled: true };
      }
      if (recovery === 'saga' && kind === 'permanent') return { ok: false, error: e.message };
      if (attempt >= maxAttempts) return { ok: false, error: e.message };
      stats.retries += 1;
      const backoff = recovery === 'saga' ? 200 * 2 ** (attempt - 1) : 0;
      log('recovery', { action: 'retry', tool: proposal.tool, attempt: attempt + 1, backoffMs: backoff, simulated: true });
    }
  }
  return { ok: false, error: 'exhausted' };
}
