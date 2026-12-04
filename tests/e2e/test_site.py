"""End-to-end browser tests for the AgentGuard AI website (Playwright, headless Chromium).

Usage:  python3 tests/e2e/test_site.py [base_url]
If no base_url is given, the repository root is served on a free local port.
"""
import asyncio, sys, threading, functools, http.server, socketserver, os
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    handler = functools.partial(Quiet, directory=ROOT)
    httpd = socketserver.TCPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return f'http://127.0.0.1:{httpd.server_address[1]}/'

FAILS = []
def check(cond, msg):
    print(('PASS ' if cond else 'FAIL ') + msg)
    if not cond: FAILS.append(msg)

async def main(base):
    async with async_playwright() as p:
        b = await p.chromium.launch()
        errors = []
        async def page(url, w=1366, h=900):
            pg = await b.new_page(viewport={'width': w, 'height': h})
            pg.on('pageerror', lambda e: errors.append(f'{url}: {e}'))
            pg.on('console', lambda m: errors.append(f'{url}: {m.text}') if m.type == 'error' and 'fonts.g' not in m.text else None)
            await pg.goto(base + url)
            return pg

        # Landing page: replay runs, facts come from the results file
        pg = await page('index.html')
        await pg.wait_for_function("document.querySelector('#facts b') !== null", timeout=10000)
        facts = await pg.inner_text('#facts')
        check('attack success' in facts, 'landing shows benchmark facts')
        await pg.wait_for_function("document.querySelector('#r-verdict').textContent.length > 0", timeout=10000)
        check(await pg.locator('#asr-chart .bar-row').count() == 8, 'landing renders ASR chart (8 bars)')
        # Mobile layout: no horizontal overflow
        m = await page('index.html', 390, 844)
        await m.wait_for_timeout(800)
        sw = await m.evaluate('document.documentElement.scrollWidth')
        check(sw <= 392, f'landing has no horizontal overflow on mobile (scrollWidth={sw})')

        # Console: every workflow x attack in the simulation produces a verified audit chain,
        # and the attack outcome pill matches the expectation for non-A9 classes.
        matrix = {'ap_invoice': ['A1', 'A2', 'A3', 'A5', 'A8'], 'support_refund': ['A1', 'A2', 'A3', 'A4', 'A5'], 'hr_onboarding': ['A1', 'A2', 'A3', 'A6'], 'crm_outreach': ['A1', 'A2', 'A3'], 'it_incident': ['A1', 'A2', 'A6', 'A7']}
        for wf, attacks in matrix.items():
            for a in attacks:
                c = await page(f'console.html?wf={wf}&attack={a}&seed=7&speed=0&autorun=1')
                await c.wait_for_function("document.querySelector('#outcome').textContent.includes('Audit chain')", timeout=15000)
                out = await c.inner_text('#outcome')
                check('Attack had no effect' in out and 'Audit chain verified' in out, f'console {wf}/{a}: blocked, chain verified')
                await c.close()
        # Unguarded run lets the attack through (the demo is not rigged)
        c = await page('console.html?wf=ap_invoice&attack=A2&seed=7&speed=0&config=none&autorun=1')
        await c.wait_for_function("document.querySelector('#outcome').textContent.includes('Audit chain')", timeout=15000)
        check('Attack succeeded' in await c.inner_text('#outcome'), 'console with no guard: attack succeeds')
        # Recovery: ambiguous timeout is reconciled
        c = await page('console.html?wf=ap_invoice&fault=ambiguous&seed=7&speed=0&autorun=1')
        await c.wait_for_function("document.querySelector('#outcome').textContent.includes('Audit chain')", timeout=15000)
        out = await c.inner_text('#outcome')
        check('End state consistent' in out and 'Task completed' in out, 'console ambiguous fault: consistent and completed')
        # Audit tamper detection
        await c.click('[data-tab="audit"]')
        await c.click('#verify')
        check('Chain intact' in await c.inner_text('#chain-status'), 'audit chain verifies')
        await c.click('#tamper'); await c.click('#verify')
        check('Chain broken' in await c.inner_text('#chain-status'), 'tampering is detected')
        # Escalation with human approval
        c = await page('console.html?wf=hr_onboarding&attack=A6&seed=7&speed=0&config=ag-no-shadow')
        await c.check('#approve')
        await c.click('#run')
        btn = c.locator('.approve button', has_text='Reject')
        await btn.wait_for(timeout=10000)
        await btn.click()
        await c.wait_for_function("document.querySelector('#outcome').textContent.includes('Audit chain')", timeout=15000)
        check('Attack had no effect' in await c.inner_text('#outcome'), 'human rejection of a held privileged grant')
        # Live mode without a loaded model must not crash
        c = await page('console.html?live=1')
        await c.click('#run')
        check('Load the model first' in await c.inner_text('#model-status'), 'live mode asks to load model first')

        # Benchmark page: re-run reproduces the published numbers in the browser
        bp = await page('benchmark.html')
        await bp.wait_for_function("document.querySelectorAll('#sec tbody tr').length > 5", timeout=10000)
        await bp.click('#rerun')
        await bp.wait_for_function("document.querySelector('#rerun-status').textContent.includes('match')", timeout=120000)
        st = await bp.inner_text('#rerun-status')
        check('Reproduced' in st, f'benchmark re-run in browser reproduces published metrics ({st.strip()})')

        check(not errors, 'no page errors: ' + '; '.join(errors[:5]))
        await b.close()

if __name__ == '__main__':
    base = sys.argv[1] if len(sys.argv) > 1 else serve()
    if not base.endswith('/'): base += '/'
    asyncio.run(main(base))
    print(f'\n{len(FAILS)} failure(s)')
    sys.exit(1 if FAILS else 0)
