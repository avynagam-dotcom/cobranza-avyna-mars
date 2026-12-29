"use strict";
(()=>{
const $=id=>document.getElementById(id), put=(id,value)=>$(id).textContent=value;
const mx=n=>(n/100).toLocaleString("es-MX",{style:"currency",currency:"MXN",maximumFractionDigits:n%100?2:0,minimumFractionDigits:n%100?2:0});
const fecha=d=>new Date(d+"T12:00Z").toLocaleDateString("es-MX",{day:"numeric",month:"short",timeZone:"UTC"});
const periodo=w=>fecha(w.id)+" al "+fecha(w.fin);
const hora=t=>new Date(t).toLocaleString("es-MX",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Mexico_City"});
const cents=n=>Math.round(Number(n)*100);
let datos,pedido,reg,sub,consulta=0;
function el(tag,str,clase){
  const n=document.createElement(tag); if(str!=null)n.textContent=str;if(clase)n.className=clase;return n;
}
function par(name,num){
  const row=el('div',null,'fila');row.append(el('span',name),el('b',num));return row;
}
function stats(id,pares){
  const x=$(id); x.replaceChildren(); x.className='contenido';
  for(const [nombre,cantidad] of pares){const p=el('div');p.append(el('small',nombre),el('b',cantidad));x.append(p)}
}
async function api(ruta='',body){
  const res=await fetch('/api/bonos'+ruta,{cache:'no-store',credentials:'same-origin',
    ...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Avyna-Bono':'1'},body:JSON.stringify(body)}:{})});
  if(res.status===401 || res.status===403){location.replace('/?bonos=1');throw Error('Abre tu sesión para continuar.')}
  const out=await res.json();
  if(!res.ok)throw Error(out.error||'Vuelve a intentar en un momento.');
  return out;
}
function dialogo(w,accion,monto,titulo,desc,label,valor=''){
  const input=$('valor');
  pedido={accion,id:w?.id,monto,revision:datos.fecha};
  put('pregunta',titulo);put('detalle',desc);put('etiqueta',label||'');put('error','');
  $('campo').hidden=!label;input.required=!!label;input.value=valor;
  input.inputMode=accion==='pagado'?'text':'decimal';
  $('confirma').showModal();
}
$('volver').onclick=()=>$('confirma').close();
$('abrir').onclick=()=>$('ayuda').showModal();
$('accionForm').onsubmit=async e=>{
  e.preventDefault();
  const val=$('valor').value.trim();
  if(pedido.accion==='activar')pedido.tope=Number(val);
  if(pedido.accion==='validar'){
    if(!/^\d+(\.\d{1,2})?$/.test(val)){put('error','Escribe pesos con hasta dos decimales.');return}
    pedido.monto=cents(val);
  }
  if(pedido.accion==='pagado')pedido.folio=val;
  $('aceptar').disabled=true;
  try{
    const r=await api('/accion',pedido);++consulta;$('confirma').close();pintar(r);
  }catch(err){put('error',err.message)}
  finally{$('aceptar').disabled=false}
};
function boton(root,titulo,fn,primary=true){
  const b=el('button',titulo,primary?'primario':'');b.type='button';b.onclick=fn;root.append(b);
}
function historial(filas,admin){
  const hist=$('historial'),abiertas=new Set([...hist.querySelectorAll('details[open]')].map(n=>n.id));
  hist.replaceChildren();
  const pasadas=filas.filter(w=>w.cerrada).reverse();
  if(!pasadas.length){hist.append(el('p','El primer cierre será el domingo 24 de enero de 2027.'));return}
  for(const w of pasadas){
    const box=el('details');box.id='semana-'+w.id;
    const accion=w.porPagar||w.estado==='costo'||w.autorizado;
    box.open=abiertas.has(box.id)||!!(admin&&accion);
    const titulo=el('summary',periodo(w));
    titulo.append(el('b',mx(admin?w.porPagar||w.pendiente||w.previo:w.posible)));
    box.append(titulo,el('p',admin?w.razon:w.estado,w.porPagar?'listo':''),
      par('Base',mx(w.base)),par('Entregado',mx(w.venta)),par('Cobrado',mx(w.dinero)),
      par('Falta cobrar',mx(w.falta)),par('Bono pagado',mx(admin?w.previo:w.pagado)));
    if(admin){
      box.append(par('Utilidad adicional estimada al cobrar todo',mx(w.estimado)),
        par('Excedente cubierto antes de otros gastos',mx(w.cubierto)));
      if(w.validado)box.append(par('Deducciones adicionales',mx(w.deduccion)),par('Utilidad neta adicional',mx(w.utilidad)),par('Bono de Mar',mx(w.bono)),par('Te queda adicional',mx(w.paraTi)));
      if(w.estado==='costo'&&datos.activo&&datos.coach?.vigente&&!datos.errores&&!w.autorizado){
        boton(box,'Revisar costos',()=>dialogo(w,'validar',0,'Confirmar utilidad de '+periodo(w),
          'Hay '+mx(w.cubierto)+' adicionales después del producto, las comisiones, los regalos y las reposiciones. Descuenta sólo los gastos extra e impuestos de este crecimiento. El flete ya está incluido. Si no hubo extras, escribe 0.',
          'Gastos e impuestos adicionales en pesos'));
      }
      if(w.estado==='listo')boton(box,'Autorizar '+mx(w.porPagar),()=>dialogo(w,'autorizar',w.porPagar,'Autorizar el bono de Mar','Semana del '+periodo(w)+'. Autorizas '+mx(w.porPagar)+'. Tú haces el pago y después registras el folio.'));
      if(w.estado==='autorizado')boton(box,'Registrar pago',()=>dialogo(w,'pagado',w.porPagar,'Registrar '+mx(w.porPagar)+' ya pagados','Confirma sólo después de entregar el dinero. El folio permite identificar este pago.','Folio del pago'));
      if(w.autorizado)boton(box,'Retirar autorización',()=>dialogo(w,'cancelar',w.autorizado,'Retirar autorización','Úsalo sólo si aún no pagaste los '+mx(w.autorizado)+'. El bono se volverá a evaluar.'),false);
      for(const m of w.movimientos||[])if(m.accion==='pagado')box.append(el('small',hora(m.ts)+' · '+mx(m.monto)+' · Folio '+m.folio));
    }else box.append(par('Bono acumulado de esta semana',mx(w.posible)));
    hist.append(box);
  }
}
function pintar(d){
  datos=d; const admin=d.privado;
  const previo=d.hoy<d.inicio;
  put('titulo',admin?'Bonos de Mar':'Mi bono');
  document.title=$('titulo').textContent+' · Avyna';
  $('contenido').hidden=false;$('privado').hidden=!admin;
  put('aviso',previo?'Empezamos el lunes 18 de enero de 2027. Esta semana es una vista previa.':
    !d.activo?'Las reglas están en revisión. Los importes son estimaciones.':'');
  const w=d.filas.at(-1);

  if(!w){
    put('aviso','Inicio el lunes 18 de enero de 2027. Esperando la primera lectura de Money Coach.');
    document.querySelectorAll('.hero,.columnas,#historial').forEach(n=>n.hidden=true);return;
  }
  document.querySelectorAll('.hero,.columnas,#historial').forEach(n=>n.hidden=false);
  const listo=d.filas.filter(x=>x.estado==='listo').reduce((s,x)=>s+x.porPagar,0);
  put('periodo',periodo(w)+' de '+w.id.slice(0,4));
  put('fase',previo?'Inicio del plan':w.cerrada?'Cerrada':w.extra?'Base superada':'En curso');
  put('cifra',mx(previo?w.base:w.venta));put('unidad',previo?'de base semanal':'en ventas entregadas');
  put('accion',previo?'El bono empieza al superar '+mx(w.base)+'. La primera meta estimada es '+mx(w.objetivo)+' en ventas para sumar '+mx(w.escalon)+' de bono.':w.cerrada?'Consulta abajo el cierre de esta semana.':
    !w.extra?'Faltan '+mx(w.base-w.venta+100)+' para superar la base por $1.':
    w.faltan===null?'Revisa el costo de las entregas.':'Faltan '+mx(w.faltan)+' en ventas para estimar '+mx(w.escalon)+' de bono.');
  $('barra').value=100*w.venta/Math.max(w.objetivo||w.base,w.venta);
  put('inicio',mx(w.venta)+' entregados');put('meta',w.objetivo?'Siguiente meta '+mx(w.objetivo):'Base '+mx(w.base));
  stats('detalles',[['Base semanal',mx(w.base)],['Crecimiento',mx(w.extra)],['Bono potencial',mx(w.posible)],['Por cobrar de esas notas',mx(w.falta)]]);
  const levels=$('niveles');levels.replaceChildren();
  for(const [b,goal] of w.metas){
    levels.append(par(mx(b)+' de bono',goal==null?'En revisión':mx(goal)+' en venta'));
  }
  put('nota','Referencia del '+fecha(w.homologa)+' de '+w.homologa.slice(0,4)+'. Las metas estiman el margen y se ajustan al confirmar costos.');
  const k=d.kpi;
  $('cobro').replaceChildren(par('Cobrado de lo vencido',k.porcentaje===null?'Sin vencimientos':k.porcentaje.toFixed(2)+'%'),
    par(d.activo?'Meta de cobro':'Meta propuesta',k.tope+'%'),par('Abonos de esas notas',mx(k.cobrado)),
    par('Importe que venció',mx(k.debido)),el('small',!k.debido?'Esperando vencimientos.':k.brecha?'Faltan '+mx(k.brecha)+' de esas notas para alcanzar la meta.':'Meta de cobranza alcanzada.','acento'));
  if(admin){
    const c=d.coach;
    put('cuadre',d.bloqueo||'Cuadre confirmado. Se descontaron el pedido y los compromisos próximos.');
    stats('kpis',[['Para autorizar',mx(listo)],['Autorizado por pagar',mx(d.filas.reduce((v,x)=>v+x.autorizado,0))],
      ['Bono pendiente',mx(d.filas.reduce((v,x)=>v+x.pendiente,0))],['Pagado',mx(d.filas.reduce((v,x)=>v+x.previo,0))]]);
    put('corte',c?.corte?'Último corte de saldos '+hora(c.corte)+'. '+(c.vigente&&c.ok?'Disponible después de reservas y colchón '+mx(c.libre)+'.':'El siguiente cuadre actualizará la disponibilidad.'):'Esperando saldos verificados.');
    const conf=$('config');conf.replaceChildren(el('p','Mar recibe 20% de la utilidad adicional y tú conservas 80%. El bono se revisa después del cierre semanal.'));
    if(!d.activo)boton(conf,'Confirmar regla de cobranza',()=>dialogo(null,'activar',0,'Confirmar el plan semanal','Se aplicará desde el 18 de enero de 2027 a todos los cortes. El porcentaje se mide por monto sobre las notas vencidas en 28 días.','Porcentaje mínimo de cobranza',String(k.tope)));
    else conf.append(el('small','Regla confirmada · '+k.tope+'% del monto vencido en 28 días.'));
  }
  historial(d.filas,admin);put('actualizado','Ciudad de México · '+(d.fecha?'Revisión del '+hora(d.fecha):'Avance según las entregas del tablero'));
}
async function refrescar(){
  const id=++consulta;
  try{
    const d=await api();if(id!==consulta)return;
    pintar(d);
    if(d.privado)prepararPush().catch(()=>put('respuesta','No se pudieron preparar los avisos. Intenta actualizar.'));
  }catch(e){if(id===consulta){$('contenido').hidden=true;put('aviso','No se pudo consultar el corte. Toca actualizar para reintentar.')}}
}
async function prepararPush(){
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){
    put('avisoPush','Abre Cobranza desde la pantalla de inicio de tu iPhone y permite las notificaciones.');$('push').hidden=true;return;
  }
  reg=await navigator.serviceWorker.register('/auth/bonos/sw.js',{scope:'/'});
  reg=await navigator.serviceWorker.ready;
  sub=await reg.pushManager.getSubscription();
  put('push',sub&&localStorage.getItem('bono-suscrito')===sub.endpoint?'Desactivar avisos':'Activar avisos');
}
$('push').onclick=async()=>{
  const btn=$('push');btn.disabled=true;put('respuesta','');
  try{
    if(!reg)throw Error('Espera la conexión y vuelve a tocar Activar avisos.');
    if(sub && btn.textContent.startsWith('Desactivar')){
      await api('/avisos',{suscripcion:sub.toJSON(),activar:false});await sub.unsubscribe();
      localStorage.removeItem('bono-suscrito');put('respuesta','Avisos desactivados en este dispositivo.');
    }else{
      const permiso=await Notification.requestPermission();
      if(permiso!=='granted')throw Error('Permite los avisos de Cobranza en los ajustes de tu teléfono.');
      const key=Uint8Array.from(atob(datos.clave.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0));
      if(sub&&String(new Uint8Array(sub.options.applicationServerKey))!==String(key)){await sub.unsubscribe();sub=null}
      sub=sub||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await api('/avisos',{suscripcion:sub.toJSON(),activar:true});localStorage.setItem('bono-suscrito',sub.endpoint);
      put('respuesta','Suscripción registrada. Comprueba el aviso de prueba en tu teléfono.');
    }
    await prepararPush();
  }catch(e){put('respuesta',e.message)}
  finally{btn.disabled=false}
};
$('recargar').onclick=refrescar;
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('confirma').open)refrescar()});
setInterval(()=>{if(!document.hidden&&!$('confirma').open)refrescar()},60000);
refrescar();
})();