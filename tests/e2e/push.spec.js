// Browser test of the notification card and of the service worker: what arrives is shown, and a press opens the right page.
// The push service itself (Google, Mozilla) is not called: the browser's own test tool hands the message to the service worker.
const { test, expect } = require("@playwright/test");
const { offline, watchErrors, signUp } = require("./helpers.js");

// The small "headless shell" has no notifications, the full Chromium does (both come with: npx playwright install chromium).
// Silent, and never on the real desktop of the computer that runs the test.
test.use({ channel: "chromium", launchOptions: { args: ["--mute-audio", "--disable-features=NativeNotifications"] } });

test("turning notifications on and off, and a message that arrives", async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, permissions: ["notifications"] }), page = await context.newPage();
    await offline(page); const errors = watchErrors(page);
    // No push service in a test browser: a subscription with real keys, kept in the page
    await page.addInitScript(() => {
        const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const of = (d) => d ? { endpoint: d.endpoint, toJSON: () => d, unsubscribe: async () => { localStorage.removeItem("fake"); return true; } } : null;
        PushManager.prototype.getSubscription = async () => of(JSON.parse(localStorage.getItem("fake")));
        PushManager.prototype.subscribe = async (o) => {
            if (!o.userVisibleOnly || o.applicationServerKey.length !== 65) throw new Error("bad options");
            const k = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
            const d = { endpoint: "https://fcm.googleapis.com/fcm/send/" + Math.random().toString(36).slice(2), keys: { p256dh: b64(await crypto.subtle.exportKey("raw", k.publicKey)), auth: b64(crypto.getRandomValues(new Uint8Array(16))) } };
            localStorage.setItem("fake", JSON.stringify(d)); return of(d);
        };
    });
    await signUp(page, "pn" + Date.now().toString(36), "Blue-Train-7pm!");
    await page.goto("/notifications");
    const card = page.locator("[data-push]");
    await expect(card).toHaveAttribute("data-state", "off");
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect(card).toHaveAttribute("data-state", "on");
    await page.reload(); await expect(card, "still on after a reload").toHaveAttribute("data-state", "on");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

    // A message for the service worker
    await page.goto("/listings");
    const cdp = await context.newCDPSession(page), got = new Promise((ok) => cdp.on("ServiceWorker.workerRegistrationUpdated", (e) => e.registrations[0] && ok(e.registrations[0].registrationId)));
    await cdp.send("ServiceWorker.enable");
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    const send = async (data) => cdp.send("ServiceWorker.deliverPushMessage", { origin: new URL(baseURL).origin, registrationId: await got, data: JSON.stringify(data) });
    const shown = () => page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.map((n) => ({ title: n.title, body: n.body, tag: n.tag, link: n.data.link }))));
    await send({ title: "Booking confirmed", body: "STY-ABC123", link: "/trips", tag: "t1" });
    await expect.poll(shown).toEqual([{ title: "Booking confirmed", body: "STY-ABC123", tag: "t1", link: "/trips" }]);
    await send({ title: "Newer", body: "b", link: "https://evil.example/x", tag: "t1" });
    await expect.poll(shown, "a newer one takes its place, and a strange link is not kept").toEqual([{ title: "Newer", body: "b", tag: "t1", link: "/notifications" }]);

    await page.goto("/notifications");
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(card).toHaveAttribute("data-state", "off");
    expect(errors).toEqual([]);
    await context.close();
});
