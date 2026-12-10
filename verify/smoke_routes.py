from playwright.sync_api import sync_playwright

routes = [
    "/",
    "/cross-module",
    "/calibration",
    "/calibration/EQ-18",
    "/device",
    "/ot",
    "/ot-review/OT-18A",
    "/ot-review/OT-18B",
    "/review/OT-18A",
    "/ot/OT-18A",
    "/handover",
    "/no-such-route-xyz",
    "/desk.html",
]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium",
                          args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
    pg = ctx.new_page()
    bad = []
    pg.on("pageerror", lambda e: bad.append(str(e)))
    for r in routes:
        resp = pg.goto("http://127.0.0.1:4173" + r, wait_until="domcontentloaded")
        pg.wait_for_timeout(350)
        title = pg.title()
        app_html_len = pg.evaluate("() => document.getElementById('app')?.innerHTML.length || 0")
        body_text_len = pg.evaluate("() => document.body.innerText.length")
        print(f"{r:28s} HTTP {resp.status if resp else '?'} app={app_html_len:6d} text={body_text_len:5d} title={title}")
    print("pageerrors:", bad)
    b.close()
