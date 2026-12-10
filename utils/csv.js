// CSV banana (Excel / Google Sheets mein khulta hai).
// Cell "=", "+", "-", "@" se shuru ho to Excel use formula samajh kar chala deta hai (CSV injection):
// aisi cell ke aage ' lagate hain. Har cell quotes mein, andar ke quotes double.
const cell = (v) => {
    if (v === undefined || v === null) return '""';
    let s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
};

// header: ["Code", ...], rows: [[...], ...]. BOM se Excel rupee / Hindi akshar sahi dikhata hai.
function toCsv(header, rows) {
    return "﻿" + [header, ...rows].map(r => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

function sendCsv(res, filename, header, rows) {
    res.set({
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store"
    });
    res.send(toCsv(header, rows));
}

module.exports = { toCsv, sendCsv, cell };
