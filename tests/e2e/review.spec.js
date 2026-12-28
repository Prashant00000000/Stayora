// Browser tests of photos in reviews, on a phone: choose photos, take one out again, keep everything when sending fails,
// post, open a photo full screen, add another one later, and delete the review (its photos go too).
// The second test: a photo that was chosen is never lost without a word.
const path = require("node:path");
const { test, expect } = require("@playwright/test");
const { offline, watchErrors, signUp, addPastStay } = require("./helpers.js");

const photo = (name) => path.join(__dirname, "..", "..", "docs", "images", name);

test("a guest who stayed posts a review with photos", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await offline(page);
    const errors = watchErrors(page);
    const name = "e2ephoto" + Date.now().toString(36);
    await signUp(page, name, "Lake-View-2026!q");
    await page.goto(`/listings/${await addPastStay(name)}#reviews`);

    const input = page.locator("#syReviewForm input[type=file]"), tiles = page.locator(".rv-tile"), say = page.locator("#rvSay"), post = page.locator("#syPost"), problem = page.locator("#syErr");
    await input.setInputFiles([photo("home.jpg"), photo("listing.jpg"), photo("stays.jpg")]);
    await expect(tiles).toHaveCount(3);
    await expect(say).toHaveText("3 of 4 photos");
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await expect(say).toContainText("Only JPG, PNG or WEBP");
    await expect(tiles).toHaveCount(3);
    await input.setInputFiles([photo("booking.jpg"), photo("admin.jpg")]);
    await expect(say).toContainText("up to 4 photos");
    await expect(tiles).toHaveCount(4);
    for (const n of [4, 2]) await page.getByRole("button", { name: "Remove photo " + n }).click();
    await expect(tiles).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), "no sideways scroll").toBeLessThanOrEqual(390);

    await post.click();
    await expect(problem).toContainText("select a star rating");
    await page.locator("label[for=star4]").click();
    await page.fill("#syComment", "Mist on the lake every morning");
    await page.route("**/reviews", (r) => r.abort());
    await post.click();
    await expect(problem).toContainText("was not sent");
    await expect(tiles).toHaveCount(2);
    await expect(page.locator("#syComment")).toHaveValue("Mist on the lake every morning");
    await page.unroute("**/reviews");
    await Promise.all([page.waitForNavigation(), post.click()]);
    await expect(page.getByText("Your review and 2 photos have been posted.")).toBeVisible();

    const review = page.locator(".sy-rev", { hasText: "Mist on the lake every morning" }), thumbs = review.locator(".rv-phs a");
    await expect(thumbs).toHaveCount(2);
    const file = await thumbs.first().getAttribute("href");
    expect((await page.request.get(file)).status()).toBe(200);
    await thumbs.nth(1).click();
    const viewer = page.locator("#glDialog"), big = page.locator("#glImg");
    await expect(page.locator("#glCount")).toHaveText("2 / 2");
    await expect(page.locator("#glCap")).toContainText("Photo by " + name);
    await expect.poll(() => big.evaluate((i) => i.naturalWidth)).toBeGreaterThan(100);
    const [img, stage] = await Promise.all([big.boundingBox(), page.locator("#glStage").boundingBox()]);
    if (!img || !stage) throw new Error("No photo on the screen");
    expect(img.height, "the whole photo is on the screen").toBeLessThanOrEqual(stage.height + 1);
    expect(img.width).toBeLessThanOrEqual(stage.width + 1);
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#glCount")).toHaveText("1 / 2");
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();

    // Later: another photo, straight from the posted review
    const more = review.locator("form[data-rv-more] input[type=file]"), note = review.locator("form[data-rv-more] .rv-say");
    await more.setInputFiles([photo("home.jpg"), photo("listing.jpg"), photo("stays.jpg")]);
    await expect(note).toHaveText("You can add up to 2 more photos.");
    await more.setInputFiles({ name: "damaged.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
    await expect(note).toContainText("not a photo we can open");
    await Promise.all([page.waitForNavigation(), more.setInputFiles(photo("stays.jpg"))]);
    await expect(page.getByText("1 photo added to your review.")).toBeVisible();
    await expect(thumbs).toHaveCount(3);

    await review.getByRole("button", { name: "Delete review" }).click();
    await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Yes, delete" }).click()]);
    await expect(page.locator(".sy-rev", { hasText: "Mist on the lake every morning" })).toHaveCount(0);
    expect((await page.request.get(file)).status(), "the photo is gone with the review").toBe(404);
    expect(errors).toEqual([]);
});

test("a chosen photo is never lost without a word", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await offline(page);
    const name = "e2elate" + Date.now().toString(36);
    await signUp(page, name, "Lake-View-2026!q");
    const input = page.locator("#syReviewForm input[type=file]"), post = page.locator("#syPost");

    // Chosen before the page's script was ready
    let start = () => {};
    const late = new Promise((ok) => { start = () => ok(null); });
    await page.route("**/js/review-form.js*", async (r) => { await late; await r.continue(); });
    await page.goto(`/listings/${await addPastStay(name)}#reviews`, { waitUntil: "commit" });
    await input.setInputFiles(photo("home.jpg"));
    start();
    await expect(page.locator(".rv-tile")).toHaveCount(1);
    await expect(page.locator("#rvSay")).toHaveText("1 of 4 photos");

    // Taken out of the request on its way: the server does not accept that, and the browser sends the form again by itself
    await page.evaluate(() => {
        const real = window.fetch;
        window.fetch = (url, o) => { if (o && o.body instanceof FormData) o.body.delete("photos"); return real(url, o); };
    });
    await page.locator("label[for=star5]").click();
    await page.fill("#syComment", "Pancakes on the porch");
    await Promise.all([page.waitForNavigation(), post.click()]);
    await expect(page.getByText("Your review and 1 photo have been posted.")).toBeVisible();
    const review = page.locator(".sy-rev", { hasText: "Pancakes on the porch" });
    await expect(review.locator(".rv-phs a")).toHaveCount(1);
    await review.getByRole("button", { name: "Delete review" }).click();
    await Promise.all([page.waitForNavigation(), page.getByRole("button", { name: "Yes, delete" }).click()]);

    // The only file can't be used: the guest is asked before the review goes without a photo
    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await page.locator("label[for=star5]").click();
    await page.fill("#syComment", "Pancakes on the porch");
    await post.click();
    await expect(page.locator("#syErr")).toContainText("Your photo was not added");
    await expect(review).toHaveCount(0);
});
