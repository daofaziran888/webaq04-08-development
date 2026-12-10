from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium",
                          args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
    pg = ctx.new_page()
    errors = []
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.goto("http://127.0.0.1:4173/calibration/EQ-18", wait_until="networkidle")
    pg.evaluate("window.scrollTo(0,0)")
    pg.wait_for_timeout(500)
    pg.screenshot(path="/workspace/verify/shots/probe-board.png")
    # what is the first element under y=0..40 at x=10?
    print("top elements:", pg.evaluate("""() => {
      const out = [];
      for (const y of [4, 14, 26]) {
        const el = document.elementFromPoint(195, y);
        out.push({y, tag: el?.tagName, cls: el?.className, text: (el?.textContent||'').slice(0,40)});
      }
      return out;
    }"""))
    for tid in ["review-entry-OT-18A", "review-entry-OT-18B"]:
        loc = pg.get_by_test_id(tid).first
        print(tid, pg.evaluate("el => { const r=el.getBoundingClientRect(); return {top: Math.round(r.top+scrollY), h: Math.round(r.height), w: Math.round(r.width)} }", loc.element_handle()))
    print("console errors:", errors[:5])
    pg.screenshot(path="/workspace/verify/shots/probe-board-full.png", full_page=True)
    b.close()
