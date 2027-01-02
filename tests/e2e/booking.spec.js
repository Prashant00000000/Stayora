// Browser test of the main money path: sign up, pick dates in the calendar, reserve, pay with the built-in
// test checkout, see the confirmation. Also: a declined card confirms nothing, and booked dates can't be
// booked again by someone else. Runs in order (serial) because the later tests use the earlier booking.
const { test, expect } = require("@playwright/test");
const { offline, watchErrors, signUp, findBooking, isoIn } = require("./helpers.js");

test.describe.configure({ mode: "serial" });

const PASSWORD = "Trip-Pass-2026!q";
const stamp = Date.now().toString(36);
let listingUrl;

// Opens the date picker and clicks check-in and checkout days, moving to the next month when needed
async function pickDates(page, checkIn, checkOut) {
    await page.click("#bwDates");
    for (const iso of [checkIn, checkOut]) {
        const [y, m, d] = iso.split("-").map(Number);
        const label = new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
        const day = page.locator(`.flatpickr-calendar.open .flatpickr-day[aria-label="${label}"]:not(.prevMonthDay):not(.nextMonthDay)`);
        for (let i = 0; i < 3 && !(await day.isVisible()); i++) await page.click(".flatpickr-calendar.open .flatpickr-next-month");
        await day.click();
    }
}

// The built-in test checkout, filled in with the test card that always works
async function payByCard(page, name) {
    await page.fill("#ckNum", "4111 1111 1111 1111");
    await page.fill("#ckExp", "12/34");
    await page.fill("#ckCvv", "123");
    await page.fill("input[name=name]", name);
}

async function openListing(page) {
    if (!listingUrl) {
        await page.goto("/listings?q=Udaipur");
        await page.getByText("Playwright Lake House").first().click();
        await page.waitForURL(/\/listings\/[a-f0-9]{24}/);
        listingUrl = new URL(page.url()).pathname;
    } else {
        await page.goto(listingUrl);
    }
}

test("a guest signs up, books with the calendar and pays with the test checkout", async ({ page }) => {
    await offline(page);
    const errors = watchErrors(page);
    await signUp(page, "e2eguest" + stamp, PASSWORD);

    await openListing(page);
    await expect(page.locator("#bwGoTxt")).toHaveText("Select dates");
    await pickDates(page, isoIn(10), isoIn(13));

    // Live price breakdown appears and the button turns into "Reserve"
    await expect(page.locator("#bwBreak")).toBeVisible();
    await expect(page.locator("#bwCalc")).toContainText("3 nights");
    await expect(page.locator("#bwGo")).toBeEnabled();
    await expect(page.locator("#bwGoTxt")).toHaveText("Reserve");
    const total = (await page.locator("#bwTotal").innerText()).trim();

    await Promise.all([page.waitForURL(/\/bookings\/[a-f0-9]{24}\/checkout$/), page.click("#bwGo")]);
    await expect(page.locator("#ckPay")).toContainText(total);
    // The test card to use is shown under the card form
    await expect(page.getByText(/Test card:/).first()).toBeVisible();

    await page.fill("#ckNum", "4111 1111 1111 1111");
    await page.fill("#ckExp", "12/34");
    await page.fill("#ckCvv", "123");
    await page.fill("input[name=name]", "E2E Guest");
    await Promise.all([page.waitForURL(/\/bookings\/[a-f0-9]{24}\?paid=1$/), page.click("#ckPay")]);

    await expect(page.getByText("Booking confirmed!")).toBeVisible();
    const code = (await page.locator("body").innerText()).match(/STY-[A-Z0-9]{6}/)?.[0];
    expect(code, "the booking code is shown").toBeTruthy();

    const b = await findBooking(code);
    expect(b.status).toBe("confirmed");
    expect(b.paymentStatus).toBe("paid");
    // The full card number and CVV are never stored, only the last 4 digits
    expect(JSON.stringify(b)).not.toContain("4111111111111111");

    // The trip shows up in the guest's trips
    await page.goto("/trips");
    await expect(page.getByText("Playwright Lake House").first()).toBeVisible();
    expect(errors).toEqual([]);
});

test("a declined card confirms nothing and says no money was charged", async ({ page }) => {
    await offline(page);
    await signUp(page, "e2edecline" + stamp, PASSWORD);
    await openListing(page);
    await pickDates(page, isoIn(20), isoIn(22));
    await expect(page.locator("#bwGoTxt")).toHaveText("Reserve");
    await Promise.all([page.waitForURL(/\/checkout$/), page.click("#bwGo")]);
    const bookingPath = new URL(page.url()).pathname.replace(/\/checkout$/, "");

    await page.fill("#ckNum", "4000 0000 0000 0002");
    await page.fill("#ckExp", "12/34");
    await page.fill("#ckCvv", "123");
    await page.fill("input[name=name]", "E2E Decline");
    await page.click("#ckPay");
    await expect(page.getByText(/no booking has been confirmed/i)).toBeVisible();
    await expect(page.getByText(/no real money was charged/i)).toBeVisible();

    await page.goto(bookingPath);
    await expect(page.getByText("Booking confirmed!")).toHaveCount(0);
});

test("dates someone already booked can't be booked again", async ({ page }) => {
    await offline(page);
    await signUp(page, "e2esecond" + stamp, PASSWORD);
    await openListing(page);
    await page.click("#bwDates");
    // The nights of the first booking are marked as booked in the calendar
    const [y, m, d] = isoIn(11).split("-").map(Number);
    const label = new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    const night = page.locator(`.flatpickr-calendar.open .flatpickr-day[aria-label="${label}"]:not(.prevMonthDay):not(.nextMonthDay)`);
    for (let i = 0; i < 3 && !(await night.isVisible()); i++) await page.click(".flatpickr-calendar.open .flatpickr-next-month");
    await expect(night).toHaveClass(/bw-booked/);
    await page.keyboard.press("Escape");

    // Picking a range across those nights is refused before anything is reserved
    await page.reload();
    await pickDates(page, isoIn(9), isoIn(12));
    await expect(page.locator("#bwGo")).toBeDisabled();
    await expect(page.locator("#bwMsg")).toBeVisible();
});

test("a guest moves a paid booking to other dates, on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await offline(page);
    const errors = watchErrors(page);
    await signUp(page, "e2emove" + stamp, PASSWORD);
    await openListing(page);
    await pickDates(page, isoIn(40), isoIn(42));
    await expect(page.locator("#bwGoTxt")).toHaveText("Reserve");
    await Promise.all([page.waitForURL(/\/checkout$/), page.click("#bwGo")]);
    await payByCard(page, "E2E Move");
    await Promise.all([page.waitForURL(/\?paid=1$/), page.click("#ckPay")]);
    const code = (await page.locator("body").innerText()).match(/STY-[A-Z0-9]{6}/)?.[0];
    const before = await findBooking(code);

    await Promise.all([page.waitForURL(/\/change-dates$/), page.getByRole("link", { name: "Change dates" }).click()]);
    await expect(page.locator("#cdGo")).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "no sideways scroll").toBeLessThanOrEqual(390);

    // More nights cost more: the guest sees the difference, and the booking changes only when it is paid
    const day = (iso) => {
        const [y, m, d] = iso.split("-").map(Number);
        return page.locator(`.flatpickr-day[aria-label="${new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}"]:not(.prevMonthDay, .nextMonthDay)`);
    };
    for (const iso of [isoIn(40), isoIn(45)]) {
        if (!(await day(iso).isVisible())) await page.click(".flatpickr-next-month");
        await day(iso).click();
    }
    await expect(page.locator("#cdMsg")).toContainText("more than your booking");
    await expect(page.locator("#cdGoTxt")).toHaveText(/^Pay ₹[\d,]+ and change dates$/);
    const more = Number(await page.locator("#cdDiff").inputValue());
    expect(more).toBeGreaterThan(0);
    await Promise.all([page.waitForURL(/\/change-dates\/pay$/), page.click("#cdGo")]);
    await expect(page.getByRole("heading", { name: "Pay for your new dates" })).toBeVisible();
    await expect(page.locator("#ckPay")).toContainText("₹" + more.toLocaleString("en-IN"));
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "no sideways scroll").toBeLessThanOrEqual(390);
    expect((await findBooking(code)).total, "nothing changes before the payment").toBe(before.total);
    await payByCard(page, "E2E Move");
    await Promise.all([page.waitForURL(/\/bookings\/[a-f0-9]{24}$/), page.click("#ckPay")]);
    await expect(page.getByText("Your dates are changed!")).toBeVisible();
    const longer = await findBooking(code);
    expect([longer.nights, longer.total]).toEqual([5, before.total + more]);

    // Back to two nights: the difference comes back
    await Promise.all([page.waitForURL(/\/change-dates$/), page.getByRole("link", { name: "Change dates" }).click()]);
    for (const iso of [isoIn(40), isoIn(42)]) {
        if (!(await day(iso).isVisible())) await page.click(".flatpickr-next-month");
        await day(iso).click();
    }
    await expect(page.locator("#cdGoTxt")).toHaveText(`Change dates, get ₹${more.toLocaleString("en-IN")} back`);
    await Promise.all([page.waitForURL(/\/bookings\/[a-f0-9]{24}$/), page.click("#cdGo")]);
    await expect(page.getByText("Back to you for cheaper dates").first()).toBeVisible();
    expect((await findBooking(code)).total).toBe(before.total);

    // A ready-made choice: free, at the same price
    await Promise.all([page.waitForURL(/\/change-dates$/), page.getByRole("link", { name: "Change dates" }).click()]);
    const fit = page.locator(".cd-fit:has(.good)").last();
    const [checkIn, checkOut] = [await fit.getAttribute("data-in"), await fit.getAttribute("data-out")];
    await fit.click();
    await expect(page.locator("#cdMsg")).toContainText("free, at the same price");
    await expect(page.locator("#cdGo")).toBeInViewport();
    await Promise.all([page.waitForURL(/\/bookings\/[a-f0-9]{24}$/), page.click("#cdGo")]);
    await expect(page.getByText("Your dates are changed.")).toBeVisible();

    const after = await findBooking(code);
    expect([after.checkIn, after.checkOut].map((d) => d.toISOString().slice(0, 10))).toEqual([checkIn, checkOut]);
    expect(after.total).toBe(before.total);
    expect(errors).toEqual([]);
});
