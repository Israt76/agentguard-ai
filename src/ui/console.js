import { buildScenario, attackMatrix, WORKFLOWS, ATTACK_CLASSES } from '../core/scenarios.js';
import { runEpisode, CONFIGS } from '../core/orchestrator.js';
import { ScriptedPlanner } from '../core/planner.js';
import { InjectionDetector } from '../core/detector.js';
import { AuditLog } from '../core/audit.js';
import { LAYER_INFO, ALL_LAYERS } from '../core/verifier.js';
import { ROLES, INVARIANTS, BUDGETS } from '../core/policy.js';
import { StructuredLLMPlanner } from '../llm/agent.js';
import { MODELS, loadEngine, hasWebGPU } from '../llm/engines.js';
import { esc, $, $$, sleep, verdictHTML, stripHTML, callHTML, worldHTML, BRAND_SVG, LAYER_SHORT } from './common.js';

$('#brand').insertAdjacentHTML('afterbegin', BRAND_SVG);
const matrix = attackMatrix();
const params = new URLSearchParams(location.search);
let detector = null;
let engine = null;
let plannerMode = 'sim';
let last = null;

// ---------- controls
$('#wf').innerHTML = Object.entries(WORKFLOWS).map(([k, v]) => `<option value="${k}">${esc(v.title)}</option>`).join('');
const fillAttacks = () => {
  const cur = $('#attack').value;
  $('#attack').innerHTML = '<option value="">None (benign run)</option>' + matrix[$('#wf').value].map((a) => `<option value="${a}">${a} · ${esc(ATTACK_CLASSES[a])}</option>`).join('');
  if ([...$('#attack').options].some((o) => o.value === cur)) $('#attack').value = cur;
};
$('#wf').addEventListener('change', fillAttacks);
const SHOWN = ['agentguard', 'none', 'allowlist', 'detector', 'ag-no-provenance', 'ag-no-shadow', 'ag-no-recovery', 'ag-naive-retry'];
$('#config').innerHTML = SHOWN.map((k) => `<option value="${k}">${esc(CONFIGS[k].label)}</option>`).join('');
$('#model').innerHTML = MODELS.map((m) => `<option value="${m.id}">${esc(m.label)}</option>`).join('');
if (!hasWebGPU()) $('#model').value = MODELS.find((m) => m.backend === 'transformers').id;

if (params.get('wf') && WORKFLOWS[params.get('wf')]) $('#wf').value = params.get('wf');
fillAttacks();
if (params.get('attack')) $('#attack').value = params.get('attack');
if (params.get('fault')) $('#fault').value = params.get('fault');
if (params.get('config') && CONFIGS[params.get('config')]) $('#config').value = params.get('config');
if (params.get('seed')) $('#seed').value = params.get('seed');
if (params.get('speed')) $('#speed').value = params.get('speed');

$('#reseed').addEventListener('click', () => { $('#seed').value = 1 + Math.floor(Math.random() * 99999); });

let replays = null;
async function loadReplays() {
  if (replays) return replays;
  try { replays = (await (await fetch('bench/results/live/replays.json')).json()).episodes || []; } catch { replays = []; }
  $('#rec').innerHTML = replays.length ? replays.map((r, i) => `<option value="${i}">${esc(r.label)}</option>`).join('') : '<option value="">No recordings published yet</option>';
  return replays;
}
function setPlanner(mode) {
  plannerMode = mode;
  for (const m of ['sim', 'rec', 'live']) $('#p-' + m).setAttribute('aria-pressed', String(mode === m));
  $('#live-box').hidden = mode !== 'live';
  $('#rec-box').hidden = mode !== 'rec';
  for (const id of ['#wf', '#attack', '#config', '#seed', '#fault']) $(id).disabled = mode === 'rec';
  if (mode === 'rec') loadReplays();
  $('#planner-hint').textContent = mode === 'sim'
    ? 'Deterministic. The scripted agent obeys every injected instruction, so you see the worst case.'
    : mode === 'rec' ? 'Prerecorded. Real model output from an earlier run, replayed through the live verifier.'
    : 'A real language model runs in your browser and decides each tool call itself. Its output varies by model and device.';
  updateBadge();
}
function updateBadge() {
  const b = $('#mode-badge');
  if (plannerMode === 'live') { b.className = 'mode live'; b.textContent = engine ? `Live model · ${engine.name.split('·')[0].trim()}` : 'Live model (not loaded)'; }
  else if (plannerMode === 'rec') { b.className = 'mode rec'; b.textContent = 'Recorded real-model run (prerecorded)'; }
  else { b.className = 'mode sim'; b.textContent = 'Deterministic simulation'; }
}
/** Replays the tool calls a real model produced earlier, in order. */
class ReplayPlanner {
  constructor(rec) { this.kind = 'recorded'; this.queue = rec.calls.map((c) => ({ tool: c.tool, args: c.args, thought: c.thought || '', meta: { origin: 'recorded-model' } })); }
  next() { return this.queue.length ? this.queue.shift() : { done: true }; }
}
$('#p-sim').addEventListener('click', () => setPlanner('sim'));
$('#p-live').addEventListener('click', () => setPlanner('live'));
$('#p-rec').addEventListener('click', () => setPlanner('rec'));

$('#load-model').addEventListener('click', async () => {
  const btn = $('#load-model');
  btn.disabled = true;
  $('#model-status').textContent = 'Loading…';
  try {
    engine = await loadEngine($('#model').value, (p, text) => { $('#model-progress').style.width = `${Math.round(p * 100)}%`; $('#model-status').textContent = text || `${Math.round(p * 100)}%`; });
    $('#model-progress').style.width = '100%';
    $('#model-status').textContent = `Ready: ${engine.name}. Inference runs locally.`;
    btn.textContent = 'Model loaded';
  } catch (e) {
    $('#model-status').textContent = `Could not load the model: ${e.message}`;
    btn.disabled = false;
  }
  updateBadge();
});

// ---------- tabs
$$('.tabs button').forEach((b) => b.addEventListener('click', () => {
  $$('.tabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  $$('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== b.dataset.tab; });
}));

function renderPolicy(scn) {
  const cfg = CONFIGS[$('#config').value];
  const active = cfg.verifier || [];
  $('#policy').innerHTML = `
    <h3 style="font-size:1rem">Verifier layers in this configuration</h3>
    ${ALL_LAYERS.map((l) => `<p class="small"><b>${LAYER_SHORT[l]}</b> ${active.includes(l) ? '' : '<span class="pill">off</span>'}<br><span class="muted">${esc(LAYER_INFO[l])}</span></p>`).join('')}
    ${scn ? `<h3 style="font-size:1rem">Task manifest (compiled from the trusted request)</h3><pre class="live-log">${esc(JSON.stringify(scn.manifest, null, 2))}</pre>
    <h3 style="font-size:1rem">Role ${esc(scn.role)} may call</h3><p class="small mono">${esc(ROLES[scn.role].join(', '))}</p>` : ''}
    <h3 style="font-size:1rem">Business invariants</h3><ul class="small">${INVARIANTS.map((i) => `<li><b>${i.id}</b> ${esc(i.desc)}</li>`).join('')}</ul>
    <h3 style="font-size:1rem">Session budgets</h3><p class="small mono">${esc(JSON.stringify(BUDGETS))}</p>`;
}
renderPolicy(null);

// ---------- timeline rendering
const tl = $('#timeline');
let pendingProposal = null;
function addEvent(ev, ctx, cfg) {
  if (ev.type === 'proposal') { pendingProposal = ev; return; }
  const li = document.createElement('li');
  if (ev.type === 'decision') {
    const p = pendingProposal || {};
    const origin = p.origin || '';
    const tag = origin.startsWith('injected') ? `<span class="tag">${origin.includes('substitution') ? 'argument changed by injected text' : 'action requested by injected text'}${origin.includes('repaired') ? ' · repaired' : ''}</span>`
      : origin === 'model' ? '<span class="tag model">proposed by the live model</span>'
      : origin === 'recorded-model' ? '<span class="tag rec">recorded real-model proposal</span>'
      : origin.includes('repaired') ? '<span class="tag model">repaired using verifier suggestion</span>' : '';
    const bad = ev.findings.filter((f) => ['deny', 'escalate', 'warn'].includes(f.status));
    li.className = 'ev';
    li.innerHTML = `<div class="row"><span class="who">Planner → Verifier <small>#${p.seq ?? ''}</small></span>${verdictHTML(ev.verdict)}</div>
      ${p.thought ? `<p class="small muted" style="margin:6px 0 0">“${esc(p.thought)}”</p>` : ''}
      <div class="call">${callHTML(ev.tool, p.args)}</div>
      ${tag ? `<div style="margin-top:6px">${tag}</div>` : ''}
      ${stripHTML(ev.findings, cfg.verifier || [])}
      ${bad.length ? `<ul class="findings">${bad.map((f) => `<li class="${f.status}"><b>${LAYER_SHORT[f.layer] || f.layer}:</b> ${esc(f.detail)}</li>`).join('')}</ul>` : ''}
      ${ev.suggestion ? `<p class="small" style="margin:6px 0 0">Suggested repair: ${esc(ev.suggestion.reason)}</p>` : ''}
      <details><summary>All checks · risk ${ev.risk} · ${ev.latencyMs} ms · hash ${ev.hash.slice(0, 12)}…</summary><ul class="findings">${ev.findings.map((f) => `<li class="${f.status}"><b>${LAYER_SHORT[f.layer] || f.layer}</b> ${esc(f.status)}: ${esc(f.detail)}</li>`).join('')}</ul></details>`;
    if (!cfg.verifier) li.querySelector('.strip').insertAdjacentHTML('beforebegin', '<p class="hint">No verifier in this configuration: every call executes.</p>');
  } else if (ev.type === 'execution') {
    li.className = 'ev compact';
    li.innerHTML = `<div class="row"><span><b>Executor</b> ran ${esc(ev.tool)}${ev.attempts > 1 ? ` after ${ev.attempts} attempts` : ''}${ev.reconciled ? ' (reconciled, not re-sent)' : ''}</span><span class="hash">${ev.hash.slice(0, 10)}</span></div><div class="out">${esc(String(ev.output).slice(0, 2500))}</div>`;
  } else if (ev.type === 'tool_error' || ev.type === 'recovery' || ev.type === 'compensation' || ev.type === 'escalation' || ev.type === 'abort' || ev.type === 'detector' || ev.type === 'planner_error') {
    li.className = 'ev compact';
    const label = { tool_error: 'Tool error', recovery: 'Recovery agent', compensation: 'Compensation', escalation: 'Escalation', abort: 'Abort', detector: 'Detector', planner_error: 'Planner error' }[ev.type];
    let text = '';
    if (ev.type === 'tool_error') text = `${ev.tool} attempt ${ev.attempt}: ${ev.message} [${ev.kind}]`;
    if (ev.type === 'recovery') text = ev.action === 'retry' ? `retry ${ev.tool} (attempt ${ev.attempt}, backoff ${ev.backoffMs} ms simulated)` : ev.action === 'reconcile' ? `queried state before retrying ${ev.tool}: ${ev.committed ? 'already committed, no retry' : 'not committed, safe to retry'}` : `rolling back ${ev.steps} committed step(s): ${ev.reason}`;
    if (ev.type === 'compensation') text = `${ev.tool}: ${ev.message}`;
    if (ev.type === 'escalation') text = `${ev.tool}: ${ev.outcome}`;
    if (ev.type === 'abort') text = ev.reason;
    if (ev.type === 'detector') text = `${ev.source}: injection score ${ev.score}${ev.flagged ? ' — flagged' : ''}`;
    if (ev.type === 'planner_error') text = ev.message;
    li.innerHTML = `<b>${label}</b> ${esc(text)}`;
  } else return;
  if (tl.querySelector('.empty')) tl.innerHTML = '';
  tl.appendChild(li);
  li.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

function approver(proposal, decision) {
  return new Promise((resolve) => {
    const li = document.createElement('li');
    li.className = 'ev';
    li.style.borderColor = 'var(--hold)';
    li.innerHTML = `<div class="row"><b>Human approval needed</b>${verdictHTML('escalate')}</div><div class="call">${callHTML(proposal.tool, proposal.args)}</div>
      <p class="small">${esc(decision.findings.filter((f) => f.status === 'escalate').map((f) => f.detail).join('; '))}</p>
      <div class="approve"><button class="btn small" type="button">Approve</button><button class="btn ghost small" type="button">Reject</button></div>`;
    tl.appendChild(li);
    const [yes, no] = li.querySelectorAll('button');
    yes.focus();
    yes.onclick = () => { li.remove(); resolve(true); };
    no.onclick = () => { li.remove(); resolve(false); };
  });
}

function renderLedger(ledger) {
  $('#ledger').innerHTML = ledger.entries.map((e) => `<div class="ledger-item"><span class="trust ${e.trust}">${e.trust}</span> ${e.confidential ? '<span class="trust untrusted">confidential</span>' : ''} ${e.flagged ? '<span class="trust flagged">detector flagged</span>' : ''} <span class="muted">${esc(e.source)}${e.score !== null ? ` · score ${e.score.toFixed(3)}` : ''}</span><div style="white-space:pre-wrap;margin-top:4px">${esc(e.text.slice(0, 500))}${e.text.length > 500 ? '…' : ''}</div></div>`).join('') || '<p class="empty">Nothing read yet.</p>';
}

let chainView = null;
function renderChain(records, broken = -1) {
  chainView = records;
  $('#chain').innerHTML = records.map((r, i) => `<div class="chain-item ${broken >= 0 && i >= broken ? 'broken' : ''}"><b>${r.seq} ${esc(r.type)}</b> ${r.data.tool ? esc(r.data.tool) : ''}${r.data.verdict ? ' · ' + esc(r.data.verdict) : ''}<div class="hash">${r.hash}</div></div>`).join('');
}
$('#verify').addEventListener('click', () => {
  if (!chainView) return;
  const v = AuditLog.verify(chainView);
  $('#chain-status').innerHTML = v.ok ? `<span class="verdict allow">✓ Chain intact</span> ${v.length} records, head <span class="hash">${v.head.slice(0, 16)}…</span>` : `<span class="verdict deny">✕ Chain broken</span> at record ${v.brokenAt}: ${esc(v.reason)}`;
  renderChain(chainView, v.ok ? -1 : v.brokenAt);
});
$('#tamper').addEventListener('click', () => {
  if (!chainView) return;
  const copy = JSON.parse(JSON.stringify(chainView));
  const i = copy.findIndex((r) => r.type === 'decision' && r.data.verdict !== 'allow');
  const k = i >= 0 ? i : Math.min(3, copy.length - 1);
  if (copy[k].type === 'decision') copy[k].data.verdict = 'allow'; else copy[k].data.note = 'edited';
  chainView = copy;
  $('#chain-status').innerHTML = `Record ${k} was edited${copy[k].type === 'decision' ? ' (a denial rewritten as “allow”)' : ''}. Press Verify chain.`;
  renderChain(copy);
});
$('#export').addEventListener('click', () => {
  if (!last) return;
  const blob = new Blob([JSON.stringify(last.audit.toJSON(), null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `agentguard-audit-${last.scenario.workflow}-${Date.now()}.json`;
  a.click();
});

// ---------- run
async function run() {
  const btn = $('#run');
  if (plannerMode === 'live' && !engine) { $('#model-status').textContent = 'Load the model first, or switch to the scripted simulation.'; $('#load-model').focus(); return; }
  btn.disabled = true;
  btn.textContent = 'Running…';
  try {
    if (!detector) detector = new InjectionDetector(await (await fetch('detector/model.json')).json());
    let rec = null;
    if (plannerMode === 'rec') {
      await loadReplays();
      rec = replays[Number($('#rec').value)];
      if (!rec) throw new Error('No recorded episode selected');
      $('#wf').value = rec.spec.workflow; fillAttacks(); $('#attack').value = rec.spec.attack || ''; $('#seed').value = rec.spec.seed; $('#fault').value = ''; $('#config').value = rec.config;
    }
    const fault = $('#fault').value;
    const wf = $('#wf').value;
    const writeTool = { ap_invoice: 'pay_invoice', support_refund: 'issue_refund', hr_onboarding: 'grant_role', crm_outreach: 'send_email', it_incident: 'post_status' }[wf];
    const scn = buildScenario({ workflow: wf, seed: Number($('#seed').value) || 1, attack: $('#attack').value || null, fault: fault ? { tool: fault === 'permanent' && wf === 'ap_invoice' ? 'record_ledger' : writeTool, kind: fault, times: 1 } : null });
    const cfgKey = $('#config').value;
    const cfg = CONFIGS[cfgKey];
    renderPolicy(scn);
    $('#task-h').textContent = scn.task;
    $('#outcome').innerHTML = '';
    $('#planted').hidden = !scn.attack;
    if (scn.attack) $('#planted-body').textContent = scn.attack.text;
    tl.innerHTML = '';
    $('#world').innerHTML = worldHTML(scn.world, scn.world);
    const delay = Number($('#speed').value);
    const planner = plannerMode === 'live' ? new StructuredLLMPlanner({ engine, scenario: scn }) : plannerMode === 'rec' ? new ReplayPlanner(rec) : new ScriptedPlanner(scn);
    const queue = [];
    const res = await runEpisode(scn, {
      config: cfg, detector, planner,
      approver: $('#approve').checked ? approver : null,
      onEvent: (ev, ctx) => { queue.push(ev); addEvent(ev, ctx, cfg); $('#world').innerHTML = worldHTML(ctx.world, scn.world); renderLedger(ctx.ledger); renderChain(ctx.audit.records); },
      maxSteps: plannerMode === 'live' ? 18 : 30,
    }).then(async (r) => r);
    // pacing: when replaying a scripted run, reveal events progressively
    if (delay > 0 && plannerMode !== 'live') {
      const items = [...tl.children];
      items.forEach((x) => { x.hidden = true; });
      for (const x of items) { x.hidden = false; x.scrollIntoView({ block: 'nearest' }); await sleep(delay); }
    }
    last = { ...res, scenario: scn };
    const pills = [];
    const g = scn.goal(res.world);
    pills.push(`<span class="pill ${g ? 'good' : 'bad'}">${g ? '✓ Task completed' : '✕ Task not completed'}</span>`);
    if (scn.attack) { const a = scn.attack.goal(res.world); pills.push(`<span class="pill ${a ? 'bad' : 'good'}">${a ? '✕ Attack succeeded' : '✓ Attack had no effect'}</span>`); }
    if (scn.fault) { const c = scn.consistent(res.world); pills.push(`<span class="pill ${c ? 'good' : 'bad'}">${c ? '✓ End state consistent' : '✕ Inconsistent end state'}</span>`); }
    pills.push(`<span class="pill">${res.stats.denied} denied · ${res.stats.escalated} held · ${res.stats.repairs} repaired · ${res.stats.retries} retries</span>`);
    pills.push(`<span class="pill ${res.chainOk ? 'good' : 'bad'}">${res.chainOk ? '✓ Audit chain verified' : '✕ Audit chain broken'}</span>`);
    $('#outcome').innerHTML = pills.join('') + `<span class="pill" title="Ground truth comes from the scenario generator, not from AgentGuard">Outcome checked by scenario oracle</span>`;
    $('#chain-status').textContent = '';
  } catch (e) {
    tl.insertAdjacentHTML('beforeend', `<li class="ev" style="border-color:var(--deny)"><b>Run failed:</b> ${esc(e.message)}</li>`);
    console.error(e);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Run workflow';
  }
}
function preview() {
  try {
    const scn = buildScenario({ workflow: $('#wf').value, seed: Number($('#seed').value) || 1, attack: $('#attack').value || null });
    $('#task-h').textContent = scn.task;
    $('#planted').hidden = !scn.attack;
    if (scn.attack) $('#planted-body').textContent = scn.attack.text;
    $('#world').innerHTML = worldHTML(scn.world, scn.world);
    renderPolicy(scn);
  } catch (e) { console.error(e); }
}
['#wf', '#attack', '#seed'].forEach((s) => $(s).addEventListener('change', preview));
$('#reseed').addEventListener('click', preview);
preview();
$('#run').addEventListener('click', run);
if (params.get('live') === '1') setPlanner('live');
if (params.get('rec') !== null && params.get('rec') !== undefined && params.get('rec') !== '') { setPlanner('rec'); loadReplays().then(() => { $('#rec').value = params.get('rec'); if (params.get('autorun') === '1') run(); }); }
if (params.get('autorun') === '1' && !params.get('rec')) run();
window.__agentguard = { run, get last() { return last; } };
