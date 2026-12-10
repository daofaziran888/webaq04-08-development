from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:4173"

def top(pg, tid):
    h = pg.get_by_test_id(tid).first.element_handle()
    return pg.evaluate("el => Math.round(el.getBoundingClientRect().top + window.scrollY)", h)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium",
                          args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
    pg = ctx.new_page()
    pg.goto(f"{BASE}/calibration/EQ-18", wait_until="domcontentloaded")
    pg.get_by_test_id("calibration-kanban").wait_for()
    pg.evaluate("window.scrollTo(0,0)")
    print("INITIAL")
    for tid in ["review-entry-OT-18A", "review-entry-OT-18B", "reg-title-OT-18A", "reg-title-OT-18B",
                "measure-card-OT-18A", "measure-card-OT-18B", "card-status-OT-18A", "card-status-OT-18B"]:
        try:
            print(f"  {tid:28s} top={top(pg, tid)}")
        except Exception as e:
            print(f"  {tid:28s} missing")
    # 批量登记
    pg.get_by_test_id("select-OT-18A").check()
    pg.get_by_test_id("select-OT-18B").check()
    pg.get_by_test_id("register-selected-open").click()
    pg.get_by_test_id("credential-modal").wait_for()
    pg.get_by_test_id("cred-quick-old-OT-18A").click()
    pg.get_by_test_id("cred-quick-new-OT-18B").click()
    pg.get_by_test_id("cred-save").click()
    pg.get_by_test_id("credential-modal").wait_for(state="hidden")
    pg.wait_for_timeout(400)
    pg.evaluate("window.scrollTo(0,0)")
    print("AFTER REGISTRATION")
    for tid in ["review-entry-OT-18A", "review-entry-OT-18B", "reg-title-OT-18A", "reg-title-OT-18B",
                "measure-card-OT-18A", "measure-card-OT-18B", "card-status-OT-18A", "card-status-OT-18B",
                "card-primary-OT-18A"]:
        try:
            print(f"  {tid:28s} top={top(pg, tid)}")
        except Exception:
            print(f"  {tid:28s} missing")
    # 发起复查后
    pg.get_by_test_id("card-primary-OT-18A").click()
    pg.wait_for_timeout(400)
    pg.evaluate("window.scrollTo(0,0)")
    print("AFTER INITIATE")
    for tid in ["review-entry-OT-18A", "review-entry-OT-18B", "reg-title-OT-18A", "card-status-OT-18A"]:
        try:
            print(f"  {tid:28s} top={top(pg, tid)}")
        except Exception:
            print(f"  {tid:28s} missing")
    b.close()
