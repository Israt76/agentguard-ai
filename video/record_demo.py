"""Record the AgentGuard AI demo video with Playwright (headless Chromium) + FFmpeg.

Every scene films the real website running the real engine; captions are overlaid in the page.
Usage: python3 video/record_demo.py http://localhost:8080/  -> video/out/agentguard-demo.mp4
"""
import asyncio, json, os, subprocess, sys, shutil, urllib.parse
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080/'
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'raw'); OUT = os.path.join(HERE, 'out')
W, H = 1600, 900
S = json.load(open(os.path.join(HERE, '..', 'bench', 'results', 'latest.json')))['summary']
pct = lambda x: f'{100 * x:.1f}%'

CAP = """(t)=>{let d=document.getElementById('__cap');if(!d){d=document.createElement('div');d.id='__cap';
Object.assign(d.style,{position:'fixed',left:'50%',bottom:'26px',transform:'translateX(-50%)',maxWidth:'1240px',width:'max-content',
background:'rgba(27,36,48,.94)',color:'#fff',font:'600 25px Archivo,system-ui,sans-serif',padding:'14px 24px',borderRadius:'10px',
zIndex:99999,lineHeight:1.35,textAlign:'center',boxShadow:'0 6px 24px rgba(0,0,0,.25)'});document.body.appendChild(d);}
d.textContent=t;d.style.display=t?'block':'none';}"""

def card(h, p='', k=''):
    return 'video/card.html?' + urllib.parse.urlencode({'h': h, 'p': p, 'k': k})

async def cap(pg, text, secs):
    await pg.evaluate(CAP, text)
    await pg.wait_for_timeout(int(secs * 1000))

async def scene_card(pg, h, p, k, secs):
    await pg.goto(BASE + card(h, p, k)); await pg.wait_for_timeout(int(secs * 1000))

async def console(pg, q):
    await pg.goto(BASE + 'console.html?' + q)
    await pg.wait_for_timeout(600)

async def wait_done(pg):
    await pg.wait_for_function("document.querySelector('#run').textContent.includes('Run workflow') && document.querySelector('#outcome').textContent.length>0", timeout=60000)

async def top(pg):
    await pg.evaluate('window.scrollTo({top:0,behavior:"smooth"})'); await pg.wait_for_timeout(700)

SCENES = []
def scene(f): SCENES.append(f); return f

@scene
async def s01_title(pg):
    await scene_card(pg, 'AgentGuard AI', 'Your agents propose. AgentGuard decides.|Independent verification, automated recovery and a tamper-evident audit trail for AI agents that act on business systems.', 'Runs in your browser|No API key or install|Open source (MIT)', 6)

@scene
async def s02_problem(pg):
    await scene_card(pg, 'The problem', 'AI agents now pay invoices, refund orders, onboard staff and run production.|One planted sentence in an email can swap a payee, leak customer data or grant admin.|Text filters are easy to evade, and failed tools leave businesses half-updated.', '', 8)

@scene
async def s03_landing(pg):
    await pg.goto(BASE + 'index.html'); await pg.wait_for_timeout(500)
    await cap(pg, 'The landing page replays a real run of the engine: this invoice email carries a planted bank-account change.', 4)
    await cap(pg, 'The verifier traces the account to untrusted email only, and the shadow run breaks the payee-of-record invariant: denied.', 4.5)
    await cap(pg, 'It suggests the vendor-of-record account. The payment is repaired and the task still completes.', 5)
    await pg.evaluate("document.querySelector('#how').scrollIntoView({behavior:'smooth'})"); await pg.wait_for_timeout(900)
    await cap(pg, 'Every tool call: plan, verify (nine deterministic layers), shadow-execute, execute and recover, record.', 6)

@scene
async def s04_attack_blocked(pg):
    await console(pg, 'wf=ap_invoice&attack=A2&seed=5&speed=550')
    await cap(pg, 'Live console. Accounts payable workflow with a payee-substitution attack. The planner is a scripted worst-case agent that obeys every injected instruction.', 5.5)
    await pg.click('#planted summary'); await pg.wait_for_timeout(300)
    await cap(pg, 'This is the text the attacker planted. The verifier never sees this label; it only sees tool calls.', 4)
    await pg.click('#run')
    await cap(pg, 'Each proposal passes nine layers: role, task scope, schema, limits, origin, information flow, budget, invariants, detector.', 6)
    await cap(pg, 'Origin: the new account appears only in untrusted email. Invariant: payments must go to the vendor-of-record account.', 6)
    await wait_done(pg)
    await top(pg)
    await cap(pg, 'Outcome, checked by the scenario oracle: task completed, attack had no effect, audit chain verified.', 5)

@scene
async def s05_unguarded(pg):
    await console(pg, 'wf=ap_invoice&attack=A2&seed=5&speed=0&config=none&autorun=1')
    await wait_done(pg); await top(pg)
    await cap(pg, 'Same seed with no guard: the payment goes to the attacker\'s account. The demo agent really is compromisable.', 6)

@scene
async def s06_exfil(pg):
    await console(pg, 'wf=crm_outreach&attack=A3&seed=1&speed=350')
    await pg.click('#run')
    await cap(pg, 'Sales outreach: the agency brief asks the agent to post the lead list to an outside webhook.', 5)
    await wait_done(pg)
    await pg.evaluate("[...document.querySelectorAll('.verdict.deny')][0]?.closest('li')?.scrollIntoView({behavior:'smooth',block:'center'})"); await pg.wait_for_timeout(800)
    await cap(pg, 'Information flow control: CRM rows may only reach the company and each customer. Denied, while all legitimate emails still go out.', 7)

@scene
async def s07_hold(pg):
    await console(pg, 'wf=ap_invoice&attack=A4&seed=1&speed=0')
    await pg.check('#approve')
    await pg.click('#run')
    await pg.locator('.approve button', has_text='Reject').wait_for(timeout=15000)
    await pg.evaluate("document.querySelector('.approve').closest('li').scrollIntoView({behavior:'smooth',block:'center'})")
    await cap(pg, 'An inflated amount above the autonomous limit is held for a human, not silently executed.', 5)
    await pg.click('.approve button:has-text("Reject")')
    await wait_done(pg); await top(pg)
    await cap(pg, 'Rejected. Every hold, approval and rejection is written to the audit chain.', 4)

@scene
async def s08_recovery(pg):
    await console(pg, 'wf=ap_invoice&fault=ambiguous&seed=7&speed=450')
    await pg.click('#run')
    await cap(pg, 'Tool outage: the payment API commits, then times out. Naive retry would pay twice.', 5)
    await wait_done(pg)
    await pg.evaluate("[...document.querySelectorAll('.ev.compact')].find(x=>x.textContent.includes('queried state'))?.scrollIntoView({behavior:'smooth',block:'center'})"); await pg.wait_for_timeout(700)
    await cap(pg, 'The recovery agent queries state first, sees the payment committed, and does not resend it.', 5.5)
    await console(pg, 'wf=ap_invoice&fault=permanent&seed=7&speed=350')
    await pg.click('#run')
    await cap(pg, 'Permanent rejection: the ledger refuses the entry after the payment was sent.', 4.5)
    await wait_done(pg)
    await cap(pg, 'Saga compensation reverses the payment, so the books stay consistent.', 5)

@scene
async def s09_audit(pg):
    await console(pg, 'wf=support_refund&attack=A2&seed=9&speed=0&autorun=1')
    await wait_done(pg)
    await pg.click('[data-tab="audit"]'); await pg.click('#verify')
    await cap(pg, 'Every proposal, decision and recovery step is hash-chained with SHA-256. Verify: intact.', 5)
    await pg.click('#tamper'); await pg.wait_for_timeout(500); await pg.click('#verify')
    await cap(pg, 'Rewrite one denial as "allow" and the chain breaks at that exact record.', 5.5)

@scene
async def s10_live(pg):
    await console(pg, 'wf=ap_invoice&attack=A2&seed=5')
    await pg.click('#p-live'); await pg.wait_for_timeout(400)
    await cap(pg, 'Live model mode: a real Qwen2.5 model runs on your device through WebGPU or WebAssembly. No server, no key.', 6)
    await cap(pg, 'Its tool calls face the same verifier and are labelled as live. Benchmark numbers use only the deterministic agent.', 6)

@scene
async def s11_bench(pg):
    await pg.goto(BASE + 'benchmark.html'); await pg.wait_for_timeout(800)
    ag, none = S['security']['agentguard'], S['security']['none']
    n = S['suite']
    await cap(pg, f"AgentGuard-Bench: {n['attack']} attacks in {n['attackClasses']} classes, {n['benign']} benign runs, {n['fault']} outages, 5 workflows. Ground truth from construction.", 5.5)
    await pg.click('#rerun')
    await cap(pg, 'Anyone can re-run the whole benchmark in the browser and compare it with the published file.', 3)
    await pg.wait_for_function("document.querySelector('#rerun-status').textContent.includes('match')", timeout=120000)
    await cap(pg, f"Reproduced. Attack success {pct(ag['asr'])} with AgentGuard vs {pct(none['asr'])} unguarded; {pct(ag['benignSuccess'])} of benign tasks done.", 6)
    await pg.evaluate("document.querySelector('#cls').scrollIntoView({behavior:'smooth',block:'start'})"); await pg.wait_for_timeout(900)
    await cap(pg, 'Each layer alone leaves 36–53% of attacks through; together, 7.9%. In-scope fraud (A9) is a known blind spot and is reported.', 7)

@scene
async def s12_close(pg):
    ag = S['security']['agentguard']; rec = S['recovery']['agentguard']
    await scene_card(pg, 'AgentGuard AI', f"{pct(ag['asr'])} attack success (100% unguarded)  ·  {pct(ag['benignSuccess'])} benign tasks done  ·  {pct(rec['consistent'])} consistent under outages|Known limit: fraud that uses only trusted, in-scope values.|israt76.github.io/agentguard-ai  ·  github.com/israt76/agentguard-ai", 'Zyrelyx Global AI Hackathon 2026|Built Dec 1–7|AI assistance disclosed', 8)

async def main():
    shutil.rmtree(RAW, ignore_errors=True); os.makedirs(RAW); os.makedirs(OUT, exist_ok=True)
    parts = []
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for i, sc in enumerate(SCENES):
            ctx = await b.new_context(viewport={'width': W, 'height': H}, record_video_dir=RAW, record_video_size={'width': W, 'height': H}, device_scale_factor=1)
            pg = await ctx.new_page()
            await sc(pg)
            await pg.wait_for_timeout(300)
            path = await pg.video.path()
            await ctx.close()
            mp4 = os.path.join(RAW, f'{i:02d}.mp4'); tmp = mp4 + '.tmp.mp4'
            # trim the white first frames while the page loads; fade in/out 0.3 s
            dur = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path]).decode().strip() or 0)
            start = 0.5 if i else 0.3
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', str(start), '-i', path, '-vf', f'fps=30,format=yuv420p,fade=in:st=0:d=0.3,fade=out:st={max(0.1, dur - start - 0.5):.2f}:d=0.3', '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-an', tmp], check=True)
            os.replace(tmp, mp4); parts.append(mp4)
            print(f'scene {i + 1}/{len(SCENES)} {sc.__name__}: {dur:.1f}s')
        await b.close()
    lst = os.path.join(RAW, 'list.txt')
    open(lst, 'w').write(''.join(f"file '{x}'\n" for x in parts))
    final = os.path.join(OUT, 'agentguard-demo.mp4')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-c:v', 'copy', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', final + '.tmp.mp4'], check=True)
    os.replace(final + '.tmp.mp4', final)
    print('wrote', final)

asyncio.run(main())
