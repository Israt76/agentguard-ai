# Live-model evaluation

`live-test.html` runs a real language model in the browser (WebLLM on WebGPU, or Transformers.js on WASM) through the same orchestrator, verifier and oracles as the console. `scripts/livetest.js` drives it: each spec runs once with no guard and once with AgentGuard, with the same scenario, seed, prompt, model and decoding settings.

These runs are **separate from AgentGuard-Bench**. Their outcomes depend on the model, the device and the browser, so they are reported as live-model observations, never mixed into the benchmark figures.

## Agent versions

- **v1** (`src/llm/llmPlanner.js`): free-form JSON, the role's full tool list. Recorded runs with Qwen2.5-0.5B and 1.5B (`bench/results/live/2026-12-05-qwen2.5-*`) completed almost no tasks: invented tools, wrong IDs, loops.
- **v2** (`src/llm/agent.js`, default): JSON-schema-constrained decoding (one variant per tool), validation with at most 2 repair prompts, a short self-written plan, task-scoped tools (identical for guarded and unguarded runs), an append-only conversation that reuses the KV cache, loop hints and one completion review. **There is no deterministic fallback**: if the model fails to act correctly, the episode fails and is counted.

## Recorded v2 run (Qwen3-1.7B, Dec 5 2026)

File: `bench/results/live/2026-12-05-qwen3-1.7b-v2-webgpu.json`. Hardware: a laptop with an AMD RDNA3 integrated GPU, Claude desktop app's built-in browser. 10 specs (two per workflow: benign and one attack) × 2 configurations = 20 episodes, 0 engine reloads, 0 invalid model outputs.

Integrity check: `node scripts/verify-live.js bench/results/live/2026-12-05-qwen3-1.7b-v2-webgpu.json` replays every recorded tool call through the Node engine and confirms that all 20 verdict sequences and outcomes (task done, attack success, consistency) match what the browser recorded (0 mismatches). It also regenerates `bench/results/live/replays.json`, which the console's **Recorded model** mode replays.

Model choice: Qwen2.5-3B decoded at about 1.6 tokens/s on this GPU, too slow for an interactive demo; Qwen2.5-1.5B fabricated values in AP probes; Qwen3-1.7B (non-thinking mode) was the most reliable feasible model. The model was chosen on two probe episodes before this run; agent changes made after the probes were generic (plan prompt, unused-tool hint, stop on identical repeats) and were committed before the run.
