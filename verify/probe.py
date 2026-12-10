from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/chromium", args=["--no-sandbox","--disable-dev-shm-usage"])
    pg = b.new_page(viewport={"width":390,"height":844})
    pg.goto("about:blank")
    print("chromium ok", pg.evaluate("navigator.userAgent"))
    b.close()
