/* Arnés de pruebas: abre la app REAL con el motor real de Firestore, pero aislada: proyecto de
   mentira, sin inicio de sesión y con toda la red externa bloqueada. Nunca toca la base de datos.
   Uso:  npm i --no-save playwright-core && node pruebas/todo.js [prueba,prueba]
   CHROME=/ruta/al/chrome si no está en la ubicación habitual. */
const {chromium}=require(process.env.PW||'playwright-core');
const http=require('http'),fs=require('fs'),path=require('path'),zlib=require('zlib');
const MIME={'.html':'text/html','.css':'text/css','.js':'application/javascript','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json','.docx':'application/octet-stream'};
exports.RAIZ=path.join(__dirname,'..'); exports.TMP=fs.mkdtempSync(path.join(require('os').tmpdir(),'inv-'));
exports.serve=(root,port)=>new Promise(ok=>{ const s=http.createServer((rq,rs)=>{ let u=decodeURIComponent(rq.url.split('?')[0]); if(u==='/')u='/index.html';
  fs.readFile(path.join(root,u),(e,d)=>{ if(e){rs.writeHead(404);rs.end();return;} rs.writeHead(200,{'Content-Type':MIME[path.extname(u)]||'text/plain'});rs.end(d);});}); s.listen(port,()=>ok(s)); });
const AUTH=`(function(){
  var oi=firebase.initializeApp; firebase.initializeApp=function(c,n){ return oi.call(firebase,Object.assign({},c,{projectId:'demo-local',apiKey:'demo'}),n); };
  var cb=[]; var user={uid:'u1',email:'prueba@demo.local'};
  firebase.auth=function(){ return { get currentUser(){return user;}, onAuthStateChanged:function(f){ cb.push(f); setTimeout(function(){f(user);},0); }, signOut:function(){}, signInWithEmailAndPassword:function(){return Promise.resolve();} }; };
})();`;
exports.launch=async(opts={})=>{ const b=await chromium.launch({executablePath:process.env.CHROME||undefined,channel:process.env.CHROME?undefined:'chrome',args:['--no-sandbox'].concat(opts.args||[])});
  const ctx=await b.newContext(Object.assign({viewport:{width:412,height:915},serviceWorkers:opts.sw?'allow':'block'},opts.ctx||{}));
  const bloqueadas=[];
  await ctx.route(u=>!/^http:\/\/localhost/.test(u.href), r=>{ const u=r.request().url();
    if(opts.gs && u.startsWith('https://script.google.com/')) return opts.gs(r);
    bloqueadas.push(u); return r.abort(); });
  await ctx.route(/js\/vendor\/firebase-auth-compat\.js/, r=>r.fulfill({contentType:'application/javascript',body:AUTH}));
  await ctx.addInitScript(()=>{ try{ if(!localStorage.getItem('inv_ai_v3_meta')) localStorage.setItem('inv_ai_v3_meta',JSON.stringify({by:'TESTER'})); localStorage.setItem('inv_ai_novedades','85'); }catch(e){} });
  return {b,ctx,bloqueadas}; };
// Siembra en la caché local de Firestore (escrituras pendientes; nunca salen a la red).
exports.SEED=async({nB,nT})=>{
  const db=firebase.firestore(); await db.disableNetwork();
  const D=['COMPUTADORA DE ESCRITORIO DELL OPTIPLEX 7090','UPS 750/AV COLOR NEGRO','SILLA SECRETARIAL COLOR NEGRO CON BRAZOS','ESCRITORIO PENINSULAR EN L','ARCHIVO METALICO DE 4 GAVETAS','MONITOR LED 24 PULGADAS','IMPRESORA LASER MULTIFUNCIONAL','TELEFONO IP CISCO','LIBRERA DE MADERA','PERFORADORA INDUSTRIAL','CAFETERA ELECTRICA','OBJETO SIN CLASIFICAR'];
  const N=['MARIA','JOSE','ANA','LUIS','CARLOS','ANDREA','PEDRO','LUCIA','JORGE','SOFIA'], A=['LOPEZ','PEREZ','GARCIA','MORALES','CASTILLO','RAMIREZ','ORTIZ','ESCOBAR','ROSALES','CORDON'];
  const U=["Oficinas Centrales","Anexo C.C. z.4","Anexo Torre Café","Archivo General"];
  const T=[]; for(let i=0;i<nT;i++) T.push({id:String(20000+i),numero:String(20000+i),responsable:N[i%10]+' '+N[(i*3+1)%10]+' '+A[(i*7)%10]+' '+A[Math.floor(i/10)%10],activa:true,tipo:'INDIVIDUAL'});
  let ops=[]; T.forEach(t=>{ const d=Object.assign({},t); delete d.id; ops.push(['tarjetas',t.id,d]); });
  for(let i=0;i<nB;i++){ const t=i%15===0?null:T[(i*i+i*7)%nT]; const c=String(300000+i*37); const done=i%6!==0&&t;
    ops.push(['bienes',c,{codigo:c,codigoSiges:'00'+(0x742000+i*13).toString(16).toUpperCase(),descripcion:D[i%12]+' '+(i%97),marca:'MARCA'+(i%9),modelo:'MOD-'+(i%31),serie:'SN'+(i*7919),valor:100+i*3.5,tipo:'INDIVIDUAL',
      tarjetaId:t?t.id:null,tarjetaNumero:t?t.numero:'',responsable:t?t.responsable:'',existe:done?(i%23===0?'NO':'SÍ'):'',estado:done?['BUENO','REGULAR','MALO'][i%3]:'',ubicacion:U[i%4],
      fechaVerificacion:done?'10/12/2026':'',verificadoPor:done?'TESTER':'',as400Responsable:T[(i*5)%nT].responsable,as400Tarjeta:T[(i*5)%nT].numero,as400Sync:'01/12/2026',colaborador:i%4===0?'COLABORADOR '+i:'',observaciones:''}]); }
  for(let i=0;i<ops.length;i+=400){ const b=db.batch(); ops.slice(i,i+400).forEach(o=>b.set(db.collection(o[0]).doc(o[1]),o[2])); b.commit().catch(()=>{}); }
};
exports.AUTH=AUTH;
