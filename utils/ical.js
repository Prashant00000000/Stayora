// @ts-check
// Reads and writes iCal (.ics) files, the format booking sites exchange calendars in. Only what a calendar of nights needs.
const pricing = require("./pricing.js");

const MAX_EVENTS = 3000;
const DAY = 86400000;

/** The day a DTSTART/DTEND falls on. Times in UTC are moved to India, times with their own zone stay on their day. @param {string} value @returns {Date | null} */
function dayOf(value) {
    const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
    if (!m) return null;
    const day = pricing.parseISODate(`${m[1]}-${m[2]}-${m[3]}`);
    return day && m[7] ? pricing.todayIST(new Date(+day + (+m[4] * 60 + +m[5]) * 60000)) : day;
}

/**
 * The events of a calendar as nights: from `start` up to, not including, `end`. null: this is not a whole iCal file
 * (an error page, or cut off in the middle), and then nothing may be concluded from it.
 * @param {string} text @returns {{ events: { start: Date, end: Date, uid: string, summary: string }[], repeats: boolean } | null}
 */
function parse(text) {
    const body = text.replace(/^\ufeff/, "").trim();
    if (!/^BEGIN:VCALENDAR\b/i.test(body) || !/END:VCALENDAR$/i.test(body)) return null;
    const events = []; let e = /** @type {Record<string, string> | null} */ (null), inner = 0, repeats = false;
    for (const line of body.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n")) {
        const m = /^([A-Za-z-]+)(?:;(?:"[^"]*"|[^":])*)?:(.*)$/.exec(line);
        if (!m) continue;
        const key = m[1].toUpperCase(), value = m[2].trim();
        if (key === "BEGIN") { if (e) inner++; else if (value.toUpperCase() === "VEVENT") e = {}; continue; }
        if (key !== "END") { if (e && !inner && !(key in e)) e[key] = value; continue; }
        if (inner) { inner--; continue; }                                         // the end of an alarm inside an event
        if (!e || value.toUpperCase() !== "VEVENT") continue;
        const ev = e, start = dayOf(ev.DTSTART || ""); e = null;
        if (!start || /^CANCELLED$/i.test(ev.STATUS || "") || /^TRANSPARENT$/i.test(ev.TRANSP || "")) continue;
        if (ev.RRULE || ev.RDATE) repeats = true;
        const allDay = /^\d{8}$/.test(ev.DTSTART), span = /^P(?:(\d{1,4})W|(\d{1,4})D)/i.exec(ev.DURATION || "");
        let end = dayOf(ev.DTEND || "") || (span ? new Date(+start + (+(span[1] || 0) * 7 + +(span[2] || 0)) * DAY) : start);
        if (end <= start) { if (!allDay) continue; end = new Date(+start + DAY); }   // a meeting of an hour takes no night
        events.push({ start, end, uid: ev.UID || "", summary: ev.SUMMARY || "" });
        if (events.length > MAX_EVENTS) return null;
    }
    return { events, repeats };
}

const esc = (/** @type {string} */ s) => s.replace(/[\\;,]/g, "\\$&").replace(/[\r\n]+/g, " ");
const ymd = (/** @type {Date} */ d) => pricing.toISO(d).replace(/-/g, "");

/** A line may have 75 bytes, the rest goes on a new line that starts with a space. @param {string} s */
function fold(s) {
    const lines = []; let line = "";
    for (const c of s) { if (Buffer.byteLength(line + c) > 74) { lines.push(line); line = " "; } line += c; }
    return [...lines, line].join("\r\n");
}

/** @param {string} name @param {{ start: Date, end: Date, uid: string, summary: string }[]} events @param {Date} [now] */
function build(name, events, now = new Date()) {
    const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
    return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Stayora//Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:" + esc(name),
        ...events.flatMap(e => ["BEGIN:VEVENT", "UID:" + e.uid, "DTSTAMP:" + stamp, "DTSTART;VALUE=DATE:" + ymd(e.start), "DTEND;VALUE=DATE:" + ymd(e.end), "SUMMARY:" + esc(e.summary), "END:VEVENT"]),
        "END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}

module.exports = { parse, build };
