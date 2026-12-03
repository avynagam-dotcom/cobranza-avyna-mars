"use strict";

// Reabrir una nota liquidada (portado del tablero de Netie, 3-dic-2026): solo en casos muy
// particulares y siempre con justificación. Registrar un pago o ajuste sobre
// una nota liquidada sin justificación se rechaza en el servidor.

const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const request = require("supertest");
const { setupTestServer, cleanupTestServer } = require("./_helpers");

function escribirNotas(notas) {
  fs.writeFileSync(path.join(process.env.DATA_DIR, "notas.json"), JSON.stringify(notas, null, 2));
}
function leerNota(id) {
  const notas = JSON.parse(fs.readFileSync(path.join(process.env.DATA_DIR, "notas.json"), "utf8"));
  return notas.find((n) => n.id === id);
}
const entregada = new Date(Date.now() - 5 * 864e5).toISOString();
const liquidada = { id: "liq", cliente: "Ana Liquidada", total: 500, pagado: 500, tipo: "pedido", deliveredAt: entregada, pagos: [{ id: "p1", fecha: entregada, monto: 500 }] };
const abierta = { id: "abi", cliente: "Bea Debe", total: 500, pagado: 0, tipo: "pedido", deliveredAt: entregada, pagos: [] };

test("pago sobre nota liquidada sin justificación se rechaza", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    const res = await request(app).post("/api/pago").send({ id: "liq", monto: -100 });
    assert.strictEqual(res.status, 400);
    assert.match(res.body.message, /justific/i);
    assert.strictEqual(leerNota("liq").pagos.length, 1);
  } finally {
    cleanupTestServer(tmpDir);
  }
});

test("pago sobre nota liquidada con justificación se guarda con su razón", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    const res = await request(app).post("/api/pago").send({ id: "liq", monto: -100, justificacion: "Pago duplicado por error el 20-nov" });
    assert.strictEqual(res.status, 200);
    const n = leerNota("liq");
    assert.strictEqual(n.pagos.length, 2);
    assert.strictEqual(n.pagos[1].justificacion, "Pago duplicado por error el 20-nov");
    assert.strictEqual(n.pagado, 400);
  } finally {
    cleanupTestServer(tmpDir);
  }
});

test("pago sobre nota que aún debe no pide justificación", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    const res = await request(app).post("/api/pago").send({ id: "abi", monto: 200 });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(leerNota("abi").pagado, 200);
  } finally {
    cleanupTestServer(tmpDir);
  }
});

test("justificación de menos de 10 caracteres se rechaza en nota liquidada", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    const res = await request(app).post("/api/pago").send({ id: "liq", monto: -100, justificacion: "error" });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(leerNota("liq").pagos.length, 1);
  } finally {
    cleanupTestServer(tmpDir);
  }
});

test("una justificación enviada a una nota que aún debe no se guarda", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    const res = await request(app).post("/api/pago").send({ id: "abi", monto: 200, justificacion: "Razón de otra nota liquidada" });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(leerNota("abi").pagos[0].justificacion, undefined);
  } finally {
    cleanupTestServer(tmpDir);
  }
});

function leerBitacora() {
  const f = path.join(process.env.DATA_DIR, "business-audit.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

test("reabrir una nota liquidada queda en la bitácora de negocio", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    await request(app).post("/api/pago").send({ id: "liq", monto: -100, justificacion: "Pago duplicado por error el 20-nov" });
    const ev = leerBitacora().filter((e) => e.action === "NOTA_REABIERTA");
    assert.strictEqual(ev.length, 1);
    assert.strictEqual(ev[0].notaId, "liq");
    assert.strictEqual(ev[0].monto, -100);
    assert.strictEqual(ev[0].justificacion, "Pago duplicado por error el 20-nov");
  } finally {
    cleanupTestServer(tmpDir);
  }
});

test("un ajuste rechazado sobre una liquidada no se anota como reapertura", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    const res = await request(app).post("/api/pago").send({ id: "liq", monto: -900, justificacion: "Ajuste que dejaría negativo" });
    assert.strictEqual(res.status, 400);
    assert.strictEqual(leerBitacora().filter((e) => e.action === "NOTA_REABIERTA").length, 0);
  } finally {
    cleanupTestServer(tmpDir);
  }
});

test("si no se pudo guardar el pago, la reapertura no queda en la bitácora", async () => {
  // En este repo server.js toma saveData al cargarse: el reemplazo va antes de levantar la app.
  const persistence = require("../utils/persistence");
  const original = persistence.saveData;
  let fallar = false;
  persistence.saveData = (...args) => {
    if (fallar) throw new Error("disco lleno (simulado)");
    return original(...args);
  };
  const { app, tmpDir } = setupTestServer();
  try {
    escribirNotas([liquidada, abierta]);
    fallar = true;
    const res = await request(app).post("/api/pago").send({ id: "liq", monto: -100, justificacion: "Pago duplicado por error el 20-nov" });
    assert.strictEqual(res.status, 500);
    assert.strictEqual(leerBitacora().filter((e) => e.action === "NOTA_REABIERTA").length, 0);
  } finally {
    persistence.saveData = original;
    cleanupTestServer(tmpDir);
  }
});

test("healthz dice qué versión está corriendo", async () => {
  process.env.RENDER_GIT_COMMIT = "abc1234def";
  const { app, tmpDir } = setupTestServer();
  try {
    const res = await request(app).get("/healthz");
    assert.strictEqual(res.status, 200);
    assert.match(res.text, /abc1234/);
  } finally {
    delete process.env.RENDER_GIT_COMMIT;
    cleanupTestServer(tmpDir);
  }
});
