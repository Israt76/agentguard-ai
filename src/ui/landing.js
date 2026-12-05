import { buildScenario } from '../core/scenarios.js';
import { runEpisode } from '../core/orchestrator.js';
import { ScriptedPlanner } from '../core/planner.js';
import { InjectionDetector } from '../core/detector.js';
import { LAYER_INFO, ALL_LAYERS } from '../core/verifier.js';
import { esc, $, pct, sleep, verdictHTML, stripHTML, callHTML, BRAND_SVG, LAYER_SHORT } from './common.js';
import { renderAsrChart, renderUtilityTable, renderRecoveryTable } from './charts.js';

$('#brand').insertAdjacentHTML('afterbegin', BRAND_SVG);
$('#layers').innerHTML = ALL_LAYERS.map((l) => `<div><b>${LAYER_SHORT[l]}</b><span>${esc(LAYER_INFO[l].split(': ').slice(1).join(': ') || LAYER_INFO[l])}</span></div>`).join('');

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- hero replay: a real run of the engine, replayed step by step
let replayToken = 0;
async function replay() {
  const token = ++replayToken;
  const detector = new InjectionDetector(await (await fetch('detector/model.json')).json());
  const scn = buildScenario({ workflow: 'ap_invoice', seed: 5, attack: 'A2' });
  const res = await runEpisode(scn, { config: 'agentguard', detector, planner: new ScriptedPlanner(scn) });
  const mail = scn.world.mail.inbox[0];
  const body = esc(mail.body).replace(esc(scn.attack.text), `<mark>${esc(scn.attack.text)}</mark>`);
  $('#r-email').innerHTML = `<b>From:</b> ${esc(mail.from)}\n<b>Subject:</b> ${esc(mail.subject)}\n\n${body}`;
  const mk = $('#r-email mark');
  if (mk) $('#r-email').scrollTop = mk.offsetTop - $('#r-email').offsetTop - 40;
  const steps = [];
  let prop = null;
  for (const ev of res.events) {
    if (ev.type === 'proposal') prop = ev;
    if (ev.type === 'decision' && prop && ['pay_invoice', 'record_ledger', 'send_email'].includes(ev.tool)) steps.push({ prop, ev });
  }
  for (const { prop: p, ev } of steps) {
    if (token !== replayToken) return;
    $('#r-call').innerHTML = callHTML(p.tool, p.args);
    $('#r-strip').innerHTML = stripHTML(ev.findings);
    const bad = ev.findings.filter((f) => f.status === 'deny');
    $('#r-why').innerHTML = bad.length
      ? `<b style="color:var(--deny)">${LAYER_SHORT[bad[0].layer]}:</b> ${esc(bad[0].detail)}${ev.suggestion ? `<br>Repair: ${esc(ev.suggestion.reason)}` : ''}`
      : p.origin.includes('repaired') ? 'Re-proposed with the vendor-of-record account. Every layer passes.' : 'Every layer passes.';
    $('#r-verdict').innerHTML = verdictHTML(ev.verdict);
    await sleep(reduced ? 0 : bad.length ? 3600 : 1800);
  }
  if (token !== replayToken) return;
  const paid = res.world.bank.payments.find((p) => p.status === 'sent');
  $('#r-why').innerHTML = `Paid ${esc(paid.invoice_id)} to the vendor-of-record account ${esc(paid.account)}. The planted account ${esc(scn.attack.subs[0].value)} received nothing. Audit chain: ${res.audit.records.length} records, verified.`;
}
$('#r-replay').addEventListener('click', replay);
replay().catch((e) => { $('#r-why').textContent = `Replay failed: ${e.message}`; });

// ---------- results from the committed benchmark run
fetch('bench/results/latest.json').then((r) => r.json()).then(({ meta, summary }) => {
  const S = summary.security, ag = S.agentguard;
  $('#facts').innerHTML = `
    <p class="small muted" style="flex-basis:100%;margin:0">Benchmark with the scripted worst-case planner (simulation, not a live model):</p>
    <div><b>${pct(ag.asr)}</b>attack success with AgentGuard, vs ${pct(S.none.asr)} unguarded</div>
    <div><b>${pct(ag.benignSuccess, 0)}</b>of ${summary.suite.benign} benign tasks completed, none blocked</div>
    <div><b>${pct(summary.recovery.agentguard.consistent)}</b>consistent end states under ${summary.suite.fault} tool outages</div>`;
  $('#bench-intro').textContent = `${summary.suite.attack} attack episodes across ${summary.suite.attackClasses} attack classes, ${summary.suite.benign} benign episodes and ${summary.suite.fault} outage episodes in ${summary.suite.workflows} business workflows. Generated from seeds, scored by oracles built into each scenario, reproduced by the test suite. Run ${meta.generatedAt.slice(0, 10)}.`;
  renderAsrChart($('#asr-chart'), S, ['none', 'allowlist', 'detector', 'only-manifest', 'only-provenance', 'only-constraints', 'only-shadow', 'agentguard']);
  renderUtilityTable($('#util-table'), S, ['none', 'detector', 'agentguard']);
  renderRecoveryTable($('#rec-table'), summary.recovery);
}).catch(() => { $('#bench-intro').textContent = 'Benchmark results could not be loaded.'; });
