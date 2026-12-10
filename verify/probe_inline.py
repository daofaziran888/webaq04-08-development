from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:4173"
OLD = "CAL-EQ18-20251120"
NEW = "CAL-EQ18-20261208"
fails = []

def check(name, cond, detail=""):
    print(("PASS" if cond else "FAIL"), name, detail)
    if not cond:
        fails.append(name)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium",
                          args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"])

    # 直接打开 OT-18A 复查页（全新上下文，未在看板登记）
    ctx = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
    pg = ctx.new_page()
    pg.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
    pg.get_by_test_id("credential-snapshot").wait_for(state="visible")
    check("未登记时显示内联凭据登记", pg.get_by_test_id("review-cred-input").is_visible())
    pg.get_by_test_id("review-cred-old").click()
    check("快捷旧凭据填入", pg.get_by_test_id("review-cred-input").input_value() == OLD)
    pg.get_by_test_id("review-cred-save").click()
    pg.wait_for_timeout(300)
    snap = pg.get_by_test_id("snapshot-credential-code").inner_text()
    check("内联登记后快照显示旧凭据", OLD in snap, snap)
    pg.get_by_test_id("create-review-btn").wait_for(state="visible", timeout=5000)
    check("过期判定后出现发起复查按钮", True)
    pg.get_by_test_id("create-review-btn").click()
    pg.wait_for_selector('[data-testid="takeover-btn"]', timeout=5000)
    check("发起后出现接手表单", pg.get_by_test_id("tester-name").is_visible())
    ctx.close()

    # 直接打开 OT-18B，内联登记新凭据 → 无需复查面板
    ctx2 = b.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
    pb = ctx2.new_page()
    pb.goto(f"{BASE}/ot-review/OT-18B", wait_until="domcontentloaded")
    pb.get_by_test_id("review-cred-new").click()
    pb.get_by_test_id("review-cred-save").click()
    pb.wait_for_selector('[data-testid="no-review-panel"]', timeout=5000)
    status = pb.get_by_test_id("review-status").inner_text()
    check("OT-18B 内联登记新凭据后判定无需复查", "无需复查" in status, status)
    att = pb.get_by_test_id("original-attenuation").inner_text()
    check("OT-18B 读数可见", "0.24" in att, att)
    ctx2.close()
    b.close()

print("inline-path failures:", fails)
raise SystemExit(1 if fails else 0)
