"use strict";

// Subir nota con tipo (Netie, 4-dic-2026): Mar no veia la opcion de
// bonificacion. El recuadro «Arrastra aqui el PDF» subia la nota directo como
// pedido normal sin mostrar el tipo. Toda subida debe pasar por la ventana
// donde se elige el tipo de nota.

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
const hoja = html.slice(html.indexOf('id="overlayUp"'), html.indexOf("<!-- Modal: Pago -->"));

test("el recuadro de arriba abre la ventana con el tipo de nota", () => {
  assert.match(html, /\$\("zonaPdf"\)\.addEventListener\("click", openUp\)/);
  assert.doesNotMatch(html, /\$\("zonaPdf"\)\.addEventListener\("click", \(\) => fileInput\.click\(\)\)/);
});

test("en la ventana, el tipo de nota va antes de elegir el PDF", () => {
  assert.ok(hoja.indexOf('id="tipoNota"') > -1, "falta el tipo de nota en la ventana");
  assert.ok(hoja.indexOf('id="tipoNota"') < hoja.indexOf('id="dropZone"'), "el tipo debe ir antes del PDF");
});

test("un PDF soltado fuera de la ventana espera a que se elija el tipo", () => {
  assert.match(html, /function esperarTipo\(f\)/);
  assert.match(html, /t === "drop" && e\.dataTransfer && e\.dataTransfer\.files\[0\]\) esperarTipo\(/);
  assert.match(html, /id="upPendBtn"/);
});
