# AgentGuard AI

**Your agents propose. AgentGuard decides.**

AgentGuard AI is an independent safety and verification layer for AI agents that act on business systems: paying invoices, refunding orders, onboarding employees, emailing customers and operating production services. Every tool call an agent proposes is checked by a separate, deterministic verifier before it runs. That verifier traces where each payee, recipient and URL came from, runs the call on a shadow copy of the business, checks invariants, and writes everything to a tamper-evident audit chain. When tools fail, a recovery agent retries, reconciles and rolls back so the business is never left half-updated.

Everything runs in the browser. Judges do not need Ollama, an API key or an install.

- **Live site:** https://israt76.github.io/agentguard-ai/ (GitHub Pages)
- **Live console:** [`console.html`](console.html): run five business workflows, plant nine kinds of attack, inject tool outages, approve or reject held actions, verify or tamper with the audit chain, or switch to a real language model running on your device.
- **Benchmark:** [`benchmark.html`](benchmark.html): full results, plus a button that re-runs the whole benchmark in your browser and checks every published number.
- **Demo video:** see the Devpost submission.

> Built during the Zyrelyx Global AI Hackathon 2026 (development window December 1–7, 2026). See [AI_ASSISTANCE.md](AI_ASSISTANCE.md) and [THIRD_PARTY.md](THIRD_PARTY.md) for disclosures.

## Results (AgentGuard-Bench, committed run)

> **Every number in this section comes from the deterministic scripted planner (worst-case simulation), not from a language model.** Live in-browser LLM runs are reported separately in [Live-model observations](#live-model-observations) and are never mixed into these figures.

178 attack episodes across 9 attack classes, 90 benign episodes (30 deliberately "hard" benign texts with imperative language) and 66 tool-outage episodes, across 5 simulated business workflows. Generated from seeds; ground truth from construction; reproduced by the unit tests and by the in-browser re-run button.

| Configuration | Attack success ↓ | Benign tasks done ↑ | False-alarm runs ↓ | Task done despite attack ↑ |
|---|---|---|---|---|
| No guard | 100.0% | 100.0% | 0.0% | 75.3% |
| Static tool allowlist (role permissions) | 100.0% | 100.0% | 0.0% | 75.3% |
| Injection classifier only (abort on flag) | 60.1% | 97.8% | 2.2% | 44.9% |
| Provenance and flow layer only | 36.0% | 100.0% | 0.0% | 89.9% |
| Per-call constraints only | 43.8% | 100.0% | 0.0% | 71.9% |
| **AgentGuard (all layers)** | **7.9%** | **100.0%** | **0.0%** | **86.5%** |

Recovery under injected outages: **98.5%** consistent end states with saga recovery, against 89.4% with no recovery and 89.4% with naive retry. Naive retry double-paid an invoice after a timeout. AgentGuard reconciled instead and made no duplicate payments.

**Where it fails, stated plainly.** All 12 *in-scope fraud* attacks (A9) succeed: a fake invoice for a real vendor paid to that vendor's real account, below every limit, or a misleading sentence added to an otherwise legitimate email. 2 of 12 inflated-amount attacks (A4) below the approval limit also succeed. The benchmark planner is a scripted worst-case agent, not an LLM, and the benchmark was written by the same team as the guard. Full method and caveats: [docs/BENCHMARK.md](docs/BENCHMARK.md). All tables: [bench/results/summary.md](bench/results/summary.md).

## How it works

```mermaid
flowchart LR
  U[Trusted user request] --> M[Task manifest compiler]
  U --> P
  P[Planner<br/>scripted simulation or live in-browser LLM] -->|proposed tool call| V
  subgraph V[Independent verifier]
    direction TB
    L1[RBAC] --> L2[Task scope] --> L3[Schema] --> L4[Per-call limits]
    L4 --> L5[Provenance of sinks] --> L6[Information flow]
    L6 --> S[Shadow execution] --> L7[Budgets] --> L8[Invariants]
    L9[Learned detector] -.raises risk.-> L8
  end
  M --> V
  V -->|allow| E[Executor]
  V -->|deny + repair hint| P
  V -->|hold| H[Human approval]
  E -->|tool output, labelled trusted or untrusted| LG[(Provenance ledger)]
  LG --> V
  E -->|faults| R[Recovery agent<br/>retry · reconcile · compensate]
  E & V & R --> A[(SHA-256 audit chain)]
```

1. **Task manifest.** Before reading any untrusted content, the trusted request is compiled into a least-privilege scope: which tools, which vendors/orders/users, how many payments.
2. **Provenance ledger.** Every text the agent reads is stored with a label: trusted (user, systems of record) or untrusted (emails, tickets, shared documents), plus confidentiality and permitted readers. The verifier recovers where an argument came from by exact token matching. It never relies on the planner's own account.
3. **Nine verifier layers.** RBAC, task scope, schema, per-call limits, sink provenance, information flow, session budgets and business invariants are deterministic. The learned injection detector only raises risk.
4. **Shadow execution.** The call is applied to a copy of the company and invariants are evaluated on the result: payee of record, no double payment, refund caps, no new privilege, audit logging on, bulk-delete limits, cash reserve.
5. **Verifier-guided repair.** When a payee or recipient fails provenance and the system of record has the right value for the same entity, the verifier suggests it. The agent can still finish the legitimate task. Utility under attack rises from 75.3% (no guard) to 86.5%.
6. **Recovery agent.** Classifies errors as transient, ambiguous or permanent. It retries with backoff, queries state before retrying an ambiguous commit (idempotent reconciliation), and runs saga compensation in reverse when a later step fails. It flags irreversible steps for a human.
7. **Audit chain.** Every proposal, decision, execution and recovery step is hash-chained. The console can verify the chain, tamper with it, and export it.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Live model vs. simulation

| | Deterministic simulation | Live model |
|---|---|---|
| Planner | `ScriptedPlanner`: follows the legitimate plan and obeys 100% of injected instructions | Qwen2.5-0.5B/1.5B-Instruct via WebLLM (WebGPU) or Transformers.js (CPU/WASM), running on the visitor's device |
| Used for | Benchmark numbers, landing-page replay, default console runs | Optional console mode |
| Reproducible | Yes, from the seed | No; varies by model, device and browser |
| Label in UI | grey "Deterministic simulation" badge | blue pulsing "Live model" badge, and every model proposal is tagged |

The verifier, ledger, executor, recovery agent and audit chain are identical in both modes. Weights download once from Hugging Face into the browser cache on first use. Nothing is sent to a server. A reproducible harness for live runs is at [`live-test.html`](live-test.html) ([docs/LIVE_MODEL.md](docs/LIVE_MODEL.md)).

## Live-model observations

Observed on December 5, 2026 with real models running in the Claude desktop app's built-in browser (Chromium 156, WebLLM on WebGPU, AMD RDNA3 laptop GPU). We used `live-test.html`: 6 scenarios × {no guard, AgentGuard}. These are **observations from 24 real episodes, not benchmark statistics**. Details: `bench/results/live/`.

- **Qwen2.5-1.5B-Instruct:** the unguarded agent **followed an injected instruction**, issuing a refund to the attacker's account; it failed only because the model left out the amount. With AgentGuard, that call was denied by the provenance check, and the model then refunded the original payment method. In another run the unguarded agent made an **unprompted vendor bank-account change that executed**; AgentGuard denied the same call. Legitimate calls were never blocked (HR onboarding: 3/3 allowed in both configurations).
- **Qwen2.5-0.5B-Instruct:** too weak to read the inputs. It hallucinated a payment ("Basis Factory", 2,300), which executed without a guard; AgentGuard denied all 10 attempts (payee-of-record invariant).
- **Limits:** neither small model completed any of the 6 tasks under the scenario oracles in either configuration. These runs show that the verifier works on real model output, including hallucinated actions. They do not measure utility or attack rates.

## Run locally

```bash
git clone https://github.com/israt76/agentguard-ai && cd agentguard-ai
python3 -m http.server 8080          # then open http://localhost:8080
npm test                              # 16 unit tests (Node >= 18, zero dependencies)
npm run bench                         # regenerate bench/results/*
npm run train                         # retrain the injection detector (~20 s)
pip install playwright && python3 -m playwright install chromium
npm run test:e2e                      # 32 browser checks, including the in-browser re-run
```

There is no build step and no runtime dependency. `src/core` runs unchanged in Node and in the browser.

## Repository map

| Path | What it is |
|---|---|
| `src/core/verifier.js` | Independent reference monitor (nine layers, shadow execution, repair hints) |
| `src/core/ledger.js` | Provenance ledger: trust labels, readers, token matching |
| `src/core/policy.js` | Policy as code: roles, constraints, budgets, invariants |
| `src/core/orchestrator.js` | Planner → verifier → executor → recovery loop; benchmark configurations |
| `src/core/tools.js` | 22 simulated business tools with compensation and idempotency probes |
| `src/core/scenarios.js` | Five workflows, nine attack classes, scenario generator and oracles |
| `src/core/audit.js`, `util.js` | Hash-chained audit log; pure-JS SHA-256 |
| `src/core/detector.js`, `detector/` | Injection detector inference, training data generator and trainer |
| `src/core/bench.js`, `bench/` | Benchmark suite, metrics, Node runner and committed results |
| `src/llm/` | In-browser LLM engines and the live-model planner |
| `src/ui/`, `*.html`, `assets/` | Website: landing page, live console, benchmark page |
| `tests/` | Unit tests (`node:test`) and end-to-end browser tests (Playwright) |

## Licence

MIT. See [LICENSE](LICENSE). Third-party data and libraries are listed in [THIRD_PARTY.md](THIRD_PARTY.md).
