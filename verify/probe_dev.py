from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium",
                          args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.goto("http://127.0.0.1:5174/calibration/EQ-18", wait_until="networkidle")
    pg.wait_for_selector('[data-testid="calibration-kanban"]', timeout=15000)
    a = pg.evaluate("el => Math.round(el.getBoundingClientRect().top + scrollY)",
                    pg.get_by_test_id("review-entry-OT-18A").first.element_handle())
    btop = pg.evaluate("el => Math.round(el.getBoundingClientRect().top + scrollY)",
                       pg.get_by_test_id("review-entry-OT-18B").first.element_handle())
    count = pg.locator('[data-testid^="row-"]').count() if False else None
    pg.goto("http://127.0.0.1:5174/device", wait_until="networkidle")
    pg.wait_for_selector('[data-testid="eq18-expiry-notice"]', timeout=15000)
    rows = pg.locator('[data-testid^="row-"]').count()
    print(f"DEV board entry tops A={a} B={btop}; device rows={rows}; errors={errs[:3]}")
    assert a <= 900 and btop <= 900 and rows == 66 and not errs
    print("DEV SMOKE OK")
    b.close()
