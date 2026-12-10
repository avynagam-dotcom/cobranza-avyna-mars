"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");
const { setupTestServer, cleanupTestServer } = require("./_helpers");

test("Mar recibe cobranza y atraso, sin utilidad ni margen en la API", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    fs.writeFileSync(path.join(process.env.DATA_DIR, "notas.json"), JSON.stringify([{
      id: "pedido", tipo: "pedido", total: 1000, pagado: 200,
      deliveredAt: "2026-01-01T12:00:00Z", dueAt: "2026-01-15T12:00:00Z",
      pagos: [{ monto: 200, comision: 8.12 }],
    }]));
    const { body } = await request(app).get("/api/kpis").expect(200);
    assert.equal(body.totalCobrado, 200);
    assert.equal(body.totalSaldo, 800);
    assert.equal(body.montoDebidoUrgente + body.montoCarteraVieja, 800);
    assert.equal(body.totalComisiones, 8.12);
    assert.deepEqual(Object.keys(body).filter(k => /utilidad|margin|margen/i.test(k)), []);
  } finally {
    cleanupTestServer(tmpDir);
  }
});

test("el documento servido y su exportación muestran atraso sin utilidad", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    const { text } = await request(app).get("/").expect(200);
    assert.match(text, /Atraso en cobranza/);
    assert.doesNotMatch(text, /utilidad|dUtil|a-margen/i);
  } finally {
    cleanupTestServer(tmpDir);
  }
});
