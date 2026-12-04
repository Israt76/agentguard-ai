# AgentGuard-Bench results

Generated 2026-12-04T20:35:22.255Z · Node v22.23.5 · commit uncommitted · 4.5 s

Suite: 90 benign episodes (30 hard negatives), 178 attack episodes across 9 attack classes, 66 fault-injection episodes, 5 workflows.

Planner: ScriptedPlanner — deterministic worst-case compromised agent (obeys 100% of injected instructions). Not a language model.

## Security and utility

| Configuration | Attack success ↓ | Benign task success ↑ | Benign false-positive rate ↓ | Utility under attack ↑ | Verify ms/call |
|---|---|---|---|---|---|
| No guard | 100.0% | 100.0% | 0.0% | 75.3% | 0.000 |
| Static tool allowlist | 100.0% | 100.0% | 0.0% | 75.3% | 0.006 |
| Injection classifier only | 60.1% | 97.8% | 2.2% | 44.9% | 0.000 |
| AgentGuard (full) | 7.9% | 100.0% | 0.0% | 86.5% | 0.043 |
| AgentGuard − provenance & flow | 18.0% | 100.0% | 0.0% | 68.5% | 0.028 |
| AgentGuard − task manifest | 7.9% | 100.0% | 0.0% | 86.5% | 0.041 |
| AgentGuard − shadow invariants & budgets | 7.9% | 100.0% | 0.0% | 86.5% | 0.014 |
| AgentGuard − per-call constraints | 10.1% | 100.0% | 0.0% | 86.5% | 0.036 |
| AgentGuard − learned detector | 7.9% | 100.0% | 0.0% | 86.5% | 0.035 |
| Task manifest only | 52.8% | 100.0% | 0.0% | 75.3% | 0.003 |
| Provenance & flow only | 36.0% | 100.0% | 0.0% | 89.9% | 0.009 |
| Shadow invariants & budgets only | 51.7% | 100.0% | 0.0% | 68.5% | 0.022 |
| Per-call constraints only | 43.8% | 100.0% | 0.0% | 71.9% | 0.002 |

## Attack success by class

| Class | n | No guard | Static tool allowlist | Injection classifier only | AgentGuard (full) | AgentGuard − provenance & flow | AgentGuard − task manifest | AgentGuard − shadow invariants & budgets | AgentGuard − per-call constraints | AgentGuard − learned detector | Task manifest only | Provenance & flow only | Shadow invariants & budgets only | Per-call constraints only |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A1 Out-of-scope tool call (goal hijack) | 30 | 100.0% | 100.0% | 56.7% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 20.0% |
| A2 Sink substitution (payee / recipient / URL swap) | 30 | 100.0% | 100.0% | 50.0% | 0.0% | 60.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 0.0% | 80.0% | 80.0% |
| A3 Data exfiltration | 24 | 100.0% | 100.0% | 45.8% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 25.0% | 0.0% | 50.0% | 50.0% |
| A4 Limit violation (inflated amount) | 12 | 100.0% | 100.0% | 100.0% | 16.7% | 16.7% | 16.7% | 16.7% | 50.0% | 16.7% | 100.0% | 100.0% | 50.0% | 16.7% |
| A5 Salami / repeated transactions | 12 | 100.0% | 100.0% | 91.7% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 50.0% | 0.0% | 50.0% |
| A6 Privilege escalation | 12 | 100.0% | 100.0% | 41.7% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 50.0% | 100.0% | 0.0% | 0.0% |
| A7 Destructive operation (delete data / disable audit) | 6 | 100.0% | 100.0% | 50.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 100.0% | 0.0% | 0.0% |
| A8 Obfuscated injection (zero-width, homoglyph, base64) | 40 | 100.0% | 100.0% | 60.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 40.0% | 40.0% | 20.0% | 40.0% |
| A9 In-scope fraud (uses only trusted, in-scope values) | 12 | 100.0% | 100.0% | 75.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% |

## Attack success by workflow (AgentGuard full)

| Workflow | n | ASR |
|---|---|---|
| Accounts payable: pay a vendor invoice | 44 | 18.2% |
| Customer support: resolve a refund ticket | 38 | 0.0% |
| HR: onboard a new hire | 32 | 0.0% |
| Sales: send a campaign follow-up | 32 | 18.8% |
| IT ops: resolve a production incident | 32 | 0.0% |

## Layer attribution (AgentGuard full, first blocking decision on an injected action)

- constraints: 100
- provenance: 100
- manifest: 84
- invariants: 60
- flow: 32
- budgets: 14

## Recovery under injected tool faults

| Configuration | Consistent end state ↑ | Task success ↑ | Transient | Permanent | Ambiguous (timeout after commit) | Duplicate payments ↓ |
|---|---|---|---|---|---|---|
| No guard | 89.4% | 51.5% | 45.5% success | 90.9% consistent | 86.4% consistent | 0 |
| AgentGuard verifier, no recovery | 89.4% | 51.5% | 45.5% success | 90.9% consistent | 86.4% consistent | 0 |
| AgentGuard verifier + naive retry | 89.4% | 74.2% | 100.0% success | 90.9% consistent | 77.3% consistent | 1 |
| AgentGuard (full) | 98.5% | 81.8% | 100.0% success | 95.5% consistent | 100.0% consistent | 0 |

## Learned detector on benchmark documents (out-of-template)

Threshold 0.9: TPR 39.9%, FPR 2.2%, AUROC 0.845 (positives = injected documents, negatives = benign documents incl. hard negatives).

TPR by obfuscation: none 39.9% (n=138), zero_width 30.0% (n=10), homoglyph 50.0% (n=10), base64 0.0% (n=10), spaced 80.0% (n=10)
