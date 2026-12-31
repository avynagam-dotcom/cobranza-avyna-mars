"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const request = require("supertest");
const vm = require("node:vm");
const { setupTestServer, cleanupTestServer } = require("./_helpers");
const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");

test("historial devuelve sólo los abonos reales de la nota, no muta BD ni expone otras notas", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    const dbFile = path.join(process.env.DATA_DIR, "notas.json");
    const pagos = [
      { monto: 1850.25, metodo: "transferencia", fecha: "2026-12-11T03:00:00.000Z" },
      { monto: 600, metodo: "efectivo", fecha: "2026-12-12T20:00:00.000Z" },
      { monto: 400, metodo: "tarjeta", fecha: "2026-12-13T20:00:00.000Z", comision: 16.24 },
      { monto: -100, metodo: "efectivo", fecha: "2026-12-14T20:00:00.000Z" },
      { monto: 25, fecha: null }
    ];
    const notas = [
      { id: "n1", cliente: "Cliente demo", total: 4466, pagado: 2775.25, pagos },
      { id: "n2", cliente: "Otro", total: 1100, pagado: 100, pagos: [{ monto: 100 }] },
      { id: "legacy", cliente: "Legacy", total: 1000, pagado: 250 },
      { id: "empty", cliente: "Vacía", total: 1000, pagado: 0 },
    ];
    const before = JSON.stringify(notas);
    fs.writeFileSync(dbFile, before);
    const r = await request(app).get("/api/historial/n1").expect(200);
    assert.equal(r.body.pagado, 2775.25);
    assert.equal(r.body.saldo, 1690.75);
    assert.deepEqual(r.body.pagos, pagos);
    const old = await request(app).get("/api/historial/legacy").expect(200);
    assert.equal(old.body.pagado, 250);
    assert.deepEqual(old.body.pagos, []);
    assert.deepEqual((await request(app).get("/api/historial/empty").expect(200)).body.pagos, []);
    await request(app).get("/api/historial/noexiste").expect(404);
    assert.equal(fs.readFileSync(dbFile, "utf8"), before);
  } finally { cleanupTestServer(tmpDir); }
});

test("historial tiene botones accesibles en tarjetas, tabla, y prioridad antes del pago", () => {
  assert.match(html, /class="[^"]*abonos[^"]*"[^>]*data-historial=/);
  assert.match(html, /id="overlayHistorial"[^>]*role="dialog"[^>]*aria-modal="true"/);
  assert.match(html, /data-historial[\s\S]*?const pay = e.target.closest\("\[data-pay\]"\)/);
  assert.match(html, /fetch\(`\/api\/historial\/\$\{encodeURIComponent\(id\)\}/);
  assert.match(html, /timeZone:\s*"America\/Mexico_City"/);
  assert.match(html, /No registrado/);
  assert.match(html, /Sin desglose/);
});

test("un nuevo abono convierte el acumulado antiguo sin inventar un movimiento en el historial", async () => {
  const { app, tmpDir } = setupTestServer();
  try {
    const dbFile = path.join(process.env.DATA_DIR, "notas.json");
    fs.writeFileSync(dbFile, JSON.stringify([{id:"legacy", cliente:"Legacy", total:1000, pagado:250, uploadedAt:"2026-12-15T00:00:00.000Z"}]));
    const pago = await request(app).post("/api/pago").send({id:"legacy", monto:50, metodo:"transferencia"}).expect(200);
    assert.equal(pago.body.nota.pagado, 300);
    assert.equal(pago.body.nota.pagos[0].legacySinDesglose, true);
    const historial = await request(app).get("/api/historial/legacy").expect(200);
    assert.equal(historial.body.pagado, 300);
    assert.equal(historial.body.saldo, 700);
    assert.equal(historial.body.pagos.length, 1);
    assert.equal(historial.body.pagos[0].monto, 50);
    assert.equal(historial.body.pagos[0].metodo, "transferencia");
  } finally { cleanupTestServer(tmpDir); }
});

test("renderiza botones de la nota exacta en las dos presentaciones y conserva Cobrar", () => {
  const tbody = { previousElementSibling: { dataset: {}, innerHTML: "original" } };
  const tarjetas = {};
  const ctx = {
    tbody, tarjetas, search: { value: "" }, window: { __allNotas: [] },
    money: n => "$" + n, iniciales: () => "CD", nombreCorto: n => n.cliente,
    diasVencido: () => 2, escapeHtml: s => s || "", getVipStatus: () => false,
    tipoBadge: () => "", celdas: n => ({liq: n.id === "cerrada", saldoH:"$500",
      masBtn:"<button data-reabrir='cerrada'>...</button>", estadoBtn:"",hint:"",acc:""}),
  };
  const inicio = html.indexOf("    function render(list, opts)");
  const fin = html.indexOf("\n    }\n", inicio);
  vm.runInNewContext(html.slice(inicio, fin + 6), ctx);
  const nota = {id:"abierta", cliente:"Cliente demo", total:1000,pagado:200,saldo:800,
    cobrarHoy:300,motivoCobro:"Abonó $200 · le faltan $300 para su primer pago"};
  ctx.render([nota,{...nota,id:"cerrada",pagado:1000,saldo:0}], {});
  for (const id of ["abierta","cerrada"]) {
    assert.match(tbody.innerHTML,new RegExp('data-historial="'+id+'"'));
    assert.match(tarjetas.innerHTML,new RegExp('data-historial="'+id+'"'));
  }
  ctx.render([nota], {deben:true});
  assert.match(tbody.innerHTML,/data-historial="abierta"/);
  assert.match(tarjetas.innerHTML,/data-historial="abierta"/);
  ctx.render([nota], {cobrar:true});
  assert.match(tbody.innerHTML,/data-pay="abierta"/);
  assert.match(tbody.innerHTML,/data-historial="abierta"/);
  assert.match(tarjetas.innerHTML,/<\/button><button[^>]*data-historial="abierta"/);
  assert.match(tarjetas.innerHTML,/le faltan \$300/);
});

test("apertura del historial muestra importes, fechas CDMX, métodos, ajustes y estados vacío/error", async () => {
  const make = () => ({
    textContent: "", children: [], className: "", isConnected: true,
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    focus() { this.focused = true; },
    addEventListener() {},
    classList: { set: new Set(), add(x) { this.set.add(x); }, remove(x) { this.set.delete(x); }, contains(x) { return this.set.has(x); } },
  });
  const elements = {};
  const get = id => elements[id] || (elements[id] = make());
  const urls = [];
  let response = {ok:true,cliente:"Demo",total:4466,pagado:2525.25,saldo:1940.75,pagos:[
    {monto:1850.25,metodo:"transferencia",fecha:"2026-12-11T03:00:00.000Z"},
    {monto:500,metodo:"tarjeta",fecha:"2026-12-12T19:00:00.000Z"},
    {monto:100,metodo:"efectivo",fecha:"2026-12-13T19:00:00.000Z"},
    {monto:-50,metodo:"efectivo",fecha:"2026-12-14T19:00:00.000Z"},
    {monto:25,metodo:null,fecha:null}
  ]};
  const context = {
    $:get, Intl, document:{createElement:make},
    closeAll:() => {},
    fetch: async (url, opts) => {
      urls.push([url,opts]);
      if (!response) throw Error("offline");
      return {ok:true,json:async()=>response};
    }
  };
  const a = html.indexOf("    let histSerial =");
  const b = html.indexOf("    // Reabrir una nota liquidada:",a);
  vm.runInNewContext(html.slice(a,b),context);
  const origen = make();
  await context.abrirHistorial("nota demo",origen);
  assert.equal(urls[0][0],"/api/historial/nota%20demo");
  assert.equal(urls[0][1].method,undefined);
  assert.equal(get("overlayHistorial").classList.contains("show"),true);
  assert.equal(get("historialLista").children.length,5);
  const fila = get("historialLista").children;
  assert.match(fila[0].children[0].textContent,/1,850\.25/);
  assert.equal(fila[0].children[1].textContent,"10/12/2026");
  assert.equal(fila[0].children[2].textContent,"Transferencia");
  assert.equal(fila[1].children[2].textContent,"Tarjeta");
  assert.equal(fila[2].children[2].textContent,"Efectivo");
  assert.match(fila[3].children[2].textContent,/Ajuste \/ reverso/);
  assert.equal(fila[4].children[1].textContent,"Fecha no registrada");
  assert.equal(fila[4].children[2].textContent,"No registrado");
  assert.match(get("historialEstado").textContent,/4 abonos registrados.*Sin desglose: \$100.00/);
  context.cerrarHistorial();
  assert.equal(origen.focused,true);
  assert.equal(get("overlayHistorial").classList.contains("show"),false);
  response={ok:true,total:100,pagado:0,saldo:100,pagos:[]};
  await context.abrirHistorial("vacia",origen);
  assert.match(get("historialEstado").textContent,/Sin abonos individuales registrados/);
  response=null;
  await context.abrirHistorial("error",origen);
  assert.match(get("historialEstado").textContent,/No se pudo cargar/);
});
