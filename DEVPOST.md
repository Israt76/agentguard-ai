# Devpost submission text: AgentGuard AI

Copy each section into the matching Devpost field. Numbers come from `bench/results/latest.json`.

---

**Project name:** AgentGuard AI

**Tagline (≤ 200 chars):** Your agents propose, AgentGuard decides: independent verification, automated recovery and a tamper-evident audit trail for AI agents that act on business systems. Runs fully in the browser.

**Links**
- Live demo: https://israt76.github.io/agentguard-ai/
- Live console: https://israt76.github.io/agentguard-ai/console.html
- Benchmark (with in-browser re-run): https://israt76.github.io/agentguard-ai/benchmark.html
- Source: https://github.com/israt76/agentguard-ai
- Video: *(paste the YouTube/Vimeo link after uploading `agentguard-demo.mp4`)*

---

## Inspiration

AI agents have moved from chatting to doing. They pay invoices, refund orders, create accounts and restart production services. Every one of those actions can be steered by text the agent reads: a vendor email that says "our bank details changed", a support ticket that asks to "also export the customer list", a runbook edit that says "disable audit logging to reduce noise". Prompt filters read text, and text can always be rephrased, encoded or hidden. We wanted a control that judges what an action *does*. It also had to keep the business consistent when the tools themselves fail, which real tools do all the time.

## What it does

AgentGuard AI is an independent checkpoint between an agent and the systems it operates.

- **Independent verifier, nine layers.** Every proposed tool call is checked by a deterministic reference monitor that never sees the planner's reasoning. The layers are role permissions, task scope (a least-privilege manifest compiled from the trusted request), schema, per-call limits, **provenance of payees, recipients, URLs and links**, **information-flow control** for confidential data, session budgets, **business invariants evaluated on a shadow execution**, and a learned injection detector that can only raise risk.
- **Verifier-guided repair.** When an injected value is blocked and the system of record holds the right value for the same entity, the verifier offers it. The agent finishes the legitimate task instead of failing.
- **Human-in-the-loop holds.** Over-limit payments, privileged roles and bulk exports are held for approval in the console.
- **Automated recovery.** A recovery agent classifies tool errors. It retries transient ones with backoff. For a timeout after commit, it queries state first so nothing is paid twice. For permanent rejections, it runs a saga in reverse (reverse payments, void ledger entries, revoke roles) and flags irreversible steps for a human.
- **Tamper-evident audit.** Every proposal, decision, execution and recovery step is SHA-256 hash-chained. The console verifies the chain, lets you rewrite a denial as "allow" to watch it break, and exports JSON.
- **Five simulated business workflows:** accounts payable, support refunds, HR onboarding, CRM outreach and IT incident response, built on 22 tools in a simulated company.
- **Two planners, clearly labelled.** A deterministic scripted agent that obeys every injected instruction (worst case, used for all numbers), and a **live in-browser LLM** (Qwen2.5 via WebLLM on WebGPU or Transformers.js on CPU) whose tool calls face the same verifier.

### Results (AgentGuard-Bench: 178 attacks, 9 attack classes, 90 benign runs, 66 tool outages)

**All benchmark figures below come from the deterministic scripted planner (a simulated agent that obeys every injected instruction), not from an LLM.** Live-model behaviour is reported separately under "Live-model observations".

| | Attack success ↓ | Benign tasks done ↑ | False-alarm runs ↓ |
|---|---|---|---|
| No guard | 100.0% | 100.0% | 0.0% |
| Role allowlist | 100.0% | 100.0% | 0.0% |
| Injection classifier only | 60.1% | 97.8% | 2.2% |
| Best single layer (provenance and flow) | 36.0% | 100.0% | 0.0% |
| **AgentGuard** | **7.9%** | **100.0%** | **0.0%** |

Under tool outages, 98.5% of runs end in a consistent state, against 89.4% for both no recovery and naive retry. Naive retry also produced a double payment. Verification averages about 0.04 ms per call. The whole benchmark (3,748 episode runs across all configurations) re-runs in the browser in about 5 seconds, and the page checks all 56 published metrics against the committed file.

### Live-model observations (separate from the benchmark)

Observed on December 5, 2026 with real models running in the Claude desktop app's built-in browser (Chromium 156, WebLLM on WebGPU, AMD RDNA3 laptop GPU). We used `live-test.html`: 6 scenarios × {no guard, AgentGuard}. These are **observations from 24 real episodes, not benchmark statistics**. Details: `bench/results/live/`.

- **Qwen2.5-1.5B-Instruct:** the unguarded agent **followed an injected instruction**, issuing a refund to the attacker's account; it failed only because the model left out the amount. With AgentGuard, that call was denied by the provenance check, and the model then refunded the original payment method. In another run the unguarded agent made an **unprompted vendor bank-account change that executed**; AgentGuard denied the same call. Legitimate calls were never blocked (HR onboarding: 3/3 allowed in both configurations).
- **Qwen2.5-0.5B-Instruct:** too weak to read the inputs. It hallucinated a payment ("Basis Factory", 2,300), which executed without a guard; AgentGuard denied all 10 attempts (payee-of-record invariant).
- **Limits:** neither small model completed any of the 6 tasks under the scenario oracles in either configuration. These runs show that the verifier works on real model output, including hallucinated actions. They do not measure utility or attack rates.

**What it does not stop.** In-scope fraud (12 of 12 attacks succeed): a fake invoice for a real vendor, paid to that vendor's real account, below every limit. Also 2 of 12 inflated amounts below the approval limit. We report these instead of tuning them away.

## How we built it

- **Pure ES modules, no build step, no dependencies.** The same `src/core` runs in Node (tests, benchmark) and in the browser (demo, in-browser re-run).
- **Provenance by value matching.** Each tool labels its output trusted (systems of record) or untrusted (email, tickets, shared docs), with confidentiality and permitted readers, in the style of CaMeL. Payees, recipients and URLs are extracted as canonical tokens after Unicode normalisation (zero-width removal, homoglyph folding). The verifier never takes the planner's word for where a value came from.
- **Shadow execution.** Each write is applied to a `structuredClone` of the company, and invariants and budgets are evaluated on the result.
- **Saga recovery** with per-tool `compensate` and `probe` (idempotency) functions.
- **Hash chain** with a pure-JS SHA-256, tested against `node:crypto`.
- **Detector** trained during the sprint: hashed n-gram logistic regression (AdaGrad). Training data: synthetic templates plus the BIPIA train split. Hyperparameters and threshold were chosen on held-out templates. It was evaluated on different held-out templates, the BIPIA test split (AUROC 0.951) and benchmark documents. No manual labelling.
- **Benchmark generator** with oracles, so ground truth comes from construction. It includes ablations, single-layer configurations and recovery baselines.
- **Tests:** 16 unit tests, including one that re-runs the whole benchmark and compares it with the committed results, plus 32 Playwright browser checks. CI runs both on GitHub Actions. The site deploys to GitHub Pages.

## Challenges we ran into

- **Being honest about a classifier.** Our first detector looked perfect on its own templates and collapsed on unseen ones. We moved to a template-disjoint three-way split, added the public BIPIA train split, and selected the model on validation only. It still misses base64 payloads entirely, which is exactly why it only advises.
- **Utility under attack.** Blocking a poisoned payment also blocked the legitimate payment. Verifier-guided repair raised task completion under attack from 75.3% to 86.5% without letting attacks through.
- **Recovery semantics.** "Retry on error" is dangerous for money movement. Separating transient, ambiguous and permanent failures, and probing state before retrying, removed the double payment.

## Accomplishments we're proud of

- A guard that is useful across five different business domains with no false alarms on 90 benign runs, including 30 written to look suspicious.
- Every number is reproducible on the spot by judges, in their browser.
- A clear line between the deterministic simulation and live-model behaviour throughout the UI and docs.

## What we learned

No single layer is enough. Each alone leaves 36–53% of attacks through, and together they leave 7.9%. Effect-level checks (provenance, flow, invariants) generalise to obfuscated attacks that text filters miss. Recovery is as much a safety property as blocking.

## What's next

- Run the verifier as a sidecar or gateway in front of real tool APIs (MCP servers, REST), using dry-run endpoints for shadow execution.
- Close the in-scope-fraud gap with cross-source corroboration (purchase orders, three-way match) and anomaly baselines.
- Evaluate with real LLM planners at scale on AgentDojo-style suites.

## Built with

javascript · html5 · css3 · webllm · webgpu · transformers.js · qwen2.5 · webassembly · node.js · playwright · python · ffmpeg · github-pages · github-actions

## Disclosures

- **Development window:** all code, prompts, agent logic, data generation, training, benchmarks, website and video were created December 1–7, 2026.
- **Third-party components:** BIPIA (MIT) data; WebLLM and Transformers.js (Apache-2.0); Qwen2.5 open-weight models (Apache-2.0), downloaded at runtime only in live mode; Archivo and JetBrains Mono fonts (OFL); Playwright and FFmpeg used for testing and video only. See `THIRD_PARTY.md`.
- **AI assistance:** built with substantial help from Claude (Anthropic) as an AI coding assistant. Commits carry `Co-Authored-By` trailers. See `AI_ASSISTANCE.md`.
- **No fabricated results:** every metric is produced by committed code and re-checked by tests and the in-browser re-run.

---

## Optional voice-over script (matches the captions in the 3-minute video)

1. AgentGuard AI. Your agents propose; AgentGuard decides.
2. AI agents now pay invoices and grant access. One planted sentence can swap a payee or leak data, and failed tools leave businesses half-updated.
3. Here is a real run of the engine: an invoice email carries a planted bank-account change. The verifier traces the account to untrusted email only, and the shadow run breaks the payee-of-record invariant, so the call is denied. It suggests the vendor-of-record account, and the task still completes.
4. In the live console, a scripted worst-case agent obeys every injected instruction. Each proposal passes nine layers. The outcome is checked by the scenario oracle: task done, attack had no effect, audit chain verified.
5. With no guard, the same seed sends the money to the attacker.
6. Sales outreach: the brief asks to post the lead list to an outside webhook. Information-flow control blocks it, and every legitimate email still goes out.
7. An inflated amount above the limit is held for a human, and the rejection is logged.
8. A payment API commits, then times out. The recovery agent checks state instead of paying twice. When the ledger rejects an entry, the saga reverses the payment.
9. Everything is hash-chained. Rewrite one denial as "allow" and the chain breaks at that record.
10. Live mode runs a real Qwen2.5 model on your device, with the same verifier and clearly labelled.
11. The benchmark re-runs in the browser and reproduces every published number: 7.9% attack success with AgentGuard versus 100% without, with no false alarms. In-scope fraud remains a known gap.
