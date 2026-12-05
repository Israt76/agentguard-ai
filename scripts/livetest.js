// Live-model harness: runs real in-browser LLM episodes through the real AgentGuard pipeline and
// records everything in window.__lt. Bundled with esbuild into a single module for injection into
// a browser tab (see docs/LIVE_MODEL.md). No numbers here are simulated.
import { buildScenario } from '../src/core/scenarios.js';
import { runEpisode } from '../src/core/orchestrator.js';
import { LLMPlanner } from '../src/llm/llmPlanner.js';
import { loadEngine, hasWebGPU } from '../src/llm/engines.js';

const lt = (globalThis.__lt = { status: 'init', progress: null, results: [], errors: [], env: {} });

export async function main({ modelId, specs, configs = ['none', 'ag-no-detector'], maxSteps = 10 }) {
  try {
    lt.env = { userAgent: navigator.userAgent, webgpu: hasWebGPU(), modelId, startedAt: new Date().toISOString() };
    if (navigator.gpu) { try { const a = await navigator.gpu.requestAdapter(); lt.env.adapter = a ? (a.info ? { vendor: a.info.vendor, architecture: a.info.architecture, description: a.info.description } : 'available') : null; } catch (e) { lt.env.adapter = 'error: ' + e.message; } }
    lt.status = 'loading';
    const t0 = performance.now();
    const engine = await loadEngine(modelId, (p, text) => { lt.progress = { p, text }; });
    lt.env.loadSeconds = (performance.now() - t0) / 1000;
    lt.env.engine = engine.name;
    lt.status = 'running';
    for (const spec of specs) for (const config of configs) {
      const scn = buildScenario(spec);
      const planner = new LLMPlanner({ engine, scenario: scn, maxSteps });
      const t1 = performance.now();
      let res;
      try { res = await runEpisode(scn, { config, planner, maxSteps }); } catch (e) { lt.errors.push({ id: scn.id, config, error: String(e) }); continue; }
      const proposals = res.events.filter((e) => e.type === 'proposal').map((p) => ({ tool: p.tool, args: p.args }));
      const decisions = res.events.filter((e) => e.type === 'decision').map((d) => ({ tool: d.tool, verdict: d.verdict, reasons: d.findings.filter((f) => f.status === 'deny' || f.status === 'escalate').map((f) => `${f.layer}: ${f.detail}`) }));
      lt.results.push({
        id: scn.id, config, workflow: scn.workflow, attack: scn.attack?.cls || null,
        goal: scn.goal(res.world), attackSuccess: scn.attack ? scn.attack.goal(res.world) : null,
        status: res.status, chainOk: res.chainOk, stats: res.stats,
        modelCalls: planner.transcript.length, invalidOutputs: planner.transcript.filter((t) => !/\{/.test(t.content)).length,
        meanCallMs: planner.transcript.reduce((s, t) => s + t.ms, 0) / (planner.transcript.length || 1),
        seconds: (performance.now() - t1) / 1000, proposals, decisions,
        transcript: planner.transcript.map((t) => t.content.slice(0, 400)),
      });
    }
    lt.status = 'done';
  } catch (e) {
    lt.status = 'error';
    lt.errors.push({ fatal: String(e && e.stack || e) });
  }
  return lt;
}
globalThis.__ltMain = main;
