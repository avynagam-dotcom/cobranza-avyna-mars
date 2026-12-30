'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto'),os=require('node:os'),path=require('node:path');
const express=require('express'),http=require('supertest');
const {calcula,huella}=require('../bonos/calculo');
const {instalar}=require('../bonos/router');
const {calcularPrivado,version}=require('../bonos/estado');
const ahora=new Date('2027-01-25T14:00Z');
const nota=(fecha,total,pagado)=>({id:fecha,total,pagado,deliveredAt:fecha+'T15:00Z',dueAt:fecha+'T18:00Z',
 pagos:[{monto:pagado,metodo:'efectivo',fecha:fecha+'T16:00Z'}]});
const antes=nota('2026-01-19',60485,60485);
const venta=nota('2027-01-18',72985,72985);
test('Semana homóloga, sin arrastre, cortes locales y regalos',()=>{
 const datos=calcula([antes,venta,{...venta,tipo:'bonificacion',total:100},{...venta,deletedAt:1}],ahora);
 assert.equal(datos.lista[0].base,6048500);
 assert.equal(datos.lista[0].venta,7298500);
 assert.equal(datos.lista[0].posible,99794);
 assert.equal(datos.lista[1].base,2650000);
 assert.equal(calcula([antes],new Date('2027-01-25T05:59Z')).lista.length,1);
 assert.equal(calcula([antes,{...venta,total:60485,pagado:60485}],ahora).lista[0].posible,0);
 assert.equal(calcula([antes,nota('2027-01-18',72985,60000)],ahora).lista[0].cubierto,0);
});
test('Caja, cartera, saldos y vigencia bloquean la autorización',()=>{
 const datos=calcula([antes,venta],ahora);
 const info={datos,config:{kpi:85},propia:'ok',ts:+ahora,coach:{libre:100000,ok:true,corte:+ahora}};
 const estado={pagos:{},costos:{[datos.lista[0].id]:{version:version(datos.lista[0]),deduccion:0}}};
 const ver=()=>calcularPrivado(info,estado,+ahora,'ok').filas[0];
 assert.equal(ver().paraTi,400000);
 assert.equal(ver().porPagar,100000);
 info.coach.libre=99999;assert.equal(ver().estado,'reserva');
 info.coach.libre=100000;info.coach.motivo='diferencia';assert.equal(ver().porPagar,0);
 info.coach.motivo=null;info.coach.corte=1;assert.equal(ver().estado,'saldos');
 info.coach.corte=+ahora;datos.kpi.cobrado=0;assert.equal(ver().estado,'cartera');
 info.ts=0;assert.equal(ver().estado,'viejo');
});
test('Sesiones, firma, aislamiento, autorización y folio único',async t=>{
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 for(const role of ['mar','netie']){
  const app=express(),dir=fs.mkdtempSync(path.join(os.tmpdir(),'bonos-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  app.use(express.json(),(req,res,next)=>{req.authUser=req.get('actor');next()});
  instalar(app,{role,dir,publicKey,permitidos:['yo'],leer:()=>[antes,venta],clock:()=>+ahora});
  const api=http(app);
  await api.get('/api/bonos').expect(403);
  await api.post('/auth/bonos/coach').send({}).expect(403);
  const payload=JSON.stringify({role,ts:+ahora,datos:calcula([antes,venta],ahora),bases:{},credencial:huella([antes,venta]),coach:{ok:true,corte:+ahora,libre:100000},resumen:[]});
  const sig=crypto.sign(null,Buffer.from(payload),privateKey).toString('base64url');
  await api.post('/auth/bonos/coach').send({payload,sig}).expect(200);
  await api.post('/auth/bonos/coach').send({payload,sig}).expect(409);
  const {body}=await api.get('/api/bonos').set('actor','yo').expect(200);
  const post=(accion,monto)=>api.post('/api/bonos/accion').set('actor','yo').set('X-Avyna-Bono','1').send({accion,monto,revision:body.fecha,id:venta.deliveredAt.slice(0,10),tope:85,folio:'abc'});
  if(role==='mar'){
    assert.equal(body.coach,undefined);assert.equal(body.filas[0].paraTi,undefined);
    await post('activar',0).expect(404);continue;
  }
  await post('activar',0).expect(200);
  await post('validar',0).expect(200);
  await post('autorizar',100000).expect(200);
  await post('pagado',100000).expect(200);
  await post('pagado',100000).expect(409);
 }
});

test('La tarjeta y los próximos bonos usan las mismas metas sin cambiar la comisión',()=>{
  for(const [extra,metas] of [[0,[350,600,1100]],[4375,[600,1100,1250]],[7500,[1100,1250,1500]],[13750,[1250,1500,1750]]]){
    const total=60485+extra;
    const semana=calcula([antes,nota('2027-01-18',total,total)],ahora).lista[0];
    assert.deepEqual(semana.metas.map(([importe])=>importe/100),metas);
    assert.deepEqual(semana.metas[0],[semana.escalon,semana.objetivo]);
    assert.equal(semana.posible,extra*8);
  }
});
