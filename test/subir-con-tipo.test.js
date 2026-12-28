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

test("la subida desde el selector móvil solo confirma éxito con cliente y total, muestra error y conserva el diálogo si falta alguno", async () => {
  const vm = require("node:vm");
  const code = html.slice(html.indexOf("    async function uploadFile(file)"), html.indexOf("    // Hojas"));
  assert.ok(code.includes("fetch(\"/api/upload\""));
  const run = async (response) => {
    const calls = [];
    const field = () => ({ value: "", style: {} });
    const tipoNotaSelect = { value: "pedido" };
    const ctx = {
      tipoNotaSelect,
      justificacionInput: field(),
      notaOrigenIdInput: field(),
      hintPrecioTipo: field(),
      origenPicker: { resolveId: () => "" },
      FormData: class { append(k, v) { calls.push(["append", k, v]); } },
      fetch: async () => ({ json: async () => response }),
      setMsg: (type, value) => calls.push(["msg", type, value]),
      closeUp: () => calls.push(["close"]),
      refreshList: async () => calls.push(["refresh"]),
    };
    vm.createContext(ctx);
    await vm.runInContext(code + '\n uploadFile("archivo.pdf")', ctx);
    return calls;
  };
  const oldInvalid = await run({ ok: true, nota: { cliente: null, total: null } });
  assert.ok(oldInvalid.some(([tag, type, msg]) => tag === "msg" && type === "err" && /cliente y total/.test(msg)));
  assert.ok(!oldInvalid.some(([tag]) => tag === "close"));
  const rejected = await run({ ok: false, message: "No pude leer cliente y total en el PDF." });
  assert.ok(rejected.some(([tag, type, msg]) => tag === "msg" && type === "err" && /cliente y total/.test(msg)));
  assert.ok(!rejected.some(([tag]) => tag === "close"));
  const valid = await run({ ok: true, nota: { cliente: "Cliente Prueba", total: 0 } });
  assert.ok(valid.some(([tag, type]) => tag === "msg" && type === "ok"));
  assert.ok(valid.some(([tag]) => tag === "close"));
});
