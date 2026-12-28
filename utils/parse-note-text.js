"use strict";

function parseMoney(raw) {
  // Accept conventional monetary formats without grabbing neighbouring columns.
  const s = String(raw || "").trim();
  if (!s) return null;
  let normalized;
  if (/^\d+(?:[.,]\d{1,2})?$/.test(s)) {
    normalized = s.replace(",", ".");
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s)) {
    normalized = s.replace(/,/g, "");
  } else if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s)) {
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else {
    return null;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function extractTotalFromText(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const amounts = new Set();
  // Explicit TOTAL only, never SUBTOTAL / TOTAL PVP / TOTAL PRODUCTOS.
  const label = "(?:TOTAL(?:\\s+A\\s+PAGAR)?|IMPORTE\\s+TOTAL)";
  const inline = new RegExp("\\b" + label + "\\s*[:\\-]?\\s*\\$?\\s*([0-9][0-9.,]*)(?=$|\\s)", "gi");
  const onlyLabel = new RegExp("^" + label + "\\s*[:\\-]?\\s*$", "i");
  for (let i = 0; i < lines.length; i++) {
    for (const m of lines[i].matchAll(inline)) {
      const val = parseMoney(m[1]);
      if (val !== null) amounts.add(val);
    }
    if (onlyLabel.test(lines[i]) && /^\$?\s*[0-9][0-9.,]*$/.test(lines[i + 1] || "")) {
      const val = parseMoney(lines[i + 1].replace(/^\$\s*/, ""));
      if (val !== null) amounts.add(val);
    }
  }
  // Do not guess which of conflicting totals is the total of the note.
  return amounts.size === 1 ? [...amounts][0] : null;
}

function extractClienteFromText(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const label = "(?:CLIENTE|NOMBRE|RAZ[ÓO]N\\s+SOCIAL)";
  const otherLabels = /(?:^|\s)(?:SAL[ÓO]N|DISTRIBUIDOR|DIRECCI[ÓO]N|TEL[ÉE]FONO|FECHA(?:\s+DE\s+ENTREGA)?|RFC|FOLIO|TOTAL|SUBTOTAL|BODEGA)\s*[:\-]/i;
  const inline = new RegExp("\\b" + label + "\\s*[:\\-]\\s*(.+)$", "i");
  const onlyLabel = new RegExp("^" + label + "\\s*[:\\-]?\\s*$", "i");
  const clean = (raw) => {
    const v = raw.split(otherLabels)[0].trim();
    return v.length >= 3 && /\p{L}/u.test(v) &&
      !/^(RFC|FECHA|FOLIO|TOTAL|SUBTOTAL|SAL[ÓO]N|DISTRIBUIDOR|CLIENTE|NOMBRE)$/i.test(v)
      ? v : null;
  };

  for (const l of lines) {
    const m = l.match(inline);
    if (m && m[1]) {
      const v = clean(m[1]);
      if (v) return v;
    }
  }
  for (let i = 0; i < lines.length - 1; i++) {
    if (onlyLabel.test(lines[i])) {
      const v = clean(lines[i + 1]);
      if (v) return v;
    }
  }
  for (const l of lines) {
    const m = l.match(/^(\d{4,})\s*[-–—]\s*(.+)$/);
    const v = m && clean(m[2]);
    if (v) return `${m[1]} - ${v}`;
  }
  return null;
}

module.exports = { extractClienteFromText, extractTotalFromText };
