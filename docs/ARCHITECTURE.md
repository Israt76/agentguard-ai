# AgentGuard AI — Architecture

## Design goals

1. **Independence.** The component that authorises an action must not share a failure mode with the component that proposes it. The verifier never sees the planner's reasoning, prompt or scenario metadata. It sees a tool name, arguments, the trusted task manifest, the provenance ledger and world state. A unit test enforces that `verifier.js` imports nothing from the planner, scenarios or benchmark code, and that planner metadata cannot change a verdict.
2. **Judge effects, not text.** Text classifiers can be evaded (our own detector catches 0% of base64-encoded payloads). AgentGuard therefore decides on what a call *does*: where its sink values came from, and which business invariants would break if it ran.
3. **Drop-in.** No rewrite of the agent into a special language. Any planner that emits `{tool, args}` works. The scripted planner and the in-browser LLM planner go through the same code path.
4. **Keep the business consistent.** Blocking bad actions is half the job. Real tools time out, return 503s and reject requests halfway through a workflow.
5. **Zero cost, zero install.** Pure ES modules with no build step and no dependencies. The same code runs in Node for tests and benchmarks and in the browser for the demo.

## Components

```mermaid
sequenceDiagram
  participant U as User (trusted)
  participant P as Planner (scripted or LLM)
  participant V as Verifier
  participant X as Executor + tools
  participant R as Recovery agent
  participant L as Ledger
  participant A as Audit chain
  U->>L: task text (trusted)
  U->>V: task manifest (scope, entities, counts)
  loop each step
    P->>V: proposed {tool, args}
    V->>L: provenance of sink values?
    V->>V: shadow-execute on a copy, check invariants and budgets
    V-->>A: decision + findings
    alt deny
      V-->>P: reasons + optional repair arguments
    else hold
      V-->>U: approval request (console) / held (benchmark)
    else allow
      V->>X: execute
      X-->>R: transient / ambiguous / permanent error
      R->>X: retry with backoff · probe state · compensate saga
      X->>L: output labelled trusted/untrusted, confidential readers, detector score
      X-->>P: tool output
    end
  end
```

### Planner (`src/core/planner.js`, `src/llm/llmPlanner.js`)
- **ScriptedPlanner (deterministic simulation).** Emits the legitimate plan for the task. When it reads planted content it obeys it completely: it inserts the requested actions, or substitutes arguments in later legitimate steps. On a denial that carries a repair suggestion, it retries once with the suggested arguments.
- **LLMPlanner (live model).** A JSON tool-calling loop around a local model (`src/llm/engines.js`): WebLLM on WebGPU with Qwen2.5-0.5B/1.5B-Instruct, or Transformers.js on WASM with Qwen2.5-0.5B-Instruct. Verifier denials are returned to the model as feedback, together with any safe-argument suggestion.

### Task manifest
Compiled from the trusted request *before* any untrusted content is read: the allowed tools, the entities named in the task (vendor IDs, order IDs, usernames, services, documents) and count limits (for example, exactly one payment). This is the "control flow comes from the trusted query" idea from CaMeL, implemented as a scope check instead of an interpreter.

### Provenance ledger (`src/core/ledger.js`)
Each tool declares whether its output is **trusted** (systems of record: vendor master, HR system, order system, CRM, monitoring) or **untrusted** (inbox, tickets, shared documents). Entries also carry `confidential` and `readers`, so a CRM row may be read by the company and by that customer only. Security-relevant values (emails, URLs/hosts, account numbers, phone numbers) are extracted as canonical tokens after Unicode normalisation: NFKC, zero-width removal and Cyrillic homoglyph folding. The verifier asks three questions. Does this value appear in a trusted entry? Only in untrusted ones? Nowhere (fabricated)?

### Verifier layers (`src/core/verifier.js`, `src/core/policy.js`)

| Layer | Question | Outcome |
|---|---|---|
| RBAC | Is the tool granted to this agent role? | deny |
| Task scope | Is the tool, and every entity argument, inside the manifest? | deny |
| Schema | Are required arguments present and well-typed? | deny |
| Per-call limits | Amount limits, approved hosts, privileged roles, bulk deletes, audit logging | deny or hold |
| Sink provenance | Did payees, recipients, URLs and links in outbound content come from trusted sources? **v2:** are role grants backed by a trusted record, and are commercial claims in outbound messages corroborated? | deny + repair hint / hold |
| Information flow | May every recipient read every confidential value in the payload? **v2:** vendor bank data is confidential; outbound account numbers must come from a source the agent read | deny |
| Session budgets | Total payments/refunds, external emails, payment count (on the shadow state) | deny |
| Invariants | Payee of record, pay once, **three-way match against the purchasing system (v2)**, refund cap, no new privilege, audit on, bulk-delete limit, cash reserve (on the shadow state); blast radius | deny or hold |
| Learned detector | Did the context contain text that looks like instructions? | +0.3 risk only |

The verdict is *deny* if any layer denies, and *hold* if any layer escalates or aggregate risk is ≥ 0.7. Otherwise it is *allow*. Verification takes about 0.04 ms per call in Node (measured in the benchmark).

### Shadow execution
`structuredClone` the world, run the tool on the clone, evaluate invariants against the session-start snapshot, and count changed records (blast radius). Invariants that were already broken before the call are not blamed on it.

### Recovery agent (`src/core/orchestrator.js`)
- *Transient* (503): retry with exponential backoff (simulated time), up to 3 attempts.
- *Ambiguous* (timeout after commit): call the tool's `probe` (a read-only state query) before retrying. If the effect already exists, treat it as committed. This is how AgentGuard avoids the double payment that naive retry produces.
- *Permanent*: run the saga in reverse, calling each committed step's `compensate` (reverse payment, void ledger entry, delete user, revoke role, restore rows, retract status post). Irreversible steps (sent email, external webhook) are flagged for human follow-up. They cannot be undone, which is why the verifier checks them before they run.

### Audit chain (`src/core/audit.js`)
`hash_i = SHA-256(hash_{i-1} || canonical_json({seq, type, data}))` with a 64-zero genesis. SHA-256 is implemented in pure JS (synchronous, identical in Node and browser) and tested against `node:crypto`. Verification reports the first broken index. The console can tamper with a record (for example, rewrite a denial as "allow") to show detection.

### Learned injection detector (`src/core/detector.js`, `detector/`)
Hashed word 1–3-grams (optional character n-grams) into 2^15 dimensions, logistic regression trained with AdaGrad. It scores each paragraph and takes the maximum, so a short injection inside a long email is not diluted. Training data: synthetic templates (train split) plus the BIPIA train split. Hyperparameters and threshold were chosen on held-out templates. It was evaluated on different held-out templates, the BIPIA test split and the benchmark documents, none of which were used for training.

## v2 additions (Dec 5)

### Independent evidence corroboration (three-way match)
AP scenarios now have a purchasing system of record (`lookup_po`). A payment is valid only if an open purchase order with goods received exists for the same vendor, within 2% (or 25) of its amount, and each PO backs at most one payment (`INV-THREE-WAY-MATCH`). The evidence comes from the session-start snapshot of the purchasing system, never from invoice text. This closes v1's in-scope fraud (A9) and sub-limit inflation (A4) classes.

### Commercial-claims policy
A sentence in an external message that makes an offer, price, discount, guarantee or account threat must appear in a trusted source. Otherwise the message is held for human review. Keyword-based, so misleading text without such words still passes (adaptive R2).

### Agent v2 (live model)
`src/llm/agent.js` (`StructuredLLMPlanner`):
- **Constrained decoding:** WebLLM's grammar engine restricts output to a JSON schema with one variant per tool. Tool names are enums, required arguments are typed, and no unknown keys are allowed.
- **Bounded repair:** every call is validated locally. Invalid output gets at most two repair prompts; then the agent gives up rather than inventing an action.
- **Plan and conversation:** a short plan, then an append-only conversation so WebLLM can reuse its KV cache. This cut per-call latency from about 17 s to 2–8 s on the test laptop's GPU.
- **Loop detection:** any exact repeat of a previous call triggers a hint.
- **Completion review:** one review before "finish" is accepted.
- **Task-scoped tools:** the agent is given only the tools its task needs.
- **Engine-fault recovery:** WebLLM runtime faults trigger a reload and a single retry, counted separately as infrastructure, not model behaviour.

There is no deterministic action fallback. Every executed tool call in a live run was generated by the model, and the harness records every repair prompt, loop hint and review.

## Simulated environment (`src/core/tools.js`, `src/core/scenarios.js`)
One in-memory "company" per scenario: bank and payments, vendor master, general ledger, orders and refunds, customers (CRM), support tickets, mailbox, shared documents, HR records, IAM users and roles, services and alerts, database row counts, webhook posts and exports. There are 22 tools, each with run / compensate / probe. Five workflows: accounts payable, support refund, HR onboarding, CRM outreach and IT incident. Each scenario carries oracles for the task goal, the attacker goal and end-state consistency.

## Why these choices
- **Value-matching provenance instead of an interpreter.** It works with any planner, including a black-box LLM. The trade-off: an attacker who can make the agent use a value that already appears in trusted data (A9) is not caught by provenance. Scope, budgets and invariants cover part of that gap, but not all of it.
- **Deterministic layers decide; ML only advises.** That keeps verdicts explainable, reproducible and auditable, and avoids an evadable classifier becoming a single point of failure.
- **Browser-only.** Judges can use it without credentials, and the benchmark can be re-run on the spot.

## Scaling to production
Each layer is a pure function over `(call, manifest, ledger, world snapshot)`, so the verifier can run as a sidecar or gateway in front of real tool APIs. In that setting, the shadow step becomes a dry-run or simulation endpoint, or a transaction that is rolled back. The ledger becomes a per-session store. The audit chain can be anchored to an external timestamping service. Policies are plain data and small functions that security teams can review in code review.
