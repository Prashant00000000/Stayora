// Security headers and the Content Security Policy (moved out of app.js; same behaviour).
const isProd = process.env.NODE_ENV === "production";
// Scripts: only our own files, the two CDNs we use (jsdelivr, Razorpay Checkout) and inline <script> blocks that carry
// this response's nonce. There is no 'unsafe-inline' for scripts, so a script injected into a page (XSS) does not run,
// and onclick="..." style handlers are blocked too. Inline style="" attributes are still allowed for styles
// (templates use them; styles can't run code). Plugins, <base> tags and framing our pages (clickjacking) are blocked.
//
// CSP_MODE (rollout switch):
//   enforce (default)  the strict policy is enforced
//   report-only        the old policy (scripts with 'unsafe-inline') is enforced and the strict one only reports what
//                      it would block to /csp-report (Admin > Operations, area "csp"). For trying it on a preview first.
// referrerPolicy: browser ka normal default (helmet ka no-referrer form submit par Origin: null bhejta hai)
const CSP_MODE = process.env.CSP_MODE === "report-only" ? "report-only" : "enforce";
// Cloudflare Turnstile (bot check) is allowed only when its keys are set
const TURNSTILE = (process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY) ? ["https://challenges.cloudflare.com"] : [];
// Vercel's preview toolbar (vercel.live) is allowed on Preview deployments only, never in Production
const VERCEL_LIVE = process.env.VERCEL_ENV === "preview" ? ["https://vercel.live"] : [];
const SCRIPT_HOSTS = ["https://cdn.jsdelivr.net", "https://checkout.razorpay.com", "https://*.razorpay.com", ...TURNSTILE, ...VERCEL_LIVE];
const nonceSrc = (req, res) => `'nonce-${res.locals.cspNonce}'`;
const cspDirectives = (strict) => ({
    defaultSrc: ["'self'"],
    scriptSrc: strict ? ["'self'", nonceSrc, ...SCRIPT_HOSTS] : ["'self'", "'unsafe-inline'", ...SCRIPT_HOSTS],
    scriptSrcAttr: strict ? ["'none'"] : ["'unsafe-inline'"],
    styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com"],
    fontSrc: ["'self'", "data:", "https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net"],
    imgSrc: ["'self'", "data:", "blob:", "https:"],
    // The service worker (public/sw.js) caches the Bootstrap / Font Awesome files from the CDNs, which needs connect-src
    connectSrc: ["'self'", "https://*.razorpay.com", "https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com", ...VERCEL_LIVE],
    frameSrc: ["https://maps.google.com", "https://www.google.com", "https://*.razorpay.com", ...TURNSTILE, ...VERCEL_LIVE],
    workerSrc: ["'self'"],
    manifestSrc: ["'self'"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'self'"],
    formAction: ["'self'", "https://accounts.google.com", "https://github.com", "https://*.razorpay.com"],
    reportUri: ["/csp-report"],
    upgradeInsecureRequests: isProd ? [] : null
});

// Adds the headers to the app. Returns the mode, for the CSP report handler.
function install(app, helmet) {
    if (!helmet) return CSP_MODE;
    app.use(helmet({
        contentSecurityPolicy: { useDefaults: false, directives: cspDirectives(CSP_MODE === "enforce") },
        crossOriginEmbedderPolicy: false,
        referrerPolicy: { policy: "strict-origin-when-cross-origin" }
    }));
    if (CSP_MODE === "report-only") app.use(helmet.contentSecurityPolicy({ useDefaults: false, reportOnly: true, directives: cspDirectives(true) }));
    return CSP_MODE;
}

module.exports = { install, cspDirectives, CSP_MODE };
