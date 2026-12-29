"use strict";
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const push=require('web-push');
const {calcula,huella,dia,lunes,INICIO}=require('./calculo');
const {calcularPrivado,paraMar,version,ultimo}=require('./estado');
const pub=fs.readFileSync(path.join(__dirname,'coach.pub'));
const userAccounts=require('../auth-allow.json').allow.map(x=>x.trim().toLowerCase());
const huellaAccion=(s)=>crypto.createHash('sha256').update(JSON.stringify(s)).digest('hex');
const toMoney=n=>new Intl.NumberFormat("es-MX",{currency:"MXN",style:"currency"}).format(n/100);
function repositorio(dir) {
  const file=path.join(dir,'incentivos-mar-v1.json');
  const initial=()=>({bases:{},costos:{},pagos:{},avisos:{},telefonos:[],ts:0,config:null});
  function read(){
    if(!fs.existsSync(file))return initial();
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    if(!data.pagos||!data.bases||!data.costos||!data.avisos||!Array.isArray(data.telefonos))throw Error('Registro incompleto');
    return data;
  }
  function write(state){
    const temp=file+'.'+crypto.randomUUID();
    fs.writeFileSync(temp,JSON.stringify(state),{mode:0o600,flag:'wx'});
    fs.renameSync(temp,file);
  }
  return {read,write};
}
function validaPush(s) {
  try {
    const url=new URL(s.endpoint);
    return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&
      /^(?:[a-z0-9-]+\.)?web\.push\.apple\.com$|^fcm\.googleapis\.com$|^(?:updates|updates-autopush)\.push\.services\.mozilla\.com$/.test(url.hostname)&&
      typeof s.endpoint==='string'&&s.endpoint.length<=2400&&
      /^[A-Za-z0-9_-]{87}$/.test(s.keys.p256dh)&&/^[A-Za-z0-9_-]{22}$/.test(s.keys.auth)
  }catch{return false}
}
function firmado(body,role,key,now) {
  const {payload,sig}=body||{};
  if(typeof payload!=='string'||typeof sig!=='string'||!crypto.verify(null,Buffer.from(payload),key,Buffer.from(sig,'base64url')))return null;
  const packet=JSON.parse(payload);
  if(packet.role!==role||!Number.isSafeInteger(packet.ts)||Math.abs(now-packet.ts)>180000)return null;
  return packet;
}
function instalar(app,{entrada=app,dir,role,leer,clock=Date.now,publicKey=pub,avisar=push.sendNotification,permitidos=userAccounts}){
  const admin=role==='netie';
  entrada.get('/auth/bonos/manifest.webmanifest', (req,res)=>res.type('application/manifest+json').sendFile(path.join(__dirname,'app.webmanifest')));
  if(admin)entrada.get('/auth/bonos/sw.js',(req,res)=>res.set({'Service-Worker-Allowed':'/','Cache-Control':'no-cache'}).type('text/javascript').sendFile(path.join(__dirname,'sw.js')));
  const db=repositorio(dir);
  const acceso=(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    if(!permitidos.includes(req.authUser))return res.status(403).json({error:"Abre tu sesión personal de cobranza."});
    if(req.method!=='GET' && (!req.is('application/json')||req.get('X-Avyna-Bono')!=='1'||
      (req.get('Origin')&&req.get('Origin')!=='https://'+req.hostname && !['localhost','127.0.0.1'].includes(req.hostname))))return res.sendStatus(403);
    return next();
  };
  function actual(st){
    if(admin){
      if(!st.informe)return null;
      return calcularPrivado(st.informe,st,clock(),huella(leer()));
    }
    const data=calcula(leer(),new Date(clock()),st.bases);
    const rows=data.lista.map(w=>{
      const abono=st.resumen?.find(x=>x.id===w.id);
      const vigente=abono && abono.version===version(w);
      const estado=vigente&&clock()-st.ts<5400000?abono.estado:'En revisión';
      return {id:w.id,fin:w.fin,base:w.base,anterior:w.anterior,homologa:w.homologa,venta:w.venta,
        notas:w.notas,dinero:w.dinero,extra:w.extra,falta:w.falta,cerrada:w.cerrada,
        metas:w.metas,escalon:w.escalon,objetivo:w.objetivo,faltan:w.faltan,estado,
        posible:vigente&&w.cerrada?abono.acumulado:w.posible,pagado:abono?.pagado||0};
    });
    return {filas:rows,inicio:INICIO,hoy:data.hoy,kpi:{...data.kpi,brecha:Math.max(0,Math.ceil(data.kpi.debido*(st.tope??85)/100)-data.kpi.cobrado),tope:st.tope??85},activo:!!st.activo,ts:st.ts};
  }
  function keys(st){
    if(!st.vapid){st.vapid=push.generateVAPIDKeys();db.write(st)}
    return st.vapid.publicKey;
  }
  const send=async (st,phone,msg,tag)=>{
    if(!validaPush(phone))return false;
    try{
      await avisar({endpoint:phone.endpoint,keys:phone.keys},JSON.stringify({msg,tag}),{
        TTL:1800,urgency:'high',timeout:8500,
        vapidDetails:{subject:'https://'+(admin?'cobranza-avyna-backend':'cobranza-avyna-mars')+'.onrender.com',...st.vapid}});
      return true;
    }catch(e){
      if([404,410].includes(e.statusCode)){
        const fresh=db.read();fresh.telefonos=fresh.telefonos.filter(x=>x.endpoint!==phone.endpoint);db.write(fresh);
      }
      return false;
    }
  };
  const enviando=new Set();
  function notificar(){
    if(!admin)return;
    const st=db.read();
    if(!st.informe||!st.telefonos.length)return;
    const corte=actual(st);
    const listos=corte.filas.filter(w=>w.estado==='listo');
    const revisar=corte.filas.filter(w=>w.estado==='costo'&&!corte.bloqueo&&corte.coach.libre>0&&!w.autorizado);
    const aptos=listos.length?listos:revisar;
    if(!aptos.length)return;
    const ids=aptos.map(w=>w.id+'-'+w.estado+'-'+w.previo);
    for(const ph of st.telefonos){
      const aviso=huellaAccion(ph.endpoint);
      if(!ids.some(id=>!st.avisos[aviso+id])||enviando.has(aviso))continue;
      enviando.add(aviso);
      send(st,ph,listos.length?"Mar cumplió. Revisa el bono disponible para autorizar.":"Revisa los gastos del cierre semanal de Mar.","bonos-mar").then(ok=>{
        if(!ok)return;
        const fresh=db.read(); for(const id of ids)fresh.avisos[aviso+id]=Date.now();db.write(fresh);
      }).catch(()=>console.warn('[Bonos] No se pudo confirmar el aviso')).finally(()=>enviando.delete(aviso));
    }
  }
  function ver(){
    const st=db.read(),datos=actual(st);
    return {privado:admin,clave:admin?keys(st):null,...(datos||{filas:[],inicio:INICIO,hoy:dia(clock()),activo:false}),
      conectado:!!st.ts, fecha:st.ts||null, dispositivos:admin?st.telefonos.length:undefined};
  }
  app.use('/api/bonos',acceso);
  app.get('/api/bonos',(req,res)=>res.json(ver()));
  app.get('/bonos',(req,res)=>{
    if(!permitidos.includes(req.authUser))return res.sendStatus(403);
    res.set({'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'self'; style-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"});
    res.sendFile(path.join(__dirname,'vista.html'));
  });
  // Excepción de servicio: sólo admite mensajes Ed25519 destinados a esta instancia.
  function recibe(req,res){
    res.set('Cache-Control','no-store');
    let m;
    try{m=firmado(req.body,role,publicKey,clock())}catch{}
    if(!m)return res.sendStatus(403);
    const st=db.read();
    if(m.ts<=st.ts)return res.sendStatus(409);
    if(m.credencial!==huella(leer()))return res.status(409).json({error:'Cambió la cobranza. Recalcular.'});
    if(admin){
      if(!m.datos||!m.coach||m.datos.hoy!==dia(clock())||m.datos.lista.some(w=>st.bases[w.id]&&w.base!==st.bases[w.id]))return res.sendStatus(409);
      if(st.ultimoPago && m.coach.corte<=st.ultimoPago) m.coach.motivo='saldos';
      st.informe={datos:m.datos,coach:m.coach,propia:m.credencial,ts:m.ts,config:st.config};
    }else{
      st.resumen=m.resumen; st.activo=m.activo; st.tope=m.tope;
    }
    st.bases=m.bases; st.ts=m.ts;
    db.write(st);
    if(admin){
      const d=actual(st);
      res.json({ok:true,resumen:paraMar(d.filas),activo:d.activo,tope:d.kpi.tope,bases:st.bases});
      notificar();
    }else res.json({ok:true});
  }
  entrada.post('/auth/bonos/coach',recibe);
  if(!admin)return;
  app.post('/api/bonos/avisos',async(req,res)=>{
    const st=db.read(),s=req.body.suscripcion;
    if(!validaPush(s))return res.status(400).json({error:'Suscripción inválida.'});
    keys(st);
    const telefono={endpoint:s.endpoint,keys:{auth:s.keys.auth,p256dh:s.keys.p256dh}};
    st.telefonos=st.telefonos.filter(x=>x.endpoint!==telefono.endpoint);
    if(req.body.activar===true)st.telefonos.push(telefono);
    st.telefonos=st.telefonos.slice(-10);db.write(st);
    if(req.body.activar===true){
      const ok=await send(st,telefono,"Avisos activados. Aquí recibirás tus avisos de bonos.","prueba-bonos");
      if(!ok)return res.status(502).json({error:"El servicio push no confirmó la prueba. Vuelve a intentar."});
      notificar();
    }
    res.json({ok:true});
  });
  app.post('/api/bonos/accion',(req,res)=>{
    const st=db.read(),d=actual(st),{accion,id,monto,folio,revision}=req.body;
    const fail=mensaje=>res.status(409).json({error:mensaje});
    if(!d||revision!==st.ts)return fail('El corte cambió. Actualiza y revisa los importes.');
    if(accion==='activar' && !st.config){
      if(!Number.isInteger(req.body.tope)||req.body.tope<1||req.body.tope>100)return fail('Revisa el porcentaje.');
      st.config={kpi:req.body.tope,fecha:clock(),quien:req.authUser};
      st.informe.config=st.config;
    } else {
      const w=d.filas.find(f=>f.id===id);
      if(!w||!w.cerrada||!d.coach.vigente||!d.activo)return fail('Se necesita un corte válido y una semana cerrada.');
      const mov=st.pagos[id]||{historial:[],pagado:0};
      if(!Number.isSafeInteger(monto)||monto<0)return fail('Revisa el importe.');
      if(accion==='validar' && w.estado==='costo' && monto<=w.cubierto && !d.errores && !mov.autorizado){
        st.costos[id]={version:version(w),deduccion:monto,ts:clock(),por:req.authUser};
      }else if(accion==='autorizar' && w.estado==='listo' && w.porPagar===monto && monto>0){
        mov.autorizado=monto;mov.version=version(w);
      }else if(accion==='cancelar' && mov.autorizado && mov.autorizado===monto){
        mov.autorizado=0;
      }else if(accion==='pagado' && w.estado==='autorizado' && w.porPagar===monto && monto>0){
        if(typeof folio!=='string'||!/^[-A-Za-z0-9_.]{3,48}$/.test(folio))return fail('Indica un folio de 3 a 48 caracteres.');
        if(Object.values(st.pagos).some(m=>m.historial.some(e=>e.folio===folio)))return fail('El folio ya se usó.');
        mov.pagado+=monto;mov.autorizado=0;
        st.ultimoPago=clock();
      }else return fail('El bono cambió o ya se registró. Vuelve a consultar.');
      mov.historial.push({accion,monto,ts:clock(),por:req.authUser,folio:accion==='pagado'?folio:null});
      st.pagos[id]=mov;
    }
    if(st.ultimoPago && st.informe.coach.corte<st.ultimoPago)st.informe.coach.motivo='saldos';
    db.write(st);
    res.json(ver());
    notificar();
  });
}
module.exports={instalar,firmado,repo:repositorio,validaPush};
