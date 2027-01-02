// Browser test of house rules, the exact address and the check-in details: the guest books on a phone, the host writes
// where to go and how to get in, the guest reads and copies it. Two people, two browsers.
const { test, expect } = require("@playwright/test");
const mongoose = require("mongoose");
const { offline, watchErrors, signUp, isoIn } = require("./helpers.js");

const MONGO_URL = process.env.MONGO_URL_TEST_E2E || "mongodb://127.0.0.1:27017/stayora_test_e2e";

test("the guest books, the host adds the address and door code, the guest sees them on a phone", async ({ browser, baseURL }) => {
    test.setTimeout(120_000);   // two people and a payment: longer than the others
    const id = Date.now().toString(36), people = [], errors = [];
    for (const [name, width] of [["host", 1280], ["guest", 390]]) {
        const page = await (await browser.newContext({ baseURL, viewport: { width, height: 844 }, permissions: ["clipboard-read", "clipboard-write"] })).newPage();
        await offline(page); errors.push(watchErrors(page));
        await signUp(page, `a${name}${id}`, "Blue-Train-7pm!");
        people.push(page);
    }
    const [host, guest] = people, sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const c = await mongoose.createConnection(MONGO_URL).asPromise();
    const { _id, ...house } = await c.db.collection("listings").findOne({ title: "Playwright Lake House" }), owner = await c.db.collection("users").findOne({ username: `ahost${id}` });
    const { insertedId } = await c.db.collection("listings").insertOne({ ...house, title: "Arrival Hut", owner: owner._id });
    try {
        // House rules: "No pets" takes "Pets allowed" off
        await host.goto(`/listings/${insertedId}/edit`);
        const pets = host.locator('[name="listing[amenities][]"][value="pets"]'), rule = (text) => host.locator("label.lf-pill", { hasText: text });
        await rule("Pets allowed").click(); await expect(pets).toBeChecked();
        await rule("No pets").click(); await expect(pets).not.toBeChecked();
        await host.fill("#lfRules", "Shoes off at the door, please.");
        await Promise.all([host.waitForURL((u) => u.pathname === `/listings/${insertedId}`), host.locator("form:has(#lfRules) button[type=submit]").first().click()]);
        await expect(host.getByText("Next step: the exact address")).toBeVisible();

        await guest.goto(`/listings/${insertedId}?checkIn=${isoIn(1)}&checkOut=${isoIn(3)}`);
        await expect(guest.locator(".tk")).toContainText("Shoes off at the door, please.");
        await expect(guest.locator("#bwTotal")).toHaveText(/₹/);
        await Promise.all([guest.waitForURL(/\/bookings\/[a-f0-9]{24}\/checkout$/), guest.click("#bwGo")]);
        await expect(guest.locator(".ck-rules")).toContainText("No pets");
        await expect(guest.locator(".ck-rules")).toContainText("By paying, you agree to follow them.");
        await guest.fill("#ckNum", "4111 1111 1111 1111"); await guest.fill("#ckExp", "12/34"); await guest.fill("#ckCvv", "123"); await guest.fill("input[name=name]", "E2E Guest");
        await Promise.all([guest.waitForURL(/\/bookings\/[a-f0-9]{24}\?paid=1$/), guest.click("#ckPay")]);
        await expect(guest.locator("#arrive")).toContainText("Your host hasn't added the exact address yet");

        // The host's bell leads to the form. A wrong link saves nothing and loses nothing
        await host.goto("/notifications");
        await host.getByText("Add the address for your guest").first().click();
        await host.waitForURL(/\/host\/listings\/[a-f0-9]{24}\/check-in$/);
        const address = "House 7, Lake Palace Road\nBehind the clock tower\nUdaipur 313001";
        await host.fill("[name=address]", address);
        await host.fill("[name=map]", "https://example.com/maps/my-house");
        await host.fill("[name=code]", "4821#"); await host.fill("[name=way]", "Blue door on the left.");
        await host.fill("[name=wifiName]", "LakeNet"); await host.fill("[name=wifiPassword]", "blue;boat\"9");
        await host.getByRole("button", { name: "Save", exact: true }).click();
        await expect(host.getByRole("alert")).toContainText("not a Google Maps link");
        await expect(host.locator("[name=address]")).toHaveValue(address);
        await expect(host.locator("[name=wifiPassword]")).toHaveValue("blue;boat\"9");
        await host.fill("[name=map]", "Arrival Hut\nhttps://maps.app.goo.gl/AbC123");
        await host.getByRole("button", { name: "Save", exact: true }).click();
        await expect(host.getByText("Saved. We told 1 guest with a booking.")).toBeVisible();
        await expect(host.locator("#arrive .ar-code")).toHaveText("4821#");

        // The guest: the address, the map, the code, the WiFi, and copying works
        await guest.goto("/notifications");
        await guest.getByText("The address of your stay is here").first().click();
        await guest.waitForURL(/\/bookings\/[a-f0-9]{24}#arrive$/);
        const card = guest.locator("#arrive");
        await expect(card).toContainText("Behind the clock tower");
        await expect(card.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute("href", "https://maps.app.goo.gl/AbC123");
        await expect(card.locator(".ar-code")).toHaveText("4821#");
        await expect(card).toContainText("Blue door on the left.");
        for (const [nth, text] of [[0, address], [1, "4821#"], [2, "blue;boat\"9"]]) {
            const copy = card.locator(".ar-copy").nth(nth);
            await copy.click();
            await expect(copy).toContainText("Copied");
            expect((await guest.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n")).toBe(text);
        }
        await card.getByText("Join with another phone").click();
        expect(await card.locator("details img").evaluate((i) => /** @type {HTMLImageElement} */ (i).naturalWidth)).toBeGreaterThan(100);
        for (const page of people) expect(await sideways(page)).toBeLessThanOrEqual(0);
        expect(errors.flat()).toEqual([]);
    } finally {
        await c.db.collection("listings").deleteOne({ _id: insertedId });
        await c.close();
        for (const p of people) await p.context().close();
    }
});
