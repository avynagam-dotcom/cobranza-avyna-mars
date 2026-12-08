"use strict";

// La regla es 14 días (Netie, 8-dic-2026). La ventana de «Marcar entregado»
// decía 15 aunque el servidor ya calculaba 14.

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");

test("la ventana de entrega dice 14 días, no 15", () => {
  assert.doesNotMatch(html, /15 días/);
  assert.match(html, /vencimiento en <b>14 días<\/b>/);
});
