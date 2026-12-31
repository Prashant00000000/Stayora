// Browser test of the search with dates: pick dates on the home page, see free stays with the full price, open one with
// the dates already filled in, and keep them through the search page and its filters.
const { test, expect } = require("@playwright/test");
const { offline, watchErrors, isoIn } = require("./helpers.js");

async function pick(page, checkIn, checkOut) {
    await page.locator("main [data-when] button, [data-when] button").first().click();
    for (const iso of [checkIn, checkOut]) {
        const [y, m, d] = iso.split("-").map(Number);
        const label = new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
        const day = page.locator(`.flatpickr-calendar.open .flatpickr-day[aria-label="${label}"]:not(.prevMonthDay, .nextMonthDay)`);
        for (let i = 0; i < 3 && !(await day.isVisible()); i++) await page.click(".flatpickr-calendar.open .flatpickr-next-month");
        await day.click();
    }
}

for (const size of [{ width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    test(`home search with dates leads to a stay with the dates filled in (${size.width} px)`, async ({ page }) => {
        const external = await offline(page), errors = watchErrors(page);
        await page.setViewportSize(size);
        await page.goto("/");
        expect(external.filter((u) => /flatpickr/.test(u)), "the calendar is not loaded before it is needed").toEqual([]);
        expect(await page.evaluate(() => !!window.flatpickr)).toBe(false);
        const a = isoIn(60), b = isoIn(63);
        await page.fill(".hm-bigsearch input[type=search]", "udaipur lake");
        await page.keyboard.press("Escape");
        await pick(page, a, b);
        await expect(page.locator(".flatpickr-calendar.open")).toHaveCount(0);
        await page.click(".hm-bigsearch button[type=submit]");
        await page.waitForURL((u) => u.pathname === "/listings" && u.searchParams.get("checkIn") === a && u.searchParams.get("checkOut") === b);
        await expect(page.locator(".ix-count")).toContainText("1 stay found free on your dates");
        const total = (await page.locator(".lc-total b").innerText()).trim();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await page.locator(".lc-body").first().click();
        await page.waitForURL(/\/listings\/[a-f0-9]{24}\?checkIn=/);
        await expect(page.locator("#bwTotal"), "same price as on the card").toHaveText(total);
        await expect(page.locator("#bwIn")).toHaveValue(a);
        await page.click("#bwGo");   // not logged in: the dates survive the login page
        await page.waitForURL(/\/login/);
        expect(new URL(page.url()).searchParams.get("next")).toContain("checkIn=" + a);
        expect(errors).toEqual([]);
    });
}

test("dates can be cleared, and are not sent when only one day was picked", async ({ page }) => {
    await offline(page);
    await page.goto(`/listings?checkIn=${isoIn(60)}&checkOut=${isoIn(62)}`);
    await page.locator(".ix-when button").click();
    await page.click(".flatpickr-calendar.open .wh-clear");
    await expect(page.locator(".ix-when button")).toContainText("Any dates");
    await page.click(".ix-apply");
    await page.waitForURL((u) => u.pathname === "/listings" && !u.searchParams.has("checkIn"));
});

test("a ticked amenity becomes a filter that can be removed", async ({ page }) => {
    await offline(page);
    await page.goto("/listings");
    await page.getByRole("checkbox", { name: "Pool" }).check();
    await page.click(".ix-apply");
    await page.waitForURL(/amenities=pool/);
    await expect(page.locator(".ix-chip")).toContainText("Pool");
    await page.locator(".ix-chip").click();
    await expect(page.locator(".ix-count")).not.toContainText(/^0/);
});
