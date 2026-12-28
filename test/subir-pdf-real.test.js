"use strict";

const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const request = require("supertest");
const { extractClienteFromText, extractTotalFromText } = require("../utils/parse-note-text");

// Real upload route, no mock extractor; records/files strictly isolated.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mar-pdf-real-test-"));
process.env.NODE_ENV = "test";
process.env.AUTH_DISABLED = "1";
process.env.DATA_DIR = path.join(tmp, "data");
process.env.UPLOADS_DIR = path.join(tmp, "uploads");
const app = require("../server");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

function pdf(name, total, malformed = false) {
  const filename = path.join(tmp, `synthetic-${name}-${String(total)}.pdf`);
  // Synthetic PDF: labels painted first, then values, as in the AVYNA form.
  // Offset baseline 0.5 mm (~1.42pt) on the right-hand totals.
  const script = `
from fpdf import FPDF
pdf = FPDF()
pdf.add_page()
pdf.set_font("Helvetica", size=10)
pdf.text(14, 40, "CLIENTE:")
pdf.text(120, 40, "SALON:")
pdf.text(120, 210, "TOTAL PRODUCTOS 19")
pdf.text(120, 220, "SUBTOTAL:")
pdf.text(120, 240, "TOTAL:")
pdf.set_font("Helvetica", size=9)
pdf.text(30, 40.14, "Cliente Prueba")
pdf.text(140, 40.14, "DISTRIBUIDOR: Demo")
pdf.text(177, 220.5, "$3,999.00")
${malformed ? '' : `pdf.text(177, 240.5, ${JSON.stringify(total)})`}
pdf.output(${JSON.stringify(filename)})
`;
  execFileSync("python3", ["-c", script]);
  return fs.readFileSync(filename);
}

test("POST real del móvil interpreta etiquetas y valores de AVYNA pintados por separado", async () => {
  const original = pdf("ok", "$2,345.67");
  const response = await request(app)
    .post("/api/upload")
    .set("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")
    .field("tipo", "pedido")
    .attach("pdf", original, "Nota prueba.pdf");
  assert.equal(response.status, 200);
  assert.equal(response.body.ok, true);
  const nota = response.body.nota;
  assert.equal(nota.cliente, "Cliente Prueba");
  assert.equal(nota.total, 2345.67);
  assert.equal(nota.saldo, 2345.67);
  const list = await request(app).get("/api/notas");
  assert.deepEqual(list.body.notas.find(n => n.id === nota.id), nota);
  const invalid = await request(app)
    .post("/api/upload")
    .field("tipo", "pedido")
    .attach("pdf", pdf("missing", "", true), "Nota prueba.pdf");
  assert.equal(invalid.status, 422);
  assert.equal(invalid.body.ok, false);
  const afterUpload = await request(app).get("/api/notas");
  assert.deepEqual(afterUpload.body.notas.find(n => n.id === nota.id), nota);
  assert.equal(afterUpload.body.notas.length, 1);
  assert.deepEqual(fs.readFileSync(path.join(process.env.UPLOADS_DIR, nota.filename)), original);
});

test("PDF sin total distinto del subtotal no llega al historial; mensaje en español", async () => {
  const response = await request(app)
    .post("/api/upload")
    .field("tipo", "pedido")
    .attach("pdf", pdf("missing-new", "", true), "Nota nueva.pdf");
  assert.equal(response.status, 422);
  assert.equal(response.body.ok, false);
  assert.match(response.body.message, /cliente y total/i);
  assert.equal((await request(app).get("/api/notas")).body.notas.length, 1);
});

test("PDF inválido no se reporta como recibido y no crea nota", async () => {
  const response = await request(app).post("/api/upload").attach("pdf", Buffer.from("no es PDF"), "inválido.pdf");
  assert.equal(response.status, 422);
  assert.equal(response.body.ok, false);
  assert.match(response.body.message, /leer el PDF/i);
  assert.equal((await request(app).get("/api/notas")).body.notas.length, 1);
});

test("Un total cero explícito es válido; múltiples importes contradictorios no", async () => {
  assert.equal(extractTotalFromText("TOTAL PRODUCTOS 5\nSUBTOTAL: 399.00\nTOTAL: $0.00"), 0);
  assert.equal(extractTotalFromText("SUBTOTAL: 399.00\nTOTAL: 12.50\nTOTAL: 44.00"), null);
  assert.equal(extractTotalFromText("TOTAL: $1.234,50"), 1234.50);
  assert.equal(extractTotalFromText("TOTAL: $1,234.50"), 1234.50);
  assert.equal(extractTotalFromText("SUBTOTAL: $99.00"), null);
  assert.equal(extractClienteFromText("CLIENTE: SALON: DISTRIBUIDOR: DEMO"), null);
});
