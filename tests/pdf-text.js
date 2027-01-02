// For tests: the text of a PDF made by utils/pdf.js, one piece per line. pdfkit compresses the page streams, so each one is unpacked first.
const zlib = require("zlib");

/** @param {Buffer} buf */
module.exports = function pdfText(buf) {
  const s = Buffer.from(buf).toString("latin1"); let out = "", i = 0;
  while ((i = s.indexOf(">>\nstream\n", i)) !== -1) {
    const start = i + 10, e = s.indexOf("\nendstream", start);
    if (e === -1) break;
    try { out += zlib.inflateSync(Buffer.from(s.slice(start, e), "latin1")).toString("latin1"); } catch (x) { }
    i = e + 10;
  }
  // Text is written as [<hex> kerning <hex> ...] TJ: join the hex pieces of each line back into words
  return (out.match(/\[[^\]]*\] TJ/g) || []).map(tj => (tj.match(/<([0-9a-f]+)>/gi) || []).map(h => Buffer.from(h.slice(1, -1), "hex").toString("latin1")).join("")).join("\n");
};
