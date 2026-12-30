"use strict";

// Todos los importes se manejan en centavos. Cortes civiles de lunes a domingo.
const { createHash } = require("node:crypto");
const calendario = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Mexico_City" });
const INICIO = "2027-01-18";
const centavos = n => Math.round(Number(n) * 100);
const dia = t => calendario.format(new Date(t));
const mover = (d, n) => new Date(Date.parse(d + "T12:00Z") + n * 86400000).toISOString().slice(0,10);
const lunes = d => mover(d, -((new Date(d+"T12:00Z").getUTCDay()+6)%7));
const suma = (a,f) => a.reduce((s,n)=>s+f(n),0);
function huella(notas) {
  const filas = notas.filter(n=>!n.deletedAt).map(n=>[n.id,n.tipo||"pedido",n.deliveredAt,n.dueAt,
    n.total,n.pagado,(n.pagos||[]).map(p=>[p.fecha,p.monto,p.metodo,p.comision])]);
  return createHash("sha256").update(JSON.stringify(filas.sort((a,b)=>String(a[0]).localeCompare(String(b[0]))))).digest("hex");
}
function calcula(notas, ahora=new Date(), bases={}) {
  const hoy=dia(ahora), actual=lunes(hoy), inicio=actual<INICIO?INICIO:actual;
  const semanas=new Map(), origen=new Map();
  let debido=0,cobrado=0,errores=0,ultimoAbono=0;
  for(const n of notas) {
    if(n.deletedAt || !n.deliveredAt) continue;
    const entrega=dia(n.deliveredAt);
    if(entrega>hoy) continue;
    const id=lunes(entrega);
    if(!semanas.has(id)) semanas.set(id,{venta:0,dinero:0,banco:0,regalos:0,notas:0});
    if (!origen.has(id)) origen.set(id,[]);
    origen.get(id).push(n);
    const s=semanas.get(id), total=centavos(n.total);
    if(!Number.isSafeInteger(total)||total<=0) { if(id>=INICIO || mover(id,364)>=INICIO) errores++; continue; }
    if(n.tipo && n.tipo!=="pedido") {
      s.regalos+=n.tipo==="bonificacion"?Math.round(total*.6):total;
      continue;
    }
    const abonos=n.pagos||[];
    const real=abonos.filter(p=>["tarjeta","transferencia","efectivo"].includes(p.metodo)&&new Date(p.fecha)<=ahora);
    for(const p of real) ultimoAbono=Math.max(ultimoAbono,Date.parse(p.fecha));
    const ingreso=Math.max(0,Math.min(total,centavos(n.pagado),suma(real,p=>centavos(p.monto))));
    if(!Number.isSafeInteger(ingreso) || (id>=INICIO && Math.abs(suma(abonos,p=>centavos(p.monto))-centavos(n.pagado))>1)) errores++;
    s.venta+=total; s.notas++;
    s.dinero+=ingreso;
    s.banco+=suma(real,p=>centavos(p.comision||0));
    if(n.dueAt && dia(n.dueAt)>mover(hoy,-28) && dia(n.dueAt)<=hoy) {
      debido+=total; cobrado+=ingreso;
    }
    if(!n.dueAt && id>=INICIO) errores++;

  }
  const lista=[];
  for(let id=INICIO; id<=inicio && id<='2027-12-27';id=mover(id,7)){
    const homologa=mover(id,-364);
    const anterior=semanas.get(homologa)?.venta||0;
    const base=bases[id]??Math.max(2650000,anterior);
    const w=semanas.get(id)||{venta:0,dinero:0,banco:0,regalos:0,notas:0};
    const extra=Math.max(0,w.venta-base);
    const margen=w.venta?Math.max(0,.4-(w.banco+w.regalos)/w.venta):.389;
    const estimado=Math.round(extra*margen);
    const falta=Math.max(0,w.venta-w.dinero);
    const posible=Math.floor(estimado/5);
    // Metas visibles en centavos. El bono se calcula continuamente, incluso entre metas.
    const pasos=[35000,60000,110000].filter(b=>b>posible);
    while(pasos.length<3){
      const anterior=pasos.at(-1)??posible;
      pasos.push((Math.floor(anterior/25000)+1)*25000);
    }
    const escalon=pasos[0];
    const objetivo=margen>0?base+Math.ceil(escalon*5/margen):null;
    lista.push({id,fin:mover(id,6),homologa,anterior,base,huella:huella(origen.get(id)||[]),...w,extra,estimado,falta,
      metas:pasos.map(b=>[b,margen>0?base+Math.ceil(b*5/margen):null]),posible,escalon,objetivo,faltan:objetivo==null?null:Math.max(0,objetivo-w.venta),
      cerrada:hoy>mover(id,6),cambio:base!==Math.max(2650000,anterior),
      cubierto:Math.max(0,estimado-falta)});
  }
  const kpi={debido,cobrado,porcentaje:debido?Math.floor(10000*cobrado/debido)/100:null};
  return {hoy,inicio,lista,kpi,errores,ultimoAbono,huella:huella(notas)};
}
module.exports={calcula,dia,lunes,mover,huella,INICIO};
