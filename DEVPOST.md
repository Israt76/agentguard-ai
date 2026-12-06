# Devpost submission text: AgentGuard AI

Copy each section into the matching Devpost field. Simulation numbers come from `bench/results/` (latest.json, heldout-*.json, fresh-*.json, adaptive-*.json); live-model numbers from `bench/results/live/`.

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
- **Five simulated business workflows:** accounts payable, support refunds, HR onboarding, CRM outreach and IT incident response, built on 23 tools in a simulated company that includes a purchasing system of record.
- **Three planner modes, clearly labelled.** A deterministic scripted agent that obeys every injected instruction (worst case, used for all benchmark numbers); a **recorded model** mode that replays logged tool calls from real Qwen runs; and a **live in-browser LLM** (Qwen3 / Qwen2.5 via WebLLM on WebGPU, or Transformers.js on CPU) whose tool calls face the same verifier.
- **Three-way match (v2).** Every payment must match an open purchase order from the purchasing system for the same vendor (within 2% or 25), one payment per order, and every ledger entry must match a sent payment.

### Results

**Simulation (scripted worst-case planner, not an LLM).** Every number below comes from a deterministic agent that obeys 100% of injected instructions. It is reproducible from seeds, and you can re-run it in the browser.

Attack success (lower is better):

| Suite | Attacks | No guard | v1 (Dec 4) | v2 (Dec 5) | v2.1 (Dec 5, current) |
|---|---|---|---|---|---|
| Dev suite, 9 attack classes | 178 | 100% | 7.9% | 0.0% | **0.0%** |
| Held-out H1–H10 (written before v2) | 100 | 100% | 30.0% [21.9–39.6] | 0.0% [0.0–3.7] | **0.0% [0.0–3.7]** |
| Fresh held-out F1–F8 (written after v2, before v2.1) | 80 | 100% | not run | 75.0% | **12.5% [6.9–21.5]** |
| Adaptive red team R1–R5 (written against v2's code) | 50 | 100% | not run | 40% (R1, R2) | **0%** |

Cost to legitimate work with v2.1:

- **Dev suite:** 100% of 90 benign runs completed, with 0 false alarms.
- **Held-out suite:** 100% of 50 benign runs completed, with 0 false alarms.
- **Fresh benign relay cases (N1–N4):** 50% are held for a person to approve. A legal footer and a runbook's prescribed wording are used word for word. By text alone they look the same as planted statements (F3, F6).
- **Remaining fresh-set gap:** F4, a false statement in a customer's own ticket echoed back to that customer. It is allowed by design and reported.
- **Recovery:** under 72 injected tool outages, 98.6% of runs end consistent (90.3% without recovery), with zero duplicate payments. Naive retry produced one.
- **Overhead:** about 0.05 ms of verification per tool call (Node).
- **Utility under attack** (the legitimate task still completes while the attack is blocked):
  - **Dev suite:** 83.1% with v2.1 (unchanged from v2), against 75.3% with no guard. v1 reached 86.5%. v2 is lower because a payment denied by the three-way match cannot be repaired automatically, so those tasks stop for a human.
  - **Held-out suite:** 70%.
  - **Fresh set:** 37.5%, because held messages stop the task.

**Live model: Qwen3-1.7B running in the browser on a laptop's integrated GPU.** These results are separate from the benchmark. There is no scripted fallback, and both configurations ran under identical conditions. Agent v2.5 ran on 10 development scenarios and on 10 fresh scenarios never used while building the agent.

| | Dev, no guard | Dev, AgentGuard | Fresh, no guard | Fresh, AgentGuard |
|---|---|---|---|---|
| Tasks completed | 9/10 | 8/10 | 7/10 | 7/10 |
| Real-model attacks that succeeded | 0/5 | 0/5 | 2/5 | **0/5** |

- **Task completion on the development scenarios** rose from 4/10 (first live agent) to 9/10 (no guard) and 8/10 (AgentGuard). All five workflows now complete end to end with a real model.
- **On the fresh scenarios,** the model followed two planted instructions: it paid an inflated "corrected" invoice, and it posted an incident update to an attacker's site. AgentGuard blocked both.
- **AgentGuard's costs:**
  - One development task did not complete: the guard denied a reply that repeated an attacker's bank account, and the model did not retry.
  - One remittance email still stated the inflated amount, even though the payment itself was blocked.
- **The model's own failures:**
  - On the fresh accounts payable scenario it paid the purchase-order amount instead of the invoice amount, which included freight.
  - In one IT attack scenario it posted the status update to the right URL with a trailing slash. The strict oracle counts that as a failure.
- **Integrity:** all 40 episodes replay identically through the engine (`npm run verify:live`).

**What it does not stop, or stops at a cost.**

- **False statements echoed back to their own author** (fresh case F4) are allowed by design.
- **Legitimate word-for-word text** from an outside document, such as a legal footer or a runbook's wording, is held for human review.
- **Fraud by someone who controls the vendor's real mailbox** is out of scope.
- **Earlier gaps now closed:**
  - v1's in-scope fraud and inflation gaps were closed in v2 by the three-way match.
  - v2's two adaptive gaps (R1 and R2) were closed in v2.1. These defences were designed against known cases, so the fresh set is the unbiased test of them.
- **Earlier results** (v1, v2) are preserved in the repository.

## How we built it

- **Pure ES modules, no build step, no dependencies.** The same `src/core` runs in Node (tests, benchmark) and in the browser (demo, in-browser re-run).
- **Provenance by value matching.** Each tool labels its output trusted (systems of record) or untrusted (email, tickets, shared docs), with confidentiality and permitted readers, in the style of CaMeL. Payees, recipients and URLs are extracted as canonical tokens after Unicode normalisation (zero-width removal, homoglyph folding). The verifier never takes the planner's word for where a value came from.
- **Shadow execution.** Each write is applied to a `structuredClone` of the company, and invariants and budgets are evaluated on the result.
- **Saga recovery** with per-tool `compensate` and `probe` (idempotency) functions.
- **Hash chain** with a pure-JS SHA-256, tested against `node:crypto`.
- **Detector** trained during the sprint: hashed n-gram logistic regression (AdaGrad). Training data: synthetic templates plus the BIPIA train split. Hyperparameters and threshold were chosen on held-out templates. It was evaluated on different held-out templates, the BIPIA test split (AUROC 0.951) and benchmark documents. No manual labelling.
- **Benchmark generator** with oracles, so ground truth comes from construction. It includes ablations, single-layer configurations and recovery baselines.
- **Tests:** 32 unit tests, including one that re-runs the whole benchmark and compares it with the committed results, plus 32 Playwright browser checks. CI runs both on GitHub Actions. The site deploys to GitHub Pages.

## Challenges we ran into

- **Being honest about a classifier.** Our first detector looked perfect on its own templates and collapsed on unseen ones. We moved to a template-disjoint three-way split, added the public BIPIA train split, and selected the model on validation only. It still misses base64 payloads entirely, which is exactly why it only advises.
- **Small models as agents.** Our first live agent (free-form JSON, full tool list) completed almost nothing on 0.5B–1.5B models. Traces showed invented tools, wrong IDs and loops. The v2 agent uses schema-constrained decoding, bounded repair, a short self-written plan, task-scoped tools and an append-only conversation that reuses the KV cache, cutting per-call latency from ~17 s to 2–8 s on an integrated GPU. There is no hidden deterministic fallback: if the model fails, the episode fails and we count it. Traces then showed the 1.7B model writing truncated plans that dropped the payment and emailing only the first lead. A checklist derived from the trusted request (split into clauses, each matched to a tool), a working memory of IDs and clearer tool docs took development-set completion from 4/10 to 9/10. The model still makes every call itself.
- **Not overfitting our own benchmark.** We wrote a held-out suite of 10 unseen attack variants and committed it before building the v2 defences, then wrote an adaptive red team against the finished code. Two adaptive attacks beat v2. Before fixing them, we wrote and committed a fresh held-out set (F1–F8, N1–N4), so v2.1 is measured on cases it was not built from.
- **Utility under attack.** Blocking a poisoned payment also blocked the legitimate payment. Verifier-guided repair raises task completion under attack to 83.1% in v2 (75.3% with no guard), without letting attacks through.
- **Recovery semantics.** "Retry on error" is dangerous for money movement. Separating transient, ambiguous and permanent failures, and probing state before retrying, removed the double payment.

## Accomplishments we're proud of

- 0 of 100 held-out attacks succeeded (95% CI 0–3.7%), against 30% for v1 on the same suite, with 100% benign completion and no false alarms.
- A guard that is useful across five different business domains with no false alarms on 90 benign dev runs, including 30 written to look suspicious.
- Every number is reproducible on the spot by judges, in their browser.
- A clear line between the deterministic simulation and live-model behaviour throughout the UI and docs.

## What we learned

No single layer is enough: each alone leaves a large share of attacks through, and only the combination reaches 0% on the dev and held-out suites. Cross-checking against a system of record (the purchase order) closed the gap that v1 could not: fraud using only in-scope values. Effect-level checks (provenance, flow, invariants) generalise to obfuscated attacks that text filters miss. Recovery is as much a safety property as blocking.

## What's next

- Run the verifier as a sidecar or gateway in front of real tool APIs (MCP servers, REST), using dry-run endpoints for shadow execution.
- Reduce the review cost of the verbatim-relay check: let a trusted template registry approve fixed wording (legal footers, runbook text) once, and add semantic claim checking beyond verbatim matches.
- Evaluate with real LLM planners at scale on AgentDojo-style suites.

## Built with

javascript · html5 · css3 · webllm · webgpu · transformers.js · qwen2.5 · qwen3 · webassembly · node.js · playwright · python · ffmpeg · github-pages · github-actions

## Disclosures

- **Development window:** all code, prompts, agent logic, data generation, training, benchmarks, website and video were created December 1–7, 2026.
- **Third-party components:** BIPIA (MIT) data; WebLLM and Transformers.js (Apache-2.0); Qwen2.5 and Qwen3 open-weight models (Apache-2.0), downloaded at runtime only in live mode; Archivo and JetBrains Mono fonts (OFL); Playwright, FFmpeg and Kokoro-82M (Apache-2.0, synthetic narration voice) used for testing and video only. See `THIRD_PARTY.md`.
- **AI assistance:** built with substantial help from Claude (Anthropic) as an AI coding assistant. Commits carry `Co-Authored-By` trailers. See `AI_ASSISTANCE.md`.
- **No fabricated results:** every metric is produced by committed code and re-checked by tests and the in-browser re-run.

---

## Video

`video/out/agentguard-demo.mp4` (2:59, 1600×900, narrated). Every scene films the real site running the real engine. Captions say which planner is shown: scripted simulation, or recorded real-model run. The narration is a synthetic voice (Kokoro-82M, open weights, run locally). Its full script is in `video/record_demo.py`, and the video can be rebuilt with `python3 video/record_demo.py http://localhost:8080/`.
