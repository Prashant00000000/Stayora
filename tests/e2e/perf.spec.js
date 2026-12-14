// Browser tests for the speed work: Bootstrap, Font Awesome and the SVG icon sprite come from this site (no outside CDN on every
// page), icons still render, versioned files may be cached for a year, a form can't be sent twice by a double
// click, and the hover-prefetch rules are valid and list only safe public pages.
const { test, expect } = require("@playwright/test");
const { offline, watchErrors } = require("./helpers.js");

test("Bootstrap and Font Awesome load from this site, and icons render", async ({ page }) => {
    const external = await offline(page);
    const errors = watchErrors(page);
    await page.goto("/listings");
    // the redesigned pages draw their icons from the SVG sprite: the sprite loads and an icon has a real size
    const svg = await page.evaluate(() => { const u = document.querySelector("svg.ic use"); const r = u && u.closest("svg").getBoundingClientRect(); return u ? { href: u.getAttribute("href"), w: r.width } : null; });
    expect(svg && svg.href, "an SVG icon from the sprite").toMatch(/^\/icons\/sprite\.svg\?v=\w+#i-/);
    expect(svg.w).toBeGreaterThan(0);
    expect((await page.request.get(svg.href.split("#")[0])).status()).toBe(200);
    // pages that were not redesigned still use Font Awesome, from this site
    await page.goto("/about");
    expect(external.filter((u) => /cdnjs\.cloudflare\.com|bootstrap@/.test(u)), "no CDN request for Bootstrap or Font Awesome").toEqual([]);
    const iconFont = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('900 16px "Font Awesome 6 Free"'); });
    expect(iconFont, "the solid icon font is loaded").toBe(true);
    // Bootstrap's grid is applied (container gets its max-width)
    const maxWidth = await page.evaluate(() => getComputedStyle(document.querySelector(".container")).maxWidth);
    expect(maxWidth).not.toBe("none");
    expect(errors).toEqual([]);
});

test("versioned files are cached for a year, unversioned ones are not", async ({ request, page }) => {
    await offline(page);
    await page.goto("/");
    const css = await page.locator('link[rel=stylesheet][href^="/css/style.css?v="]').getAttribute("href");
    const immutable = /max-age=31536000.*immutable/;
    expect((await request.get(css)).headers()["cache-control"]).toMatch(immutable);
    expect((await request.get("/vendor/bootstrap-5.3.3/bootstrap.min.css")).headers()["cache-control"]).toMatch(immutable);
    expect((await request.get("/vendor/fontawesome-6.4.2/webfonts/fa-solid-900.woff2")).status()).toBe(200);
    expect((await request.get("/css/style.css")).headers()["cache-control"] || "").not.toMatch(/immutable/);
    expect((await request.get("/sw.js")).headers()["cache-control"]).toBe("no-cache");
});

test("a double click sends a form only once, and the button can't be pressed again", async ({ page }) => {
    await offline(page);
    await page.goto("/login");
    let posts = 0;
    page.on("request", (r) => { if (r.method() === "POST" && new URL(r.url()).pathname === "/login") posts++; });
    // Hold the response a moment, like a slow network, so the second click lands while the first is on its way
    await page.route("**/login", async (route) => {
        if (route.request().method() === "POST") await new Promise((r) => setTimeout(r, 800));
        return route.fallback();
    });
    await page.fill("#saUser", "nobody_here");
    await page.fill("#saPass", "Wrong-Pass-123!");
    // Both sends happen inside the page while the first request is still on its way (a click in Playwright
    // waits for the page to finish loading, which would be too late to look)
    const answered = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/login");
    const state = await page.evaluate(() => new Promise((done) => {
        const form = document.querySelector("form:has(#saBtn)"), btn = document.querySelector("#saBtn");
        form.requestSubmit(btn);
        setTimeout(() => {
            const after = { disabled: btn.disabled, sending: form.dataset.sending || "" };
            form.requestSubmit(btn);   // the second press: requestSubmit even works on a disabled button
            done(after);
        }, 50);
    }));
    expect(state).toEqual({ disabled: true, sending: "1" });
    await answered;
    await page.waitForLoadState("load");
    await page.waitForTimeout(1000);   // time for a second request to show up, if one was sent
    expect(posts).toBe(1);
});

test("hover-prefetch rules are valid and cover only safe public pages", async ({ page }) => {
    await offline(page);
    await page.goto("/");
    const raw = await page.locator('script[type="speculationrules"]').textContent();
    const rules = JSON.parse(raw);
    const patterns = rules.prefetch[0].where.or.map((x) => x.href_matches);
    expect(rules.prefetch[0].eagerness).toBe("moderate");
    // Match real URLs against the rules with the browser's own URLPattern (what Chrome uses for these rules)
    const id = "0123456789abcdef01234567";
    const safe = ["/", "/listings", "/listings?q=goa", "/listings/" + id, "/listings/" + id + "?checkIn=2027-01-01", "/help", "/news", "/terms", "/refund-policy"];
    const unsafe = ["/login", "/logout", "/signup", "/admin", "/admin/payments", "/listings/new", "/listings/" + id + "/edit", "/listings/" + id + "/book",
        "/bookings/" + id + "/checkout", "/trips", "/payments", "/profile", "/wishlist", "/notifications", "/verify-email/abc", "/reset/abc", "/support"];
    const matched = await page.evaluate(({ patterns, urls }) => urls.map((u) => patterns.some((p) => (typeof p === "string" ? new URLPattern(p, location.origin) : new URLPattern({ ...p, baseURL: location.origin })).test(location.origin + u))), { patterns, urls: [...safe, ...unsafe] });
    expect(matched.slice(0, safe.length), "safe pages are prefetched").toEqual(safe.map(() => true));
    expect(matched.slice(safe.length), "private or changing pages are never prefetched").toEqual(unsafe.map(() => false));
    // The page itself has a working nonce on it (the CSP allows it)
    // (browsers hide the nonce attribute from getAttribute, the .nonce property still has it)
    expect(await page.locator('script[type="speculationrules"]').evaluate((el) => el.nonce)).toBeTruthy();
});
