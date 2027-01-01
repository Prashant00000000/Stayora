// Browser test of "Ask the host": a guest asks from the stay page, the host answers, the guest reads it. Two people, two browsers.
const { test, expect } = require("@playwright/test");
const mongoose = require("mongoose");
const { offline, watchErrors, signUp, isoIn } = require("./helpers.js");

const MONGO_URL = process.env.MONGO_URL_TEST_E2E || "mongodb://127.0.0.1:27017/stayora_test_e2e";

test("a guest asks the host before booking and gets an answer", async ({ browser, baseURL }) => {
    const id = Date.now().toString(36), people = [], errors = [];
    for (const [name, width] of [["host", 1280], ["guest", 390]]) {
        const page = await (await browser.newContext({ baseURL, viewport: { width, height: 844 } })).newPage();
        await offline(page); errors.push(watchErrors(page));
        await signUp(page, `q${name}${id}`, "Blue-Train-7pm!");
        people.push(page);
    }
    const [host, guest] = people;
    const c = await mongoose.createConnection(MONGO_URL).asPromise();
    const { _id, ...house } = await c.db.collection("listings").findOne({ title: "Playwright Lake House" }), owner = await c.db.collection("users").findOne({ username: `qhost${id}` });
    const { insertedId } = await c.db.collection("listings").insertOne({ ...house, title: "Question Hut", owner: owner._id });
    try {
        await guest.goto(`/listings/${insertedId}?checkIn=${isoIn(60)}&checkOut=${isoIn(62)}`);
        await expect(guest.locator("#bwTotal")).toHaveText(/₹/);
        await guest.click("#bwAsk");
        await expect(guest.locator("[name=checkIn]"), "the dates come along").toHaveValue(isoIn(60));
        await guest.click("[data-idea='Is there parking?']");
        await guest.locator("#qaBody").pressSequentially(" My number is 9876543210");
        await guest.click("button[type=submit]:has-text('Send question')");
        await expect(guest.locator(".qa-err")).toContainText("after booking");
        await guest.fill("#qaBody", "Is there parking?");
        expect(await guest.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
        await guest.click("button[type=submit]:has-text('Send question')");
        await guest.waitForURL(/\/questions\/[a-f0-9]{24}/);
        await expect(guest.locator(".bd-msg.mine")).toHaveText(/Is there parking\?/);

        await host.goto("/inbox");
        await host.locator(".ib-row", { hasText: "Question Hut" }).click();
        await expect(host.locator(".bd-msg")).toContainText("Is there parking?");
        await expect(host.locator(".qa-free")).toBeVisible();
        await host.fill("#chatBody", "Yes, right at the door.");
        await host.click("#chatSend");
        await expect(guest.locator(".bd-msg:not(.mine)"), "the answer appears without a reload").toContainText("right at the door", { timeout: 15000 });
        expect(await guest.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

        await host.getByRole("button", { name: "Close", exact: true }).click();
        await host.getByRole("button", { name: "Close it" }).click();
        await expect(host.getByRole("button", { name: "Open again" })).toBeVisible();
        await guest.reload();
        await expect(guest.locator("#chatForm")).toHaveCount(0);
        await guest.getByRole("link", { name: "Book these dates" }).click();
        await guest.waitForURL((u) => u.pathname === `/listings/${insertedId}` && u.searchParams.get("checkIn") === isoIn(60));
        expect(errors.flat()).toEqual([]);
    } finally {
        await c.db.collection("listings").deleteOne({ _id: insertedId });
        await c.close();
        for (const p of people) await p.context().close();
    }
});
