// Browser tests of the public pages: they load without JavaScript errors or CSP violations, search works,
// private pages ask for a login, a wrong password is refused, and the phone layout doesn't overflow.
const { test, expect } = require("@playwright/test");
const { offline, watchErrors } = require("./helpers.js");

test("home page and listings load with no script errors", async ({ page }) => {
    await offline(page);
    const errors = watchErrors(page);
    const res = await page.goto("/");
    expect(res.status()).toBeLessThan(400);
    await page.goto("/listings");
    await expect(page.getByText("Playwright Lake House").first()).toBeVisible();
    expect(errors).toEqual([]);
});

test("search finds a place by city and shows nothing for an unknown one", async ({ page }) => {
    await offline(page);
    await page.goto("/listings");
    const box = page.locator("form.sn-search input[name=q]");
    await box.fill("Udaipur");
    await Promise.all([page.waitForURL(/q=Udaipur/), box.press("Enter")]);
    await expect(page.getByText("Playwright Lake House").first()).toBeVisible();

    await page.goto("/listings?q=Atlantisnowhere");
    await expect(page.getByText("Playwright Lake House")).toHaveCount(0);
});

for (const path of ["/trips", "/payments", "/admin", "/profile"]) {
    test(`${path} asks a visitor to log in`, async ({ page }) => {
        await offline(page);
        await page.goto(path);
        await expect(page).toHaveURL(/\/login/);
    });
}

test("a wrong password is refused", async ({ page }) => {
    await offline(page);
    await page.goto("/login");
    await page.fill("#saUser", "nobody_here");
    await page.fill("#saPass", "Wrong-Pass-123!");
    await page.click("#saBtn");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText(/incorrect|invalid|wrong/i).first()).toBeVisible();
});

test("phone layout: pages fit the screen width", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await offline(page);
    for (const path of ["/", "/listings", "/login", "/signup"]) {
        await page.goto(path);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${path} scrolls sideways by ${overflow}px`).toBeLessThanOrEqual(1);
    }
    await ctx.close();
});
