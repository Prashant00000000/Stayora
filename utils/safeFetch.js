// @ts-check
// Downloads a text file from an address a user typed. Such an address could point at our own network (a database, a cloud
// provider's secrets page), so: https on the usual port only, and the IP address is checked at the moment of connecting, for
// every redirect too. Checking the name beforehand is not enough, because it can answer differently the second time.
const https = require("node:https");
const dns = require("node:dns");
const net = require("node:net");

const MAX_BYTES = 2 * 1024 * 1024, TIMEOUT = 7000, MAX_HOPS = 4;

const closed = new net.BlockList();
for (const [ip, bits] of /** @type {[string, number][]} */ ([["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24],
    ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4]])) closed.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of /** @type {[string, number][]} */ ([["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]])) closed.addSubnet(ip, bits, "ipv6");
const open6 = new net.BlockList();
open6.addSubnet("2000::", 3, "ipv6");       // the only part of IPv6 that is in public use

/** @param {string} ip */
const isPublic = (ip) => net.isIPv4(ip) ? !closed.check(ip, "ipv4") : net.isIPv6(ip) && open6.check(ip, "ipv6") && !closed.check(ip, "ipv6");

/** An address we are willing to open, or null. webcal:// is how calendars are often shared. @param {string} text */
function safeUrl(text) {
    let u;
    try { u = new URL(text.trim().replace(/^webcals?:\/\//i, "https://")); } catch (e) { return null; }
    const host = u.hostname.replace(/\.$/, "");
    if (u.protocol !== "https:" || u.port || u.username || u.password || !host.includes(".") || host.startsWith("[") || net.isIP(host)) return null;
    u.hash = "";
    return u;
}

/** @type {any} */
const lookup = (/** @type {string} */ host, /** @type {any} */ options, /** @type {any} */ done) => dns.lookup(host, { ...options, all: true }, (/** @type {any} */ err, /** @type {any} */ list) => {
    if (err) return done(err);
    if (!list.length || list.some((/** @type {any} */ a) => !isPublic(a.address))) return done(new Error("not a public address"));
    return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
});

/** @param {URL} u @param {AbortSignal} signal @returns {Promise<{ status: number, to: string, text: string }>} */
const once = (u, signal) => new Promise((resolve, reject) => {
    const req = https.request(u, { lookup, signal, agent: false, headers: { "user-agent": "Stayora-calendar/1.0", accept: "text/calendar, text/plain;q=0.9, */*;q=0.1", "accept-encoding": "identity" } }, (res) => {
        const status = res.statusCode || 0;
        if (status !== 200) { res.destroy(); return resolve({ status, to: String(res.headers.location || ""), text: "" }); }
        /** @type {Buffer[]} */ const parts = []; let size = 0;
        res.on("data", (d) => { size += d.length; if (size > MAX_BYTES) res.destroy(new Error("too big")); else parts.push(d); });
        res.on("end", () => resolve({ status, to: "", text: Buffer.concat(parts).toString("utf8") }));
        res.on("error", reject);
        res.on("aborted", () => reject(new Error("cut off")));
    });
    req.on("error", reject);
    req.end();
});

/** The text at this address. Throws when it can't be read; the reason is for the log, never for the page. @param {string} address @returns {Promise<string>} */
async function getText(address) {
    const signal = AbortSignal.timeout(TIMEOUT);
    let u = safeUrl(address);
    for (let hop = 0; hop < MAX_HOPS; hop++) {
        if (!u) throw new Error("address not allowed");
        const r = await once(u, signal);
        if (r.status === 200) return r.text;
        if (![301, 302, 303, 307, 308].includes(r.status) || !r.to) throw new Error("status " + r.status);
        let next; try { next = new URL(r.to, u).href; } catch (e) { throw new Error("bad redirect"); }
        u = safeUrl(next);
    }
    throw new Error("too many redirects");
}

module.exports = { getText, safeUrl, isPublic, lookup };
