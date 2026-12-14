// Browser tests for the redesigned header and search page: the theme button shows a moon in light mode and a
// sun in dark mode and the choice survives a reload; search suggestions work with the keyboard and say when
// nothing matches; on a phone the extra filters fold away behind a "Filters" button; a new account is greeted.
const { test, expect } = require("@playwright/test");
const { offline, watchErrors, signUp } = require("./helpers.js");

test("theme button: moon in light, sun in dark, and the choice is kept", async ({ page }) => {
    await offline(page);
    const errors = watchErrors(page);
    await page.goto("/");
    const btn = page.locator(".sn-theme");
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
    await expect(btn.locator(".ic-moon")).toBeVisible();
    await expect(btn.locator(".ic-sun")).toBeHidden();
    await btn.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("html")).toHaveAttribute("data-bs-theme", "dark");
    await expect(btn.locator(".ic-sun")).toBeVisible();
    await expect(btn.locator(".ic-moon")).toBeHidden();
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.locator(".sn-theme").click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme", "dark");
    expect(errors).toEqual([]);
});

test("search suggestions: real results, arrow keys + Enter, and an empty state", async ({ page }) => {
    await offline(page);
    const errors = watchErrors(page);
    await page.goto("/listings");
    const q = page.locator("form.sn-search input[name=q]");
    await q.pressSequentially("udai", { delay: 30 });
    const first = page.locator("#sgBox .sg-item").first();
    await expect(first).toContainText("Udaipur");
    await expect(q).toHaveAttribute("aria-expanded", "true");
    await q.press("ArrowDown");
    await expect(q).toHaveAttribute("aria-activedescendant", "sgOpt0");
    await Promise.all([page.waitForURL(/[?&]q=/), q.press("Enter")]);
    await expect(page.locator(".lc").first()).toBeVisible();

    await page.locator("form.sn-search input[name=q]").fill("");
    await page.locator("form.sn-search input[name=q]").pressSequentially("zzqxv", { delay: 30 });
    await expect(page.locator("#sgBox .sg-state")).toContainText("No matching");
    await page.keyboard.press("Escape");
    await expect(page.locator("#sgBox")).toBeHidden();
    expect(errors).toEqual([]);
});

test("home page: one big search in the hero (none in the header), and it finds a place", async ({ page }) => {
    await offline(page);
    const errors = watchErrors(page);
    await page.goto("/");
    await expect(page.locator("header form.sn-search")).toHaveCount(0);
    const q = page.locator(".hm-hero form.sn-search input[name=q]");
    await expect(q).toHaveCount(1);
    await q.pressSequentially("udai", { delay: 30 });
    await expect(page.locator("#sgBox .sg-item").first()).toContainText("Udaipur");
    await Promise.all([page.waitForURL(/\/listings\?q=udai/), q.press("Enter")]);
    await expect(page.getByText("Playwright Lake House").first()).toBeVisible();
    await expect(page.locator("header form.sn-search")).toHaveCount(1);   // other pages keep the header search
    expect(errors).toEqual([]);
});

test("phone: extra filters fold behind the Filters button, and the page does not scroll sideways", async ({ page }) => {
    await offline(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/listings");
    const adv = page.locator("form[data-filters] .ix-adv").first();
    await expect(adv).toBeHidden();
    await page.locator("[data-filters-toggle]").click();
    await expect(adv).toBeVisible();
    await expect(page.locator("[data-filters-toggle]")).toHaveAttribute("aria-expanded", "true");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
});

test("a new account is greeted by name, and the greeting can be closed", async ({ page }) => {
    await offline(page);
    const errors = watchErrors(page);
    await signUp(page, "e2e_hello", "Green-Kite-42!x");
    const hello = page.locator("[data-hello]");
    await expect(hello).toBeVisible();
    await expect(hello).toContainText("e2e_hello");
    await hello.locator("[data-dismiss=hello]").click();
    await expect(hello).toBeHidden();
    await page.reload();
    await expect(page.locator("[data-hello]")).toHaveCount(0);
    expect(errors).toEqual([]);
});
