// Browser test of the map page and its tools: day and night, weather, budget, drawing, distance from home, trip.
const { test, expect } = require("@playwright/test");
const mongoose = require("mongoose");
const { offline, watchErrors, isoIn } = require("./helpers.js");

const MONGO_URL = process.env.MONGO_URL_TEST_E2E || "mongodb://127.0.0.1:27017/stayora_test_e2e";
const PLACES = [["Map Snow Hut", 32.24, 77.19, 9000], ["Map Pink House", 26.91, 75.79, 3000], ["Map Palm Hut", 15.01, 74.02, 1500], ["Map Shell Hut", 15.02, 74.03, 1600], ["Map Paris Flat", 48.86, 2.35, 20000]];
const ids = {};

async function db(work) { const c = await mongoose.createConnection(MONGO_URL).asPromise(); try { return await work(c.db.collection("listings")); } finally { await c.close(); } }
test.beforeAll(() => db(async (col) => {
    const { _id, ...house } = await col.findOne({ title: "Playwright Lake House" });
    for (const [title, lat, lng, price] of PLACES) ids[title] = String((await col.insertOne({ ...house, title, lat, lng, price, location: "Zapmap Town" })).insertedId);
}));
test.afterAll(() => db((col) => col.deleteMany({ title: /^Map / })));

// The word in the search box keeps the sample stays of the database off the map
async function open(page, hash = "") {
    await offline(page);
    const errors = watchErrors(page);
    await page.goto("/listings?view=map&q=zapmap" + hash);
    await expect(page.locator(".ix-pin .mp-pin, .ix-pin .mp-group").first()).toBeVisible();
    return errors;
}
const slide = (page, id, v) => page.locator(id).fill(String(v));
const say = (page) => page.locator("#mpSay");
const noOverflow = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    test(`day and night, weather and budget (${size.width} px)`, async ({ page }) => {
        await page.setViewportSize(size);
        const errors = await open(page);
        await expect(page.locator(".mp-group").first(), "stays close together are one circle").toBeVisible();
        // Paris and India are never both in the light and both in the dark for a whole day
        const seen = new Set();
        for (let m = 0; m <= 1440; m += 180) { await slide(page, "#mpHour", m); seen.add(await say(page).innerText()); }
        expect(seen.size, "the number of lit stays changes during the day").toBeGreaterThan(1);
        await page.click("#mpNow");
        await expect(page.locator("#mpHour")).toHaveValue("0");

        await page.click("[data-tool=weather]");
        await expect(page.locator("#mp-sky")).toBeHidden();
        await slide(page, "#mpMonth", 7);
        await page.click("[data-kind=rain]");
        await expect(say(page)).toContainText(/^[2-4] of 5 stays match/);
        await expect(page.locator("#mpStrip .mp-card", { hasText: "Map Palm Hut" })).toBeVisible();
        await page.click("#mpReset");
        await expect(say(page)).not.toContainText("match");

        await page.click("[data-tool=budget]");
        await slide(page, "#mpBudget", 0);
        await expect(say(page)).toContainText("1 of 5 stays match");
        await expect(page.locator(".mp-off")).toHaveCount(4);
        await expect(page.locator("#mpStrip .mp-card")).toHaveCount(1);
        await noOverflow(page);
        expect(errors).toEqual([]);
    });
}

test("the map obeys the search words and the chosen area", async ({ page }) => {
    const errors = await open(page);
    await expect(say(page)).toHaveText(/^(1 stay has its|[0-5] stays have their) lights on$/);
    await page.click("[data-tool=weather]");
    await expect(say(page)).toHaveText("5 stays");
    await page.goto("/listings?view=map&bbox=14,73,16,75&q=zapmap");
    await page.click("[data-tool=weather]");
    await expect(say(page)).toHaveText("2 stays");
    await page.goto("/listings?view=map&q=zapmap+paris");
    await page.click("[data-tool=weather]");
    await expect(say(page), "one stay is not \"1 stays\"").toHaveText("1 stay");
    expect(errors).toEqual([]);
});

test("play runs through a day and can be paused", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });   // pressed by the visitor, so it plays anyway
    await open(page);
    await page.click("#mpPlay");
    await expect(page.locator("#mpPlay")).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => Number(await page.locator("#mpHour").inputValue())).toBeGreaterThan(60);
    await page.click("#mpPlay");
    await expect(page.locator("#mpPlay")).toHaveAttribute("aria-pressed", "false");
    const at = await page.locator("#mpHour").inputValue();
    await page.waitForTimeout(300);
    expect(await page.locator("#mpHour").inputValue()).toBe(at);
});

test("a loop drawn on the map keeps only the stays inside it", async ({ page }) => {
    const errors = await open(page);
    await page.click("[data-tool=area]");
    await page.click("#mpPen");
    await page.locator("#mpSheet").scrollIntoViewIfNeeded();
    const box = await page.locator("#mpSheet").boundingBox();
    // around the whole right half of the map: India is in it, Paris is not
    const at = [[0.55, 0.03], [0.97, 0.03], [0.97, 0.97], [0.55, 0.97], [0.55, 0.05]].map(([x, y]) => [box.x + box.width * x, box.y + box.height * y]);
    await page.mouse.move(at[0][0], at[0][1]);
    await page.mouse.down();
    for (const [x, y] of at.slice(1)) await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.up();
    await expect(say(page)).toContainText("4 of 5 stays match");
    await expect(page.locator("#mpStrip")).not.toContainText("Paris");
    await page.click("#mpAreaOff");
    await expect(say(page)).not.toContainText("match");
    expect(errors).toEqual([]);
});

test("distance from home", async ({ page }) => {
    await open(page);
    await page.click("[data-tool=home]");
    await page.fill("#mpCity", "delhi");
    await expect(page.locator("#mpHomeText")).toContainText("Nearest: Map Pink House, 2");
    await page.click('[data-km="500"]');
    await expect(say(page)).toContainText("2 of 5 stays match");
    await expect(page.locator("#mpStrip .mp-card").first()).toContainText("Map Pink House");
    await page.click("#mpHomeOff");
    await expect(say(page)).not.toContainText("match");
});

test("plan a trip: add from the map, change the nights, open the shared link, go to a stay", async ({ page, browser }) => {
    const from = isoIn(60), errors = await open(page, `#trip=${from}_${ids["Map Snow Hut"]}*2`);
    await expect(page.locator("#mpStops li")).toHaveCount(1);
    const pink = page.locator(".mp-pin", { hasText: "3,000" });
    await page.click("[data-tool=home]");                       // moves the map to a place where the pin stands alone
    await page.fill("#mpCity", "Jaipur");
    await page.click('[data-km="300"]');
    await expect(pink).toBeVisible();
    await page.waitForTimeout(900);                              // the map flies there
    await pink.dispatchEvent("click");
    await page.locator(".leaflet-popup [data-trip]").click();
    await expect(page.locator("#mpStops li")).toHaveCount(2);
    await expect(page.locator("#mpTotal")).toHaveText(/^₹[\d,]+$/);
    const one = await page.locator("#mpTotal").innerText();
    await page.getByRole("button", { name: "One night more" }).last().click();
    await expect(page.locator("#mpTotal")).toHaveText(/^₹[\d,]+$/);
    await expect(page.locator("#mpTotal")).not.toHaveText(one);
    const total = await page.locator("#mpTotal").innerText();
    await expect(page.locator(".mp-pin.in-trip")).toHaveCount(2);
    // The line lies above the circles of the other stays, the stays of the trip above the line, and they can be pressed
    await expect(page.locator(".leaflet-route-pane path.mp-route")).toHaveCount(1);
    await expect(page.locator(".leaflet-stops-pane .in-trip")).toHaveCount(2);
    const layer = (name) => page.locator(`.leaflet-${name}-pane`).evaluate((e) => Number(getComputedStyle(e).zIndex));
    expect(await layer("route")).toBeGreaterThan(await layer("marker"));
    expect(await layer("stops")).toBeGreaterThan(await layer("route"));
    await page.locator(".mp-pin.in-trip").first().click();
    await expect(page.locator(".leaflet-popup [data-trip]")).toHaveText("In your trip");

    const friend = await (await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 390, height: 844 } })).newPage();
    const theirs = await open(friend, new URL(page.url()).hash);
    await expect(friend.locator("#mpStops li")).toHaveCount(2);
    await expect(friend.locator("#mpTotal"), "the link shows the same trip").toHaveText(total);
    await noOverflow(friend);
    await friend.locator("#mpStops li a").first().click();
    await friend.waitForURL((u) => u.pathname === "/listings/" + ids["Map Snow Hut"] && u.searchParams.get("checkIn") === from);
    await friend.context().close();
    expect([...errors, ...theirs]).toEqual([]);
});

test("a slow answer never brings back an older price, and never loses a stay that was just added", async ({ page }) => {
    const from = isoIn(60), snow = ids["Map Snow Hut"], pink = ids["Map Pink House"], total = page.locator("#mpTotal");
    await open(page, `#trip=${from}_${snow}*2`);
    await expect(total).toHaveText(/^₹[\d,]+$/);
    let slow = true;
    await page.route("**/api/trip?*", async (route) => {
        if (!slow) return route.continue();
        slow = false;
        const answer = await route.fetch();
        await new Promise((go) => setTimeout(go, 1500));
        await route.fulfill({ response: answer });
    });
    const asked = page.waitForRequest(/\/api\/trip/);
    await page.getByRole("button", { name: "One night more" }).click();
    await expect(total, "the price of the old dates is gone at once").toHaveText("…", { timeout: 1000 });
    await expect(page.locator("#mpStops small"), "the new dates are there at once").toContainText(String(Number(isoIn(63).slice(8))));
    await asked;
    await page.locator(".mp-pin", { hasText: "3,000" }).dispatchEvent("click");
    await page.locator(".leaflet-popup [data-trip]").click();
    const right = await (await page.request.get(`/api/trip?from=${from}&stops=${snow}*3,${pink}*2`)).json();
    await expect(total).toHaveText("₹" + right.total.toLocaleString("en-IN"));
    await page.waitForTimeout(1700);                             // by now the slow answer has arrived too
    await expect(page.locator("#mpStops li")).toHaveCount(2);
    await expect(total).toHaveText("₹" + right.total.toLocaleString("en-IN"));
    slow = true;                                                 // the same when a stay is taken out
    await page.getByRole("button", { name: "Remove", exact: true }).last().click();
    await expect(total, "the total does not count a stay that is gone").toHaveText("…", { timeout: 1000 });
    await expect(total).toHaveText("₹" + right.stops[0].total.toLocaleString("en-IN"));
});

test("a broken or odd trip link still opens the map", async ({ page }) => {
    const snow = ids["Map Snow Hut"];
    for (const [hash, stops] of [["#trip=2027-13-45_" + snow + "*2", 1], ["#trip=" + isoIn(60) + "_" + snow + "%2A2%3B" + snow + "%2A3", 1], ["#trip=" + isoIn(60) + "_" + snow + "*2;%2", 1], ["#trip=" + isoIn(60) + "_abc*2", 0]]) {
        await page.goto("about:blank");
        const errors = await open(page, hash);
        await expect(page.locator("#mpStops li"), hash).toHaveCount(stops);
        if (stops) await expect(page.locator("#mpTotal"), hash).toHaveText(/^₹[\d,]+$/);
        expect(errors, hash).toEqual([]);
    }
});
