"use strict";

// Prueba con testers de IA (8-dic-2026): en el tablero de Mar, «Guardar pago»
// con el monto vacío no decía nada, y al guardar un pago no salía ningún
// «registrado»: la hoja solo se cerraba.

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
const i = html.indexOf('savePay.addEventListener("click"');
const cuerpo = html.slice(i, html.indexOf("});", html.indexOf("closePay();", i)));

test("la hoja de pago tiene un renglón para avisos", () => {
  assert.match(html, /id="payErr"/);
});

test("guardar sin monto pide escribir el monto", () => {
  assert.match(cuerpo, /Escribe el monto/);
});

test("al guardar un pago avisa que quedó registrado", () => {
  assert.match(cuerpo, /registrado/);
});
