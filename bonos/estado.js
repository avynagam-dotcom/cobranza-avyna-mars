"use strict";
const {INICIO,dia,lunes, mover}=require("./calculo");

const CADUCA = 90*60000;
const ultimo = "2027-12-27";
const tomar = (n, porcentaje) => Math.floor(n*porcentaje/100);
const huella = require("./calculo").huella;
const errors = {
  viejo:"Actualizando el cuadre con Money Coach", saldos:"Falta actualizar los saldos totales",
  diferencia:"Hay una diferencia en el cuadre", incompleto:"Falta conciliar los gastos del corte",
  reserva:"Caja reservada para el pedido y los compromisos", notas:"Hay notas por revisar",
  lento:"Money Coach aún no ha confirmado este corte", configuracion:"Falta confirmar las reglas del plan",
  cartera:"Falta recuperar cartera", costo:"Falta validar los costos del cierre",
  previo:"Esperando el cierre del domingo", sin:"Sin crecimiento", cobros:"Esperando abonos de esta semana",
  pagado:"Pagado", listo:"Listo para autorizar", autorizado:"Autorizado", terminar:"Revisar ajuste"
};
function calcularPrivado(informe, estado, fecha, hashPropio) {
  const {lista, kpi, errores, hoy}=informe.datos;
  const {coach,config}=informe;
  const noVigente = fecha-informe.ts>CADUCA || dia(fecha)!==hoy || informe.propia!==hashPropio;
  const congelados=estado.bases||{};
  let disponible=coach.libre;
  const tope=config?.kpi??85;
  const brecha=Math.max(0,Math.ceil(kpi.debido*tope/100)-kpi.cobrado);
  const bloqueo = noVigente?"viejo":!config?"configuracion":errores?"notas":informe.datos.ultimoAbono>coach.corte?"saldos":coach.motivo ||
    (!coach.ok?"incompleto":!kpi.debido||brecha>0?"cartera":null);
  const filas=lista.map(w=>{
    const registro=estado.pagos[w.id]||{};
    const anterior=registro.pagado||0;
    const confirmado=estado.costos[w.id];
    const validado=confirmado && confirmado.version===version(w);
    const neto=validado?Math.max(0,w.cubierto-confirmado.deduccion):0;
    const bono=tomar(neto,20);
    const diferencia=Math.max(0,bono-anterior);
    const sobrante=Math.max(0,anterior-bono);
    const autorizado=registro.autorizado||0;
    const importe=autorizado||diferencia;
    let estadoFila;
    if(!w.cerrada) estadoFila='previo';
    else if(w.cambio|| (validado && sobrante>0)) estadoFila='terminar';
    else if(!w.extra) estadoFila='sin';
    else if(!w.cubierto) estadoFila='cobros';
    else if(!validado) estadoFila='costo';
    else if(!diferencia) estadoFila=anterior?'pagado':'sin';
    else if(autorizado && (autorizado!==diferencia||registro.version!==version(w))) estadoFila='terminar';
    else if(bloqueo) estadoFila=bloqueo;
    else if(disponible<importe) estadoFila='reserva';
    else estadoFila=autorizado?'autorizado':'listo';
    if(autorizado || estadoFila==='listo') disponible-=importe;
    const liberado=['listo','autorizado'].includes(estadoFila)?importe:0;
    return {...w,estado:estadoFila,razon:errors[estadoFila],previo:anterior,
      utilidad:validado?neto:null,paraTi:validado?neto-bono:null,validado:!!validado,
      deduccion:validado?confirmado.deduccion:null,bono:validado?bono:null,
      porPagar:liberado,autorizado,pendiente:Math.max(0,(validado?bono:w.posible)-anterior-liberado),
      movimientos:registro.historial||[]};
  });
  return {filas, kpi:{...kpi,tope,brecha},coach:{...coach,vigente:!noVigente},
    ts:informe.ts, activo:!!config, inicio:INICIO, hoy, errores, bloqueo:errors[bloqueo]||null,finPlan:ultimo};
}
function version(w){
  return require("node:crypto").createHash("sha256").update(JSON.stringify([w.id,w.venta,w.base,w.banco,w.regalos,w.notas,w.huella])).digest("hex");
}
function paraMar(filas) {
  return filas.map(w=>({id:w.id, pagado:w.previo, estado:({pagado:"Pagado",autorizado:"Autorizado",listo:"En revisión"})[w.estado]||"En revisión",
    acumulado:w.bono??w.posible,version:version(w)}));
}
module.exports={calcularPrivado,paraMar,version,ultimo,CADUCA};
