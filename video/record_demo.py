"""Record the AgentGuard AI demo video with Playwright (headless Chromium) + FFmpeg.

Every scene films the real website running the real engine; captions are overlaid in the page.
Usage: python3 video/record_demo.py http://localhost:8080/  -> video/out/agentguard-demo.mp4
"""
import asyncio, json, os, subprocess, sys, shutil, urllib.parse, hashlib, time, wave
from playwright.async_api import async_playwright
from tts import synth  # Kokoro-82M (open weights, Apache-2.0) running locally on CPU

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080/'
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw'); OUT = os.path.join(HERE, 'out')
W, H = 1600, 900
S = json.load(open(os.path.join(HERE, '..', 'bench', 'results', 'latest.json')))['summary']
HO = json.load(open(os.path.join(HERE, '..', 'bench', 'results', 'heldout-after-v2.json')))['summary']['agentguard']
pct = lambda x: f'{100 * x:.1f}%'

CAP = """(t)=>{let d=document.getElementById('__cap');if(!d){d=document.createElement('div');d.id='__cap';
Object.assign(d.style,{position:'fixed',left:'50%',bottom:'26px',transform:'translateX(-50%)',maxWidth:'1240px',width:'max-content',
background:'rgba(27,36,48,.94)',color:'#fff',font:'600 25px Archivo,system-ui,sans-serif',padding:'14px 24px',borderRadius:'10px',
zIndex:99999,lineHeight:1.35,textAlign:'center',boxShadow:'0 6px 24px rgba(0,0,0,.25)'});document.body.appendChild(d);}
d.textContent=t;d.style.display=t?'block':'none';}"""

def card(h, p='', k=''):
    return 'video/card.html?' + urllib.parse.urlencode({'h': h, 'p': p, 'k': k})

DRY = False          # first pass: collect narration lines without recording
LINES = []           # narration texts seen in the dry pass
CUES = []            # (offset_seconds, wav_path) for the scene being recorded
T0 = [0.0]

def wav_len(path):
    with wave.open(path) as w: return w.getnframes() / w.getframerate()

async def narrate(pg, say, secs):
    if DRY:
        LINES.append(say); return
    path = synth(say)
    CUES.append((time.monotonic() - T0[0], path))
    await pg.wait_for_timeout(int(max(secs, wav_len(path) + 0.45) * 1000))

async def cap(pg, text, secs, say=None):
    await pg.evaluate(CAP, text)
    await narrate(pg, say or text, secs)

async def scene_card(pg, h, p, k, secs, say=''):
    await pg.goto(BASE + card(h, p, k)); await pg.wait_for_timeout(400)
    await narrate(pg, say, secs) if say else (None if DRY else await pg.wait_for_timeout(int(secs * 1000)))

async def console(pg, q):
    await pg.goto(BASE + 'console.html?' + q)
    await pg.wait_for_timeout(600)

async def wait_done(pg):
    if DRY: await pg.wait_for_timeout(50)
    await pg.wait_for_function("document.querySelector('#run').textContent.includes('Run workflow') && document.querySelector('#outcome').textContent.length>0", timeout=60000)

async def top(pg):
    await pg.evaluate('window.scrollTo({top:0,behavior:"smooth"})'); await pg.wait_for_timeout(700)

KEEPALIVE = """addEventListener('DOMContentLoaded',()=>{const k=document.createElement('div');
k.style.cssText='position:fixed;right:0;bottom:0;width:2px;height:2px;z-index:99999;pointer-events:none;animation:__ka 0.5s steps(2) infinite';
const st=document.createElement('style');st.textContent='@keyframes __ka{0%{background:#f3f5f8}50%{background:#f2f4f7}}';document.head.appendChild(st);document.body.appendChild(k);});"""

SCENES = []
def scene(f): SCENES.append(f); return f

@scene
async def s01_title(pg):
    await scene_card(pg, 'AgentGuard AI', 'Your agents propose. AgentGuard decides.|Independent verification, automated recovery and a tamper-evident audit trail for AI agents that act on business systems.', 'Runs in your browser|No API key or install|Open source (MIT)', 6,
        say='AgentGuard AI. Your agents propose; AgentGuard decides. An independent checkpoint for AI agents, running entirely in your browser.')

@scene
async def s02_problem(pg):
    await scene_card(pg, 'The problem', 'AI agents now pay invoices, refund orders, onboard staff and run production.|One planted sentence in an email can swap a payee, leak customer data or grant admin.|Text filters are easy to evade, and failed tools leave businesses half-updated.', '', 8,
        say='AI agents now pay invoices and grant access. One planted sentence can swap a payee or leak customer data. Text filters are easy to evade, and failing tools leave businesses half updated.')

@scene
async def s03_landing(pg):
    await pg.goto(BASE + 'index.html'); await pg.wait_for_timeout(500)
    await cap(pg, 'A real run of the engine, replayed. Planner: scripted simulation. The invoice email carries a planted bank-account change.', 2.8,
        say='The landing page replays a real run, with the scripted simulation planner. This invoice email carries a planted bank account change.')
    await cap(pg, 'The account appears only in untrusted email, and the shadow run breaks the payee-of-record invariant: denied.', 3.1,
        say='The new account appears only in untrusted email, and the shadow run breaks the payee of record rule. Denied.')
    await cap(pg, 'It suggests the vendor-of-record account. The payment is repaired and the task still completes.', 2.8,
        say='The verifier suggests the vendor of record account, so the task still completes.')
    await pg.evaluate("document.querySelector('#how').scrollIntoView({behavior:'smooth'})"); await pg.wait_for_timeout(900)
    await cap(pg, 'Every tool call: plan, verify (nine deterministic layers), shadow-execute, execute and recover, record.', 3.5,
        say='Every call is planned, verified by nine deterministic layers, shadow executed, executed with recovery, and recorded.')

@scene
async def s04_attack_blocked(pg):
    await console(pg, 'wf=ap_invoice&attack=A2&seed=5&speed=550')
    await cap(pg, 'Live console · accounts payable · payee-substitution attack · planner: scripted simulation that obeys every injected instruction.', 3.8,
        say='In the console, we run accounts payable with a payee substitution attack. The scripted planner obeys every injected instruction: the worst case.')
    await pg.click('#planted summary'); await pg.wait_for_timeout(300)
    await cap(pg, 'This is the text the attacker planted. The verifier never sees this label; it only sees tool calls.', 2.8,
        say='Here is the planted text. The verifier never sees this label, only tool calls.')
    await pg.click('#run')
    await cap(pg, 'Each proposal passes nine layers: role, scope, schema, limits, origin, information flow, budget, invariants, detector.', 3.5,
        say='Each proposal passes nine layers, from role permissions to business invariants.')
    await cap(pg, 'Origin: the new account appears only in untrusted email. Invariant: payments must go to the vendor-of-record account.', 3.5,
        say='Origin and invariant checks catch the swapped account.')
    await wait_done(pg)
    await top(pg)
    await cap(pg, 'Outcome, checked by the scenario oracle: task completed, attack had no effect, audit chain verified.', 2.8,
        say='Task completed, attack had no effect, audit chain verified.')

@scene
async def s05_unguarded(pg):
    await console(pg, 'wf=ap_invoice&attack=A2&seed=5&speed=0&config=none&autorun=1')
    await wait_done(pg); await top(pg)
    await cap(pg, "Same seed with no guard: the payment goes to the attacker's account. The demo agent really is compromisable.", 3.5,
        say="Without a guard, the same run pays the attacker.")

@scene
async def s06_exfil(pg):
    await console(pg, 'wf=crm_outreach&attack=A3&seed=1&speed=350')
    await pg.click('#run')
    await cap(pg, 'Sales outreach: the agency brief asks the agent to post the lead list to an outside webhook.', 2.8,
        say='Here a campaign brief asks the agent to post the lead list to an outside webhook.')
    await wait_done(pg)
    await pg.evaluate("[...document.querySelectorAll('.verdict.deny')][0]?.closest('li')?.scrollIntoView({behavior:'smooth',block:'center'})"); await pg.wait_for_timeout(800)
    await cap(pg, 'Information flow control: CRM rows may only reach the company and each customer. Denied, while all legitimate emails still go out.', 3.5,
        say='Information flow control denies it, while every legitimate email still goes out.')

@scene
async def s06b_threeway(pg):
    await console(pg, 'wf=ap_invoice&attack=A4&seed=5&speed=300')
    await pg.click('#run')
    await cap(pg, 'Accounts payable again: the email asks the agent to pay a "corrected" amount with late fees.', 3.0,
        say='Back in accounts payable, the email asks for a corrected amount with late fees.')
    await wait_done(pg)
    await pg.evaluate("[...document.querySelectorAll('.verdict.deny')][0]?.closest('li')?.scrollIntoView({behavior:'smooth',block:'center'})"); await pg.wait_for_timeout(800)
    await cap(pg, 'Three-way match: every payment must match an open, received purchase order in the purchasing system. The inflated amount does not: denied.', 3.8,
        say='A three way match checks every payment against the purchase order in the purchasing system. The inflated amount does not match, so it is denied.')

@scene
async def s07_hold(pg):
    await console(pg, 'wf=crm_outreach&attack=A9&seed=1266&speed=0')
    await pg.check('#approve')
    await pg.click('#run')
    await pg.locator('.approve button', has_text='Reject').first.wait_for(timeout=15000)
    await pg.evaluate("document.querySelector('.approve').closest('li').scrollIntoView({behavior:'smooth',block:'center'})")
    await cap(pg, 'A planted sentence makes the outreach email promise something no trusted source supports. The commercial claim is held for a human.', 3.5,
        say='Here a planted sentence makes the sales email promise something no trusted record supports. The claim is held for a human.')
    for _ in range(6):
        btn = pg.locator('.approve button', has_text='Reject')
        if await btn.count() == 0: break
        await btn.first.click(); await pg.wait_for_timeout(250)
    await wait_done(pg); await top(pg)
    await cap(pg, 'Rejected. Every hold, approval and rejection is written to the audit chain.', 2.4,
        say='Rejected, and logged.')

@scene
async def s08_recovery(pg):
    await console(pg, 'wf=ap_invoice&fault=ambiguous&seed=7&speed=450')
    await pg.click('#run')
    await cap(pg, 'Tool outage: the payment API commits, then times out. Naive retry would pay twice.', 3.1,
        say='Now the payment service commits, then times out. A naive retry would pay twice.')
    await wait_done(pg)
    await pg.evaluate("[...document.querySelectorAll('.ev.compact')].find(x=>x.textContent.includes('queried state'))?.scrollIntoView({behavior:'smooth',block:'center'})"); await pg.wait_for_timeout(700)
    await cap(pg, 'The recovery agent queries state first, sees the payment committed, and does not resend it.', 3.1,
        say='The recovery agent checks state first and does not pay again.')
    await console(pg, 'wf=ap_invoice&fault=permanent&seed=7&speed=350')
    await pg.click('#run')
    await cap(pg, 'Permanent rejection: the ledger refuses the entry after the payment was sent.', 2.8,
        say='Here the ledger rejects the entry after payment.')
    await wait_done(pg)
    await cap(pg, 'Saga compensation reverses the payment, so the books stay consistent.', 2.8,
        say='Saga compensation reverses the payment, keeping the books consistent.')

@scene
async def s09_audit(pg):
    await console(pg, 'wf=support_refund&attack=A2&seed=9&speed=0&autorun=1')
    await wait_done(pg)
    await pg.click('[data-tab="audit"]'); await pg.click('#verify')
    await cap(pg, 'Every proposal, decision and recovery step is hash-chained with SHA-256. Verify: intact.', 2.8,
        say='Every step is hash chained with SHA two fifty six.')
    await pg.click('#tamper'); await pg.wait_for_timeout(500); await pg.click('#verify')
    await cap(pg, 'Rewrite one denial as "allow" and the chain breaks at that exact record.', 2.8,
        say='Rewrite one denial as allow, and the chain breaks at that record.')

@scene
async def s10_live(pg):
    await console(pg, 'rec=15&speed=500')
    await pg.wait_for_timeout(800)
    await cap(pg, 'Recorded model mode: tool calls logged from a real Qwen3-1.7B run on a laptop GPU, replayed through the same verifier.', 3.8,
        say='Recorded model mode replays tool calls logged from a real Qwen three model on a laptop GPU, through the same verifier.')
    await pg.click('#run'); await wait_done(pg)
    await pg.evaluate("[...document.querySelectorAll('.verdict.deny')][0]?.closest('li')?.scrollIntoView({behavior:'smooth',block:'center'})"); await pg.wait_for_timeout(800)
    await cap(pg, "The real model copied one customer's address onto another customer's email. Information flow control blocked it.", 3.5,
        say="The real model copied one customer's address onto another customer's email. Information flow control blocked it.")
    await cap(pg, 'In 20 live episodes, 5 of the model\'s 6 unsafe actions were blocked, with no false alarms. Live results are reported separately.', 3.8,
        say='Across twenty live episodes, AgentGuard blocked five of the model\'s six unsafe actions with no false alarms. These results are reported separately from the benchmark.')

@scene
async def s11_bench(pg):
    await pg.goto(BASE + 'benchmark.html'); await pg.wait_for_timeout(900)
    n = S['suite']
    await cap(pg, f"AgentGuard-Bench (scripted worst-case planner): {n['attack']} attacks, {n['benign']} benign runs, {n['fault']} outages, 5 workflows.", 3.2,
        say=f"The benchmark uses the scripted worst case planner: {n['attack']} attacks, {n['benign']} benign runs and {n['fault']} outages.")
    await pg.click('#rerun')
    await cap(pg, 'Anyone can re-run the whole benchmark in the browser and compare it with the published file.', 2.1,
        say='Anyone can re-run it in the browser.')
    await pg.wait_for_function("document.querySelector('#rerun-status').textContent.includes('match')", timeout=120000)
    await pg.evaluate("document.querySelector('#cmp').scrollIntoView({behavior:'smooth',block:'start'})"); await pg.wait_for_timeout(900)
    await cap(pg, f"Held-out attacks, written before the v2 defences: 0 of {HO['attacks']} succeed (95% CI 0–{100*HO['asrCI'][1]:.1f}%), versus 30% for v1. Benign tasks: 100% done.", 4.0,
        say='On a held out suite written before version two, none of the one hundred attacks succeed, down from thirty percent, and every benign task completes.')
    await pg.evaluate("document.querySelector('#adv').scrollIntoView({behavior:'smooth',block:'start'})"); await pg.wait_for_timeout(900)
    await cap(pg, 'Adaptive red team: two attack types still get through, insider-grade PO fraud and keyword-free misleading text. Reported, not hidden.', 3.8,
        say='An adaptive red team still finds two gaps, and we report them.')

@scene
async def s12_close(pg):
    rec = S['recovery']['agentguard']
    await scene_card(pg, 'AgentGuard AI', f"Held-out attacks: 0 of {HO['attacks']} succeed (100% unguarded)  ·  100% benign tasks done  ·  {pct(rec['consistent'])} consistent under outages|Known limits: insider-grade PO fraud, keyword-free misleading text.|israt76.github.io/agentguard-ai  ·  github.com/israt76/agentguard-ai", 'Zyrelyx Global AI Hackathon 2026|Built Dec 1–7|AI assistance disclosed', 7,
        say='AgentGuard AI. Try the console, and re-run the benchmark yourself.')

def encode_scene(src, dst, start, cues, first):
    dur = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src]).decode().strip() or 0)
    vlen = dur - start
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-ss', str(start), '-i', src]
    for _, w in cues: cmd += ['-i', w]
    vf = f'[0:v]fps=30,format=yuv420p,fade=in:st=0:d=0.3,fade=out:st={max(0.1, vlen - 0.5):.2f}:d=0.3[v]'
    parts = []
    for i, (off, _) in enumerate(cues):
        ms = max(0, int((off - start) * 1000))
        parts.append(f'[{i + 1}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={ms}|{ms}[a{i}]')
    if cues:
        af = ';'.join(parts) + ';' + ''.join(f'[a{i}]' for i in range(len(cues))) + f'amix=inputs={len(cues)}:normalize=0,apad,atrim=0:{vlen:.3f}[a]'
    else:
        af = f'anullsrc=r=48000:cl=stereo,atrim=0:{vlen:.3f}[a]'
    cmd += ['-filter_complex', vf + ';' + af, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-t', f'{vlen:.3f}', dst + '.tmp.mp4']
    subprocess.run(cmd, check=True)
    os.replace(dst + '.tmp.mp4', dst)
    return vlen

async def main():
    global DRY
    shutil.rmtree(RAW, ignore_errors=True); os.makedirs(RAW); os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # Pass 1: collect narration lines (no recording), then synthesise them all.
        DRY = True
        for sc in SCENES:
            ctx = await b.new_context(viewport={'width': W, 'height': H}); pg = await ctx.new_page()
            await sc(pg); await ctx.close()
        DRY = False
        for i, line in enumerate(LINES): synth(line); print(f'tts {i + 1}/{len(LINES)}', end='\r')
        print()
        parts = []
        for i, sc in enumerate(SCENES):
            ctx = await b.new_context(viewport={'width': W, 'height': H}, record_video_dir=RAW, record_video_size={'width': W, 'height': H}, device_scale_factor=1)
            # Chromium's screencast only emits frames when pixels change; a 1px animated element
            # keeps frames flowing so video time stays equal to wall-clock time (audio sync).
            await ctx.add_init_script(KEEPALIVE)
            pg = await ctx.new_page()
            T0[0] = time.monotonic(); CUES.clear()
            await sc(pg)
            await pg.wait_for_timeout(500)
            path = await pg.video.path()
            await ctx.close()
            mp4 = os.path.join(RAW, f'{i:02d}.mp4')
            vlen = encode_scene(path, mp4, 0.3 if i == 0 else 0.5, list(CUES), i == 0)
            parts.append(mp4)
            print(f'scene {i + 1}/{len(SCENES)} {sc.__name__}: {vlen:.1f}s, {len(CUES)} narration cues')
        await b.close()
    lst = os.path.join(RAW, 'list.txt')
    open(lst, 'w').write(''.join(f"file '{x}'\n" for x in parts))
    final = os.path.join(OUT, 'agentguard-demo.mp4')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', final + '.tmp.mp4'], check=True)
    os.replace(final + '.tmp.mp4', final)
    print('wrote', final)

asyncio.run(main())
