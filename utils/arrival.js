// @ts-check
// Small helpers for the check-in details of a place (services/stayGuide.js). Nothing here touches the database.

// Taken out of what a host writes: control characters, invisible ones, and the marks that turn text around (an address has to
// read the same for everyone). U+200C and U+200D stay, because Hindi needs them.
const HIDDEN = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;

/** @param {string} s @param {boolean} [many] several lines are fine; otherwise it becomes one line */
function tidy(s, many = false) {
    const lines = s.replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n").replace(/[\t\u00a0]/g, " ").replace(HIDDEN, "").split("\n").map(x => x.trim());
    return (many ? lines.join("\n").replace(/\n{3,}/g, "\n\n") : lines.filter(Boolean).join(" ")).trim();
}

/** An address on one line, for emails, the e-ticket and a map search. @param {string} s */
const oneLine = (s) => s.replace(/\s*,?\s*\n\s*/g, ", ");

/**
 * The Google Maps link in what the host pasted ("" when there is none). Nothing but Google Maps: a guest must be able to trust this button.
 * @param {string} text
 */
function mapLink(text) {
    const found = /https:\/\/[^\s<>"']+/i.exec(text), at = found ? found[0] : "https://" + text.trim();
    let u;
    try { u = new URL(at); } catch (e) { return ""; }
    if (u.port || u.username || u.password) return "";
    const maps = u.pathname === "/maps" || u.pathname.startsWith("/maps/");
    const ok = u.hostname === "maps.app.goo.gl" ? u.pathname.length > 1
        : u.hostname === "goo.gl" ? u.pathname.startsWith("/maps/")
        : /^maps\.google\.(com|co\.in)$/.test(u.hostname) ? maps || u.pathname === "/"
        : /^(www\.)?google\.(com|co\.in)$/.test(u.hostname) && maps;
    return ok ? u.href : "";
}

/** A Google Maps search for an address, when the host gave no link. @param {string} address @param {{ location?: string, country?: string }} near */
function mapSearch(address, near) {
    const line = oneLine(address), more = [near.location, near.country].filter(x => x && !line.toLowerCase().includes(x.toLowerCase()));
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([line, ...more].join(", "));
}

/** What a WiFi QR code says: a phone that scans it offers to join. @param {string} name @param {string} password */
function wifiText(name, password) {
    const safe = (/** @type {string} */ s) => s.replace(/[\\;,:"]/g, "\\$&");
    return password ? `WIFI:T:WPA;S:${safe(name)};P:${safe(password)};;` : `WIFI:T:nopass;S:${safe(name)};;`;
}

module.exports = { tidy, oneLine, mapLink, mapSearch, wifiText };
