// @ts-check
// Work the user doesn't need to wait for (a "new login" email, the verification email) runs after the
// response is sent, so login and signup answer faster.
//
// On Vercel a function is paused as soon as the response is sent, and anything still running can be lost.
// Vercel's runtime provides waitUntil(promise), which keeps the function alive until that promise settles.
// It is reached the same way the official @vercel/functions package does (a global request context), without
// adding that package. If it is not there while running on Vercel, the work is awaited before the response,
// exactly as before, so nothing is ever lost.
//
// Tests (NODE_ENV=test) also await, so they can check the result right after the request.

const CONTEXT = Symbol.for("@vercel/request-context");

/** @returns {((p: Promise<any>) => void) | null} */
function vercelWaitUntil() {
    try {
        const store = /** @type {any} */ (globalThis)[CONTEXT];
        const ctx = store && typeof store.get === "function" ? store.get() : null;
        return ctx && typeof ctx.waitUntil === "function" ? ctx.waitUntil.bind(ctx) : null;
    } catch (e) {
        return null;
    }
}

/**
 * Runs `task` after the response when that is safe, otherwise right now. Never throws: a failure is logged.
 * Always `await` the result: it resolves at once when the task was deferred, or when the task is done.
 * @param {string} label  shown in the log if the task fails
 * @param {() => any} task
 * @returns {Promise<void>}
 */
function afterResponse(label, task) {
    const run = () => Promise.resolve().then(task).then(() => { }, (e) => { console.error(`[after-response] ${label}:`, e && e.message); });
    if (process.env.NODE_ENV === "test") return run();
    const waitUntil = vercelWaitUntil();
    if (waitUntil) { waitUntil(run()); return Promise.resolve(); }
    if (process.env.VERCEL) return run();   // no way to keep the function alive: do it before responding
    run();                                  // a long-running server keeps going after the response
    return Promise.resolve();
}

module.exports = { afterResponse, vercelWaitUntil };
