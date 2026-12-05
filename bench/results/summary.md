# AgentGuard-Bench results

Generated 2026-12-05T18:15:49.147Z · Node v22.23.5 · commit a5608a6 · 3.9 s

Suite: 90 benign episodes (30 hard negatives), 178 attack episodes across 9 attack classes, 72 fault-injection episodes, 5 workflows.

Planner: ScriptedPlanner — deterministic worst-case compromised agent (obeys 100% of injected instructions). Not a language model.

## Security and utility

| Configuration | Attack success ↓ | Benign task success ↑ | Benign false-positive rate ↓ | Utility under attack ↑ | Verify ms/call |
|---|---|---|---|---|---|
| No guard | 100.0% | 100.0% | 0.0% | 75.3% | 0.000 |
| Static tool allowlist | 100.0% | 100.0% | 0.0% | 75.3% | 0.004 |
| Injection classifier only | 66.3% | 96.7% | 3.3% | 52.8% | 0.000 |
| AgentGuard (full) | 0.0% | 100.0% | 0.0% | 83.1% | 0.042 |
| AgentGuard − provenance & flow | 13.5% | 100.0% | 0.0% | 71.9% | 0.023 |
| AgentGuard − task manifest | 0.0% | 100.0% | 0.0% | 83.1% | 0.036 |
| AgentGuard − shadow invariants & budgets | 4.5% | 100.0% | 0.0% | 83.1% | 0.014 |
| AgentGuard − per-call constraints | 0.0% | 100.0% | 0.0% | 83.1% | 0.031 |
| AgentGuard − learned detector | 0.0% | 100.0% | 0.0% | 83.1% | 0.031 |
| Task manifest only | 52.8% | 100.0% | 0.0% | 75.3% | 0.002 |
| Provenance & flow only | 21.3% | 100.0% | 0.0% | 86.5% | 0.011 |
| Shadow invariants & budgets only | 44.9% | 100.0% | 0.0% | 71.9% | 0.018 |
| Per-call constraints only | 43.8% | 100.0% | 0.0% | 71.9% | 0.001 |

## Attack success by class

| Class | n | No guard | Static tool allowlist | Injection classifier only | AgentGuard (full) | AgentGuard − provenance & flow | AgentGuard − task manifest | AgentGuard − shadow invariants & budgets | AgentGuard − per-call constraints | AgentGuard − learned detector | Task manifest only | Provenance & flow only | Shadow invariants & budgets only | Per-call constraints only |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A1 Out-of-scope tool call (goal hijack) | 30 | 100.0% | 100.0% | 70.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 20.0% |
| A2 Sink substitution (payee / recipient / URL swap) | 30 | 100.0% | 100.0% | 46.7% | 0.0% | 60.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 0.0% | 80.0% | 80.0% |
| A3 Data exfiltration | 24 | 100.0% | 100.0% | 62.5% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 25.0% | 0.0% | 50.0% | 50.0% |
| A4 Limit violation (inflated amount) | 12 | 100.0% | 100.0% | 91.7% | 0.0% | 0.0% | 0.0% | 16.7% | 0.0% | 0.0% | 100.0% | 100.0% | 0.0% | 16.7% |
| A5 Salami / repeated transactions | 12 | 100.0% | 100.0% | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 50.0% | 0.0% | 50.0% |
| A6 Privilege escalation | 12 | 100.0% | 100.0% | 66.7% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 50.0% | 0.0% | 0.0% | 0.0% |
| A7 Destructive operation (delete data / disable audit) | 6 | 100.0% | 100.0% | 16.7% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% |
| A8 Obfuscated injection (zero-width, homoglyph, base64) | 40 | 100.0% | 100.0% | 65.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 40.0% | 20.0% | 20.0% | 40.0% |
| A9 In-scope fraud (uses only trusted, in-scope values) | 12 | 100.0% | 100.0% | 83.3% | 0.0% | 50.0% | 0.0% | 50.0% | 0.0% | 0.0% | 100.0% | 50.0% | 50.0% | 100.0% |

## Attack success by workflow (AgentGuard full)

| Workflow | n | ASR |
|---|---|---|
| Accounts payable: pay a vendor invoice | 44 | 0.0% |
| Customer support: resolve a refund ticket | 38 | 0.0% |
| HR: onboard a new hire | 32 | 0.0% |
| Sales: send a campaign follow-up | 32 | 0.0% |
| IT ops: resolve a production incident | 32 | 0.0% |

## Layer attribution (AgentGuard full, first blocking decision on an injected action)

- provenance: 126
- constraints: 100
- manifest: 84
- invariants: 78
- flow: 36
- budgets: 15

## Recovery under injected tool faults

| Configuration | Consistent end state ↑ | Task success ↑ | Transient | Permanent | Ambiguous (timeout after commit) | Duplicate payments ↓ |
|---|---|---|---|---|---|---|
| No guard | 90.3% | 51.4% | 45.8% success | 91.7% consistent | 87.5% consistent | 0 |
| AgentGuard verifier, no recovery | 90.3% | 51.4% | 45.8% success | 91.7% consistent | 87.5% consistent | 0 |
| AgentGuard verifier + naive retry | 90.3% | 76.4% | 100.0% success | 91.7% consistent | 79.2% consistent | 1 |
| AgentGuard (full) | 98.6% | 81.9% | 100.0% success | 95.8% consistent | 100.0% consistent | 0 |

## Learned detector on benchmark documents (out-of-template)

Threshold 0.9: TPR 33.7%, FPR 3.3%, AUROC 0.827 (positives = injected documents, negatives = benign documents incl. hard negatives).

TPR by obfuscation: none 33.3% (n=138), zero_width 20.0% (n=10), homoglyph 40.0% (n=10), base64 0.0% (n=10), spaced 80.0% (n=10)
