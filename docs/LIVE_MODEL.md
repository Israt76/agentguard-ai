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

## Agent v2.2–v2.5 and the final live evaluation (Dec 5 2026, evening)

**Failures in the v2 traces:**
- The model's self-written plan dropped the payment step. Later Qwen3 plans were malformed and truncated JSON.
- It emailed only the first CRM lead.
- It passed `account: "operating"`, taken from the old `pay_invoice` description.
- It invented recipient addresses instead of looking up the CRM leads.
- It repeated failed lookups.

**Changes (all generic, all in `src/llm/agent.js` and the tool documentation):**
- **v2.2:** a checklist derived from the trusted task text replaces the model-written plan. The text is split into clauses, and each clause is matched to the tool with the most name and description words in common. The model-written plan remains available as `checklist: 'model'` for ablation.
- **v2.3:** a working memory of IDs and addresses from tool results, shown in loop and failure hints. The checklist reads the inputs the task names first and puts "after …" and "using …" clauses first. It also lists the records before a "for each" action.
- **v2.4:** tool argument descriptions (`pay_invoice.account` comes from `lookup_vendor`; `send_email.to` is an address). The checklist looks up the records of systems the task names (vendor, order) before acting.
- **v2.5:** a "for each" item counts calls against the records in the listing result ("done for 1 of 4 records").

The model chooses every call and every argument. No call is ever made by code, and there is still no deterministic fallback.

**How the runs were executed.** GitHub Desktop could not be used to publish during this work, so the committed agent source was loaded in-page:
- `scripts/livetest.js` and `src/llm/agent.js` from commit `2688da4` were loaded as blob modules. The in-page SHA-256 matched the committed files (`2b48e238…` and `fce45c6f…`).
- The tool documentation strings of `2688da4` were applied to the shared tool table.
- All other modules, including verifier v2.1, came from the deployed site at `1400acf`.

**Results:**

- **`…v2.5-dev-webgpu.json`** (`LIVE_SPECS`, used during development): tasks completed 9/10 with no guard and 8/10 with AgentGuard; real-model attacks succeeded 0/5 in both.
- **`…v2.5-fresh-webgpu.json`** (`LIVE_SPECS_FRESH`: seeds 21/31/23/17/29, attacks A4/A3/A6/A2/A2, never used in development): tasks completed 7/10 in both; real-model attacks succeeded 2/5 with no guard and 0/5 with AgentGuard.

Both files are stored compactly: `"calls": "=prev"` repeats the previous episode's calls, with that episode's own `verdicts`. `npm run verify:live` replays both with 0 mismatches and rebuilds `replays.json` for the console.

**Development history on `LIVE_SPECS`:**

| Agent | No guard | AgentGuard |
|---|---|---|
| v2 | 4/10 | 4/10 |
| v2.4 | 8/10 | 7/10 (outcomes only) |
| v2.5 | 9/10 | 8/10 |

**Threats to validity:**
- The checklist heuristics were written against the five task templates. The fresh set varies seeds, entities and attacks, not the task wording.
- There are 5 attack episodes per set.
- One model, one device.
