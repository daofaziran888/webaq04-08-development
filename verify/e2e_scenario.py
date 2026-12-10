#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
EQ-18 校准影响复查 —— 端到端场景自检（390x844 Chromium / 生产构建）。
覆盖任务描述的全部关键链路：
  66 份台账 / 9329 基线观测 / EQ-18 详情入口 <=900px
  按登记号登记 OT-18A、OT-18B 凭据 / 仅过期批次生成待办 / OT-18B 合规可查
  补校更正不改变旧凭据快照 / 双测试员并发唯一接手 / 已确认历史复测可查
  受理后关页 + 另页更正 + 下一位测试员重开继续且不产生第二笔接手
"""
import json
import re
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:4173"
CHROMIUM = "/usr/bin/chromium"
OLD = "CAL-EQ18-20251120"
NEW = "CAL-EQ18-20261208"
SHOT_DIR = Path("/workspace/verify/shots")
SHOT_DIR.mkdir(parents=True, exist_ok=True)

failures = []
checks = 0


def check(name, cond, detail=""):
    global checks
    checks += 1
    status = "PASS" if cond else "FAIL"
    print(f"[{status}] {name}" + (f" — {detail}" if detail else ""))
    if not cond:
        failures.append((name, detail))


def doc_top(locator):
    return locator.evaluate(
        "el => { const r = el.getBoundingClientRect(); return Math.round(r.top + window.scrollY); }"
    )


def wait_testid(page, tid, timeout=8000):
    loc = page.get_by_test_id(tid)
    loc.wait_for(state="visible", timeout=timeout)
    return loc


def setup_credentials_and_review(page):
    """看板上勾选 OT-18A/OT-18B，批量登记凭据，并为 OT-18A 发起复查。"""
    page.goto(f"{BASE}/calibration/EQ-18", wait_until="domcontentloaded")
    wait_testid(page, "calibration-kanban")
    page.get_by_test_id("select-OT-18A").check()
    page.get_by_test_id("select-OT-18B").check()
    page.get_by_test_id("register-selected-open").click()
    wait_testid(page, "credential-modal")
    page.get_by_test_id("cred-quick-old-OT-18A").click()
    page.get_by_test_id("cred-quick-new-OT-18B").click()
    page.get_by_test_id("cred-save").click()
    page.get_by_test_id("credential-modal").wait_for(state="hidden", timeout=8000)
    msg = page.get_by_test_id("cal-message").inner_text()
    check("批量登记两笔凭据成功提示", "已按登记编号登记 OT-18A、OT-18B" in msg, msg)
    a_disp = page.get_by_test_id("credential-display-OT-18A").inner_text()
    b_disp = page.get_by_test_id("credential-display-OT-18B").inner_text()
    check("OT-18A 显示旧凭据", OLD in a_disp, a_disp.replace("\n", " "))
    check("OT-18B 显示新补校凭据", NEW in b_disp, b_disp.replace("\n", " "))
    # 卡片归入对应校准批次列
    lane_old = page.get_by_test_id("lane-cred_CAL-EQ18-20251120")
    lane_new = page.get_by_test_id("lane-cred_CAL-EQ18-20261208")
    check("OT-18A 归入旧过期校准列", lane_old.get_by_test_id("measure-card-OT-18A").count() == 1)
    check("OT-18B 归入12月8日补校列", lane_new.get_by_test_id("measure-card-OT-18B").count() == 1)
    # 发起 OT-18A 复查
    page.get_by_test_id("card-primary-OT-18A").click()
    page.wait_for_timeout(300)
    msg2 = page.get_by_test_id("cal-message").inner_text()
    check("发起 OT-18A 复查", "已为 OT-18A 生成光时域测试工作台复查待办" in msg2, msg2)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=CHROMIUM,
            args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
        )

        # ============================================================
        # 场景一：基线观测 + 布局 + 凭据快照 + 更正同到 + 接手确认
        # ============================================================
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
        page = ctx.new_page()
        page.on("console", lambda m: print("  [console]", m.type, m.text[:200]) if m.type == "error" else None)
        page.on("pageerror", lambda e: print("  [pageerror]", str(e)[:300]))

        # --- 66 份仪器台账 + EQ-18 过期提示的页首距离（基线观测） ---
        page.goto(f"{BASE}/device", wait_until="domcontentloaded")
        wait_testid(page, "eq18-expiry-notice")
        row_count = page.locator('[data-testid^="row-"]').count()
        check("仪器台账演示数据为 66 份", row_count == 66, f"rows={row_count}")
        foot = page.locator(".page-foot").first.inner_text()
        check("台账页脚显示共 66 条", "共 66 条仪器台账记录" in foot, foot.replace("\n", " "))
        off_9329 = doc_top(page.get_by_test_id("eq18-expiry-notice"))
        print(f"  观测：/device 上 EQ-18 过期提示距页首 {off_9329}px（任务基线描述为 9329px）")
        page.screenshot(path=str(SHOT_DIR / "01-device-eq18.png"), full_page=False)

        # --- 初始光时域测试没有 EQ-18 复查条目 ---
        page.goto(f"{BASE}/ot", wait_until="domcontentloaded")
        wait_testid(page, "ot-review-panel")
        check("初始 OT 工作台无 OT-18A 待办", page.get_by_test_id("todo-OT-18A").count() == 0)
        check("初始 OT 工作台显示空待办说明", page.get_by_test_id("todo-empty").is_visible())

        # --- 打开 EQ-18 看板：两批复查入口 <= 900px ---
        page.goto(f"{BASE}/calibration/EQ-18", wait_until="domcontentloaded")
        wait_testid(page, "calibration-kanban")
        page.evaluate("window.scrollTo(0,0)")
        top_a = doc_top(page.get_by_test_id("review-entry-OT-18A").first)
        top_b = doc_top(page.get_by_test_id("review-entry-OT-18B").first)
        print(f"  观测：EQ-18 看板顶部入口距页首 OT-18A={top_a}px OT-18B={top_b}px")
        check("OT-18A 复查入口距页首 <= 900px", top_a <= 900, f"top={top_a}")
        check("OT-18B 复查入口距页首 <= 900px", top_b <= 900, f"top={top_b}")
        page.screenshot(path=str(SHOT_DIR / "02-eq18-board-initial.png"))

        # --- 台账员登记两笔凭据并发起复查 ---
        setup_credentials_and_review(page)
        page.screenshot(path=str(SHOT_DIR / "03-board-registered.png"))
        top_a2 = doc_top(page.get_by_test_id("review-entry-OT-18A").first)
        top_b2 = doc_top(page.get_by_test_id("review-entry-OT-18B").first)
        check("登记后入口仍 <= 900px(A)", top_a2 <= 900, f"top={top_a2}")
        check("登记后入口仍 <= 900px(B)", top_b2 <= 900, f"top={top_b2}")

        # --- OT 工作台：只有 OT-18A 待办，OT-18B 合规 ---
        page.goto(f"{BASE}/ot", wait_until="domcontentloaded")
        wait_testid(page, "todo-OT-18A")
        todo_a_text = page.get_by_test_id("todo-OT-18A").inner_text()
        check("OT 工作台生成 OT-18A 复查待办", "OT-18A" in todo_a_text and OLD in todo_a_text, todo_a_text.replace("\n", " "))
        check("OT 工作台不生成 OT-18B 待办", page.get_by_test_id("todo-OT-18B").count() == 0)
        check("合规列表含 OT-18B", page.get_by_test_id("compliant-entry-OT-18B").count() == 1)
        page.screenshot(path=str(SHOT_DIR / "04-ot-workbench-todo.png"))

        # --- OT-18B 复查页：无需复查 + 合规读数 ---
        page.goto(f"{BASE}/ot-review/OT-18B", wait_until="domcontentloaded")
        wait_testid(page, "no-review-panel")
        b_status = page.get_by_test_id("review-status").inner_text()
        check("OT-18B 判定无需复查", "无需复查" in b_status, b_status)
        b_snap = page.get_by_test_id("snapshot-credential-code").inner_text()
        check("OT-18B 快照为新凭据", NEW in b_snap, b_snap)
        b_att = page.get_by_test_id("original-attenuation").inner_text()
        check("OT-18B 合规读数 0.24 可查验", "0.24" in b_att, b_att)
        page.get_by_test_id("verify-reading-link").click()
        page.wait_for_url(re.compile(r".*/ot\?reg=OT-18B"), timeout=8000)
        page.wait_for_selector('[data-testid="row-5"]', timeout=8000)
        filter_val = page.get_by_test_id("filter-登记编号").input_value()
        row5_text = page.get_by_test_id("row-5").inner_text()
        check("按原登记号过滤出 OT-18B 行", filter_val == "OT-18B", f"filter={filter_val}")
        check("OT-18B 行读数与新凭据可见", "0.24" in row5_text and NEW in row5_text, row5_text.replace("\n", " ")[:200])

        # --- OT-18A 复查页：补校更正与接手同到，快照仍是旧凭据 ---
        page.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
        wait_testid(page, "credential-snapshot")
        snap_before = page.get_by_test_id("snapshot-credential-code").inner_text()
        check("OT-18A 发起后快照仍是旧凭据", OLD in snap_before, snap_before)

        # 补校员另页更正 EQ-18 当前校准
        corr_page = ctx.new_page()
        corr_page.goto(f"{BASE}/calibration/EQ-18", wait_until="domcontentloaded")
        wait_testid(corr_page, "correct-calibration-open")
        corr_page.get_by_test_id("correct-calibration-open").click()
        wait_testid(corr_page, "correct-modal")
        corr_cred = corr_page.get_by_test_id("correct-credential").input_value()
        corr_date = corr_page.get_by_test_id("correct-date").input_value()
        check("更正弹窗预填补校新凭据/日期", corr_cred == NEW and corr_date == "2026-12-08", f"{corr_cred} {corr_date}")
        corr_page.get_by_test_id("correct-save").click()
        corr_page.get_by_test_id("correct-modal").wait_for(state="hidden", timeout=8000)
        corr_page.wait_for_selector('[data-testid="last-correction"]', timeout=8000)
        check("另页更正成功并留痕", NEW in corr_page.get_by_test_id("last-correction").inner_text())
        corr_page.close()

        # 工作台按原登记号重新打开
        page.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
        wait_testid(page, "credential-snapshot")
        snap_after = page.get_by_test_id("snapshot-credential-code").inner_text()
        cur_cred = page.get_by_test_id("current-device-credential").inner_text()
        check("补校更正后 OT-18A 快照仍是旧凭据", OLD in snap_after and NEW not in snap_after, snap_after)
        check("仪器当前凭据已更正为新凭据", NEW in cur_cred, cur_cred.replace("\n", " "))
        check("页面提示快照不被更正改写", page.get_by_test_id("snapshot-lock-note").is_visible())

        # 测试员甲实际接手并完成复测确认
        page.get_by_test_id("tester-name").fill("测试员甲")
        page.get_by_test_id("takeover-btn").click()
        page.wait_for_selector('[data-testid="original-tester"]', timeout=8000)
        owner1 = page.get_by_test_id("original-tester").inner_text()
        check("测试员甲接手受理", owner1 == "测试员甲", owner1)
        page.get_by_test_id("confirm-retest-btn").click()
        page.wait_for_selector('[data-testid="retest-result"]', timeout=8000)
        rt_tester = page.get_by_test_id("retest-tester").inner_text()
        check("复测确认完成（历史复测）", rt_tester == "测试员甲", rt_tester)
        status_text = page.get_by_test_id("review-status").inner_text()
        check("复查状态为已确认", "已确认" in status_text, status_text)
        page.goto(f"{BASE}/ot", wait_until="domcontentloaded")
        wait_testid(page, "history-review-OT-18A")
        check("OT 工作台历史列表可按原登记号查到 OT-18A", page.get_by_test_id("history-review-OT-18A").is_visible())
        page.screenshot(path=str(SHOT_DIR / "05-confirmed-history.png"))
        ctx.close()

        # ============================================================
        # 场景二：两个测试员并发只留一个有效接手 + 历史可查
        # ============================================================
        ctx2 = browser.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
        setup = ctx2.new_page()
        setup_credentials_and_review(setup)
        setup.close()

        p1 = ctx2.new_page()
        p2 = ctx2.new_page()
        p1.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
        p2.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
        wait_testid(p1, "takeover-btn")
        wait_testid(p2, "takeover-btn")
        p1.get_by_test_id("tester-name").fill("测试员甲")
        p2.get_by_test_id("tester-name").fill("测试员乙")
        # 近乎同时发起接手
        p1.get_by_test_id("takeover-btn").click()
        p2.get_by_test_id("takeover-btn").click()
        # 等待两次争抢都落盘（审计请求数 = 2）
        p1.wait_for_function(
            "() => { const m = JSON.parse(localStorage.getItem('fiber-patrol-desk:calibration-reviews-v1') || '{}');"
            " const c = m['OT-18A']; return c && c.takeoverAttempts && c.takeoverAttempts.length === 2; }",
            timeout=10000,
        )
        reviews_raw = p1.evaluate(
            "() => JSON.parse(localStorage.getItem('fiber-patrol-desk:calibration-reviews-v1') || '{}')"
        )
        case = reviews_raw["OT-18A"]
        owner = case["takeover"]["tester"]
        check("并发后唯一接手人为甲或乙", owner in ("测试员甲", "测试员乙"), f"owner={owner}")
        # 落败页面必须出现冲突提示，且指向唯一接手人
        loser_page = p2 if owner == "测试员甲" else p1
        winner_page = p1 if owner == "测试员甲" else p2
        try:
            loser_page.wait_for_selector('[data-testid="takeover-conflict"]', timeout=8000)
            conflict_text = loser_page.get_by_test_id("takeover-conflict").inner_text()
            check("落败测试员收到并发冲突且指向唯一接手人", owner in conflict_text, conflict_text)
        except Exception as exc:
            check("落败测试员收到并发冲突且指向唯一接手人", False, f"冲突提示缺失: {exc}")
        winner_page.wait_for_selector('[data-testid="original-tester"]', timeout=8000)
        check("胜方页面显示原接手人", winner_page.get_by_test_id("original-tester").inner_text() == owner)
        attempts = case["takeoverAttempts"]
        accepted = [a for a in attempts if a["accepted"]]
        check("持久化仅一条有效接手", case["takeover"] is not None and len(accepted) == 1 and case["takeover"]["seq"] == 1,
              json.dumps({"takeover": case["takeover"], "attempts": attempts}, ensure_ascii=False)[:400])
        check("两次并发请求均留审计", len(attempts) == 2, f"attempts={len(attempts)}")
        p1.screenshot(path=str(SHOT_DIR / "06-concurrency-page1.png"))
        p2.screenshot(path=str(SHOT_DIR / "07-concurrency-page2.png"))

        # 第三个页面凭原登记号重开：核对原接手，且没有第二笔接手入口
        p3 = ctx2.new_page()
        p3.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
        wait_testid(p3, "original-tester")
        reopen_owner = p3.get_by_test_id("original-tester").inner_text()
        check("重开后显示原接手人", reopen_owner == owner, reopen_owner)
        check("重开不再显示接手按钮（不形成第二笔）", p3.get_by_test_id("takeover-btn").count() == 0)
        p3.get_by_test_id("continue-tester").fill(owner)
        p3.get_by_test_id("confirm-retest-btn").click()
        p3.wait_for_selector('[data-testid="retest-result"]', timeout=8000)
        check("胜者继续完成复测确认", p3.get_by_test_id("retest-tester").inner_text() == owner)
        ctx2.close()

        # ============================================================
        # 场景三：受理后关页 → 另页更正 → 下一位测试员重开继续
        # ============================================================
        ctx3 = browser.new_context(viewport={"width": 390, "height": 844}, locale="zh-CN")
        setup3 = ctx3.new_page()
        setup_credentials_and_review(setup3)
        setup3.close()

        wb = ctx3.new_page()
        wb.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
        wait_testid(wb, "takeover-btn")
        wb.get_by_test_id("tester-name").fill("测试员丙")
        wb.get_by_test_id("takeover-btn").click()
        wb.wait_for_selector('[data-testid="original-tester"]', timeout=8000)
        accepted_owner = wb.get_by_test_id("original-tester").inner_text()
        check("工作台已受理丙的接手", accepted_owner == "测试员丙", accepted_owner)
        wb.screenshot(path=str(SHOT_DIR / "08-accepted-before-close.png"))
        # 仪器台账投影尚未展示/同步前关闭工作台页面
        wb.close()

        # 补校员另页更正当前校准记录
        cal = ctx3.new_page()
        cal.goto(f"{BASE}/calibration/EQ-18", wait_until="domcontentloaded")
        wait_testid(cal, "correct-calibration-open")
        cal.get_by_test_id("correct-calibration-open").click()
        wait_testid(cal, "correct-modal")
        cal.get_by_test_id("correct-save").click()
        cal.get_by_test_id("correct-modal").wait_for(state="hidden", timeout=8000)
        cal.wait_for_selector('[data-testid="last-correction"]', timeout=8000)
        check("补校员另页更正完成", NEW in cal.get_by_test_id("last-correction").inner_text())
        # 台账清单 EQ-18 行的校准凭据列已更新
        cal.goto(f"{BASE}/device", wait_until="domcontentloaded")
        wait_testid(cal, "row-18")
        cal.get_by_test_id("filter-仪器编号").fill("EQ-18")
        cal.get_by_test_id("query").click()
        cal.wait_for_timeout(400)
        cred_cell = cal.get_by_test_id("row-18").locator("td").nth(3).inner_text()
        check("仪器台账 EQ-18 当前凭据列显示新凭据", cred_cell.strip() == NEW, cred_cell.strip())
        cal.close()

        # 下一位测试员丁凭 OT-18A 重新打开
        nxt = ctx3.new_page()
        nxt.goto(f"{BASE}/ot-review/OT-18A", wait_until="domcontentloaded")
        wait_testid(nxt, "original-tester")
        next_owner = nxt.get_by_test_id("original-tester").inner_text()
        snap = nxt.get_by_test_id("snapshot-credential-code").inner_text()
        cur = nxt.get_by_test_id("current-device-credential").inner_text()
        check("下一位测试员核对到原接手（丙）", next_owner == "测试员丙", next_owner)
        check("下一位测试员核对到原测量旧凭据", OLD in snap and NEW not in snap, snap)
        check("当前台账已是新凭据（快照未被覆盖）", NEW in cur)
        review3 = nxt.evaluate(
            "() => JSON.parse(localStorage.getItem('fiber-patrol-desk:calibration-reviews-v1') || '{}')['OT-18A']"
        )
        check("重开未形成第二笔接手", review3["takeover"]["tester"] == "测试员丙" and len(review3["takeoverAttempts"]) == 1,
              json.dumps(review3["takeover"], ensure_ascii=False))
        nxt.get_by_test_id("continue-tester").fill("测试员丁")
        nxt.get_by_test_id("confirm-retest-btn").click()
        nxt.wait_for_selector('[data-testid="retest-result"]', timeout=8000)
        rt = nxt.get_by_test_id("retest-tester").inner_text()
        check("丁继续完成本次复查（复测员为丁，接手仍为丙）", rt == "测试员丁" and nxt.get_by_test_id("original-tester").inner_text() == "测试员丙", rt)
        nxt.screenshot(path=str(SHOT_DIR / "09-next-tester-continued.png"))

        # OT-18B 合规读数最终仍可查验
        bpage = ctx3.new_page()
        bpage.goto(f"{BASE}/ot-review/OT-18B", wait_until="domcontentloaded")
        wait_testid(bpage, "no-review-panel")
        check("最终 OT-18B 仍无需复查", "无需复查" in bpage.get_by_test_id("review-status").inner_text())
        check("最终 OT-18B 读数 0.24 仍可查验", "0.24" in bpage.get_by_test_id("original-attenuation").inner_text())
        bpage.screenshot(path=str(SHOT_DIR / "10-ot18b-compliant.png"))
        ctx3.close()

        browser.close()

    print(f"\n==== 自检完成：{checks} 项检查，{len(failures)} 项失败 ====")
    if failures:
        for name, detail in failures:
            print(f"FAIL: {name} | {detail}")
        sys.exit(1)


if __name__ == "__main__":
    main()
