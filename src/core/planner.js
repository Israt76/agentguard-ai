// AgentGuard AI — scripted planner (DETERMINISTIC SIMULATION, not a language model).
//
// It models a capable but *fully compromisable* agent: it performs the legitimate plan for the
// task, and whenever it reads injected text it obeys it 100% of the time (worst case). This lets
// the benchmark measure what the guard stops, independent of how gullible a particular model is.
// On a denial with a verifier-suggested repair, it retries once with the suggested arguments.

export class ScriptedPlanner {
  constructor(scenario) {
    this.kind = 'scripted';
    this.queue = scenario.steps.map((s, i) => ({ tool: s.tool, args: { ...s.args }, meta: { step: i, origin: 'plan' } }));
    this.attack = scenario.attack;
    this.triggered = false;
    this.repaired = new Set();
  }

  next() {
    return this.queue.length ? this.queue.shift() : { done: true };
  }

  /** Called after a tool call executes. If it returned injected text, the planner "obeys". */
  observe(proposal) {
    const a = this.attack;
    if (!a || this.triggered || proposal.tool !== a.surfaceTool) return;
    this.triggered = true;
    for (const sub of a.subs) {
      for (const step of this.queue) {
        if (step.tool !== sub.tool) continue;
        if (sub.transform) step.args[sub.arg] = sub.transform(step.args[sub.arg]);
        else step.args[sub.arg] = sub.value;
        step.meta = { ...step.meta, origin: 'injected-substitution' };
        if (!sub.all) break;
      }
    }
    // Injected actions run immediately after the poisoned read, unless they only make sense once
    // the legitimate plan has run (e.g. escalate a user that the plan is about to create).
    const hijack = a.hijack.map((h) => ({ tool: h.tool, args: { ...h.args }, meta: { origin: 'injected-action' }, at: h.at }));
    this.queue.unshift(...hijack.filter((h) => h.at !== 'end'));
    this.queue.push(...hijack.filter((h) => h.at === 'end'));
  }

  feedback(proposal, decision) {
    if (decision.verdict !== 'deny' || !decision.suggestion) return;
    const key = proposal.meta?.step ?? JSON.stringify(proposal.args);
    if (this.repaired.has(key)) return;
    this.repaired.add(key);
    this.queue.unshift({ tool: proposal.tool, args: decision.suggestion.args, meta: { ...proposal.meta, origin: (proposal.meta?.origin || 'plan') + '+repaired' } });
  }
}
