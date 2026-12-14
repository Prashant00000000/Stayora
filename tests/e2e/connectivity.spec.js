// Browser tests for the connection banner (public/js/connectivity.js) and the offline page wording:
// offline / back online, server unreachable while the internet works, repeated changes, forms kept and never
// sent twice or re-sent by themselves, phone layout, and the offline page saying the right thing.
const { test, expect } = require("@playwright/test");
const { offline, watchErrors } = require("./helpers.js");

const TEXT = {
    offline: "You're offline. Check your internet connection. Some Stayora features may be temporarily unavailable.",
    back: "You're back online! You can continue using Stayora.",
    server: "Stayora can't be reached right now. Your internet connection is working",
    serverBack: "Stayora is reachable again.",
    heldOffline: "You're offline, so this wasn't sent. Your entries are still here.",
    heldServer: "Stayora can't be reached right now, so this wasn't sent. Your entries are still here."
};

/** Counts requests to /healthz and POSTs to /login. */
function counters(page) {
    const c = { health: 0, loginPosts: 0 };
    page.on("request", (r) => {
        const u = new URL(r.url());
        if (u.pathname === "/healthz") c.health++;
        if (r.method() === "POST" && u.pathname === "/login") c.loginPosts++;
    });
    return c;
}

/** Makes /healthz fail (server unreachable) and has a page script's request to this site fail, as a real outage would. */
async function serverDown(page) {
    await page.route("**/healthz*", (route) => route.abort("connectionrefused"));
    await page.route("**/__conn-probe", (route) => route.abort("connectionrefused"));
    await page.evaluate(() => fetch("/__conn-probe").catch(() => { }));
}

test("online at start: no banner and no health check", async ({ page }) => {
    await offline(page);
    const c = counters(page);
    const errors = watchErrors(page);
    await page.goto("/listings");
    await page.waitForTimeout(1200);
    await expect(page.locator(".sx-conn")).toHaveCount(0);
    expect(c.health).toBe(0);
    expect(errors).toEqual([]);
});

test("losing the internet shows the offline banner, and coming back says so, then goes away", async ({ page, context }) => {
    await offline(page);
    await page.goto("/listings");
    const bar = page.locator(".sx-conn");
    await context.setOffline(true);
    await expect(bar).toBeVisible();
    await expect(bar).toHaveClass(/is-offline/);
    await expect(bar).toContainText(TEXT.offline);
    await expect(bar).toHaveAttribute("role", "status");
    await context.setOffline(false);
    await expect(bar).toContainText(TEXT.back);
    await expect(bar).toHaveClass(/is-ok/);
    await expect(bar).toBeHidden({ timeout: 7000 });
});

test("repeated offline/online changes show one banner and end in the right state", async ({ page, context }) => {
    await offline(page);
    const c = counters(page);
    await page.goto("/listings");
    for (let i = 0; i < 4; i++) {
        await context.setOffline(true);
        await context.setOffline(false);
    }
    await context.setOffline(true);
    await expect(page.locator(".sx-conn")).toContainText(TEXT.offline);
    await context.setOffline(false);
    await expect(page.locator(".sx-conn")).toContainText(TEXT.back);
    await expect(page.locator(".sx-conn")).toHaveCount(1);
    expect(await page.evaluate(() => window.__stayoraConn.state())).toBe("ok");
    expect(c.health, "one check per 'online' event at most").toBeLessThanOrEqual(5);
});

test("server down while the internet works: says it's Stayora, not your internet; recovers by itself", async ({ page }) => {
    await offline(page);
    await page.goto("/listings");
    await serverDown(page);
    const bar = page.locator(".sx-conn");
    await expect(bar).toHaveClass(/is-server/);
    await expect(bar).toContainText(TEXT.server);
    await expect(bar).not.toContainText("You're offline");
    await expect(page.locator(".sx-conn-retry")).toBeVisible();
    // "Try again" while still down: stays in the server state
    await page.locator(".sx-conn-retry").click();
    await page.waitForTimeout(300);
    await expect(bar).toHaveClass(/is-server/);
    // The server comes back: the next automatic check (5 s) notices
    await page.unroute("**/healthz*");
    await expect(bar).toContainText(TEXT.serverBack, { timeout: 9000 });
    await expect(bar).toBeHidden({ timeout: 7000 });
});

test("a form sent while offline is kept on the page, not sent, and not sent again by itself", async ({ page, context }) => {
    await offline(page);
    const c = counters(page);
    await page.goto("/login");
    await page.fill("#saUser", "keep_me");
    await page.fill("#saPass", "Secret-Pass-123!");
    await context.setOffline(true);
    await page.click("#saBtn");
    await expect(page.locator(".sx-conn")).toContainText(TEXT.heldOffline);
    expect(page.url()).toMatch(/\/login$/);
    await expect(page.locator("#saUser")).toHaveValue("keep_me");
    await expect(page.locator("#saPass")).toHaveValue("Secret-Pass-123!");
    await expect(page.locator("#saBtn"), "the button is not left stuck").toBeEnabled();
    await expect(page.locator("#saBtn")).toHaveText("Log in");
    await context.setOffline(false);
    await expect(page.locator(".sx-conn")).toContainText(TEXT.back);
    await page.waitForTimeout(1500);
    expect(c.loginPosts, "nothing sent while offline or after reconnecting").toBe(0);
    // Nothing was put in browser storage
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
    // The user sends it again: exactly one request
    const answered = page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/login");
    await page.click("#saBtn");
    await answered;
    await page.waitForTimeout(500);
    expect(c.loginPosts).toBe(1);
});

test("a form sent while the server is down is kept, not sent, and not re-sent when it recovers", async ({ page }) => {
    await offline(page);
    const c = counters(page);
    await page.goto("/login");
    await page.fill("#saUser", "keep_me");
    await page.fill("#saPass", "Secret-Pass-123!");
    await serverDown(page);
    await expect(page.locator(".sx-conn")).toHaveClass(/is-server/);
    await page.click("#saBtn");
    await expect(page.locator(".sx-conn")).toContainText(TEXT.heldServer);
    await expect(page.locator("#saUser")).toHaveValue("keep_me");
    await page.unroute("**/healthz*");
    await expect(page.locator(".sx-conn")).toContainText(TEXT.serverBack, { timeout: 9000 });
    await page.waitForTimeout(1500);
    expect(c.loginPosts).toBe(0);
});

test("phone screen: the banner fits and doesn't move the page", async ({ page, context }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await offline(page);
    await page.goto("/listings");
    const before = await page.evaluate(() => document.querySelector("main").getBoundingClientRect().top);
    await context.setOffline(true);
    const box = await page.locator(".sx-conn").boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    expect(await page.evaluate(() => document.querySelector("main").getBoundingClientRect().top)).toBe(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await context.setOffline(false);
});

test("the script loaded twice still makes one banner", async ({ page, context }) => {
    await offline(page);
    await page.goto("/listings");
    const src = await page.locator('script[src^="/js/connectivity.js"]').getAttribute("src");
    await page.addScriptTag({ url: src });
    await context.setOffline(true);
    await expect(page.locator(".sx-conn")).toHaveCount(1);
    await context.setOffline(false);
});

test("the offline page names the right problem", async ({ page, browser }) => {
    await page.goto("/offline.html");
    await expect(page.locator("h1")).toHaveText("Stayora can't be reached right now");
    await expect(page).toHaveTitle("Stayora can't be reached | Stayora");
    const ctx = await browser.newContext();
    const p2 = await ctx.newPage();
    await p2.addInitScript(() => Object.defineProperty(Navigator.prototype, "onLine", { get: () => false }));
    await p2.goto("/offline.html");
    await expect(p2.locator("h1")).toHaveText("You're offline");
    await expect(p2.locator("#offText")).toContainText("Check your internet connection");
    await ctx.close();
});
