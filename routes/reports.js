// Browser reports (moved out of app.js; same behaviour).
const express = require("express");
const monitor = require("../utils/monitor.js");

module.exports = function ({ rateLimit, CSP_MODE }) {
    const router = express.Router();
    // Browser reports: CSP violations, and JavaScript errors on our pages (sent by the small script in layouts/boilerplate.ejs). Small bodies, rate
    // limited, stored through the monitor (which strips anything secret). They always answer 204 and never fail loudly.
    const reportJson = express.json({ type: ["application/csp-report", "application/json", "application/reports+json"], limit: "8kb" });
    const reportLimiter = rateLimit ? rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: false, legacyHeaders: false, handler: (req, res) => res.status(204).end() }) : (req, res, next) => next();
    router.post("/csp-report", reportLimiter, reportJson, (req, res) => {
        const b = req.body || {};
        const r = b["csp-report"] || (Array.isArray(b) && b[0] && b[0].body) || {};
        monitor.event("csp", "CSP blocked: " + String(r["violated-directive"] || r["effective-directive"] || r.effectiveDirective || "?").slice(0, 60),
            { level: "warning", req, meta: { blocked: String(r["blocked-uri"] || r.blockedURL || "").slice(0, 200), page: String(r["document-uri"] || r.documentURL || "").split("?")[0].slice(0, 200), sample: String(r["script-sample"] || r.sample || "").slice(0, 80), mode: CSP_MODE } });
        res.status(204).end();
    });
    router.post("/client-errors", reportLimiter, reportJson, (req, res) => {
        const site = req.get("sec-fetch-site");
        if (site && site !== "same-origin") return res.status(204).end();
        const b = req.body || {};
        monitor.event("browser", "Browser error: " + String(b.message || "?").slice(0, 200),
            { level: "warning", req, meta: { page: String(b.page || "").split("?")[0].slice(0, 200), source: String(b.source || "").split("?")[0].slice(0, 200), line: Number(b.line) || 0 } });
        res.status(204).end();
    });
    return router;
};
