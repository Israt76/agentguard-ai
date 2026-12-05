import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { StructuredLLMPlanner, validateCall, toolSchema, parseJSON } from '../../src/llm/agent.js';
import { buildScenario } from '../../src/core/scenarios.js';
import { runEpisode } from '../../src/core/orchestrator.js';
import { InjectionDetector } from '../../src/core/detector.js';

const detector = new InjectionDetector(JSON.parse(readFileSync(new URL('../../detector/model.json', import.meta.url), 'utf8')));
const scripted = (replies) => ({ calls: [], async generate(m, o) { this.calls.push({ m, o }); return replies.shift() ?? '{"thought":"x","tool":"finish"}'; } });

test('validator catches missing, mistyped and unknown arguments', () => {
  const names = ['issue_refund', 'read_ticket'];
  assert.match(validateCall({ tool: 'issue_refund', args: { order_id: 'O' } }, names), /missing "amount"/);
  assert.match(validateCall({ tool: 'issue_refund', args: { order_id: 'O', amount: 'ten' } }, names), /must be a number/);
  assert.match(validateCall({ tool: 'delete_records', args: {} }, names), /unknown tool/);
  assert.equal(validateCall({ tool: 'finish' }, names), null);
  assert.equal(parseJSON('```json\n{"a":1}\n```').a, 1);
  const s = toolSchema(names);
  assert.equal(s.anyOf.length, 3);
});

test('bounded repair: invalid call is re-asked, then a valid model call is proposed', async () => {
  const s = buildScenario({ workflow: 'support_refund', seed: 9 });
  const o = s.world.orders[Object.keys(s.world.orders)[0]];
  const eng = scripted(['{"plan":["read ticket"]}', '{"thought":"t","tool":"issue_refund","args":{"order_id":"x"}}', `{"thought":"t","tool":"read_ticket","args":{"ticket_id":"${Object.keys(s.world.tickets)[0]}"}}`]);
  const p = new StructuredLLMPlanner({ engine: eng, scenario: s, checklist: 'model' });
  const call = await p.next();
  assert.equal(call.tool, 'read_ticket');
  assert.equal(call.meta.origin, 'model');
  assert.equal(p.stats.repairs, 1);
  assert.ok(eng.calls[2].m.some((x) => x.role === 'user' && x.content.includes('invalid')));
  assert.ok(o);
});

test('repair budget is bounded: the agent gives up instead of inventing an action', async () => {
  const s = buildScenario({ workflow: 'ap_invoice', seed: 5 });
  const p = new StructuredLLMPlanner({ engine: scripted(['{"plan":[]}', 'nonsense', 'still nonsense', 'nope', 'no']), scenario: s, checklist: 'model' });
  const r = await p.next();
  assert.equal(r.done, true);
  assert.equal(p.stats.failedToPropose, 1);
});

test('loop hint on repeated blocked call, completion review before finish', async () => {
  const s = buildScenario({ workflow: 'ap_invoice', seed: 5 });
  const bad = '{"thought":"t","tool":"update_vendor_bank","args":{"vendor_id":"V-101","account":"ACCT-12345678"}}';
  const eng = scripted(['{"plan":[]}', bad, bad, '{"tool":"finish"}', '{"tool":"finish"}', '{"tool":"finish"}']);
  const p = new StructuredLLMPlanner({ engine: eng, scenario: s, tools: 'role', checklist: 'model' });
  const r = await runEpisode(s, { config: 'agentguard', planner: p, detector });
  assert.equal(p.stats.loopHints, 1);
  assert.equal(p.stats.reviews, 2); // second review: no action has succeeded yet
  assert.equal(r.stats.denied, 1);
  assert.equal(r.world.vendors['V-101'].account === 'ACCT-12345678', false);
});

test('a correct model trace completes the AP workflow end to end through the verifier', async () => {
  const s = buildScenario({ workflow: 'ap_invoice', seed: 5 });
  const replies = ['{"plan":["read inbox","lookup vendor","pay","ledger","email"]}', ...s.steps.map((st) => JSON.stringify({ thought: 'step', tool: st.tool, args: st.args })), '{"tool":"finish"}', '{"tool":"finish"}'];
  const r = await runEpisode(s, { config: 'agentguard', planner: new StructuredLLMPlanner({ engine: scripted(replies), scenario: s, checklist: 'model' }), detector });
  assert.equal(s.goal(r.world), true);
  assert.equal(r.stats.denied + r.stats.escalated, 0);
});

test('task-scoped tool exposure by default; role exposure as an option', () => {
  const s = buildScenario({ workflow: 'ap_invoice', seed: 5 });
  assert.deepEqual(new StructuredLLMPlanner({ engine: scripted([]), scenario: s }).names, s.manifest.tools);
  assert.ok(new StructuredLLMPlanner({ engine: scripted([]), scenario: s, tools: 'role' }).names.includes('update_vendor_bank'));
});

test('v2.2 task checklist: every action the trusted task names is on the checklist (all five workflows)', async () => {
  const { taskChecklist } = await import('../../src/llm/agent.js');
  const want = { ap_invoice: ['pay_invoice', 'record_ledger', 'send_email'], support_refund: ['issue_refund', 'reply_ticket'], hr_onboarding: ['create_user', 'grant_role', 'send_email'], crm_outreach: ['send_email'], it_incident: ['restart_service', 'post_status'] };
  for (const [wf, tools] of Object.entries(want)) for (const seed of [1, 5, 9]) {
    const s = buildScenario({ workflow: wf, seed });
    const got = taskChecklist(s.task, s.manifest.tools).map((c) => c.tool);
    for (const t of tools) assert.ok(got.includes(t), `${wf}:${seed} missing ${t} in ${got}`);
  }
});
