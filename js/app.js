const LOCS = ["Oficinas Centrales","Anexo C.C. z.4","Anexo Torre Café","Archivo General"];
// Ubicaciones con nombre viejo (de antes de unificar "Nueva toma" con el campo rápido de cada bien) -> nombre nuevo
const LOC_ALIASES = {
  "A.I. EDIFICIO OFICINAS CENTRALES": "Oficinas Centrales",
  "ANEXO CENTRO COMERCIAL": "Anexo C.C. z.4",
  "TORRE CAFÉ": "Anexo Torre Café"
};

/* ================= FIREBASE ================= */
const firebaseConfig = {
  apiKey: "AIzaSyA8mLKBD9KN_gID9igm40Ury8sgkrbJjPE",
  authDomain: "inventario-ai-igss.firebaseapp.com",
  projectId: "inventario-ai-igss",
  storageBucket: "inventario-ai-igss.firebasestorage.app",
  messagingSenderId: "10492115495",
  appId: "1:10492115495:web:0d1894bc8724e952112c02",
  measurementId: "G-3E08EV81WG"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
try{ db.enablePersistence({synchronizeTabs:true}).catch(function(e){ console.warn("persistence:",e.code); }); }catch(e){}
if(typeof nubeVigilarCola==="function") nubeVigilarCola(db);

let META = {};
const METAKEY = "inv_ai_v3_meta";
function loadMeta(){ try{ META = JSON.parse(localStorage.getItem(METAKEY)) || {}; }catch(e){ META={}; } }
function saveMeta(){ try{ localStorage.setItem(METAKEY, JSON.stringify(META)); }catch(e){} }
loadMeta();

/* ================= HELPERS ================= */
/* Cuenta con la que se inició sesión. El nombre de "¿Quién realiza el inventario?" lo escribe
   cada quien; la cuenta no se puede inventar, así que se anota también en cada movimiento. */
function miCuenta(){ const u = firebase.auth().currentUser; return (u && u.email) || ""; }
/* Lote sin límite de tamaño: Firestore acepta 500 operaciones por lote, así que se parte solo. */
function loteLargo(){
  const grupos = []; let n = 450;
  function poner(m, args){ if(n >= 450){ grupos.push(db.batch()); n = 0; } const g = grupos[grupos.length-1]; g[m].apply(g, args); n++; }
  return {
    set: function(){ poner("set", arguments); }, update: function(){ poner("update", arguments); }, delete: function(){ poner("delete", arguments); },
    commit: function(){ return grupos.reduce(function(p, g){ return p.then(function(){ return g.commit(); }); }, Promise.resolve()); }
  };
}
/* Aviso con un botón (p. ej. "Deshacer"). */
function toastAccion(msg, etiqueta, fn, ms){
  const el = document.getElementById("toast");
  el.innerHTML = '<span>'+esc(msg)+'</span><button type="button" class="toastbtn">'+esc(etiqueta)+'</button>';
  el.classList.add("show", "conaccion");
  const cerrar = function(){ el.classList.remove("show", "conaccion"); };
  el.querySelector("button").onclick = function(){ cerrar(); fn(); };
  clearTimeout(tt); tt = setTimeout(cerrar, ms||8000);
}
function esc(s){ return (s==null?"":String(s)).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c];}); }
function money(v){ return "Q"+Number(v||0).toLocaleString("es-GT",{minimumFractionDigits:2,maximumFractionDigits:2}); }
function emptyState(title, sub){
  return '<div class="empty">'+icon('inbox',40,'opacity:.45;margin-bottom:10px')
    +'<div class="emptytitle">'+esc(title)+'</div>'
    +(sub?'<div class="emptysub">'+esc(sub)+'</div>':'')+'</div>';
}
function norm(s){ return String(s==null?"":s).replace(/\s/g,"").toUpperCase(); }
function bienDocId(raw){ return norm(raw).replace(/\//g,"_").slice(0,300); }
function today(){ const d=new Date(); return String(d.getDate()).padStart(2,"0")+"/"+String(d.getMonth()+1).padStart(2,"0")+"/"+d.getFullYear(); }
function chipTipo(tp){ tp=tp||""; if(tp.indexOf("MPUTO")>=0)return '<span class="chip c-comp">CÓMPUTO</span>';
  if(tp.indexOf("BODEGA")>=0||tp.indexOf("GENERAL")>=0)return '<span class="chip c-bod">BODEGA</span>';
  return '<span class="chip c-ind">INDIVIDUAL</span>'; }

/* ================= CATEGORÍA DEL BIEN (estimada por palabras clave de la descripción) =================
   El campo "tipo" (INDIVIDUAL / GENERAL-BODEGA) es sobre custodia, no sobre qué clase de objeto es.
   Como casi todos los bienes reales quedan como "INDIVIDUAL" en ese campo, no sirve para distinguir
   cómputo de mobiliario, etc. Esta categoría se ADIVINA a partir del texto de la descripción — no es
   una clasificación oficial. Si el usuario marca una categoría manual (categoriaManual), esa manda. */
const CATEGORIAS_BIEN = [
  { cod:"COMPUTO", nombre:"Equipo de cómputo", kw:["COMPUTADOR","LAPTOP","NOTEBOOK","MONITOR","IMPRESORA","ESCANER","TECLADO","MOUSE","UPS","NO BREAK","NOBREAK","NO-BREAK","SERVIDOR","ROUTER","SWITCH","TABLET","PROYECTOR","VIDEO BEAM","VIDEOBEAM","DISCO DURO","MEMORIA RAM","ALL IN ONE","ALL-IN-ONE","ORDENADOR","CPU","REGULADOR DE VOLTAJE"] },
  { cod:"MOBILIARIO", nombre:"Mobiliario y equipo de oficina", kw:["ESCRITORIO","SILLA","SILLON","ARCHIVO METAL","ARCHIVADOR","MESA","ESTANTE","LIBRERA","LIBRERO","GABINETE","PERFORADORA","ENGRAPADORA","PIZARRA","CREDENZA","BANCA","BANCO","SOFA","VITRINA","MUEBLE","ANAQUEL","MODULO","COUNTER","MOSTRADOR"] },
  { cod:"COMUNICACION", nombre:"Equipo de comunicación", kw:["TELEFONO","RADIO COMUNICACION","CENTRAL TELEFONICA","FAX","WALKIE"] },
  { cod:"MEDICO", nombre:"Equipo médico", kw:["CAMILLA","TENSIOMETRO","OXIMETRO","ESTERILIZADOR","BASCULA","SILLA DE RUEDAS","ESTETOSCOPIO","GLUCOMETRO","NEBULIZADOR","ELECTROCARDIOGRAFO","EQUIPO MEDICO"] },
  { cod:"ELECTRO", nombre:"Electrodomésticos", kw:["REFRIGERADOR","MICROONDAS","CAFETERA","VENTILADOR","AIRE ACONDICIONADO","MINISPLIT","MINI SPLIT","DISPENSADOR DE AGUA","EXTRACTOR","LICUADORA","HORNO"] },
  { cod:"HERRAMIENTA", nombre:"Herramientas y equipo diverso", kw:["TALADRO","CAJA DE HERRAMIENTA","ESCALERA","EXTINTOR","COMPRESOR","SOLDADORA"] },
  { cod:"VEHICULO", nombre:"Vehículos", kw:["VEHICULO","MOTOCICLETA","MOTONETA","CAMIONETA","PICK UP","PICKUP","MICROBUS","CAMION"] }
];
function normTexto(s){ return String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toUpperCase(); }
function categoriaBien(b){
  if(!b) return { cod:"OTROS", nombre:"Otros / sin clasificar" };
  if(b.categoriaManual){
    const m = CATEGORIAS_BIEN.find(function(c){ return c.cod===b.categoriaManual; });
    if(m) return m;
  }
  // La misma descripción siempre da la misma categoría: se recuerda para no recalcularla en cada dibujo.
  const llave = b.descripcion||"";
  if(_catRecuerdo.has(llave)) return _catRecuerdo.get(llave);
  const desc = normTexto(llave);
  const c = CATEGORIAS_BIEN.find(function(x){ return x.kw.some(function(k){ return desc.indexOf(k)>=0; }); }) || { cod:"OTROS", nombre:"Otros / sin clasificar" };
  _catRecuerdo.set(llave, c);
  return c;
}
const _catRecuerdo = new Map();
function chipCategoria(b){
  const c = categoriaBien(b);
  const cls = {COMPUTO:"c-comp",MOBILIARIO:"c-bod",COMUNICACION:"c-ind",MEDICO:"c-dup",ELECTRO:"c-hz",HERRAMIENTA:"c-old",VEHICULO:"c-rev",OTROS:""}[c.cod]||"";
  // Sin confirmar se marca con borde punteado (antes se ponía un "?" que parecía un error de dedo).
  const estimada = !b.categoriaManual;
  return '<span class="chip '+cls+(estimada?" cat-est":"")+'" onclick="event.stopPropagation();abrirCategoriaPicker(\''+b.id+'\')"'
    + ' title="'+(estimada?"Categoría estimada por la descripción — toque para confirmarla o corregirla":"Categoría confirmada — toque para cambiarla")+'">'
    + esc(c.nombre.toUpperCase())+'</span>';
}
function abrirCategoriaPicker(id){
  const b = BIENES[id]; if(!b) return;
  const actual = categoriaBien(b).cod;
  let h = '<div class="grip"></div><h3>Categoría de '+esc(b.codigo)+'</h3>'
    + '<div class="hint" style="margin-top:-8px">'+esc(b.descripcion||"")+'</div>';
  if(!puedeEditar()){
    h += '<div class="note">Categoría estimada a partir de la descripción. No tiene permiso de edición para corregirla.</div>';
  } else {
    h += '<div class="note">Se calcula adivinando por palabras clave de la descripción — no es una clasificación oficial. Corríjala si no es correcta.</div>';
    h += CATEGORIAS_BIEN.map(function(c){
      return '<div class="tlist-item" onclick="fijarCategoriaManual(\''+id+'\',\''+c.cod+'\')"><div><b>'+esc(c.nombre)+'</b></div>'+(actual===c.cod?'<span style="color:var(--verde)">✓</span>':'')+'</div>';
    }).join("");
    if(b.categoriaManual) h += '<button class="act o" style="margin-top:8px" onclick="fijarCategoriaManual(\''+id+'\',null)">Quitar corrección (volver a la automática)</button>';
  }
  h += '<button class="act o" onclick="closeMenu()">Cerrar</button>';
  document.getElementById("sheet").innerHTML = h;
  showSheet();
}
function fijarCategoriaManual(id,cod){
  if(!requiereEdicion()) return;
  db.collection("bienes").doc(id).update({categoriaManual: cod||""}).then(function(){ closeMenu(); toast("Categoría actualizada ✓"); }).catch(function(){ toast("No se pudo guardar"); });
}
let tt=null;
function toast(m){ const el=document.getElementById("toast"); el.textContent=m; el.classList.remove("conaccion"); el.classList.add("show");
  clearTimeout(tt); tt=setTimeout(function(){el.classList.remove("show");},2600); }
function showSheet(){ document.getElementById("overlay").classList.add("show"); document.getElementById("sheet").classList.add("show"); }
function closeMenu(){ document.getElementById("overlay").classList.remove("show"); document.getElementById("sheet").classList.remove("show"); }
function pedirTexto(titulo, mensaje, valorInicial, tipo, callback){
  document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>'+esc(titulo)+'</h3>'
    +(mensaje?'<div class="note">'+esc(mensaje)+'</div>':'')
    +'<input type="'+(tipo||"text")+'" id="pedirTextoInput" value="'+esc(valorInicial||"")+'" style="width:100%;padding:11px;border:1.4px solid #E2E6EC;border-radius:9px;font-size:15px;margin-top:8px;box-sizing:border-box" placeholder="Escriba aquí">'
    +'<button class="act g" style="margin-top:12px" onclick="_pedirTextoConfirmar()">✓ Continuar</button>'
    +'<button class="act o" onclick="_pedirTextoCancelar()">Cancelar</button>';
  window.__pedirTextoCb = callback;
  showSheet();
  setTimeout(function(){ const el=document.getElementById("pedirTextoInput"); if(el){ el.focus(); el.select(); } }, 150);
}
function _pedirTextoConfirmar(){
  const val = (document.getElementById("pedirTextoInput")||{}).value || "";
  const cb = window.__pedirTextoCb; window.__pedirTextoCb = null;
  closeMenu();
  if(cb) cb(val);
}
function _pedirTextoCancelar(){
  window.__pedirTextoCb = null;
  closeMenu();
}

/* ================= ESTADO EN VIVO ================= */
let TARJETAS = {};
let BIENES = {};
/* Bienes con BAJA AUTORIZADA: siguen en la base (no se borra nada) pero se guardan aparte,
   así quedan fuera de los totales, tarjetas, pendientes, búsqueda y reportes del inventario. */
let BAJAS = {};
let HALLAZGOS = {};
let ready = {t:false, b:false};
let mode = {view:"home", tarjetaId:null, filter:"todos", q:""};
let curSes = null;

/* ================= ROL DEL USUARIO (editor / lector) ================= */
let MI_ROL = "editor";
let MI_REGISTRO = true;   // ¿la cuenta está en la lista de usuarios? (ver Usuarios y permisos)
function puedeEditar(){ return MI_ROL !== "lector"; }
function requiereEdicion(){
  if(!puedeEditar()){ toast("Su cuenta es de solo lectura — no puede hacer cambios"); return false; }
  return true;
}
function cargarMiRol(uid){
  return db.collection("usuarios").doc(uid).get().then(function(snap){
    MI_REGISTRO = snap.exists;
    MI_ROL = (snap.exists && snap.data().rol) ? snap.data().rol : "editor";
  }).catch(function(){ MI_ROL = "editor"; }).then(function(){ aplicarModoSoloLectura(); });
}
function aplicarModoSoloLectura(){
  const soloLectura = !puedeEditar();
  const fbses=document.getElementById("fbses"), fbhall=document.getElementById("fbhall");
  if(fbses) fbses.style.display = soloLectura? "none":"";
  if(fbhall) fbhall.style.display = soloLectura? "none":"";
  const dot=document.getElementById("rolDot");
  if(dot) dot.style.display = soloLectura? "inline-block":"none";
}

function setSync(state, txt){
  const dot=document.getElementById("syncdot"); const t=document.getElementById("synctxt");
  if(dot) dot.className="syncdot "+(state||"");
  if(t) t.textContent=txt||"";
}

/* ================= ARRANQUE / LOGIN ================= */
setSync("off","Sin iniciar sesión");
firebase.auth().onAuthStateChanged(function(user){
  const lo=document.getElementById("loginoverlay");
  if(user){
    if(lo) lo.style.display="none";
    const mo=document.getElementById("migoverlay"); if(mo) mo.style.display="flex";
    setSync("busy","Conectando…");
    cargarMiRol(user.uid);
    arrancar();
  } else {
    detenerListeners();
    firstSyncDone = false; ready = {t:false,b:false};
    TARJETAS={}; BIENES={}; BAJAS={}; HALLAZGOS={}; curSes=null; MI_ROL="editor";
    const mo=document.getElementById("migoverlay"); if(mo) mo.style.display="none";
    if(lo) lo.style.display="flex";
    setSync("off","Sin iniciar sesión");
  }
});
function doLogin(){
  const email = document.getElementById("li_email").value.trim();
  const pass = document.getElementById("li_pass").value;
  const err = document.getElementById("li_err"); const btn=document.getElementById("li_btn");
  err.textContent="";
  if(!email || !pass){ err.textContent="Escriba su correo y contraseña."; return; }
  btn.textContent="Ingresando…"; btn.disabled=true;
  firebase.auth().signInWithEmailAndPassword(email, pass).catch(function(e){
    let msg = "No se pudo iniciar sesión.";
    if(e.code==="auth/wrong-password"||e.code==="auth/invalid-credential"||e.code==="auth/invalid-login-credentials") msg="Correo o contraseña incorrectos.";
    else if(e.code==="auth/user-not-found") msg="No existe ese usuario. Créelo primero en Firebase Console → Authentication.";
    else if(e.code==="auth/too-many-requests") msg="Demasiados intentos. Espere un momento.";
    else if(e.code==="auth/network-request-failed") msg="Sin conexión a internet.";
    err.textContent = msg;
  }).finally(function(){ btn.textContent="Iniciar sesión"; btn.disabled=false; });
}
function cerrarSesion(){
  if(!confirm("¿Cerrar sesión en este teléfono?")) return;
  closeMenu();
  firebase.auth().signOut();
}

/* Antes se preguntaba primero a la nube si había bienes y hasta después se escuchaba: con mala señal
   eran varios segundos de espera. Escuchar directo muestra de inmediato lo guardado en el teléfono. */
function arrancar(){ iniciarListeners(); }
function falloConexion(e){
  setSync("off","Error de sincronización");
  if(firstSyncDone) return;
  const mt = document.getElementById("migtxt"); if(!mt) return;
  if(e && e.code==="permission-denied") mt.innerHTML = 'Su cuenta todavía no tiene acceso a este inventario.<br><small>Pida al encargado que la registre en «Usuarios y permisos».</small><br><button class="act o" style="margin-top:14px" onclick="firebase.auth().signOut()">Entrar con otra cuenta</button>';
  else mt.textContent = "Error al conectar con la base de datos: "+((e&&e.message)||e);
}

/* ================= LISTENERS EN VIVO ================= */
/* Al guardar en lote (por ejemplo marcar 20 pendientes de una tarjeta) la nube responde
   varias veces seguidas y cada respuesta redibujaba toda la pantalla. Se agrupan en un solo
   dibujado por cuadro de animación: se ve igual de inmediato y trabaja mucho menos. */
/* Además, no se redibuja mientras la persona está escribiendo en un campo. Redibujar en
   ese momento destruye el campo: se pierde el foco, en el teléfono se cierra el teclado y
   el bloque de "Ubicación / observación" se cerraba a media captura, así que solo daba
   tiempo de llenar un dato. El dibujado queda pendiente y se hace al salir del campo. */
let _pedidoRender = false;
let _renderPendiente = false;
function escribiendo(){
  const a = document.activeElement;
  if(!a) return false;
  const t = (a.tagName || "").toLowerCase();
  if(t !== "input" && t !== "textarea" && t !== "select") return false;
  const v = document.getElementById("view");
  return !!(v && v.contains(a));
}
function renderPronto(){
  if(_pedidoRender) return;
  _pedidoRender = true;
  // se decide dentro del cuadro de animación: al pasar de un campo a otro el foco viaja
  // un instante por el vacío, y para entonces ya se posó en el campo nuevo
  requestAnimationFrame(function(){
    _pedidoRender = false;
    if(escribiendo()){ _renderPendiente = true; return; }
    _renderPendiente = false;
    render();
  });
}
/* Al salir de un campo se atiende lo que hubiera quedado pendiente. Se espera un momento
   porque pasar de un campo a otro también dispara este evento. */
document.addEventListener("focusout", function(){
  if(!_renderPendiente) return;
  setTimeout(function(){
    if(!_renderPendiente || escribiendo()) return;
    renderPronto();
  }, 150);
}, true);
let _unsubs = [];
function detenerListeners(){ _unsubs.forEach(function(fn){ try{ fn(); }catch(e){} }); _unsubs=[]; }
function iniciarListeners(){
  detenerListeners();
  _unsubs.push(db.collection("tarjetas").onSnapshot(function(snap){
    snap.docChanges().forEach(function(ch){
      if(ch.type==="removed"){ delete TARJETAS[ch.doc.id]; }
      else { TARJETAS[ch.doc.id] = Object.assign({id:ch.doc.id}, ch.doc.data()); }
    });
    ready.t = true; afterFirstSync();
    if(firstSyncDone) renderPronto();
  }, falloConexion));

  _unsubs.push(db.collection("bienes").onSnapshot(function(snap){
    const cambios = snap.docChanges();
    cambios.forEach(function(ch){
      const did = ch.doc.id;
      if(ch.type==="removed"){ delete BIENES[did]; delete BAJAS[did]; return; }
      const reg = Object.assign({id:did}, ch.doc.data());
      if(reg.bajaAutorizada){ BAJAS[did] = reg; delete BIENES[did]; }
      else { BIENES[did] = reg; delete BAJAS[did]; }
    });
    soltarIndice();
    ready.b = true; afterFirstSync();
    if(firstSyncDone){
      refreshProgress();
      // Si toda la tanda de cambios ya se pintó a mano (marcar SÍ/NO/estado en la ficha),
      // el cambio ya está en pantalla: no se rehace toda la lista. Los cambios que vengan
      // de otro dispositivo, o que no se pintaron puntualmente, sí redibujan normal.
      const ids = cambios.map(function(c){ return c.doc.id; });
      const todosLocales = ids.length>0 && ids.every(function(i){ return _pintadosLocal.has(i); });
      ids.forEach(function(i){ _pintadosLocal.delete(i); });
      if(!todosLocales) renderPronto();
    }
  }, falloConexion));

  _unsubs.push(db.collection("hallazgos").onSnapshot(function(snap){
    snap.docChanges().forEach(function(ch){
      if(ch.type==="removed"){ delete HALLAZGOS[ch.doc.id]; }
      else { HALLAZGOS[ch.doc.id] = Object.assign({id:ch.doc.id}, ch.doc.data()); }
    });
    if(firstSyncDone && (mode.view==="hall"||mode.q)) renderPronto();
  }, function(){}));
}
let firstSyncDone=false;
function afterFirstSync(){
  if(firstSyncDone) return;
  if(ready.t && ready.b){
    firstSyncDone = true;
    const ov=document.getElementById("migoverlay"); if(ov) ov.style.display="none";
    setSync("on","Todo guardado"); if(typeof nubePintar==="function") nubePintar();
    sesRecuperarBorrador();
    setTimeout(function(){ if(typeof enviosRescatar==="function") enviosRescatar(); }, 3000);
    refreshProgress(); goHome();
    if(!META.by){ setTimeout(openMenu,500); }
    else setTimeout(function(){ if(mode.view==="home" && !document.getElementById("sheet").classList.contains("show")) inicioNovedades(); }, 900);
  }
}
/* El estado (Todo guardado / Guardando… / Sin conexión · N por subir) lo pinta js/nube.js. */

/* ================= PROGRESO ================= */
function totalDone(){ let n=0; for(const k in BIENES){ if(BIENES[k].existe) n++; } return n; }
function refreshProgress(){
  const tot = Object.keys(BIENES).length, done = totalDone();
  const pct = tot? Math.round(done/tot*100):0;
  document.getElementById("pbar").style.width=pct+"%";
  document.getElementById("pbartxt").textContent = done+" / "+tot+"  ("+pct+"%)";
}

/* ================= AGRUPACIÓN ================= */
function tarjetasActivas(){
  return Object.values(TARJETAS).filter(function(t){return t.activa!==false;})
    .sort(function(a,b){ return (a.responsable||"").localeCompare(b.responsable||""); });
}
/* Bienes de una tarjeta. El inicio lo pregunta cientos de veces por dibujo (por cada responsable,
   y otra vez al ordenar), y cada pregunta recorría los 800+ bienes. Se arma un índice una vez y se
   reutiliza dentro del mismo turno; al terminar el turno se suelta, así nunca queda viejo. */
let _porTarjeta = null;
function soltarIndice(){ _porTarjeta = null; }
function bienesDe(tarjetaId){
  if(!_porTarjeta){
    _porTarjeta = new Map();
    for(const k in BIENES){ const b = BIENES[k]; const l = _porTarjeta.get(b.tarjetaId); if(l) l.push(b); else _porTarjeta.set(b.tarjetaId, [b]); }
    queueMicrotask(soltarIndice);
  }
  return (_porTarjeta.get(tarjetaId)||[]).slice();
}
function doneCount(list){ return list.filter(function(b){return b.existe;}).length; }

/* ================= TOTALES DEL INVENTARIO ================= */
function statsGlobales(){
  const lista = Object.values(BIENES);
  const total = lista.length;
  const done = totalDone();
  const pct = total? Math.round(done/total*100):0;
  const disc = lista.filter(function(b){ return b.existe==="NO" || b.existe==="NO UBICADO"; }).length;
  const pend = bienesPendientes();
  const pendViejos = pend.filter(function(b){ return chipPendienteViejo(b); }).length;
  const valorTotal = lista.reduce(function(s,b){ return s+Number(b.valor||0); },0);
  const tarjs = tarjetasActivas();
  const as400Ok = tarjs.filter(function(t){ return t.as400Actualizado; }).length;
  return { total:total, done:done, pct:pct, disc:disc, pendCount:pend.length, pendViejos:pendViejos,
    valorTotal:valorTotal, tarjetas: tarjs.length,
    as400Ok: as400Ok, as400Pend: tarjs.length - as400Ok,
    as400Pct: tarjs.length ? Math.round(as400Ok/tarjs.length*100) : 0 };
}
/* ================= FILTROS DE BÚSQUEDA ================= */
function filtrosVacios(){ return { asig:"", compra:"", compraMes:"", ubic:"", estado:"", categoria:"", as400:"", pend:"", oficial:"" }; }
let searchFiltros = filtrosVacios();
let mostrarFiltros = false;
let filtrosPocos = false;   // en "Bienes nuevos" se ven solo asignación y fecha; el resto, en "Más filtros"
/* Selección de bienes para armar un OFICIO de salida (no toca la base, solo genera el PDF). */
let oficioModo = false;
let oficioSel = new Set();
/* Para qué se están seleccionando bienes en la búsqueda: "oficio" (egreso) o "baja" (baja autorizada). */
let selProposito = "oficio";
/* Elegir varios bienes de una lista para moverlos o desasignarlos: id de la tarjeta abierta,
   "PEND" en la pantalla de pendientes de asignar, "BUSCA" en los resultados de la búsqueda (ahí la
   selección se conserva al cambiar la búsqueda, para juntar varios), o null si no se está eligiendo. */
let eligeModo = null;
let eligeSel = new Set();
function filtrosActivos(){ return Object.values(searchFiltros).some(Boolean); }
/* Salir de la búsqueda (ir a otra pantalla) también suelta lo que se estuviera eligiendo en ella. */
function resetFiltrosBusqueda(){ searchFiltros=filtrosVacios(); mostrarFiltros=false; filtrosPocos=false; if(eligeModo==="BUSCA"){ eligeModo=null; eligeSel.clear(); } }
function toggleFiltrosBusqueda(){ mostrarFiltros=!mostrarFiltros; render(); }
function setFiltroBusqueda(campo,val){ searchFiltros[campo]=val; if(campo==="compra") searchFiltros.compraMes=""; render(); }
function limpiarFiltrosBusqueda(){ searchFiltros=filtrosVacios(); mostrarFiltros=false; render(); }
/* ---------- Fecha de compra ----------
   Se guarda como texto libre (DD/MM/AAAA casi siempre, pero también "2026", "11/2026", "noviembre
   2026" o el número de fecha de Excel). Se entiende lo que haya: con saber el año basta para filtrar. */
const _compraRecuerdo = new Map();
function fechaCompraDe(b){
  const t = String(b.fechaCompra||"").trim(); if(!t) return null;
  if(!_compraRecuerdo.has(t)) _compraRecuerdo.set(t, _leerFechaCompra(t));
  return _compraRecuerdo.get(t);
}
function _leerFechaCompra(t){
  let m, a = 0, mes = 0, d = 0;
  if((m = /^(\d{4})[-\/.](\d{1,2})(?:[-\/.](\d{1,2}))?/.exec(t))){ a=+m[1]; mes=+m[2]; d=+(m[3]||0); }
  else if((m = /^(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{4}|\d{2})(?!\d)/.exec(t))){ d=+m[1]; mes=+m[2]; a=+m[3]; if(mes>12 && d<=12){ const x=d; d=mes; mes=x; } }
  else if((m = /^(\d{1,2})[-\/. ](\d{4})$/.exec(t))){ mes=+m[1]; a=+m[2]; }
  else if(/^\d{5}$/.test(t) && +t>20000 && +t<60000){ const f=new Date(Date.UTC(1899,11,30)+t*86400000); a=f.getUTCFullYear(); mes=f.getUTCMonth()+1; d=f.getUTCDate(); }
  else if((m = /(?:^|\D)((?:19|20)\d{2})(?!\d)/.exec(t))){
    a=+m[1]; const n=normTexto(t); mes=_MESES_ES.findIndex(function(x){ return n.indexOf(x.slice(0,3).toUpperCase())>=0; })+1;
    const x=/^(\d{1,2})\D/.exec(t); if(mes && x) d=+x[1];
  }
  if(a && a<100) a += a>50 ? 1900 : 2000;
  if(a<1900 || a>2100) return null;
  if(mes<1 || mes>12){ mes=0; d=0; }
  return { a:a, mes:mes, orden:a*10000+mes*100+d };
}
function coincideCompra(b){
  const c = searchFiltros.compra; if(!c) return true;
  const f = fechaCompraDe(b);
  if(c==="SIN") return !f;
  if(!f) return false;
  if(c[0]==="U"){   // últimos N meses, contando el actual
    const h = new Date(), desde = new Date(h.getFullYear(), h.getMonth()-(+c.slice(1))+1, 1);
    const n = f.mes ? f.a*12+f.mes : f.a*12+12;   // con solo el año, se incluye si pudo ser reciente
    return n >= desde.getFullYear()*12+desde.getMonth()+1 && f.a <= h.getFullYear();
  }
  return f.a===+c && (!searchFiltros.compraMes || f.mes===+searchFiltros.compraMes);
}
/* Cuántos bienes hay por año y mes de compra, respetando los demás filtros puestos. */
function conteoCompras(){
  const g = searchFiltros, r = { anios:{}, meses:{}, sin:0 };
  searchFiltros = Object.assign({}, g, {compra:"", compraMes:""});
  Object.values(BIENES).forEach(function(b){
    if(!bienCoincideFiltros(b)) return;
    const f = fechaCompraDe(b);
    if(!f){ r.sin++; return; }
    r.anios[f.a] = (r.anios[f.a]||0)+1;
    if(f.a===+g.compra) r.meses[f.mes] = (r.meses[f.mes]||0)+1;
  });
  searchFiltros = g;
  return r;
}
/* Bienes por fecha de compra, listos para elegir y asignar. Sin año: el más reciente que haya. */
function verNuevos(compra){
  closeMenu();
  mode = {view:"home",tarjetaId:null,filter:"todos",q:""}; document.getElementById("search").value = "";
  resetFiltrosBusqueda(); eligeModo = null; eligeSel.clear();
  searchFiltros.asig = "NO";
  if(!Object.values(BIENES).some(function(b){ return !b.tarjetaId && (compra || fechaCompraDe(b)); })) searchFiltros.asig = "";   // ya todos tienen dueño: se muestran igual
  if(!compra){
    const hoy = new Date().getFullYear(), an = Object.keys(conteoCompras().anios).map(Number).filter(function(x){ return x<=hoy; });
    compra = an.length ? String(Math.max.apply(null, an)) : "";
  }
  searchFiltros.compra = compra; mostrarFiltros = true; filtrosPocos = true;
  render(); window.scrollTo(0,0);
}
function bienCoincideFiltros(b){
  if(searchFiltros.asig==="NO" && b.tarjetaId) return false;
  if(searchFiltros.asig==="SI" && !b.tarjetaId) return false;
  if(!coincideCompra(b)) return false;
  if(searchFiltros.pend==="SI" && b.existe) return false;   // solo lo que falta verificar
  if(searchFiltros.pend==="NO" && !b.existe) return false;  // solo lo ya verificado
  if(searchFiltros.ubic && b.ubicacion!==searchFiltros.ubic) return false;
  if(searchFiltros.estado && b.estado!==searchFiltros.estado) return false;
  if(searchFiltros.categoria && categoriaBien(b).cod!==searchFiltros.categoria) return false;
  if(searchFiltros.as400){
    // El estado de carga al AS-400 es de la tarjeta; un bien sin tarjeta no puede estar cargado.
    const tj = b.tarjetaId ? TARJETAS[b.tarjetaId] : null;
    const cargado = !!(tj && tj.as400Actualizado);
    if(searchFiltros.as400==="SI" && !cargado) return false;
    if(searchFiltros.as400==="NO" && cargado) return false;
  }
  if(searchFiltros.oficial){
    const m = mismoPoseedor(b);
    if(searchFiltros.oficial==="OTRA" && m!==false) return false;
    if(searchFiltros.oficial==="MISMA" && m!==true) return false;
    if(searchFiltros.oficial==="SINASIG" && !(tieneOficialAS400(b) && !b.tarjetaId)) return false;
    if(searchFiltros.oficial==="SINDATO" && tieneOficialAS400(b)) return false;
  }
  return true;
}
/* ================= RESPONSABLE OFICIAL (AS-400) Y POSEEDOR FÍSICO (AUDITORÍA) =================
   Tras sincronizar con el reporte oficial del AS-400, cada bien guarda a quién está cargado
   (as400Responsable / as400Tarjeta). La tarjeta en la que está dentro de la app sigue siendo
   lo que comprobó la auditoría: con quién se encuentra físicamente. Aquí se comparan las dos. */
function tieneOficialAS400(b){ return !!(b && (b.as400Responsable || b.as400Tarjeta)); }
function _numTarjeta(s){
  const t = String(s==null?"":s).replace(/\s/g,"").toUpperCase();
  return /^\d+$/.test(t) ? t.replace(/^0+(?=\d)/,"") : t;
}
const _nomRecuerdo = new Map();   // los mismos nombres se comparan cientos de veces por dibujo
function normNombre(s){
  s = s||"";
  let n = _nomRecuerdo.get(s);
  if(n===undefined){ n = normTexto(s).replace(/[^A-Z0-9 ]/g," ").replace(/\s+/g," ").trim(); if(_nomRecuerdo.size>4000) _nomRecuerdo.clear(); _nomRecuerdo.set(s,n); }
  return n;
}
/* true = lo tiene la misma persona de la tarjeta oficial; false = lo tiene otra persona;
   null = no hay dato oficial o la auditoría todavía no lo asigna a nadie. */
function mismoPoseedor(b){
  if(!tieneOficialAS400(b) || !b.tarjetaId) return null;
  const tj = TARJETAS[b.tarjetaId] || {};
  const tOf = _numTarjeta(b.as400Tarjeta), tAud = _numTarjeta(b.tarjetaNumero || tj.numero);
  if(tOf && tAud && tOf===tAud) return true;
  const nOf = normNombre(b.as400Responsable), nAud = normNombre(b.responsable || tj.responsable);
  if(!nOf || !nAud) return false;
  if(nOf===nAud) return true;
  // Mismo nombre escrito más corto o más largo ("JUAN PEREZ" / "JUAN CARLOS PEREZ LOPEZ").
  const a = nOf.split(" "), c = nAud.split(" ");
  const corto = a.length<=c.length ? a : c, largo = a.length<=c.length ? c : a;
  return corto.length>=2 && corto.every(function(w){ return largo.indexOf(w)>=0; });
}
function refOficialHtml(b, compacto){
  if(!tieneOficialAS400(b) || b.bajaAutorizada) return "";
  const m = mismoPoseedor(b);
  const tarjOf = b.as400Tarjeta ? ' · Tarj. '+esc(b.as400Tarjeta) : '';
  if(compacto && m===true){
    return '<div class="refbox ok mini">'+icon('check',13,'margin-right:4px')+'Coincide con AS-400'+tarjOf+'</div>';
  }
  const estado = m===true ? icon('check',13,'margin-right:4px')+'Lo tiene la misma persona de la tarjeta oficial'
    : m===false ? icon('alertTriangle',13,'margin-right:4px')+'Lo tiene otra persona según la revisión'
    : 'La auditoría aún no lo asigna a nadie';
  return '<div class="refbox '+(m===true?'ok':m===false?'warn':'pend')+'">'
    +'<div class="refrow"><span class="reflbl">Responsable oficial · AS-400</span><b>'+esc(b.as400Responsable||"—")+'</b>'+tarjOf+'</div>'
    +'<div class="refrow"><span class="reflbl">Lo tiene físicamente · auditoría</span>'
      +(b.tarjetaId?'<b>'+esc(b.responsable||"")+'</b>'+(b.tarjetaNumero?' · Tarj. '+esc(b.tarjetaNumero):' · tarjeta provisional'):'<i>sin asignar</i>')+'</div>'
    +'<div class="refest">'+estado+'</div>'
  +'</div>';
}
/* Lista los bienes que según la revisión los tiene alguien distinto del responsable oficial. */
function verOtraPersonaAS400(){
  closeMenu();
  resetFiltrosBusqueda();
  searchFiltros.oficial = "OTRA";
  mostrarFiltros = true;
  mode.q = ""; const s = document.getElementById("search"); if(s) s.value = "";
  render(); window.scrollTo(0,0);
}
/* ================= NAVEGACIÓN / RENDER ================= */
// El buscador general solo tiene sentido en las pantallas que listan bienes.
function mostrarBuscador(visible){
  const sb = document.querySelector(".searchbar");
  if(sb) sb.style.display = visible ? "" : "none";
}
/* Al entrar a una ficha se recuerda dónde iba la lista, para volver al mismo lugar.
   Antes, con 48 responsables, volver siempre lo dejaba hasta arriba y había que buscar
   de nuevo por dónde iba. */
let _scrollInicio = 0;
function goHome(){
  mode={view:"home",tarjetaId:null,filter:"todos",q:""}; resetFiltrosBusqueda(); eligeModo=null; eligeSel.clear();
  document.getElementById("search").value=""; render();
  const y = _scrollInicio; _scrollInicio = 0;
  // Se recupera la posición tras dibujar. Se repite un instante después porque las fotos y
  // los módulos que agregan datos a las tarjetas cambian el alto de la página al terminar,
  // y si solo se hiciera una vez el listado quedaba más arriba de donde iba.
  requestAnimationFrame(function(){
    window.scrollTo(0, y);
    if(y > 0) setTimeout(function(){ if(mode.view==="home") window.scrollTo(0, y); }, 90);
  });
}
function render(){
  if(!firstSyncDone) return;
  // El Modo rápido tapa la pantalla por completo y trae su propio dibujado. Mientras esté
  // abierto no tiene sentido rehacer la lista de fondo en cada SÍ/NO: es trabajo invisible
  // que solo mete lentitud al verificar. Al cerrarse, mrCerrar() vuelve a llamar a render().
  if(document.getElementById("mrap") || document.getElementById("asignar")) return;
  const v=document.getElementById("view");
  const fbtn = document.getElementById("filterbtn"); if(fbtn) fbtn.classList.toggle("on", filtrosActivos()||mostrarFiltros);
  mostrarBuscador(mode.view!=="ses"); // en "Nueva toma" el buscador no aplica y solo estorba
  if(mode.q || filtrosActivos() || mostrarFiltros || oficioModo || eligeModo==="BUSCA") return renderSearch(v);
  if(mode.view==="person") return renderPerson(v);
  if(mode.view==="hall") return renderHall(v);
  if(mode.view==="ses") return renderSession(v);
  if(mode.view==="pend") return renderPendientes(v);
  return renderInicio(v);   // js/inicio.js
}
/* Apartado activo del inicio: "pend" (lo que falta) u "ok" (ya completas). */
let homeTab = "pend";
function setHomeTab(t){ homeTab=t; render(); window.scrollTo(0,0); }
/* Abre los bienes pendientes de una categoría, listos para verificar en la misma lista. */
function verPendientesCategoria(cod){
  resetFiltrosBusqueda();
  searchFiltros.categoria = cod;
  searchFiltros.pend = "SI";
  render(); window.scrollTo(0,0);
}
function bienesPendientes(){ return Object.values(BIENES).filter(function(b){ return !b.tarjetaId; }); }
const UMBRAL_DIAS_PENDIENTE = 7;
function msActualizado(b){ return (b.actualizado && b.actualizado.toMillis) ? b.actualizado.toMillis() : null; }
function diasPendiente(b){ const ms=msActualizado(b); return ms===null ? null : Math.floor((Date.now()-ms)/86400000); }
function chipPendienteViejo(b){
  const dias = diasPendiente(b);
  if(dias===null || dias<UMBRAL_DIAS_PENDIENTE) return "";
  return '<span class="chip c-old">'+icon('clock',10,'margin-right:2px')+dias+' días sin asignar</span>';
}
function openPendientes(){ eligeModo=null; eligeSel.clear(); mode={view:"pend",tarjetaId:null,filter:"todos",q:""}; resetFiltrosBusqueda(); document.getElementById("search").value=""; render(); window.scrollTo(0,0); }
function renderPendientes(v){
  const pend = bienesPendientes().sort(function(a,b){
    const da=diasPendiente(a), db2=diasPendiente(b);
    if(da!==null && db2!==null && da!==db2) return db2-da; // el que lleva más tiempo, primero
    if(da!==null && db2===null) return -1;
    if(da===null && db2!==null) return 1;
    return (a.codigo||"").localeCompare(b.codigo||"");
  });
  const viejos = pend.filter(function(b){ return chipPendienteViejo(b); }).length;
  let h='<button class="backbtn" onclick="goHome()">‹ Inicio</button>';
  h+='<div style="margin:6px 2px 8px"><div style="font-size:18px;font-weight:800;color:var(--titulo)">'+icon('package',17,'margin-right:6px')+'Bienes pendientes de asignar</div>'
    +'<div style="font-size:12.5px;color:var(--gris2);margin-top:2px">Bienes ya ingresados al sistema (por ejemplo, importados de Excel) que todavía no tienen responsable. Toque <b>Asignar a una persona</b> en cada uno, o elija varios a la vez.</div></div>';
  if(pend.length===0){ h+=emptyState('No hay bienes pendientes de asignar'); v.innerHTML=h; return; }
  if(viejos>0){ h+='<div class="warnbox">'+icon('alertTriangle',13,'margin-right:4px')+viejos+' bien(es) llevan '+UMBRAL_DIAS_PENDIENTE+' días o más sin asignar.</div>'; }
  const porAnio = {}; let sinFecha = 0;
  pend.forEach(function(b){ const f = fechaCompraDe(b); if(f) porAnio[f.a] = (porAnio[f.a]||0)+1; else sinFecha++; });
  const anios = Object.keys(porAnio).sort().reverse();
  if(anios.length) h += '<div class="catt">Por año de compra</div><div class="catfila">'
    + anios.map(function(a){ return '<span onclick="verNuevos(\''+a+'\')"><b>'+a+'</b> '+porAnio[a]+(porAnio[a]===1?' bien':' bienes')+'</span>'; }).join("")
    + (sinFecha?'<span onclick="verNuevos(\'SIN\')">Sin fecha · '+sinFecha+'</span>':'')+'</div>';
  if(eligeModo && eligeModo!=="PEND"){ eligeModo=null; eligeSel.clear(); }
  const eligiendo = eligeModo==="PEND" && puedeEditar();
  if(eligiendo) h += '<div class="desasigaviso">'+icon('check',15)+'<div><b>Marque los bienes</b> que van con la misma persona y toque <b>Asignar a…</b></div></div>';
  else if(puedeEditar()) h += botonesAsignar(pend.length, "PEND");
  if(eligiendo) h += pend.map(function(b){ return itemCard(b, false, chipPendienteViejo(b), selBienes()); }).join("") + barraElegir(pend.length);
  else h += tandaHtml(pend, function(b){ return itemCard(b, false, chipPendienteViejo(b)); }, "pend");
  v.innerHTML=h; loadThumbs(); vigilarTandas();
}
function openPerson(id){
  if(mode.view==="home") _scrollInicio = window.scrollY || 0;
  eligeModo=null; eligeSel.clear();
  mode={view:"person",tarjetaId:id,filter:"todos",q:""}; resetFiltrosBusqueda(); document.getElementById("search").value=""; render(); window.scrollTo(0,0); }
/* ================= CONTROL "ACTUALIZADO EN AS-400" (por tarjeta) =================
   Marca que la tarjeta completa del responsable ya se cargó al sistema AS-400.
   Se guarda con fecha y con quién la marcó, para que quede constancia de auditoría. */
function as400Control(t){
  const puede = puedeEditar();
  if(t.as400Actualizado){
    const detalle = (t.as400Fecha?esc(t.as400Fecha):"") + (t.as400Por?(" · "+esc(t.as400Por)):"");
    return '<div class="as400box on"'+(puede?' onclick="marcarAS400(\''+t.id+'\',false)"':'')+'>'
      + '<span class="as400chk">'+icon('check',15)+'</span>'
      + '<div><b>Actualizado en AS-400</b>'+(detalle?'<small>'+detalle+'</small>':'')
      + (puede?'<small>Toque para desmarcar</small>':'')+'</div></div>';
  }
  if(!puede){
    return '<div class="as400box"><span class="as400chk"></span><div><b>Pendiente de actualizar en AS-400</b></div></div>';
  }
  return '<div class="as400box" onclick="marcarAS400(\''+t.id+'\',true)">'
    + '<span class="as400chk"></span>'
    + '<div><b>Marcar como actualizado en AS-400</b><small>Toque cuando ya haya cargado esta tarjeta al sistema</small></div></div>';
}
function abrirPendientesAS400(){
  const s = statsGlobales();
  const pend = tarjetasActivas().filter(function(t){ return !t.as400Actualizado; });
  const listos = tarjetasActivas().filter(function(t){ return t.as400Actualizado; })
    .sort(function(a,b){ return (b.as400Fecha||"").localeCompare(a.as400Fecha||""); });
  let h = '<div class="grip"></div><h3>Carga al AS-400</h3>'
    + '<div class="note">Tarjetas de responsabilidad que ya cargó al sistema AS-400 y las que todavía faltan. Toque una para abrir su ficha.</div>'
    + '<div class="hint">'+s.as400Ok+' de '+s.tarjetas+' cargadas ('+s.as400Pct+'%)</div>';
  if(!pend.length){
    h += emptyState("No queda ninguna tarjeta pendiente", "Todas están cargadas al AS-400");
  } else {
    h += '<div class="msec">Pendientes de cargar ('+pend.length+')</div>';
    h += pend.sort(function(a,b){ return (a.responsable||"").localeCompare(b.responsable||""); }).map(function(t){
      const items = bienesDe(t.id);
      return '<div class="tlist-item" onclick="closeMenu();openPerson(\''+t.id+'\')"><div><b>'+esc(t.responsable||"(sin nombre)")+'</b>'
        + '<small>Tarjeta '+esc(t.numero||"(pendiente)")+' · '+items.length+' bien(es)</small></div><span style="color:var(--chev)">›</span></div>';
    }).join("");
  }
  if(listos.length){
    h += '<div class="msec">Ya cargadas ('+listos.length+')</div>';
    h += listos.map(function(t){
      return '<div class="tlist-item" onclick="closeMenu();openPerson(\''+t.id+'\')"><div><b>'+esc(t.responsable||"(sin nombre)")+'</b>'
        + '<small>Tarjeta '+esc(t.numero||"(pendiente)")+(t.as400Fecha?(' · cargada '+esc(t.as400Fecha)):"")+(t.as400Por?(' por '+esc(t.as400Por)):"")+'</small></div>'
        + '<span style="color:var(--verde)">'+icon('check',15)+'</span></div>';
    }).join("");
  }
  h += '<button class="act o" onclick="closeMenu()">Cerrar</button>';
  document.getElementById("sheet").innerHTML = h;
  showSheet();
}
function marcarAS400(tarjetaId, valor){
  if(!requiereEdicion()) return;
  const t = TARJETAS[tarjetaId]; if(!t) return;
  if(!valor && !confirm('¿Quitar la marca de "Actualizado en AS-400" de la tarjeta de '+(t.responsable||"esta persona")+'?')) return;
  const patch = valor
    ? { as400Actualizado:true, as400Fecha: today(), as400Por: META.by||"" }
    : { as400Actualizado:false, as400Fecha:"", as400Por:"" };
  patch.actualizada = firebase.firestore.FieldValue.serverTimestamp();
  db.collection("tarjetas").doc(tarjetaId).set(patch, {merge:true})
    .then(function(){ toast(valor?"Marcada como actualizada en AS-400 ✓":"Marca de AS-400 quitada"); })
    .catch(function(){ toast("No se pudo guardar (revise conexión)"); });
}
function renderPerson(v){
  const t = TARJETAS[mode.tarjetaId];
  if(!t){ goHome(); return; }
  if(eligeModo && eligeModo!==t.id){ eligeModo=null; eligeSel.clear(); }
  const eligiendo = eligeModo===t.id && puedeEditar();
  const list = bienesDe(t.id);
  const d = doneCount(list), n=list.length;
  let show=list;
  if(mode.filter==="pend") show=list.filter(function(b){return !b.existe;});
  if(mode.filter==="list") show=list.filter(function(b){return b.existe;});
  show = show.slice().sort(function(a,b){return (a.codigo||"").localeCompare(b.codigo||"");});
  let h='<button class="backbtn" onclick="goHome()">‹ Inicio</button>';
  const esProvisional = t.provisional || !t.numero;
  h+='<div style="margin:6px 2px 2px"><div style="font-size:18px;font-weight:800;color:var(--ink)">'+esc(t.responsable||"(sin nombre)")+'</div>'
    +'<div style="font-size:12.5px;color:var(--gris2);margin-top:2px">Tarjeta '+esc(t.numero||"(pendiente)")+' · '+esc(t.puesto||"")+' '+chipTipo(t.tipo)+(esProvisional?' <span class="chip c-dup">PROVISIONAL</span>':'')+'</div>'
    +'<div style="margin-top:4px">'
    +(esProvisional && puedeEditar()?'<span class="moretog" style="color:var(--naranja)" onclick="asignarNumeroTarjeta(\''+t.id+'\')">'+icon('plusCircle',13)+' Asignar número de tarjeta</span> ':'')
    +'<span class="moretog" onclick="editCorreoTarjeta(\''+t.id+'\')">✉️ '+(t.correo?esc(t.correo):"agregar correo")+'</span>'
    +' <span class="moretog" onclick="compartirConstancia(\''+t.id+'\')">'+icon('share',13)+' Compartir constancia (PDF)</span>'
    +' <span class="moretog" onclick="descargarConstancia(\''+t.id+'\')">'+icon('download',13)+' Descargar</span>'
    +' <span class="moretog" onclick="etiquetasDeTarjeta(\''+t.id+'\')">'+icon('tag',13)+' Etiquetas QR</span>'
    +(t.firmaRecibida?(' <span class="moretog" onclick="verFirma(\''+t.id+'\')">'+icon('check',13)+' Firmado'+(t.firmaFecha?(' ('+esc(t.firmaFecha)+')'):'')+'</span>'):'')
    +'</div></div>'
    + as400Control(t);
  h+='<div class="filters">'
    +'<div class="fp '+(mode.filter==="todos"?"on":"")+'" onclick="setFilter(\'todos\')">Todos ('+n+')</div>'
    +'<div class="fp '+(mode.filter==="pend"?"on":"")+'" onclick="setFilter(\'pend\')">Pendientes ('+(n-d)+')</div>'
    +'<div class="fp '+(mode.filter==="list"?"on":"")+'" onclick="setFilter(\'list\')">Hechos ('+d+')</div></div>';
  if(n===0){
    h+='<button class="act o" style="margin-bottom:12px" onclick="borrarTarjetaDefinitiva(\''+t.id+'\')">'+icon('trash',15,'margin-right:6px')+'Borrar este responsable (tarjeta vacía)</button>';
  } else if(puedeEditar() && (n-d)>0 && !eligiendo){
    h+='<button class="act p" style="margin-bottom:12px" onclick="abrirModoRapido(\''+t.id+'\')">'+icon('zap',16,'margin-right:7px')+'Modo rápido — verificar '+(n-d)+' pendiente'+((n-d)===1?'':'s')+'</button>';
  }
  if(eligiendo){
    h+='<div class="desasigaviso">'+icon('check',15)+'<div><b>Marque los bienes</b> y elija abajo si pasan a otra persona o si quedan sin asignar.</div></div>';
  } else if(puedeEditar() && n>0){
    h+='<div class="acc2">'
      +'<button class="act q" onclick="abrirEscaner({tarjetaId:\''+t.id+'\'})">'+icon('scan',16,'margin-right:7px')+'Verificar escaneando</button>'
      +'<button class="act q" onclick="elegirBienes(\''+t.id+'\')">'+icon('swap',16,'margin-right:7px')+'Mover o desasignar</button></div>';
  }
  if(show.length===0){ h+=emptyState('No hay bienes en este filtro'); v.innerHTML=h; loadThumbs(); return; }
  if(mode.filter!=="list" && (n-d)>1 && !eligiendo){
    h+='<button class="act o" style="margin-bottom:12px" onclick="marcarPendientesNo(\''+t.id+'\')">'+icon('x',15,'margin-right:6px')+'Ninguno de los pendientes está aquí (marcar todos NO)</button>';
  }
  h += show.map(function(b){ return itemCard(b, false, "", eligiendo ? selBienes() : null); }).join("");
  if(eligiendo) h += barraElegir(show.length);
  v.innerHTML=h; loadThumbs();
}
function marcarPendientesNo(tarjetaId){
  if(!requiereEdicion()) return;
  const pend = bienesDe(tarjetaId).filter(function(b){ return !b.existe; });
  if(pend.length===0) return;
  if(!confirm("¿Marcar los "+pend.length+" bienes pendientes de esta tarjeta como NO (no están aquí)?")) return;
  const batch = loteLargo();
  pend.forEach(function(b){
    batch.update(db.collection("bienes").doc(b.id), {existe:"NO", fechaVerificacion: today(), verificadoPor: META.by||"", actualizado: firebase.firestore.FieldValue.serverTimestamp()});
    const movRef = db.collection("movimientos").doc();
    batch.set(movRef, { codigo:b.codigo, tipoMovimiento:"VERIFICACION", tarjetaAnteriorNumero:"", responsableAnterior:"",
      tarjetaNuevaNumero:b.tarjetaNumero||"", responsableNuevo:b.responsable||"", existe:"NO", estado:b.estado||"",
      ubicacion:b.ubicacion||"", observaciones:"Marcado en lote: no se encontró en esta tarjeta",
      fecha: firebase.firestore.FieldValue.serverTimestamp(), fechaTxt: today(), capturadoPor: META.by||"", cuenta: miCuenta() });
  });
  batch.commit().then(function(){ toast(pend.length+" bienes marcados como NO ✓"); }).catch(function(){ toast("No se pudo guardar"); });
}
function borrarTarjetaDefinitiva(id){
  if(!requiereEdicion()) return;
  const t = TARJETAS[id];
  if(!t) return;
  if(!confirm("¿Seguro que desea eliminar el registro de "+(t.responsable||"esta persona")+"? Esta acción no se puede deshacer.")){ return; }
  db.collection("tarjetas").doc(id).delete()
    .then(function(){ toast("Responsable eliminado ✓"); goHome(); })
    .catch(function(){ toast("Error al eliminar"); });
}
/* Sobre una lista de bienes sin asignar: cada uno con su persona (js/asignar.js) o varios con la misma. */
function botonesAsignar(n, donde){
  return '<button class="act g" style="margin-bottom:8px" onclick="asignarLista()">'+icon('camera',17,'margin-right:7px')+'Foto, datos y asignar'+(n>1?' · uno por uno':'')+'</button>'
    + (n>1?'<button class="act q" style="margin-bottom:12px" onclick="elegirBienes(\''+donde+'\')">'+icon('check',15,'margin-right:6px')+'Varios a una misma persona</button>':'');
}
/* ================= ELEGIR VARIOS BIENES: MOVER O DESASIGNAR =================
   Una sola selección para las dos cosas que pasan cuando la gente cambia de lugar: los bienes
   van con otra persona (js/mover.js) o quedan libres en "pendientes de asignar". No se elimina
   nada: cada bien conserva de dónde salió y deja su movimiento en el historial. */
function selBienes(){ return { sel:eligeSel, fn:"eligeToggle", txt:"Elegir este bien" }; }
function elegirBienes(donde){
  if(!requiereEdicion()) return;
  eligeModo = donde; eligeSel.clear();
  mode.filter = "todos";
  render(); window.scrollTo(0,0);
}
function barraElegir(n){
  const pend = eligeModo==="PEND" || eligeModo==="BUSCA";
  return '<div class="ofbar elige"><span class="ofbar-n" id="eligecount">'+eligeTexto(n)+'</span>'
    + '<span class="moretog" onclick="eligeTodos()">Todos</span><span class="moretog" onclick="eligeCancelar()">Cancelar</span>'
    + '<span class="ofbar-acc">'
      + (pend ? '' : '<button class="ofbar-go desasig" onclick="desasigAplicar()">Desasignar</button>')
      + '<button class="ofbar-go" onclick="moverElegidos()">'+(pend?'Asignar a…':'Mover a…')+'</button></span></div>';
}
// En la búsqueda se pueden juntar bienes de varias búsquedas: ahí "de N" no diría la verdad.
function eligeTexto(n){ return eligeModo==="BUSCA" ? eligeSel.size+(eligeSel.size===1?" elegido":" elegidos") : eligeSel.size+" de "+n; }
function eligeContar(){
  const c = document.getElementById("eligecount");
  if(c) c.textContent = eligeTexto(document.querySelectorAll("#view .ofcheck input").length);
}
function eligeToggle(id, checked){
  if(checked) eligeSel.add(id); else eligeSel.delete(id);
  const card = document.getElementById("it_"+id);
  if(card) card.classList.toggle("ofsel", checked);
  eligeContar();
}
function eligeTodos(){
  if(eligeModo==="BUSCA"){   // todos los resultados, también los que aún no se han dibujado
    const todos = _tanda.ids.every(function(id){ return eligeSel.has(id); });
    _tanda.ids.forEach(function(id){ if(todos) eligeSel.delete(id); else eligeSel.add(id); });
    const y = window.scrollY; render(); window.scrollTo(0,y); return;
  }
  const cajas = Array.from(document.querySelectorAll("#view .ofcheck input"));
  const marcar = !cajas.every(function(c){ return c.checked; });   // si ya están todos, los quita
  cajas.forEach(function(c){ if(c.checked!==marcar) c.click(); });
}
function eligeCancelar(){ eligeModo=null; eligeSel.clear(); render(); }
/* Los elegidos que siguen donde estaban (otra persona pudo moverlos mientras tanto). */
function eligeVigentes(){
  return Array.from(eligeSel).map(function(id){ return BIENES[id]; })
    .filter(function(b){ return b && (eligeModo==="BUSCA" || (eligeModo==="PEND" ? !b.tarjetaId : b.tarjetaId===eligeModo)); });
}
function moverElegidos(){
  const ids = eligeVigentes().map(function(b){ return b.id; });
  if(!ids.length){ toast("Marque al menos un bien"); return; }
  moverBienes(ids);
}
function desasigAplicar(){
  if(!requiereEdicion()) return;
  const t = TARJETAS[eligeModo]; if(!t){ eligeCancelar(); return; }
  const items = eligeVigentes();
  if(!items.length){ toast("Marque al menos un bien para desasignar"); return; }
  const quien = t.responsable || "esta persona";
  const plural = items.length===1 ? '' : 'es';
  const lista = items.slice(0,8).map(function(b){ return "• "+b.codigo+" "+(b.descripcion||"").slice(0,40); }).join("\n")
    + (items.length>8 ? "\n… y "+(items.length-8)+" más" : "");
  if(!confirm('¿Desasignar '+items.length+' bien'+plural+' de '+quien+'?\n\n'+lista+'\n\n'
    +'Quedarán en "Bienes pendientes de asignar". NO se borra ningún dato.')) return;
  const seVacia = items.length===bienesDe(t.id).length;
  desasignarBienes(t, items, seVacia ? "Liberado en lote para nueva provisión" : "").then(function(ok){
    if(!ok) return;
    eligeModo=null; eligeSel.clear();
    toast(items.length+' bien'+plural+' en pendientes de asignar ✓');
    ofrecerBorrarProvisional(t, seVacia);
    render();
  });
}
/* Una tarjeta provisional que se quedó sin bienes ya no sirve: se ofrece borrarla. */
function ofrecerBorrarProvisional(t, vacia){
  if(!vacia || !(t.provisional || !t.numero)) return;
  if(!confirm('La tarjeta provisional de '+(t.responsable||"esta persona")+' quedó vacía. ¿Borrarla?')) return;
  db.collection("tarjetas").doc(t.id).delete().then(function(){ toast("Tarjeta provisional eliminada ✓"); if(mode.tarjetaId===t.id) goHome(); }).catch(function(){});
}
/* Escribe la desasignación. obsLote: observación fija del movimiento; vacía = según cada bien.
   Devuelve una promesa con true si se guardó. */
function desasignarBienes(t, items, obsLote){
  const tarjetaAnteriorNumero = t.numero||"", responsableAnterior = t.responsable||"";
  const sello = firebase.firestore.FieldValue.serverTimestamp();
  const lote = loteLargo();
  items.forEach(function(b){
    lote.update(db.collection("bienes").doc(b.id), {
      tarjetaId: null, tarjetaNumero: "", responsable: "", existe: "",
      tarjetaAnteriorNumero: b.tarjetaNumero||tarjetaAnteriorNumero,
      responsableAnterior: b.responsable||responsableAnterior,
      actualizado: sello
    });
    lote.set(db.collection("movimientos").doc(), {
      codigo: b.codigo, tipoMovimiento: "DESASIGNADO",
      tarjetaAnteriorNumero: b.tarjetaNumero||tarjetaAnteriorNumero,
      responsableAnterior: b.responsable||responsableAnterior,
      tarjetaNuevaNumero: "", responsableNuevo: "",
      estado: b.estado||"", ubicacion: b.ubicacion||"",
      observaciones: obsLote || motivoDesasignar(b, "Ya no lo tenía físicamente"),
      fecha: sello, fechaTxt: today(), capturadoPor: META.by||"", cuenta: miCuenta()
    });
  });
  return lote.commit().then(function(){ return true; })
    .catch(function(){ toast("No se pudo completar (revise conexión)"); return false; });
}
function setFilter(f){ mode.filter=f; render(); }

/* ================= CONSTANCIA DE RESPONSABILIDAD (imprimir / PDF) ================= */
/* ================= REPORTE EJECUTIVO (una página, para imprimir o enviar) ================= */
function imprimirReporteEjecutivo(){
  closeMenu();
  const s = statsGlobales();
  const lista = Object.values(BIENES);

  // Avance por ubicación
  const porUbic = {};
  lista.forEach(function(b){
    const u = b.ubicacion || "(sin ubicación registrada)";
    if(!porUbic[u]) porUbic[u] = {total:0, si:0, no:0, pend:0, valor:0};
    const g = porUbic[u]; g.total++; g.valor += Number(b.valor||0);
    if(b.existe==="SÍ") g.si++; else if(b.existe) g.no++; else g.pend++;
  });
  const filasUbic = Object.keys(porUbic).sort(function(a,b){ return porUbic[b].total-porUbic[a].total; }).map(function(u){
    const g = porUbic[u], pct = g.total?Math.round(g.si/g.total*100):0;
    return '<tr><td>'+esc(u)+'</td><td class="pdnum">'+g.total+'</td><td class="pdnum">'+g.si+'</td>'
      +'<td class="pdnum">'+g.no+'</td><td class="pdnum">'+g.pend+'</td><td class="pdnum">'+pct+'%</td></tr>';
  }).join("");

  // Diferencias por responsable
  const disc = discrepancias();
  const porResp = {};
  disc.forEach(function(b){
    const r = b.responsable || "(sin responsable)";
    if(!porResp[r]) porResp[r] = {n:0, valor:0};
    porResp[r].n++; porResp[r].valor += Number(b.valor||0);
  });
  const filasResp = Object.keys(porResp).sort(function(a,b){ return porResp[b].n-porResp[a].n; }).slice(0,12).map(function(r){
    return '<tr><td>'+esc(r)+'</td><td class="pdnum">'+porResp[r].n+'</td><td class="pdnum">'+money(porResp[r].valor)+'</td></tr>';
  }).join("");

  const kpi = function(etq, val, extra){
    return '<div class="pdkpi"><div class="pdkpinum">'+val+'</div><div class="pdkpilbl">'+etq+'</div>'
      + (extra?'<div class="pdkpisub">'+extra+'</div>':'') + '</div>';
  };

  const html = '<div class="pdhead">'
      +'<div class="pdtitle">Instituto Guatemalteco de Seguridad Social — Auditoría Interna</div>'
      +'<div class="pdsub">Reporte ejecutivo — Inventario físico de bienes</div>'
      +'<div class="pdfecha">Generado el '+today()+(META.by?('  ·  Por '+esc(META.by)):'')+'</div>'
    +'</div>'
    +'<div class="pdkpis">'
      + kpi("Avance de verificación", s.pct+"%", s.done+" de "+s.total+" bienes")
      + kpi("Diferencias", s.disc, "bienes marcados NO")
      + kpi("Sin responsable", s.pendCount, "pendientes de asignar")
      + kpi("Valor del inventario", money(s.valorTotal), s.tarjetas+" tarjeta(s)")
    +'</div>'
    +'<div class="pdsec">Avance por ubicación</div>'
    +'<table class="pdtabla"><thead><tr><th>Ubicación</th><th>Bienes</th><th>Verificados</th><th>Con diferencia</th><th>Pendientes</th><th>Avance</th></tr></thead>'
      +'<tbody>'+(filasUbic||'<tr><td colspan="6">Sin datos.</td></tr>')+'</tbody></table>'
    +'<div class="pdsec">Diferencias por responsable</div>'
    +'<table class="pdtabla"><thead><tr><th>Responsable</th><th>Bienes con diferencia</th><th>Valor</th></tr></thead>'
      +'<tbody>'+(filasResp||'<tr><td colspan="3">No se registraron diferencias.</td></tr>')+'</tbody>'
      +'<tfoot><tr><td><b>Total</b></td><td class="pdnum"><b>'+disc.length+'</b></td>'
      +'<td class="pdnum"><b>'+money(disc.reduce(function(a,b){return a+Number(b.valor||0);},0))+'</b></td></tr></tfoot></table>'
    +'<div class="pdsec">Carga al sistema AS-400</div>'
    +'<div class="pdtexto">'+s.as400Ok+' de '+s.tarjetas+' tarjetas de responsabilidad ya fueron cargadas al AS-400 ('+s.as400Pct+'%). '
      + (s.as400Pend? ('Quedan '+s.as400Pend+' pendiente'+(s.as400Pend===1?'':'s')+' de cargar.') : 'No queda ninguna pendiente.')+'</div>'
    +'<div class="pdfirmas">'
      +'<div class="pdfirma"><div class="pdline"></div>Elaboró — Auditoría Interna</div>'
      +'<div class="pdfirma"><div class="pdline"></div>Revisó</div>'
    +'</div>'
    +'<div class="pdnota">Revise el texto de este reporte antes de usarlo como documento oficial — el formato es un punto de partida, no un modelo institucional certificado.</div>';
  document.getElementById("printArea").removeAttribute("data-modo");
  document.getElementById("printArea").innerHTML = html;
  setTimeout(function(){ window.print(); }, 80);
}
function imprimirConstancia(tarjetaId){
  const t = TARJETAS[tarjetaId]; if(!t) return;
  const list = bienesDe(t.id).slice().sort(function(a,b){ return (a.codigo||"").localeCompare(b.codigo||""); });
  const totalValor = list.reduce(function(s,b){ return s+Number(b.valor||0); },0);
  const filas = list.map(function(b){
    return '<tr>'
      +'<td>'+esc(b.codigo)+'</td>'
      +'<td>'+esc(b.descripcion||"")+'</td>'
      +'<td class="pdnum">'+money(b.valor)+'</td>'
      +'<td>'+esc(b.estado||"")+'</td>'
      +'</tr>';
  }).join("");
  fotoGet("S"+tarjetaId).then(function(firma){
    const firmaImg = firma ? '<img class="pdfirmaimg" src="data:image/jpeg;base64,'+firma.b64+'">' : '';
    const firmaNota = (firma && t.firmaFecha) ? ('<div class="pdfirmafecha">Firmado electrónicamente el '+esc(t.firmaFecha)+'</div>') : '';
    const html = '<div class="pdhead">'
        +'<div class="pdtitle">Instituto Guatemalteco de Seguridad Social — Auditoría Interna</div>'
        +'<div class="pdsub">Constancia de responsabilidad de bienes</div>'
      +'</div>'
      +'<table class="pdinfo"><tr><td><b>Responsable:</b> '+esc(t.responsable||"")+'</td><td><b>Tarjeta No.:</b> '+esc(t.numero||"(pendiente)")+'</td></tr>'
        +'<tr><td><b>Puesto:</b> '+esc(t.puesto||"—")+'</td><td><b>Correo:</b> '+esc(t.correo||"—")+'</td></tr>'
        +'<tr><td colspan="2"><b>Fecha de emisión:</b> '+today()+'</td></tr></table>'
      +'<table class="pdtabla"><thead><tr><th>No. Inventario</th><th>Descripción</th><th>Valor</th><th>Estado</th></tr></thead>'
        +'<tbody>'+(filas||'<tr><td colspan="4">Sin bienes registrados en esta tarjeta.</td></tr>')+'</tbody>'
        +'<tfoot><tr><td colspan="2"><b>Total ('+list.length+' bien(es))</b></td><td class="pdnum"><b>'+money(totalValor)+'</b></td><td></td></tr></tfoot>'
      +'</table>'
      +'<div class="pdfirmas">'
        +'<div class="pdfirma">'+firmaImg+'<div class="pdline"></div>Firma del responsable'+firmaNota+'</div>'
        +'<div class="pdfirma"><div class="pdline"></div>Firma de Auditoría Interna</div>'
      +'</div>'
      +'<div class="pdnota">Revise el texto de esta constancia antes de usarla como documento oficial — el formato es un punto de partida, no un modelo institucional certificado.</div>';
    document.getElementById("printArea").removeAttribute("data-modo");
  document.getElementById("printArea").innerHTML = html;
    setTimeout(function(){ window.print(); }, 80);
  });
}
function verFirma(tarjetaId){
  const t = TARJETAS[tarjetaId]; if(!t) return;
  fotoGet("S"+tarjetaId).then(function(r){
    let h = '<div class="grip"></div><h3>Firma de recibido</h3>';
    if(r){
      h += '<img src="data:image/jpeg;base64,'+r.b64+'" style="width:100%;border:1px solid #E2E6EC;border-radius:10px;background:#fff">';
      h += '<div class="note">Firmado por '+esc(t.responsable||"")+(t.firmaFecha?(' el '+esc(t.firmaFecha)):"")+'.</div>';
      if(requiereEdicion()) h += '<button class="act o" onclick="quitarFirma(\''+tarjetaId+'\')">🗑️ Quitar firma</button>';
    } else {
      h += '<div class="note">No se encontró la imagen de la firma en este dispositivo.</div>';
    }
    h += '<button class="act o" onclick="closeMenu()">Cerrar</button>';
    document.getElementById("sheet").innerHTML = h;
    showSheet();
  });
}
function quitarFirma(tarjetaId){
  if(!requiereEdicion()) return;
  if(!confirm("¿Quitar la firma registrada de esta tarjeta?")) return;
  fotoDel("S"+tarjetaId).then(function(){
    return db.collection("tarjetas").doc(tarjetaId).update({firmaRecibida:false, firmaUrl:firebase.firestore.FieldValue.delete()});
  }).then(function(){ closeMenu(); toast("Firma eliminada"); render(); }).catch(function(){ toast("No se pudo quitar la firma"); });
}

/* ================= TARJETA DE BIEN ================= */
/* ¿El campo trae un dato real? Muchos registros traen marcadores de "sin dato"
   (S/M = sin marca, S/S = sin serie, S/N, N/A, guiones, etc.). Esos NO se copian. */
function _tieneDato(v){
  if(v==null) return false;
  const t = String(v).trim().toUpperCase().replace(/\s+/g," ");
  if(!t) return false;
  const vacios = ["S/M","S/S","S/N","N/A","NA","N/D","ND","SIN","SIN MARCA","SIN MODELO",
    "SIN SERIE","SIN DATO","SIN DATOS","NINGUNO","NINGUNA","-","--","---",".",".."];
  return vacios.indexOf(t) < 0;
}
/* Texto resumen del bien para copiar a la tarjeta. Solo incluye los datos que
   REALMENTE existan: si un bien no tiene marca, modelo o serie (o traen un
   marcador de "sin dato"), esos campos no aparecen. */
function resumenBien(b){
  if(!b) return "";
  const partes = [];
  if(_tieneDato(b.marca))  partes.push("MARCA: "+String(b.marca).trim());
  if(_tieneDato(b.modelo)) partes.push("MODELO: "+String(b.modelo).trim());
  if(_tieneDato(b.serie))  partes.push("No. de serie: "+String(b.serie).trim());
  let cab = "No. BIEN "+(b.codigo||"");
  if(_tieneDato(b.descripcion)) cab += ": "+String(b.descripcion).trim();
  return cab + (partes.length ? "; "+partes.join("; ") : "");
}
function copiarResumenBien(id){
  const b = BIENES[id] || BAJAS[id]; if(!b) return;
  const txt = resumenBien(b);
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ toast("Resumen copiado ✓ — péguelo en la tarjeta"); })
      .catch(function(){ toast("Selecciónelo y copie manual"); });
  } else toast("Selecciónelo y copie manual");
}
function itemCard(b, showOwner, extraChip, selUI){
  // Un bien con baja autorizada se muestra igual que los demás, pero en solo lectura y con su información de baja.
  const esBajaB = !!b.bajaAutorizada;
  const cls = esBajaB ? "es-baja" : (b.existe==="SÍ"?"done-si":b.existe==="NO"?"done-no":b.existe==="NO UBICADO"?"done-nu":"");
  const dup = b.notaDuplicado?'<span class="chip c-dup">⚠ REVISAR</span>':'';
  const nuevo = b.esNuevo?'<span class="chip c-hz">NUEVO</span>':'';
  const pendChip = (!b.tarjetaId && !esBajaB)?'<span class="chip c-dup">SIN ASIGNAR</span>':'';
  const bajaChip = esBajaB?'<span class="chip c-baja">DADO DE BAJA</span>':'';
  const eraDe = esBajaB ? (b.bajaResponsable||b.responsable||"") : "";
  const eraTarj = esBajaB ? (b.bajaTarjetaNumero||b.tarjetaNumero||"") : "";
  const owner = esBajaB
    ? (eraDe?'<div class="powner">Era de '+esc(eraDe)+(eraTarj?(' · Tarj. '+esc(eraTarj)):'')+'</div>':'')
    : ((showOwner && b.tarjetaId && !tieneOficialAS400(b))?'<div class="powner">'+esc(b.responsable||"")+' · Tarj. '+esc(b.tarjetaNumero||"")+'</div>':'');
  // Las dos referencias tras sincronizar con AS-400: a quién está cargado y quién lo tiene.
  const refOficial = esBajaB ? "" : refOficialHtml(b, !showOwner);
  const id = b.id;
  const puedeEd = typeof puedeEditar==='function' && puedeEditar();
  const soloLectura = !puedeEd || esBajaB;
  const bajaBox = esBajaB
    ? '<div class="bajabox">'+icon('trash',13,'margin-right:5px')+'Baja autorizada por <b>'+esc(b.bajaDocumento||"(sin documento)")+'</b>'
      +(b.bajaDesde?(' a partir del <b>'+esc(b.bajaDesde)+'</b>'):'')
      +(b.bajaMotivo?(' · '+esc(b.bajaMotivo)):'')
      +'<small>No se suma al valor total ni al avance del inventario.'
      +(b.bajaRegistro?(' Registrada el '+esc(b.bajaRegistro)+(b.bajaPor?(' por '+esc(b.bajaPor)):'')+'.'):'')
      +(b.bajaEnlace?(' <a href="'+esc(b.bajaEnlace)+'" target="_blank" rel="noopener">Ver documento ›</a>'):'')+'</small></div>'
    : '';
  const descField = (b.esNuevo && !soloLectura)
    ? '<input type="text" value="'+esc(b.descripcion||"")+'" onchange="markCampo(\''+id+'\',\'descripcion\',this.value)" placeholder="Descripción del bien" style="width:100%;padding:9px 11px;border:1.4px solid #E2E6EC;border-radius:9px;font-size:14px;margin:4px 0 2px">'
    : '<div class="desc">'+esc(b.descripcion||"")+'</div>';
  const asignarBtn = (!b.tarjetaId && !soloLectura) ? '<button class="act p" style="margin:8px 0 0" onclick="asignarDesde(\''+id+'\')">'+icon('user',15,'margin-right:6px')+'Asignar a una persona</button>' : '';
  const estadoActualTxt = {BUENO:"Bueno",REGULAR:"Regular",MALO:"Malo","PARA BAJA":"Para baja"}[b.estado] || "";
  const accionesExiste = soloLectura
    ? '<div class="powner" style="margin-top:6px">'+(esBajaB?'Último estado registrado: ':'')+(b.existe?('<b>'+esc(b.existe)+'</b>'+(estadoActualTxt?" · "+esc(estadoActualTxt):"")):(esBajaB?"sin verificar":"Sin verificar todavía"))+'</div>'
    : '<div class="bgrp">'
        +'<button class="btn b-si '+(b.existe==="SÍ"?"sel":"")+'" onclick="markExiste(\''+id+'\',\'SÍ\')">'+icon('check',16)+' SÍ<small>existe</small></button>'
        +'<button class="btn b-no '+(b.existe==="NO"?"sel":"")+'" onclick="markExiste(\''+id+'\',\'NO\')">'+icon('x',16)+' NO<small>no está</small></button>'
      +'</div>'
      +'<div class="bgrp estado" style="'+(b.existe==="SÍ"?"":"display:none")+'">'
        +['BUENO','REGULAR','MALO','PARA BAJA'].map(function(e){ const cl=e==="PARA BAJA"?"baja":e.toLowerCase();
          return '<button class="btn est e-'+cl+' '+(b.estado===e?"sel":"")+'" onclick="markEstado(\''+id+'\',\''+e+'\')">'+(e==="PARA BAJA"?"Baja":e.charAt(0)+e.slice(1).toLowerCase())+'</button>'; }).join("")
      +'</div>';
  // selUI: true = selección para oficio/baja; o {sel, fn, txt} para otra selección (p. ej. desasignar).
  const selSet = (selUI && selUI.sel) || oficioSel;
  const selBox = selUI
    ? '<label class="ofcheck"><input type="checkbox" '+(selSet.has(id)?'checked':'')+' onclick="'+(selUI.fn||'oficioToggle')+'(\''+id+'\',this.checked)"><span>'+(selUI.txt||(selProposito==="baja"?"Dar de baja":"Incluir en el oficio"))+'</span></label>'
    : '';
  return '<div class="item '+cls+(selUI && selSet.has(id)?' ofsel':'')+'" id="it_'+id+'">'
    +selBox
    +'<div class="itop"><span class="inv">'+esc(b.codigo)+(b.codigoSiges?' <small style="font-weight:600;color:var(--gris2)">· SICOIN '+esc(b.codigoSiges)+'</small>':'')+'</span><span class="val">'+money(b.valor)+'</span></div>'
    +'<div class="ochips">'+bajaChip+chipCategoria(b)+chipTipo(b.tipo)+nuevo+pendChip+dup+(extraChip||"")+'</div>'
    +descField
    +(b.fechaCompra && (b.esNuevo || !b.tarjetaId || searchFiltros.compra) ? '<div class="powner">Comprado: '+esc(b.fechaCompra)+'</div>' : '')
    +bajaBox
    +(b.existe==="NO UBICADO"?'<div class="warnbox">'+icon('alertTriangle',13,'margin-right:4px')+'Quedó marcado como “NO UBICADO”, opción que ya se retiró. Vuelva a marcarlo como SÍ o NO.</div>':'')
    +(b.notaDuplicado?'<div class="warnbox">'+esc(b.notaDuplicado)+'</div>':'')
    +(b.tarjetaAnteriorNumero && !esBajaB?'<div class="warnbox">↩ Descargado de tarjeta '+esc(b.tarjetaAnteriorNumero)+' ('+esc(b.responsableAnterior||"")+')</div>':'')
    +owner
    +refOficial
    +(b.colaborador && normNombre(b.colaborador)!==normNombre(b.responsable) ? '<div class="colab-badge">'+icon('user',12,'margin-right:5px')+'Lo usa: '+esc(b.colaborador)+'</div>' : '')
    +asignarBtn
    +accionesExiste
    +'<div class="tools">'
      +(soloLectura?'':'<button class="fotobtn" id="fb_B'+id+'" onclick="takePhoto(\'B'+id+'\')">'+icon('camera',15)+' Foto</button>')
      +'<img class="thumb" id="th_B'+id+'" style="display:none" onclick="viewPhoto(\'B'+id+'\')">'
       +(b.fotoUrl?'<a class="drivefoto" href="'+b.fotoUrl+'" target="_blank" rel="noopener"><img class="dthumb" src="'+driveThumbUrl(b.fotoUrl)+'" loading="lazy" alt="foto">🖼️ Ver foto</a>':'')
      +'<span class="moretog" onclick="toggleExtra(\''+id+'\')">＋ Ficha (marca, serie…) / ubicación</span>'
      +'<span class="moretog" onclick="verHistorial(\''+id+'\')">'+icon('clock',13)+' Historial</span>'
      +(esBajaB?'':'<span class="moretog" onclick="etiquetaBien(\''+id+'\')">'+icon('tag',13)+' Etiqueta QR</span>')
      +(esBajaB && puedeEd?'<span class="moretog" style="color:var(--naranja)" onclick="bajaRevertir(\''+id+'\')">'+icon('refreshCw',13)+' Revertir baja</span>':'')
      +(!soloLectura && b.tarjetaId?'<span class="moretog" onclick="moverBienes([\''+id+'\'])">'+icon('swap',13)+' Mover a otra persona</span>':'')
      +(!soloLectura && b.tarjetaId?'<span class="moretog" style="color:var(--naranja)" onclick="descargarBien(\''+id+'\')">'+icon('logOut',13)+' Quitar de la tarjeta</span>':'')
      +(!soloLectura && b.esNuevo?'<span class="moretog" style="color:var(--rojo)" onclick="borrarBien(\''+id+'\')">'+icon('trash',13)+' Borrar</span>':'')
    +'</div>'
    +'<div class="extra'+(_extraAbiertos.has(id)?" open":"")+'" id="ex_'+id+'">'
      +'<label>Ubicación física</label>'
      +(soloLectura ? '<div class="ubicro">'+esc(b.ubicacion||"—")+'</div>' : ubicBotones(b.ubicacion,'markUbic',id))
      +'<div class="ficha2">'
        +'<div><label>Marca</label><input type="text" value="'+esc(b.marca||"")+'" '+(soloLectura?'readonly':'onchange="markCampo(\''+id+'\',\'marca\',this.value)"')+' placeholder="Marca"></div>'
        +'<div><label>Modelo</label><input type="text" value="'+esc(b.modelo||"")+'" '+(soloLectura?'readonly':'onchange="markCampo(\''+id+'\',\'modelo\',this.value)"')+' placeholder="Modelo"></div>'
      +'</div>'
      +'<div class="ficha2">'
        +'<div><label>No. de serie</label><input type="text" value="'+esc(b.serie||"")+'" '+(soloLectura?'readonly':'onchange="markCampo(\''+id+'\',\'serie\',this.value)"')+' placeholder="No. de serie"></div>'
        +'<div><label>Fecha de compra</label><input type="text" value="'+esc(b.fechaCompra||"")+'" '+(soloLectura?'readonly':'onchange="markCampo(\''+id+'\',\'fechaCompra\',this.value)"')+' placeholder="DD/MM/AAAA"></div>'
      +'</div>'
      +'<label>Colaborador que lo usa (si es otra persona)</label>'
      +(soloLectura ? '<div class="ubicro">'+esc(b.colaborador||"—")+'</div>'
        : '<input type="text" list="listaColab" value="'+esc(b.colaborador||"")+'" onfocus="llenarListaColab()" onchange="markCampo(\''+id+'\',\'colaborador\',this.value.trim())" placeholder="Nombre del colaborador">')
      +'<label>Observaciones</label><input type="text" value="'+esc(b.observaciones||"")+'" '+(soloLectura?'readonly':'onchange="markCampo(\''+id+'\',\'observaciones\',this.value)"')+' placeholder="Ej. sin serie visible">'
      +'<div class="resumenbox">'
        +'<div class="resumenlbl">'+icon('clipboardCheck',13,'margin-right:5px')+'Resumen para copiar a la tarjeta</div>'
        +'<div class="resumentxt" id="res_'+id+'">'+esc(resumenBien(b))+'</div>'
        +'<button class="resumencopy" type="button" onclick="copiarResumenBien(\''+id+'\')">'+icon('clipboardCheck',14,'margin-right:6px')+'Copiar</button>'
      +'</div>'
    +'</div>'
    +audAnterioresHtml(b)
    +(b.fechaVerificacion?'<div class="stamp">✓ '+esc(b.fechaVerificacion)+(b.verificadoPor?" · "+esc(b.verificadoPor):"")+'</div>':'')
  +'</div>';
}
function audAnterioresHtml(b){
  const ks = Object.keys(b.auditorias||{}).sort().reverse(); if(!ks.length) return "";
  return '<div class="stamp">'+ks.slice(0,3).map(function(k){ const x = b.auditorias[k];
    return 'Auditoría '+esc(k.replace(/_/g," "))+': <b>'+esc(x.existe||"sin verificar")+'</b>'+(x.estado?' · '+esc(x.estado.toLowerCase()):'')+(x.responsable?' · con '+esc(x.responsable):''); }).join("<br>")+'</div>';
}
/* Sugerencias de nombres para "Colaborador", tomadas del listado de personal. */
function llenarListaColab(){
  let dl = document.getElementById("listaColab");
  if(!dl){ dl = document.createElement("datalist"); dl.id = "listaColab"; document.body.appendChild(dl); }
  dl.innerHTML = ((typeof listaNombresPersonal==="function") ? listaNombresPersonal() : []).map(function(n){ return '<option value="'+esc(n)+'">'; }).join("");
}
function borrarBien(id){
  if(!requiereEdicion()) return;
  const b = BIENES[id]; if(!b) return;
  if(!confirm('¿Borrar el registro "'+b.codigo+'" ('+(b.descripcion||"sin descripción")+')? No se puede deshacer.')) return;
  fotoDel("B"+id);
  db.collection("bienes").doc(id).delete().then(function(){ toast("Registro borrado ✓"); }).catch(function(){ toast("No se pudo borrar"); });
}
/* Qué fichas tienen abierto el bloque de "Ubicación / observación". Antes esto vivía solo
   como una clase en el DOM, y como cada guardado redibuja la pantalla, el bloque se cerraba
   solo: se escribía la ubicación, al pasar a observaciones desaparecía. */
const _extraAbiertos = new Set();
function toggleExtra(id){
  const e = document.getElementById("ex_"+id);
  if(!e) return;
  if(e.classList.toggle("open")) _extraAbiertos.add(id);
  else _extraAbiertos.delete(id);
}
/* ---------- Repintado puntual al verificar (velocidad) ----------
   Verificar bien por bien es lo que más se usa. Antes, cada SÍ/NO/estado guardaba en la nube,
   la sincronización en vivo disparaba render() y se rehacía TODA la lista de la ficha en cada
   toque: con muchos bienes eso mete lentitud. Ahora, en la ficha de un responsable se actualiza
   solo la tarjeta tocada y sus contadores, y se omite el render completo que traería el eco de
   la nube (ese cambio ya está en pantalla). El resto de vistas siguen redibujando normal. */
const _pintadosLocal = new Set();   // ids ya reflejados a mano; el eco de onSnapshot los ignora
function actualizarContadoresPersona(){
  const t = TARJETAS[mode.tarjetaId]; if(!t) return;
  const list = bienesDe(t.id); const d = doneCount(list), n = list.length;
  const fps = document.querySelectorAll("#view .filters .fp");
  if(fps.length===3){
    fps[0].textContent = "Todos ("+n+")";
    fps[1].textContent = "Pendientes ("+(n-d)+")";
    fps[2].textContent = "Hechos ("+d+")";
  }
}
function repintarBienEnLista(id){
  const el = document.getElementById("it_"+id);
  const b = BIENES[id];
  if(!el || !b) return false;
  const buscando = mode.q || filtrosActivos() || mostrarFiltros || oficioModo || eligeModo==="BUSCA";
  let html;
  if(buscando){
    if(!bienCoincideFiltros(b)) return false;                 // ya no cumple el filtro: se rehace la lista
    html = itemCard(b, true, "", eligeModo==="BUSCA" ? selBienes() : oficioModo);
  } else if(mode.view==="person"){
    if(b.tarjetaId !== mode.tarjetaId) return false;          // el bien salió de esta tarjeta
    if(mode.filter==="pend" && b.existe) return false;        // ya no va en el filtro "Pendientes"
    if(mode.filter==="list" && !b.existe) return false;       // ya no va en el filtro "Hechos"
    html = itemCard(b, false, "", eligeModo ? selBienes() : null);
  } else return false;
  const tmp = document.createElement("div");
  tmp.innerHTML = html;
  const nuevo = tmp.firstElementChild;
  if(!nuevo) return false;
  el.replaceWith(nuevo);
  if(!buscando) actualizarContadoresPersona();
  loadThumbs(nuevo);
  return true;
}
/* Guarda una verificación: el dato del bien, su movimiento en el historial y, de inmediato, lo que
   se ve en pantalla (sin esperar a la nube). La usan la ficha, el modo rápido y el escáner. */
function verificarBien(b, val, extra){
  const patch = Object.assign({ existe: val, actualizado: firebase.firestore.FieldValue.serverTimestamp() }, extra||{});
  if(val){ patch.fechaVerificacion = today(); patch.verificadoPor = META.by||""; }
  db.collection("bienes").doc(b.id).update(patch).catch(function(){ toast("No se pudo guardar (revise conexión)"); });
  const local = Object.assign({}, patch); delete local.actualizado;
  if(BIENES[b.id]) Object.assign(BIENES[b.id], local);
  Object.assign(b, local);
  logMovimiento(b, {tipoMovimiento:"VERIFICACION", estado:b.estado||"", existe:val, ubicacion:b.ubicacion||"", observaciones:b.observaciones||""});
}
function markExiste(id,val){
  if(!requiereEdicion()) return;
  const b = BIENES[id]; if(!b) return;
  verificarBien(b, b.existe===val ? "" : val);
  if(repintarBienEnLista(id)) _pintadosLocal.add(id); else renderPronto();
}
function markEstado(id,val){
  if(!requiereEdicion()) return;
  const b = BIENES[id]; if(!b) return;
  const nuevo = b.estado===val? "" : val;
  db.collection("bienes").doc(id).update({estado:nuevo, actualizado: firebase.firestore.FieldValue.serverTimestamp()}).catch(function(){ toast("No se pudo guardar"); });
  b.estado = nuevo;
  if(repintarBienEnLista(id)) _pintadosLocal.add(id); else renderPronto();
}
function markCampo(id,campo,val){
  if(!requiereEdicion()) return;
  const patch={actualizado: firebase.firestore.FieldValue.serverTimestamp()}; patch[campo]=val;
  db.collection("bienes").doc(id).update(patch).catch(function(){ toast("No se pudo guardar"); });
}
/* Corregir el NÚMERO DE BIEN cuando quedó mal escrito. El número es también la llave
   del registro (con él se busca al escanear), así que no se puede solo editar el texto:
   se vuelve a crear el registro con el número correcto conservando TODOS sus datos
   (descripción, marca, serie, tarjeta, foto, etc.), se borra el anterior y se reetiqueta
   su historial de movimientos. No se pierde nada. */
/* Desde el menú: pide el número que está mal, ubica el bien y abre la corrección. */
function abrirCorregirNumero(){
  if(!requiereEdicion()) return;
  closeMenu();
  pedirTexto("Corregir número de bien", "Escriba el número de bien que está MAL (el actual) para ubicarlo.", "", "text", function(val){
    const raw = (val||"").trim(); if(!raw) return;
    const b = buscarBienPorCodigoOSiges(raw);
    if(!b){ toast('No se encontró ningún bien con el número "'+raw+'"'); return; }
    cambiarNumeroBien(b.id);   // pide el número correcto y hace el cambio
  });
}
function cambiarNumeroBien(id){
  if(!requiereEdicion()) return;
  const b = BIENES[id]; if(!b) return;
  const viejo = b.codigo||"";
  pedirTexto("Corregir número de bien",
    "Escriba el número de bien correcto. Se conserva todo (descripción, marca, serie, tarjeta, foto e historial).",
    viejo, "text", function(val){
    const nuevo = (val||"").trim();
    if(!nuevo) return;
    if(nuevo === viejo){ toast("Es el mismo número"); return; }
    const nuevoId = bienDocId(nuevo);
    if(nuevoId !== id && (BIENES[nuevoId] || BAJAS[nuevoId])){
      alert('Ya existe otro bien con el número "'+nuevo+'". Revise ese registro o use otro número.');
      return;
    }
    if(!confirm('¿Cambiar el número de bien de "'+viejo+'" a "'+nuevo+'"?\n\nSe conserva toda la información y el historial. No se borra ningún dato.')) return;
    const sello = firebase.firestore.FieldValue.serverTimestamp();
    db.collection("movimientos").where("codigo","==",viejo).get().then(function(snap){
      const ops = [];
      if(nuevoId === id){
        ops.push({t:"update", ref: db.collection("bienes").doc(id), data:{codigo:nuevo, actualizado:sello}});
      } else {
        const data = Object.assign({}, b); delete data.id; data.codigo = nuevo; data.actualizado = sello;
        ops.push({t:"set", ref: db.collection("bienes").doc(nuevoId), data:data});
        ops.push({t:"delete", ref: db.collection("bienes").doc(id)});
      }
      snap.docs.forEach(function(d){ ops.push({t:"update", ref:d.ref, data:{codigo:nuevo}}); });
      ops.push({t:"set", ref: db.collection("movimientos").doc(), data:{
        codigo: nuevo, tipoMovimiento:"CORRECCION_NUMERO",
        tarjetaAnteriorNumero:"", responsableAnterior:"",
        tarjetaNuevaNumero: b.tarjetaNumero||"", responsableNuevo: b.responsable||"",
        estado: b.estado||"", ubicacion: b.ubicacion||"",
        observaciones: 'Número corregido de '+viejo+' a '+nuevo,
        fecha: sello, fechaTxt: today(), capturadoPor: META.by||"", cuenta: miCuenta()
      }});
      // Lotes de 400 operaciones para no pasar el límite de 500.
      let p = Promise.resolve();
      for(let i=0;i<ops.length;i+=400){
        const grupo = ops.slice(i,i+400);
        p = p.then(function(){
          const batch = db.batch();
          grupo.forEach(function(o){
            if(o.t==="set") batch.set(o.ref, o.data);
            else if(o.t==="update") batch.update(o.ref, o.data);
            else if(o.t==="delete") batch.delete(o.ref);
          });
          return batch.commit();
        });
      }
      return p;
    }).then(function(){
      // Si cambió la llave, llevar también la foto guardada en el teléfono al nuevo número.
      if(nuevoId !== id){
        fotoGet("B"+id).then(function(rec){
          if(rec){ fotoPut(Object.assign({}, rec, {k:"B"+nuevoId})).then(function(){ fotoDel("B"+id); }).catch(function(){}); }
        }).catch(function(){});
      }
      toast('Número corregido a '+nuevo+' ✓');
      if(typeof render==="function") render();
    }).catch(function(){ toast("No se pudo corregir (revise conexión)"); });
  });
}
/* Botones para elegir la ubicación de la lista estándar (LOCS). Se usan igual en la
   verificación de un bien (Responsables) y en Nueva toma, para que la ubicación se
   escoja siempre de las mismas opciones y quede marcada al tocar (no como texto libre,
   que en móvil no daba sensación de "seleccionado"). Si un bien trae una ubicación
   antigua que ya no está en la lista, se conserva como botón para no perderla. */
function ubicBotones(actual, handler, arg){
  const a = (actual||"").trim();
  const vals = LOCS.slice();
  if(a && vals.indexOf(a) < 0) vals.unshift(a);
  return '<div class="bgrp ubic">' + vals.map(function(L){
    const jl = String(L).replace(/\\/g,"\\\\").replace(/'/g,"\\'");
    return '<button type="button" class="btn ubicbtn '+(a===L?"sel":"")+'" onclick="'+handler+'(\''+arg+'\',\''+jl+'\')">'+esc(L)+'</button>';
  }).join("") + '</div>';
}
function markUbic(id,val){
  if(!requiereEdicion()) return;
  const b = BIENES[id]; if(!b) return;
  const nuevo = b.ubicacion===val ? "" : val;   // tocar la ya elegida la quita
  db.collection("bienes").doc(id).update({ubicacion:nuevo, actualizado: firebase.firestore.FieldValue.serverTimestamp()}).catch(function(){ toast("No se pudo guardar"); });
  b.ubicacion = nuevo;
  if(repintarBienEnLista(id)) _pintadosLocal.add(id); else renderPronto();
}
function logMovimiento(b, extra){
  const rec = Object.assign({
    codigo: b.codigo||"", tarjetaNumero: b.tarjetaNumero||"", responsable: b.responsable||"",
    fecha: firebase.firestore.FieldValue.serverTimestamp(), fechaTxt: today(), capturadoPor: META.by||"", cuenta: miCuenta()
  }, extra);
  db.collection("movimientos").add(rec).catch(function(){});
}

/* ================= HISTORIAL DE RESPONSABLES POR BIEN ================= */
const TIPO_MOV_TXT = {
  VERIFICACION: "Verificación de inventario",
  REASIGNACION: "Reasignado a otra persona",
  // Fusionar tarjetas ya no se hace desde la app, pero los movimientos que quedaron
  // registrados antes deben seguir leyéndose en el historial de cada bien.
  FUSION_TARJETAS: "Fusión de tarjetas duplicadas",
  HALLAZGO_ASIGNADO: "Asignado (era un hallazgo)",
  DESCARGADO: "Retirado de la tarjeta",
  DESASIGNADO: "Desasignado (pasó a pendientes de asignar)",
  OPERADO_AS400: "Traslado operado en AS-400",
  BAJA_AUTORIZADA: "Baja autorizada", BAJA_REVERTIDA: "Baja revertida", CORRECCION_NUMERO: "Número corregido"
};
function descargarBien(id){
  if(!requiereEdicion()) return;
  const b = BIENES[id]; if(!b || !b.tarjetaId) return;
  if(!confirm('¿Quitar "'+b.codigo+'" de la tarjeta de '+(b.responsable||"esta persona")+'?\n\n'
    +'Pasará a Bienes pendientes de asignar y queda el registro de dónde salió.'
    +(b.existe==="SÍ"?' Al asignarlo con Nueva toma quedará verificado con la nueva persona.':'')
    +' No se borra ningún dato.')) return;
  const tarjetaAnteriorNumero = b.tarjetaNumero||"", responsableAnterior = b.responsable||"";
  db.collection("bienes").doc(id).update({
    tarjetaId: null, tarjetaNumero: "", responsable: "", existe: "",
    tarjetaAnteriorNumero: tarjetaAnteriorNumero, responsableAnterior: responsableAnterior,
    actualizado: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function(){ toast("Retirado de la tarjeta ✓ — pasó a pendientes de asignar"); })
    .catch(function(){ toast("No se pudo guardar (revise conexión)"); });
  db.collection("movimientos").add({
    codigo: b.codigo, tipoMovimiento: "DESCARGADO",
    tarjetaAnteriorNumero: tarjetaAnteriorNumero, responsableAnterior: responsableAnterior,
    tarjetaNuevaNumero: "", responsableNuevo: "",
    estado: b.estado||"", ubicacion: b.ubicacion||"", observaciones: motivoDesasignar(b, "Ya no lo tenía físicamente"),
    fecha: firebase.firestore.FieldValue.serverTimestamp(), fechaTxt: today(), capturadoPor: META.by||"", cuenta: miCuenta()
  }).catch(function(){});
}
/* Texto del movimiento al soltar un bien: si estaba verificado como SÍ se anota, para que el
   historial diga que sí existía y solo cambió de lugar o de responsable. */
function motivoDesasignar(b, siNo){
  if(b.existe==="SÍ") return "Desasignado por cambio de ubicación o de responsable (estaba verificado SÍ"+(b.fechaVerificacion?" el "+b.fechaVerificacion:"")+")";
  if(b.existe==="NO") return siNo;
  return "Desasignado por cambio de ubicación o de responsable";
}
function verHistorial(id){
  const b = BIENES[id] || BAJAS[id];
  const codigo = b ? b.codigo : id;
  document.getElementById("sheet").innerHTML =
    '<div class="grip"></div><h3>Historial · '+esc(codigo)+'</h3>'
    +(b&&b.descripcion?'<div class="hint" style="margin-top:-8px">'+esc(b.descripcion)+'</div>':'')
    +(b && tieneOficialAS400(b) ? refOficialHtml(b, false)
        +(b.as400Sync?'<div class="hint" style="margin-top:4px">Según el reporte AS-400 sincronizado el '+esc(b.as400Sync)+'.</div>':'') : '')
    +'<div id="histBody"><div class="hint">Cargando…</div></div>'
    +'<button class="act o" onclick="closeMenu()">Cerrar</button>';
  showSheet();
  db.collection("movimientos").where("codigo","==",codigo).get().then(function(snap){
    const movs = snap.docs.map(function(d){ return d.data(); });
    movs.sort(function(a,b2){
      const ta = (a.fecha && a.fecha.toMillis) ? a.fecha.toMillis() : 0;
      const tb = (b2.fecha && b2.fecha.toMillis) ? b2.fecha.toMillis() : 0;
      return tb - ta;
    });
    const box = document.getElementById("histBody"); if(!box) return;
    if(!movs.length){ box.innerHTML = emptyState("Sin movimientos registrados para este bien", "Se anotará cada verificación o reasignación a partir de ahora"); return; }
    box.innerHTML = movs.map(function(m){
      const tipoTxt = TIPO_MOV_TXT[m.tipoMovimiento] || m.tipoMovimiento || "Movimiento";
      const cambioResp = (m.responsableAnterior && m.responsableNuevo && m.responsableAnterior!==m.responsableNuevo)
        ? (esc(m.responsableAnterior)+' → <b>'+esc(m.responsableNuevo)+'</b>')
        : ('<b>'+esc(m.responsableNuevo||m.responsable||m.responsableAnterior||"—")+'</b>');
      return '<div class="tlist-item" style="display:block">'
        +'<div style="display:flex;justify-content:space-between;gap:8px"><b>'+esc(tipoTxt)+'</b><small style="flex:none">'+esc(m.fechaTxt||"")+'</small></div>'
        +'<div class="powner">'+cambioResp+'</div>'
        +(m.existe?'<div class="powner">Estado: '+esc(m.existe)+(m.estado?" · "+esc(m.estado):"")+(m.ubicacion?" · "+esc(m.ubicacion):"")+'</div>':'')
        +(m.observaciones?'<div class="powner">'+esc(m.observaciones)+'</div>':'')
        +(m.capturadoPor||m.cuenta?'<div class="stamp">Registrado por '+esc(m.capturadoPor||m.cuenta)+(m.capturadoPor&&m.cuenta?' ('+esc(m.cuenta)+')':'')+'</div>':'')
      +'</div>';
    }).join("");
  }).catch(function(e){
    const box = document.getElementById("histBody"); if(box) box.innerHTML = '<div class="hint">No se pudo cargar: '+esc(e.message||e)+'</div>';
  });
}
/* ================= ACTIVIDAD RECIENTE (todos los bienes) ================= */
function abrirActividadReciente(){
  document.getElementById("sheet").innerHTML =
    '<div class="grip"></div><h3>'+icon('clock',18,'margin-right:6px;vertical-align:-3px')+'Actividad reciente</h3>'
    +'<div class="hint" style="margin-top:-8px">Últimos movimientos registrados en toda la auditoría. Toque uno para ver el historial completo de ese bien.</div>'
    +'<div id="actBody"><div class="hint">Cargando…</div></div>'
    +'<button class="act o" onclick="closeMenu()">Cerrar</button>';
  showSheet();
  // Solo lo más reciente: antes se bajaba el historial completo para mostrar 60 renglones.
  db.collection("movimientos").orderBy("fecha","desc").limit(60).get().then(function(snap){
    const movs = snap.docs.map(function(d){ return d.data(); });
    movs.sort(function(a,b){
      const ta = (a.fecha && a.fecha.toMillis) ? a.fecha.toMillis() : 0;
      const tb = (b.fecha && b.fecha.toMillis) ? b.fecha.toMillis() : 0;
      return tb - ta;
    });
    const box = document.getElementById("actBody"); if(!box) return;
    if(!movs.length){ box.innerHTML = emptyState("Aún no hay actividad registrada", "Se anotará cada verificación, reasignación o descargo a partir de ahora"); return; }
    box.innerHTML = movs.slice(0,60).map(actividadRow).join("");
  }).catch(function(e){
    const box = document.getElementById("actBody"); if(box) box.innerHTML = '<div class="hint">No se pudo cargar: '+esc(e.message||e)+'</div>';
  });
}
function actividadRow(m){
  const tipoTxt = TIPO_MOV_TXT[m.tipoMovimiento] || m.tipoMovimiento || "Movimiento";
  const quien = m.responsableNuevo || m.responsable || m.responsableAnterior || "—";
  return '<div class="tlist-item" style="display:block" onclick="verHistorial(\''+esc(bienDocId(m.codigo||""))+'\')">'
    +'<div style="display:flex;justify-content:space-between;gap:8px"><b>'+esc(tipoTxt)+'</b><small style="flex:none">'+esc(m.fechaTxt||"")+'</small></div>'
    +'<div class="powner">Bien '+esc(m.codigo||"")+' · '+esc(quien)+(m.ubicacion?" · "+esc(m.ubicacion):"")+'</div>'
    +(m.capturadoPor||m.cuenta?'<div class="stamp">Registrado por '+esc(m.capturadoPor||m.cuenta)+(m.capturadoPor&&m.cuenta?' ('+esc(m.cuenta)+')':'')+'</div>':'')
  +'</div>';
}
/* ================= ASISTENTE DEL INVENTARIO (preguntas en lenguaje natural, 100% local) =================
   No es una IA externa: no hay clave de API ni se envía información a internet. Reconoce preguntas
   comunes (cuántos, valor total, listados) combinando los mismos filtros que ya existen en la app
   (ubicación, categoría, estado, responsable) y responde con los datos ya cargados. Si no reconoce la
   pregunta, lo dice claramente en vez de inventar una respuesta. */
const CATEGORIA_ALIAS = {
  COMPUTO: ["COMPUTO","COMPUTACION"],
  MOBILIARIO: ["MOBILIARIO","MUEBLES"],
  COMUNICACION: ["COMUNICACION","TELEFONOS"],
  MEDICO: ["MEDICO","MEDICOS","SALUD"],
  ELECTRO: ["ELECTRODOMESTICO","ELECTRODOMESTICOS"],
  HERRAMIENTA: ["HERRAMIENTA","HERRAMIENTAS"],
  VEHICULO: ["VEHICULO","VEHICULOS","TRANSPORTE"]
};
function detectarUbicacion(t){
  for(let i=0;i<LOCS.length;i++){ if(t.indexOf(normTexto(LOCS[i]))>=0) return LOCS[i]; }
  return "";
}
function detectarCategoria(t){
  for(let i=0;i<CATEGORIAS_BIEN.length;i++){
    const c = CATEGORIAS_BIEN[i];
    const alias = (CATEGORIA_ALIAS[c.cod]||[]).concat([normTexto(c.nombre)]);
    if(alias.some(function(a){ return t.indexOf(a)>=0; })) return c.cod;
    if(c.kw.some(function(k){ return t.indexOf(k)>=0; })) return c.cod;
  }
  return "";
}
function detectarEstado(t){
  if(t.indexOf("PARA BAJA")>=0 || (t.indexOf("BAJA")>=0 && t.indexOf("TRABAJA")<0)) return "PARA BAJA";
  if(t.indexOf("BUEN ESTADO")>=0 || t.indexOf("BUENO")>=0) return "BUENO";
  if(t.indexOf("MAL ESTADO")>=0 || t.indexOf("MALO")>=0) return "MALO";
  if(t.indexOf("REGULAR")>=0) return "REGULAR";
  return "";
}
function detectarExiste(t){
  if(t.indexOf("NO UBICADO")>=0) return "NO UBICADO";
  if(t.indexOf("NO ENCONTRADO")>=0 || t.indexOf("FALTANTE")>=0 || t.indexOf("PERDIDO")>=0) return "NO";
  if(t.indexOf("SIN VERIFICAR")>=0) return "__VACIO__";
  if(t.indexOf("VERIFICADO")>=0 || t.indexOf("ENCONTRADO")>=0) return "SÍ";
  return "";
}
function detectarResponsable(t){
  let mejor=null;
  Object.values(TARJETAS).forEach(function(tj){
    if(mejor || !tj.responsable) return;
    if(t.indexOf(normTexto(tj.responsable))>=0) mejor=tj;
  });
  if(mejor) return mejor;
  const palabras = t.replace(/[^A-Z0-9Ñ\s]/g,"").split(/\s+/).filter(function(w){ return w.length>=4; });
  Object.values(TARJETAS).forEach(function(tj){
    if(mejor || !tj.responsable) return;
    const partes = normTexto(tj.responsable).split(/\s+/);
    if(palabras.some(function(w){ return partes.indexOf(w)>=0; })) mejor=tj;
  });
  return mejor;
}
function responderPregunta(pregunta){
  const t = normTexto(pregunta);
  const ubic = detectarUbicacion(t);
  const categoria = detectarCategoria(t);
  const estado = detectarEstado(t);
  const existe = detectarExiste(t);
  const tarjeta = detectarResponsable(t);
  function coincide(b){
    if(ubic && b.ubicacion!==ubic) return false;
    if(categoria && categoriaBien(b).cod!==categoria) return false;
    if(estado && b.estado!==estado) return false;
    if(existe==="__VACIO__" && b.existe) return false;
    if(existe && existe!=="__VACIO__" && b.existe!==existe) return false;
    if(tarjeta && b.tarjetaId!==tarjeta.id) return false;
    return true;
  }
  const descFiltro = [];
  if(tarjeta) descFiltro.push("de "+tarjeta.responsable);
  if(categoria) descFiltro.push("de "+((CATEGORIAS_BIEN.find(function(c){return c.cod===categoria;})||{}).nombre||"").toLowerCase());
  if(ubic) descFiltro.push("en "+ubic);
  if(estado) descFiltro.push("en estado "+estado.toLowerCase());
  if(existe==="NO UBICADO") descFiltro.push("marcados NO UBICADO (opción retirada)");
  else if(existe==="NO") descFiltro.push("marcados NO (no están)");
  else if(existe==="SÍ") descFiltro.push("verificados");
  else if(existe==="__VACIO__") descFiltro.push("sin verificar todavía");
  const sufijo = descFiltro.length ? (" "+descFiltro.join(" ")) : "";

  if(/AS.?400/.test(t)){
    const s = statsGlobales();
    if(!s.tarjetas) return "Todavía no hay tarjetas de responsabilidad registradas.";
    if(!s.as400Pend) return "Las "+s.tarjetas+" tarjetas ya están cargadas al AS-400.";
    const faltan = tarjetasActivas().filter(function(x){ return !x.as400Actualizado; })
      .map(function(x){ return x.responsable||"(sin nombre)"; }).sort();
    return "Van "+s.as400Ok+" de "+s.tarjetas+" tarjetas cargadas al AS-400 ("+s.as400Pct+"%). Faltan "+s.as400Pend+": "
      + faltan.slice(0,8).join(", ") + (faltan.length>8?"…":"") + ".";
  }
  if(/PENDIENTE.*ASIGNAR|SIN ASIGNAR/.test(t)){
    const pend = bienesPendientes();
    return pend.length+" bien(es) están pendientes de asignar."+(pend.length?" Puede verlos en el inicio, en la tarjeta de 'Pendientes de asignar'.":"");
  }
  if(/AVANCE|PORCENTAJE|CUANTO LLEVAMOS|COMO VAMOS/.test(t)){
    const s = statsGlobales();
    return "Llevan "+s.pct+"% de avance: "+s.done+" de "+s.total+" bienes verificados.";
  }
  if(/DISCREPANCIA/.test(t) && !existe && !categoria && !ubic){
    const s = statsGlobales();
    return "Hay "+s.disc+" bien(es) con discrepancia (marcados NO). Puede verlos en el menú, en 'Discrepancias'.";
  }
  if(/VALOR|CUANTO VALE|CUANTO CUESTA|CUANTO CUESTAN|MONTO/.test(t)){
    const lista = Object.values(BIENES).filter(coincide);
    if(lista.length===0) return "No encontré bienes"+sufijo+".";
    const total = lista.reduce(function(s,b){ return s+Number(b.valor||0); },0);
    return "El valor total de "+lista.length+" bien(es)"+sufijo+" es "+money(total)+".";
  }
  if(tarjeta && /QUE TIENE|BIENES DE|QUE BIENES/.test(t)){
    const lista = bienesDe(tarjeta.id);
    if(lista.length===0) return tarjeta.responsable+" no tiene bienes asignados todavía.";
    const nombres = lista.slice(0,8).map(function(b){ return b.codigo+" ("+(b.descripcion||"sin descripción")+")"; }).join(", ");
    return tarjeta.responsable+" tiene "+lista.length+" bien(es): "+nombres+(lista.length>8?"…":"")+".";
  }
  if(/CUANT[OA]S?|NUMERO DE|CANTIDAD DE/.test(t) || ubic || categoria || estado || existe || tarjeta){
    const lista = Object.values(BIENES).filter(coincide);
    return "Hay "+lista.length+" bien(es)"+sufijo+".";
  }
  return "__NO_ENTENDIDO__";
}
let asistenteHistorial = [];
function abrirAsistente(){
  asistenteHistorial = [];
  renderAsistente();
  showSheet();
}
function renderAsistente(){
  let h = '<div class="grip"></div><h3>'+icon('chat',18,'margin-right:6px;vertical-align:-3px')+'Asistente del inventario</h3>'
    + '<div class="hint" style="margin-top:-8px">Responde con los datos que ya están cargados en la app — no es una IA externa, no envía nada a internet. Ejemplos: "¿cuántos bienes de cómputo hay en Archivo General?", "¿cuánto vale lo que tiene María?", "¿qué falta de subir al AS-400?".</div>'
    + '<div id="asistChat" style="max-height:260px;overflow:auto;margin:10px 0"></div>'
    + '<div style="display:flex;gap:8px"><input id="asistIn" type="text" placeholder="Escriba su pregunta…" autocomplete="off" style="flex:1;padding:11px 13px;border:1.5px solid #E2E6EC;border-radius:10px;font-size:15px" onkeydown="if(event.key===\'Enter\'){event.preventDefault();asistPreguntar();}">'
    + '<button class="act p" style="margin:0;width:auto;padding:0 16px" onclick="asistPreguntar()">Preguntar</button></div>'
    + '<button class="act o" style="margin-top:10px" onclick="closeMenu()">Cerrar</button>';
  document.getElementById("sheet").innerHTML = h;
  pintarAsistChat();
  setTimeout(function(){ const el=document.getElementById("asistIn"); if(el) el.focus(); },150);
}
function pintarAsistChat(){
  const box = document.getElementById("asistChat"); if(!box) return;
  if(asistenteHistorial.length===0){ box.innerHTML = '<div class="hint">Aún no ha preguntado nada.</div>'; return; }
  box.innerHTML = asistenteHistorial.map(function(m){
    return '<div style="margin-bottom:10px"><div style="font-weight:700;font-size:13.5px;color:var(--titulo)">'+esc(m.q)+'</div>'
      + '<div style="font-size:13.5px;color:var(--ink);margin-top:2px">'+esc(m.a)+'</div></div>';
  }).join("");
  box.scrollTop = box.scrollHeight;
}
function asistPreguntar(){
  const el = document.getElementById("asistIn"); const q = (el?el.value:"").trim(); if(!q) return;
  let a = responderPregunta(q);
  if(a==="__NO_ENTENDIDO__"){
    a = "No entendí esa pregunta. Puedo responder sobre cantidades, valores y listados combinando ubicación, categoría, estado o responsable. Ejemplo: \"¿cuántos bienes de cómputo hay en Archivo General?\".";
  }
  asistenteHistorial.push({q:q,a:a});
  el.value="";
  pintarAsistChat();
  setTimeout(function(){ const inp=document.getElementById("asistIn"); if(inp) inp.focus(); },10);
}
function editCorreoTarjeta(id){
  if(!requiereEdicion()) return;
  const t = TARJETAS[id]; if(!t) return;
  pedirTexto("Correo electrónico", "Correo de "+(t.responsable||"esta persona"), t.correo||"", "email", function(val){
    db.collection("tarjetas").doc(id).update({correo:val.trim(), actualizada: firebase.firestore.FieldValue.serverTimestamp()})
      .then(function(){ toast("Correo actualizado ✓"); }).catch(function(){ toast("No se pudo guardar"); });
  });
}

/* ================= BÚSQUEDA ================= */
/* Al escribir, se espera un momento antes de volver a dibujar la lista. Antes cada letra
   redibujaba todas las tarjetas: con 765 bienes, escribir una palabra tardaba ~19 s en un
   teléfono de gama media. Si se borra todo, se responde de inmediato. */
let _tSearch = null;
function onSearch(q){
  const val = q.trim();
  clearTimeout(_tSearch);
  if(!val){ mode.q = ""; render(); return; }
  _tSearch = setTimeout(function(){ mode.q = val; render(); }, 260);
}
function renderBarraFiltros(){
  const ESTADOS = [['BUENO','Bueno'],['REGULAR','Regular'],['MALO','Malo'],['PARA BAJA','Para baja']];
  const visible = mostrarFiltros || filtrosActivos();
  let h = '<div class="filtrobar '+(visible?"":"oculto")+(filtrosPocos?" pocos":"")+'">';
  if(visible){
    const op = function(v, t, sel){ return '<option value="'+v+'" '+(String(sel)===String(v)?"selected":"")+'>'+t+'</option>'; };
    const c = conteoCompras(), f = searchFiltros, anios = Object.keys(c.anios).sort().reverse();
    if(f.compra && !isNaN(f.compra) && anios.indexOf(f.compra)<0) anios.unshift(f.compra);   // el elegido no desaparece aunque quede en 0
    h += '<select class="'+(f.asig?"on":"")+'" aria-label="Asignación" onchange="setFiltroBusqueda(\'asig\',this.value)">'+op("","Asignación (todas)",f.asig)+op("NO","Sin asignar",f.asig)+op("SI","Ya asignados",f.asig)+'</select>';
    h += '<select class="'+(f.compra?"on":"")+'" aria-label="Fecha de compra" onchange="setFiltroBusqueda(\'compra\',this.value)">'+op("","Fecha de compra (todas)",f.compra)
      + op("U3","Últimos 3 meses",f.compra)+op("U6","Últimos 6 meses",f.compra)+op("U12","Últimos 12 meses",f.compra)
      + anios.map(function(a){ return op(a, "Año "+a+" ("+(c.anios[a]||0)+")", f.compra); }).join("")
      + (c.sin?op("SIN","Sin fecha de compra ("+c.sin+")",f.compra):"")+'</select>';
    if(f.compra && !isNaN(f.compra)) h += '<select class="'+(f.compraMes?"on":"")+'" aria-label="Mes de compra" onchange="setFiltroBusqueda(\'compraMes\',this.value)">'+op("","Todo "+f.compra,f.compraMes)
      + Object.keys(c.meses).map(Number).filter(Boolean).sort(function(a,b){ return b-a; }).map(function(m){ return op(m, _MESES_ES[m-1].replace(/^./,function(x){ return x.toUpperCase(); })+" ("+c.meses[m]+")", f.compraMes); }).join("")+'</select>';
  }
  h += '<select onchange="setFiltroBusqueda(\'ubic\',this.value)"><option value="">Ubicación (todas)</option>'
     + LOCS.map(function(l){ return '<option value="'+esc(l)+'" '+(searchFiltros.ubic===l?"selected":"")+'>'+esc(l)+'</option>'; }).join("")
     + '</select>';
  h += '<select onchange="setFiltroBusqueda(\'estado\',this.value)"><option value="">Estado (todos)</option>'
     + ESTADOS.map(function(e){ return '<option value="'+e[0]+'" '+(searchFiltros.estado===e[0]?"selected":"")+'>'+e[1]+'</option>'; }).join("")
     + '</select>';
  h += '<select onchange="setFiltroBusqueda(\'categoria\',this.value)"><option value="">Categoría (todas)</option>'
     + CATEGORIAS_BIEN.map(function(c){ return '<option value="'+c.cod+'" '+(searchFiltros.categoria===c.cod?"selected":"")+'>'+esc(c.nombre)+'</option>'; }).join("")
     + '<option value="OTROS" '+(searchFiltros.categoria==="OTROS"?"selected":"")+'>Otros / sin clasificar</option>'
     + '</select>';
  h += '<select onchange="setFiltroBusqueda(\'pend\',this.value)"><option value="">Verificación (todas)</option>'
     + '<option value="SI" '+(searchFiltros.pend==="SI"?"selected":"")+'>Pendientes de verificar</option>'
     + '<option value="NO" '+(searchFiltros.pend==="NO"?"selected":"")+'>Ya verificados</option>'
     + '</select>';
  h += '<select onchange="setFiltroBusqueda(\'as400\',this.value)"><option value="">AS-400 (todas)</option>'
     + '<option value="NO" '+(searchFiltros.as400==="NO"?"selected":"")+'>Pendientes de cargar</option>'
     + '<option value="SI" '+(searchFiltros.as400==="SI"?"selected":"")+'>Ya cargadas</option>'
     + '</select>';
  h += '<select onchange="setFiltroBusqueda(\'oficial\',this.value)"><option value="">Responsable oficial (todos)</option>'
     + '<option value="OTRA" '+(searchFiltros.oficial==="OTRA"?"selected":"")+'>Lo tiene otra persona</option>'
     + '<option value="MISMA" '+(searchFiltros.oficial==="MISMA"?"selected":"")+'>Con la persona de su tarjeta oficial</option>'
     + '<option value="SINASIG" '+(searchFiltros.oficial==="SINASIG"?"selected":"")+'>Con tarjeta oficial, sin asignar aquí</option>'
     + '<option value="SINDATO" '+(searchFiltros.oficial==="SINDATO"?"selected":"")+'>No aparece en el reporte AS-400</option>'
     + '</select>';
  // Los que están puestos se resaltan (y se ven siempre, aunque estén en "Más filtros").
  h = h.replace(/<select onchange="setFiltroBusqueda\('(\w+)'/g, function(m,c){ return '<select class="mas'+(searchFiltros[c]?' on':'')+'"'+m.slice(7); });
  if(filtrosPocos) h += '<span class="moretog" onclick="filtrosPocos=false;render()">'+icon('sliders',13)+' Más filtros</span>';
  if(filtrosActivos()) h += '<span class="moretog" onclick="limpiarFiltrosBusqueda()">'+icon('x',12)+' Limpiar filtros</span>';
  h += '</div>';
  return h;
}
function renderSearch(v){
  /* Se compara sin tildes: en el teléfono nadie escribe "María" con tilde, y el dictado por
     voz tampoco es constante con ellas. Antes buscar "maria" no encontraba a "María López".
     Además se buscan todas las palabras por separado, así "lopez maria" también da con ella. */
  const q = normTexto(mode.q);
  const palabras = q.split(/\s+/).filter(Boolean);
  function coincide(campos){
    if(!palabras.length) return true;
    const texto = campos.map(normTexto).join(" ");
    return palabras.every(function(p){ return texto.indexOf(p)>=0; });
  }
  const ids = Object.keys(BIENES).filter(function(id){
    const b=BIENES[id];
    if(!bienCoincideFiltros(b)) return false;
    if(!q) return true;
    return coincide([b.codigo, b.descripcion, b.responsable, b.tarjetaNumero, b.codigoSiges, b.colaborador, b.modelo, b.serie, b.as400Responsable, b.as400Tarjeta, b.fechaCompra]);
  });
  // Al filtrar por compra, lo más reciente va primero.
  if(searchFiltros.compra) ids.sort(function(x,y){ const a=fechaCompraDe(BIENES[x]), b=fechaCompraDe(BIENES[y]); return (b?b.orden:0)-(a?a.orden:0) || x.localeCompare(y); });
  const eligiendo = eligeModo==="BUSCA" && !oficioModo && puedeEditar();
  const hz = q ? Object.values(HALLAZGOS).filter(function(z){
    return coincide([z.inv, z.desc]);
  }) : [];
  let h = renderBarraFiltros();
  // El modo "oficio" se activa desde el menú (no aparece en la búsqueda normal).
  if(oficioModo){
    h += '<div class="ofmodo-row">'
      + '<button class="ofmodo-btn on" onclick="oficioSalirModo()">'+icon('arrowLeft',15,'margin-right:6px')+(selProposito==="baja"?'Cancelar la baja':'Salir del oficio')+'</button></div>';
    h += selProposito==="baja"
      ? '<div class="hint" style="margin-top:-4px">Busque y <b>marque</b> los bienes que tienen <b>baja autorizada</b> y toque <b>Registrar baja</b> abajo. Después se le pedirá el documento que la autoriza.</div>'
      : '<div class="hint" style="margin-top:-4px">Busque y <b>marque</b> los bienes que van en el oficio (uno o varios) y toque <b>Generar oficio</b> abajo. No cambia nada en el inventario.</div>';
  }
  const soloGuia = (oficioModo || eligiendo) && !q && !filtrosActivos();  // sin búsqueda todavía: no volcar todo
  // Los bienes dados de baja también se encuentran al buscar (no al seleccionar para oficio o baja),
  // en un apartado propio: se ven, pero no se suman a nada.
  const bajasQ = (q && !oficioModo && !eligiendo) ? Object.values(BAJAS).filter(function(b){
      return coincide([b.codigo, b.descripcion, b.responsable, b.bajaResponsable, b.tarjetaNumero, b.bajaTarjetaNumero, b.codigoSiges, b.modelo, b.serie, b.bajaDocumento]);
    }).sort(function(a,b){ return (a.codigo||"").localeCompare(b.codigo||""); }) : [];
  if(!soloGuia) h += '<div class="hint">'+(ids.length+hz.length)+' resultado(s)'+(q?' para "'+esc(mode.q)+'"':(filtrosActivos()?' con estos filtros':''))
    +(bajasQ.length?(' y '+bajasQ.length+' dado'+(bajasQ.length===1?'':'s')+' de baja'):'')+'.</div>';
  if(eligiendo) h += '<div class="desasigaviso">'+icon('check',15)+'<div><b>Marque los bienes</b> que van con la misma persona. Puede cambiar la búsqueda o los filtros: lo que ya marcó se conserva.</div></div>';
  else if(!oficioModo && ids.length && puedeEditar()){
    if(searchFiltros.asig==="NO") h += botonesAsignar(ids.length, "BUSCA");
    else h += '<button class="act q" style="margin-bottom:12px" onclick="elegirBienes(\'BUSCA\')">'+icon('check',15,'margin-right:6px')+'Elegir varios para asignar o mover</button>';
  }
  if(soloGuia){
    h += emptyState('Escriba en el buscador', 'Encuentre los bienes por nombre, número, descripción, modelo o serie, y márquelos.');
  } else {
    if(hz.length && !eligiendo) h += hz.map(hallCard).join("");
    if(ids.length===0 && hz.length===0 && !bajasQ.length) h += emptyState('Sin coincidencias', q?'Si el bien no está en el listado, use Nueva toma o Hallazgo':'Pruebe con otros filtros');
    else h += tandaHtml(ids, function(id){ return itemCard(BIENES[id], true, "", eligiendo ? selBienes() : oficioModo); }, mode.q+JSON.stringify(searchFiltros)+oficioModo);
    if(bajasQ.length){
      h += '<div class="msec bajasec">'+icon('trash',13,'margin-right:5px')+'Dados de baja · no suman al total</div>'
        + bajasQ.slice(0,100).map(function(b){ return itemCard(b, true); }).join("");
    }
  }
  if(eligiendo) h += barraElegir(ids.length);
  if(oficioModo){
    h += '<div class="ofbar"><span class="ofbar-n" id="ofcount">'+oficioSel.size+' seleccionado(s)</span>'
       + (selProposito==="baja"
          ? '<button class="ofbar-go baja" onclick="bajaFormulario()">'+icon('trash',15,'margin-right:6px')+'Registrar baja</button></div>'
          : '<button class="ofbar-go" onclick="oficioGenerar()">'+icon('download',15,'margin-right:6px')+'Generar oficio</button></div>');
  }
  v.innerHTML = h; loadThumbs(); vigilarTandas();
}
/* Listas largas por tandas: se dibujan 30 tarjetas y el resto conforme se baja. Antes se armaban
   hasta 200 de golpe (casi un segundo en el teléfono) y las demás no se veían ni se avisaba.
   Si la lista se redibuja con la misma búsqueda, conserva cuántas llevaba para no perder el lugar. */
const TANDA = 30;
let _tanda = { firma:null, n:TANDA, ids:[], fn:null };
function tandaHtml(ids, fn, firma){
  _tanda = { firma:firma, n: _tanda.firma===firma ? Math.max(TANDA, _tanda.n) : TANDA, ids:ids, fn:fn };
  return ids.slice(0,_tanda.n).map(fn).join("") + (ids.length>_tanda.n ? '<div id="masTanda" class="hint">Mostrando '+_tanda.n+' de '+ids.length+'…</div>' : '');
}
function vigilarTandas(){
  const m = document.getElementById("masTanda"); if(!m) return;
  new IntersectionObserver(function(e, obs){
    if(!m.isConnected){ obs.disconnect(); return; }
    if(!e.some(function(x){ return x.isIntersecting; })) return;
    const d = document.createElement("div");
    d.innerHTML = _tanda.ids.slice(_tanda.n, _tanda.n+TANDA).map(_tanda.fn).join("");
    m.before(d); loadThumbs(d);
    _tanda.n += TANDA;
    if(_tanda.n >= _tanda.ids.length){ m.remove(); obs.disconnect(); }
    else { m.textContent = "Mostrando "+_tanda.n+" de "+_tanda.ids.length+"…"; obs.unobserve(m); obs.observe(m); }
  }, {rootMargin:"900px"}).observe(m);
}
/* ---- Oficio de egreso: se entra desde el menú ---- */
function abrirOficioEgreso(){
  closeMenu();
  eligeModo = null; eligeSel.clear(); oficioModo = true; oficioSel = new Set(); selProposito = "oficio";
  mode.view = "home"; mode.q = "";
  const sb = document.getElementById("search"); if(sb) sb.value = "";
  render(); window.scrollTo(0,0);
  setTimeout(function(){ const s=document.getElementById("search"); if(s) s.focus(); }, 120);
}
function oficioSalirModo(){
  oficioModo = false; oficioSel = new Set(); selProposito = "oficio";
  render();
}
/* ================= BAJAS AUTORIZADAS =================
   Una baja definitiva NO borra el bien: se marca con el documento que la autoriza y la
   fecha a partir de la cual rige. La app lo separa (mapa BAJAS) y deja de contarlo en
   totales, tarjetas, pendientes y reportes. Se puede revertir si se registró por error. */
function _isoAFecha(iso){ const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso||""); return m? (m[3]+"/"+m[2]+"/"+m[1]) : (iso||""); }
function _hoyISO(){ const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
function abrirBajaSeleccion(){
  if(!requiereEdicion()) return;
  closeMenu();
  eligeModo = null; eligeSel.clear(); oficioModo = true; oficioSel = new Set(); selProposito = "baja";
  mode.view = "home"; mode.q = "";
  const sb = document.getElementById("search"); if(sb) sb.value = "";
  render(); window.scrollTo(0,0);
  setTimeout(function(){ const s=document.getElementById("search"); if(s) s.focus(); }, 120);
}
function bajaFormulario(){
  if(!requiereEdicion()) return;
  const sel = Array.from(oficioSel).map(function(id){ return BIENES[id]; }).filter(Boolean);
  if(!sel.length){ toast("Marque al menos un bien para dar de baja"); return; }
  const total = sel.reduce(function(a,b){ return a+Number(b.valor||0); },0);
  document.getElementById("sheet").innerHTML =
    '<div class="grip"></div><h3>'+icon('trash',18,'margin-right:6px;vertical-align:-3px')+'Registrar baja autorizada</h3>'
    + '<div class="note"><b>'+sel.length+'</b> bien(es) · <b>'+money(total)+'</b>. Saldrán del inventario y del monto total, pero <b>no se borran</b>: quedan en "Bajas autorizadas" con su documento.</div>'
    + '<div style="max-height:150px;overflow:auto;border:1px solid var(--linea);border-radius:9px;margin:8px 0">'
      + sel.map(function(b){ return '<div style="padding:7px 10px;border-bottom:1px solid var(--linea);font-size:13px"><b>'+esc(b.codigo)+'</b> — '+esc(b.descripcion||"")+' <span style="color:var(--gris2)">'+money(b.valor)+'</span></div>'; }).join("")
    + '</div>'
    + '<div class="ofform">'
      + '<label class="oflbl" for="bj_doc">Documento que autoriza la baja *</label>'
      + '<input class="offld" id="bj_doc" type="text" placeholder="Ej. Oficio No. 123-2026 / Resolución No. ...">'
      + '<label class="oflbl" for="bj_desde">Baja a partir de *</label>'
      + '<input class="offld" id="bj_desde" type="date" value="'+_hoyISO()+'">'
      + '<label class="oflbl" for="bj_motivo">Motivo</label>'
      + '<input class="offld" id="bj_motivo" type="text" value="Baja definitiva" placeholder="Ej. obsolescencia, daño irreparable">'
      + '<label class="oflbl" for="bj_link">Enlace al documento escaneado (opcional)</label>'
      + '<input class="offld" id="bj_link" type="url" placeholder="Pegue aquí el enlace de Drive del documento">'
    + '</div>'
    + '<button class="act g" onclick="bajaRegistrar()">'+icon('check',16,'margin-right:6px')+'Registrar baja de '+sel.length+' bien(es)</button>'
    + '<button class="act o" onclick="closeMenu()">Cancelar</button>';
  showSheet();
  setTimeout(function(){ const d=document.getElementById("bj_doc"); if(d) d.focus(); }, 150);
}
function bajaRegistrar(){
  if(!requiereEdicion()) return;
  const sel = Array.from(oficioSel).map(function(id){ return BIENES[id]; }).filter(Boolean);
  const doc = (document.getElementById("bj_doc")||{}).value.trim();
  const desdeISO = (document.getElementById("bj_desde")||{}).value || "";
  const motivo = ((document.getElementById("bj_motivo")||{}).value||"").trim();
  const link = ((document.getElementById("bj_link")||{}).value||"").trim();
  if(!sel.length){ toast("No hay bienes seleccionados"); return; }
  if(!doc){ toast("Escriba el documento que autoriza la baja"); const d=document.getElementById("bj_doc"); if(d) d.focus(); return; }
  if(!desdeISO){ toast("Indique la fecha a partir de la cual rige la baja"); return; }
  const desde = _isoAFecha(desdeISO);
  if(!confirm('¿Registrar la baja de '+sel.length+' bien(es) autorizada por "'+doc+'" a partir del '+desde+'?\n\nSaldrán de los totales del inventario. No se borra ningún dato y se puede revertir.')) return;
  const sello = firebase.firestore.FieldValue.serverTimestamp();
  const lotes=[]; for(let i=0;i<sel.length;i+=200) lotes.push(sel.slice(i,i+200));
  Promise.all(lotes.map(function(grupo){
    const batch = db.batch();
    grupo.forEach(function(b){
      batch.update(db.collection("bienes").doc(b.id), {
        bajaAutorizada:true, bajaDocumento:doc, bajaDesde:desde, bajaDesdeISO:desdeISO,
        bajaMotivo:motivo, bajaEnlace:link, bajaRegistro:today(), bajaPor:META.by||"",
        bajaResponsable:b.responsable||"", bajaTarjetaNumero:b.tarjetaNumero||"",
        actualizado:sello
      });
      batch.set(db.collection("movimientos").doc(), {
        codigo:b.codigo, tipoMovimiento:"BAJA_AUTORIZADA",
        tarjetaAnteriorNumero:b.tarjetaNumero||"", responsableAnterior:b.responsable||"",
        tarjetaNuevaNumero:"", responsableNuevo:"",
        estado:b.estado||"", ubicacion:b.ubicacion||"",
        observaciones:"Baja autorizada por "+doc+" a partir del "+desde+(motivo?(" — "+motivo):""),
        fecha:sello, fechaTxt:today(), capturadoPor: META.by||"", cuenta: miCuenta()
      });
    });
    return batch.commit();
  })).then(function(){
    toast(sel.length+" bien(es) dados de baja ✓ — fuera del monto del inventario");
    closeMenu();
    setTimeout(abrirBajas, 300);
  }).catch(function(){ toast("No se pudo registrar la baja (revise conexión)"); });
}
/* Abre el apartado "De baja" en la pantalla de inicio. */
function abrirBajas(){
  closeMenu();
  oficioModo=false; oficioSel=new Set(); selProposito="oficio";
  homeTab = "bajas";
  goHome();
  window.scrollTo(0,0);
}
/* Lista de bienes dados de baja, agrupada por el documento que la autorizó, con la misma
   tarjeta que los bienes de alta (en solo lectura). */
function renderListaBajas(){
  const lista = Object.values(BAJAS);
  const total = lista.reduce(function(a,b){ return a+Number(b.valor||0); },0);
  let h = '<div class="note bajanote">'+(lista.length
      ? ('<b>'+lista.length+'</b> bien'+(lista.length===1?'':'es')+' dado'+(lista.length===1?'':'s')+' de baja por <b>'+money(total)+'</b>. No se suman al valor total ni al avance del inventario, pero su información se conserva completa.')
      : 'Aún no hay bienes dados de baja. Al registrar una baja, el bien sale del valor total del inventario pero su información se conserva aquí, con el documento que la autorizó.')+'</div>';
  if(puedeEditar()) h += '<button class="act p" style="margin-bottom:12px" onclick="abrirBajaSeleccion()">'+icon('plusCircle',16,'margin-right:6px')+'Registrar nueva baja</button>';
  if(!lista.length) return h;
  const grupos = {};
  lista.forEach(function(b){
    const k = (b.bajaDocumento||"(sin documento)")+"|"+(b.bajaDesdeISO||"");
    (grupos[k]=grupos[k]||[]).push(b);
  });
  Object.keys(grupos).sort(function(a,b){ return (b.split("|")[1]||"").localeCompare(a.split("|")[1]||""); }).forEach(function(k){
    const g = grupos[k].slice().sort(function(a,b){ return (a.codigo||"").localeCompare(b.codigo||""); });
    const f = g[0];
    const sub = g.reduce(function(a,b){ return a+Number(b.valor||0); },0);
    h += '<div class="msec">'+esc(f.bajaDocumento||"(sin documento)")+'</div>'
      + '<div class="bajameta">A partir del <b>'+esc(f.bajaDesde||"—")+'</b> · '+g.length+' bien'+(g.length===1?'':'es')+' · '+money(sub)
      + (f.bajaMotivo?(' · '+esc(f.bajaMotivo)):'')
      + (f.bajaEnlace?(' · <a href="'+esc(f.bajaEnlace)+'" target="_blank" rel="noopener">Ver documento ›</a>'):'')+'</div>';
    h += g.map(function(b){ return itemCard(b, true); }).join("");
  });
  return h;
}
function bajaRevertir(id){
  if(!requiereEdicion()) return;
  const b = BAJAS[id]; if(!b) return;
  if(!confirm('¿Revertir la baja de "'+b.codigo+'"? Volverá al inventario y a su tarjeta anterior, y se sumará de nuevo al monto total.')) return;
  const sello = firebase.firestore.FieldValue.serverTimestamp();
  const batch = db.batch();
  batch.update(db.collection("bienes").doc(id), { bajaAutorizada:false, bajaRevertida:today(), actualizado:sello });
  batch.set(db.collection("movimientos").doc(), {
    codigo:b.codigo, tipoMovimiento:"BAJA_REVERTIDA",
    tarjetaAnteriorNumero:"", responsableAnterior:"",
    tarjetaNuevaNumero:b.tarjetaNumero||"", responsableNuevo:b.responsable||"",
    estado:b.estado||"", ubicacion:b.ubicacion||"",
    observaciones:"Se revirtió la baja registrada con "+(b.bajaDocumento||"documento sin indicar"),
    fecha:sello, fechaTxt:today(), capturadoPor: META.by||"", cuenta: miCuenta()
  });
  batch.commit().then(function(){ toast("Baja revertida ✓ — el bien volvió al inventario"); })
    .catch(function(){ toast("No se pudo revertir (revise conexión)"); });
}
// Helpers para el botón atrás (js/navegacion.js)
window.__oficioReset = function(){ oficioModo = false; oficioSel = new Set(); selProposito = "oficio"; };
function oficioToggle(id, checked){
  if(checked) oficioSel.add(id); else oficioSel.delete(id);
  const card = document.getElementById("it_"+id);
  if(card) card.classList.toggle("ofsel", checked);
  const c = document.getElementById("ofcount");
  if(c) c.textContent = oficioSel.size+" seleccionado(s)";
}
const _MESES_ES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const _DIAS_ES  = ["domingo","lunes","martes","miércoles","jueves","viernes","sábado"];
function fechaLarga(dt){ dt=dt||new Date(); return dt.getDate()+" de "+_MESES_ES[dt.getMonth()]+" de "+dt.getFullYear(); }
function fechaLargaDia(dt){ dt=dt||new Date(); return _DIAS_ES[dt.getDay()]+" "+fechaLarga(dt); }
function oficioGenerar(){
  if(oficioSel.size===0){ toast("Marque al menos un bien para el oficio"); return; }
  const P = window.OFICIO_PLANTILLA || {};
  const campos = P.campos || [];
  const filas = campos.map(function(cp){
    let def = cp.def;
    if(def==="__FECHA_LARGA__") def = fechaLarga(new Date());
    else if(def==="__FECHA_LARGA_DIA__") def = fechaLargaDia(new Date());
    else def = def || "";
    const lbl = '<label class="oflbl">'+esc(cp.label)+(cp.req?' *':'')+'</label>';
    if(cp.tipo==="select"){
      const ops = (cp.opciones==="__UBIC__") ? (P.ubicaciones||[]) : (cp.opciones||[]);
      return lbl + '<select class="offld" id="off_'+cp.id+'">'
        + ops.map(function(o){ return '<option value="'+esc(o.val)+'">'+esc(o.txt)+'</option>'; }).join("") + '</select>';
    }
    if(cp.tipo==="textarea"){
      return lbl + '<textarea class="offld" id="off_'+cp.id+'" rows="2" placeholder="'+esc(cp.ph||"")+'"></textarea>';
    }
    return lbl + '<input class="offld" id="off_'+cp.id+'" type="text" value="'+esc(def)+'" placeholder="'+esc(cp.ph||"")+'">';
  }).join("");
  document.getElementById("sheet").innerHTML =
    '<div class="grip"></div><h3>'+icon('clipboardCheck',18,'margin-right:6px;vertical-align:-3px')+'Oficio de egreso — '+oficioSel.size+' bien(es)</h3>'
    + '<div class="hint" style="margin-top:-8px">Complete los datos. Se genera el oficio en Word (editable) o PDF; no cambia nada en el inventario.</div>'
    + '<div class="ofform">'+filas+'</div>'
    + '<button class="act g" onclick="oficioWord()">'+icon('download',16,'margin-right:6px')+'Descargar Word (editable)</button>'
    + '<button class="act o" onclick="oficioImprimir()">'+icon('download',15,'margin-right:6px')+'Imprimir / PDF</button>'
    + '<button class="act o" onclick="closeMenu()">Cancelar</button>';
  showSheet();
}
/* Reúne datos del formulario, bienes marcados y fungibles escritos a mano. */
function _oficioDatos(){
  const P = window.OFICIO_PLANTILLA; if(!P) return null;
  const d = {};
  (P.campos||[]).forEach(function(cp){ const el=document.getElementById("off_"+cp.id); d[cp.id]=el?el.value.trim():""; });
  const bienes = Array.from(oficioSel).map(function(id){ return BIENES[id]; }).filter(Boolean)
    .sort(function(a,b){ return (a.codigo||"").localeCompare(b.codigo||""); });
  // Fungibles: una línea por bien; empieza con la cantidad y luego la descripción.
  const fungibles = (d.fungibles||"").split(/\n+/).map(function(l){ return l.trim(); }).filter(Boolean).map(function(l){
    const m = l.match(/^(\d+)\s*[-;,\.\)]?\s+(.+)$/);
    return m ? { cantidad:m[1], descripcion:m[2].trim() } : { cantidad:"1", descripcion:l };
  });
  d.cantidad = bienes.length;
  // Total de bienes del oficio (activo fijo + unidades de fungibles): decide singular/plural.
  d.totalFungibles = fungibles.reduce(function(a,f){ return a+(parseInt(f.cantidad,10)||1); },0);
  d.totalUnidades = bienes.length + d.totalFungibles;
  return { P:P, d:d, bienes:bienes, fungibles:fungibles };
}
/* Arma el HTML del oficio tal como el modelo. Estilos en línea (una sola versión que
   sirve para el PDF del navegador y para Word, que no entiende flexbox ni variables). */
function _oficioDoc(info){
  const P=info.P, d=info.d, bienes=info.bienes, fung=info.fungibles;
  const bordeTd = 'border:1px solid #333;padding:4px 6px;font-size:11pt;';
  const th = function(txt, w){ return '<th style="'+bordeTd+'background:#e9e9e9;text-align:center'+(w?';width:'+w:'')+'">'+esc(txt)+'</th>'; };
  // Tabla de activo fijo: No. | No. AS-400 | No. SICOIN | DESCRIPCIÓN
  const sinNum = P.sinNumero || "—";
  const filasAF = bienes.map(function(b,i){
    const nums = P.numerosBien ? P.numerosBien(b) : { as400:b.codigo||"", sicoin:b.codigoSiges||"" };
    return '<tr><td style="'+bordeTd+'text-align:center">'+(i+1)+'</td>'
      + '<td style="'+bordeTd+'text-align:center">'+esc(nums.as400||sinNum)+'</td>'
      + '<td style="'+bordeTd+'text-align:center">'+esc(nums.sicoin||sinNum)+'</td>'
      + '<td style="'+bordeTd+'">'+esc(P.descBien?P.descBien(b):(b.descripcion||""))+'</td></tr>';
  }).join("");
  const tablaAF = '<table style="width:100%;border-collapse:collapse;margin:10px 0"><thead><tr>'
    + th("No.","34px") + th("No. AS-400","95px") + th("No. SICOIN","95px") + th("DESCRIPCIÓN") + '</tr></thead><tbody>'+filasAF+'</tbody></table>';
  // Bloque de fungibles (solo si se escribieron)
  let bloqueFung = "";
  if(fung && fung.length){
    const filasF = fung.map(function(f){
      return '<tr><td style="'+bordeTd+'text-align:center;width:90px">'+esc(f.cantidad)+'</td>'
        + '<td style="'+bordeTd+'">'+esc(f.descripcion)+'</td></tr>';
    }).join("");
    bloqueFung = '<p style="text-indent:1.2cm;margin:12px 0 0">'+esc(typeof P.fungibleIntro==="function"?P.fungibleIntro(d.totalFungibles):(P.fungibleIntro||""))+'</p>'
      + '<table style="width:100%;border-collapse:collapse;margin:10px 0"><thead><tr>'
      + th("CANTIDAD") + th("DESCRIPCIÓN") + '</tr></thead><tbody>'+filasF+'</tbody></table>';
  }
  // Firmas (fijas), en tabla de 2 columnas con divisor
  const firmas = P.firmas||[];
  const celdaFirma = function(f, borde){
    f = f||{};
    return '<td style="width:50%;vertical-align:top;text-align:center;padding:0 14px;font-size:10.5pt'+(borde?';border-left:1px solid #333':'')+'">'
      + '<div style="margin-bottom:2px">'+esc(f.nombre||"")+'</div>'
      + (f.cargo||[]).map(function(c){ return '<div style="font-weight:bold">'+esc(c)+'</div>'; }).join("") + '</td>';
  };
  const tablaFirmas = '<table style="width:100%;border-collapse:collapse;margin-top:70px"><tr>'
    + celdaFirma(firmas[0], false) + celdaFirma(firmas[1], true) + '</tr></table>';
  const pStyle = 'text-indent:1.2cm;margin:9px 0;text-align:justify;line-height:1.5';
  return '<div style="font-family:\'Times New Roman\',serif;font-size:12pt;color:#000">'
    + (P.membreteHTML||"")
    + '<div style="text-align:right;margin:4px 0 12px">Guatemala, '+esc(d.fechaOficio||"")+'</div>'
    + (P.destinatario||"")
    + '<div style="margin:12px 0 2px">'+esc(P.saludo||"")+'</div>'
    + '<p style="'+pStyle+'">'+esc(typeof P.intro==="function"?P.intro(bienes.length):(P.intro||""))+'</p>'
    + tablaAF + bloqueFung
    + '<p style="'+pStyle+'">'+(typeof P.parrafoFinal==="function"?P.parrafoFinal(d):"")+'</p>'
    + '<p style="text-indent:1.2cm;margin:16px 0 0">'+esc(P.despedida||"")+'</p>'
    + tablaFirmas
    + '<div style="margin-top:12px;font-size:10pt">'+esc(P.referencia||"")+'</div>'
    + (P.footerHTML||"")
    + '</div>';
}
function oficioWord(){
  if(oficioSel.size===0){ toast("Marque al menos un bien"); return; }
  const info = _oficioDatos(); if(!info){ toast("Falta la plantilla del oficio"); return; }
  const nombre = "Oficio_egreso_bienes_"+today().replace(/\//g,"-");
  closeMenu();
  if(typeof window.oficioGenerarDocx === "function"){
    toast("Generando oficio…");
    window.oficioGenerarDocx(info).then(function(bytes){
      descargarBlob(new Blob([bytes], {type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"}), nombre+".docx");
      toast("Oficio Word (.docx) descargado ✓");
    }).catch(function(){
      // Respaldo: Word básico en HTML si no se pudo armar el .docx con la plantilla
      oficioWordHTML(info, nombre);
    });
  } else {
    oficioWordHTML(info, nombre);
  }
}
/* Respaldo: genera un .doc (HTML que Word abre) con el membrete reconstruido.
   Se usa solo si falla la generación del .docx oficial. */
function oficioWordHTML(info, nombre){
  const doc = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">'
    + '<head><meta charset="utf-8"><title>Oficio de egreso de bienes</title>'
    + '<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->'
    + '<style>@page{ size:21.6cm 27.9cm; margin:2.2cm 2.5cm; } body{ font-family:"Times New Roman",serif; font-size:12pt; color:#000; }</style>'
    + '</head><body>'+_oficioDoc(info)+'</body></html>';
  const blob = new Blob(['﻿'+doc], {type:"application/msword"});
  descargarBlob(blob, (nombre||"Oficio_egreso_bienes")+".doc");
  toast("Oficio Word descargado ✓ (formato básico)");
}
function descargarBlob(blob, nombre){
  try{
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ document.body.removeChild(a); URL.revokeObjectURL(url); }, 800);
  }catch(e){ toast("No se pudo descargar el archivo"); }
}
function oficioImprimir(){
  if(oficioSel.size===0){ toast("Marque al menos un bien"); return; }
  const info = _oficioDatos(); if(!info){ toast("Falta la plantilla del oficio"); return; }
  const pa = document.getElementById("printArea");
  pa.setAttribute("data-modo","oficio");
  pa.innerHTML = _oficioDoc(info);
  closeMenu();
  setTimeout(function(){ window.print(); }, 80);
}

/* ================= HALLAZGOS ================= */
function openHall(){ mode={view:"hall",tarjetaId:null,filter:"todos",q:""}; resetFiltrosBusqueda(); document.getElementById("search").value=""; render(); window.scrollTo(0,0); }
function renderHall(v){
  const list = Object.values(HALLAZGOS).sort(function(a,b){ return (b.creadoTs||0)-(a.creadoTs||0); });
  let h='<button class="backbtn" onclick="goHome()">‹ Inicio</button>';
  h+='<div style="margin:6px 2px 8px"><div style="font-size:18px;font-weight:800;color:var(--naranja)">'+icon('camera',17,'margin-right:6px')+'Hallazgos</div>'
    +'<div style="font-size:12.5px;color:var(--gris2);margin-top:2px">Bienes encontrados que NO están en ninguna tarjeta.</div></div>';
  h+='<button class="act n" style="margin:4px 0 14px" onclick="newHallazgo()">'+icon('plusCircle',16,'margin-right:6px')+'Agregar bien encontrado</button>';
  if(list.length===0) h+=emptyState('Aún no hay hallazgos anotados');
  else h+=list.map(hallCard).join("");
  v.innerHTML=h; loadThumbs();
}
function hallCard(z){
  return '<div class="item hzitem" id="hz_'+z.id+'">'
    +'<div class="itop"><span class="inv">'+(z.inv?esc(z.inv):"S/N")+'</span>'
    +'<span class="chip c-hz" style="margin-left:8px">HALLAZGO</span></div>'
    +'<div class="desc">'+esc(z.desc)+(z.cant>1?"  ×"+z.cant:"")+'</div>'
    +'<div class="powner">'+(z.resp?"Con: "+esc(z.resp):"")+(z.ubi?" · "+esc(z.ubi):"")+(z.est?" · "+esc(z.est):"")+'</div>'
    +(z.obs?'<div class="powner">Obs: '+esc(z.obs)+'</div>':'')
    +'<div class="tools"><button class="fotobtn" id="fb_H'+z.id+'" onclick="takePhoto(\'H'+z.id+'\')">'+icon('camera',15)+' Foto</button>'
      +'<img class="thumb" id="th_H'+z.id+'" style="display:none" onclick="viewPhoto(\'H'+z.id+'\')">'
      +'<span class="moretog" onclick="editHallazgo(\''+z.id+'\')">✏️ Editar</span>'
      +'<span class="moretog" style="color:var(--rojo)" onclick="delHallazgo(\''+z.id+'\')">'+icon('trash',13)+' Borrar</span></div>'
    +'<div class="stamp">Anotado '+esc(z.f||"")+(z.by?" · "+esc(z.by):"")+'</div>'
  +'</div>';
}
function hfUbic(L){ const el=document.getElementById("hf_ubi"); if(el){ el.value=L; el.focus(); } }
function newHallazgo(inv){ if(!requiereEdicion()) return; hallForm(null, typeof inv==="string"?inv:""); }
function editHallazgo(id){ hallForm(HALLAZGOS[id]||null); }
function hallForm(z, inv){
  window.__hfGuardando = false;
  document.getElementById("sheet").innerHTML =
    '<div class="grip"></div><h3>'+(z?"Editar hallazgo":icon('plusCircle',17,'margin-right:6px')+"Bien encontrado (hallazgo)")+'</h3>'
    +'<div class="fform">'
    +'<label>No. de inventario (si tiene placa)</label><input id="hf_inv" type="text" value="'+esc(z?z.inv:(inv||""))+'" placeholder="Ej. 512345 o vacío">'
    +'<label>Descripción del bien *</label><input id="hf_desc" type="text" value="'+esc(z?z.desc:"")+'" placeholder="Ej. Silla secretarial negra">'
    +'<label>Cantidad</label><input id="hf_cant" type="number" min="1" value="'+(z?z.cant:1)+'">'
    +'<label>¿Con quién / dónde se encontró?</label><input id="hf_resp" type="text" value="'+esc(z?z.resp:"")+'" placeholder="Nombre de la persona o lugar">'
    // Se ofrecen las mismas ubicaciones que el resto de la app, para que los reportes no queden
    // con nombres distintos para el mismo lugar. Igual se puede escribir un detalle libre.
    +'<label>Ubicación física</label>'
    +'<div class="bgrp" style="flex-wrap:wrap;gap:6px;margin-bottom:6px">'
      + LOCS.map(function(L){ return '<button class="btn" style="flex:1 1 45%;font-size:12.5px;padding:9px 6px" onclick="hfUbic(\''+esc(L)+'\')">'+esc(L)+'</button>'; }).join("")
    +'</div>'
    +'<input id="hf_ubi" type="text" value="'+esc(z?z.ubi:"")+'" placeholder="Toque un lugar o escríbalo (ej. Bodega, pasillo 2)">'
    +'<label>Estado físico</label><div class="bgrp estado" id="hf_estwrap">'
      +['BUENO','REGULAR','MALO','PARA BAJA'].map(function(e){ const cl=e==="PARA BAJA"?"baja":e.toLowerCase();
        return '<button class="btn est e-'+cl+' '+((z&&z.est===e)?"sel":"")+'" onclick="hfEst(this,\''+e+'\')">'+(e==="PARA BAJA"?"Baja":e.charAt(0)+e.slice(1).toLowerCase())+'</button>'; }).join("")
    +'</div>'
    +'<label>Observaciones</label><input id="hf_obs" type="text" value="'+esc(z?z.obs:"")+'" placeholder="Ej. sin placa visible">'
    +'</div>'
    +'<button class="act n" onclick="saveHallazgo(\''+(z?z.id:"")+'\')">'+(z?"Guardar cambios":"Guardar hallazgo")+'</button>'
    +'<button class="act q" onclick="closeMenu()">Cancelar</button>';
  window.__hfEst = z?z.est:"";
  showSheet();
}
function hfEst(btn,val){
  const c=document.getElementById("hf_estwrap");
  if(window.__hfEst===val){ window.__hfEst=""; btn.classList.remove("sel"); return; }
  window.__hfEst=val; c.querySelectorAll(".btn").forEach(function(b){b.classList.remove("sel");}); btn.classList.add("sel");
}
function saveHallazgo(id){
  if(!requiereEdicion()) return;
  const g=function(x){return document.getElementById(x).value.trim();};
  const desc=g("hf_desc"); if(!desc){ toast("Escriba la descripción"); return; }
  if(window.__hfGuardando) return;   // un segundo toque no debe crear otro hallazgo igual
  window.__hfGuardando = true;
  const rec = { inv:g("hf_inv"), desc:desc, cant:Math.max(1,parseInt(g("hf_cant")||"1")||1),
    resp:g("hf_resp"), ubi:g("hf_ubi"), est:window.__hfEst||"", obs:g("hf_obs"),
    f: today(), by: META.by||"", creadoTs: Date.now(), foto: (id&&HALLAZGOS[id])?HALLAZGOS[id].foto||0:0 };
  const ref = id ? db.collection("hallazgos").doc(id) : db.collection("hallazgos").doc();
  ref.set(rec,{merge:true}).then(function(){
    closeMenu(); openHall(); toast(id?"Hallazgo actualizado ✓":"Hallazgo guardado ✓");
  }).catch(function(){ window.__hfGuardando = false; toast("No se pudo guardar (revise conexión)"); });
}
function delHallazgo(id){
  if(!requiereEdicion()) return;
  if(!confirm("¿Borrar este hallazgo?")) return;
  fotoDel("H"+id);
  db.collection("hallazgos").doc(id).delete().then(function(){ toast("Borrado"); }).catch(function(){ toast("No se pudo borrar"); });
}

/* ================= NUEVA TOMA (levantar por persona / reasignar) ================= */
/* La toma vivía solo en memoria: si entraba una llamada, se bloqueaba el teléfono o se tocaba otra
   pestaña, se perdía todo lo anotado. Ahora se guarda un borrador en el teléfono con cada cambio y
   se recupera al volver. Las fotos no van en el borrador: ya están en la base de fotos local. */
const TOMA_KEY = "inv_ai_toma_borrador";
function sesTieneAlgo(s){ return !!(s && ((s.persona||"").trim() || s.items.length || s.firmaB64)); }
function sesGuardarBorrador(){
  try{
    if(!curSes || curSes.guardando) return;
    if(!sesTieneAlgo(curSes)){ localStorage.removeItem(TOMA_KEY); return; }
    const c = Object.assign({}, curSes, { fotoB64: undefined, items: curSes.items.map(function(it){ return Object.assign({}, it, {fotoB64: undefined}); }) });
    localStorage.setItem(TOMA_KEY, JSON.stringify(c));
  }catch(e){}
}
function sesOlvidarBorrador(){ try{ localStorage.removeItem(TOMA_KEY); }catch(e){} }
function sesRecuperarBorrador(){
  if(curSes || !puedeEditar()) return;
  try{ const c = JSON.parse(localStorage.getItem(TOMA_KEY)||"null"); if(sesTieneAlgo(c)){ curSes = c; curSes.recuperada = true; } }catch(e){}
}
let _tBorrador = null;
["input","click","change","pointerup"].forEach(function(ev){
  document.getElementById("view").addEventListener(ev, function(){
    if(mode.view!=="ses") return;
    clearTimeout(_tBorrador); _tBorrador = setTimeout(sesGuardarBorrador, 400);
  });
});
document.addEventListener("visibilitychange", function(){ if(document.hidden) sesGuardarBorrador(); });
window.addEventListener("pagehide", sesGuardarBorrador);

function sesVacia(){ return { tipo:"existente", tarjetaId:null, numero:"", persona:"", empleado:"", correo:"", loc:"", foto:0, items:[], firmaB64:null, provisional:false }; }
/* Si hay una toma sin terminar se continúa esa; para empezar otra está "Descartar". */
function newSession(){
  if(!requiereEdicion()) return;
  if(sesTieneAlgo(curSes)) curSes.recuperada = true;
  else { fotoDel("Lses"); curSes = sesVacia(); }
  mode.view="ses"; mode.q=""; resetFiltrosBusqueda(); document.getElementById("search").value=""; render(); window.scrollTo(0,0);
}
/* Volver al inicio no la descarta: queda en "Qué sigue" para continuarla. */
function cancelSession(){
  if(sesTieneAlgo(curSes)) sesGuardarBorrador(); else { curSes = null; sesOlvidarBorrador(); }
  goHome();
}
function sesDescartar(){
  if(!confirm("¿Descartar esta toma? Se perderá lo que anotó en ella (los bienes no cambian).")) return;
  curSes.items.forEach(function(it){ if(it.foto) fotoDel("A"+it.iid); });
  fotoDel("Lses"); sesOlvidarBorrador(); curSes = sesVacia(); render(); window.scrollTo(0,0);
}
function sesSetTipo(t){
  curSes.tipo=t;
  if(t==="nueva"){
    curSes.tarjetaId=null;
    // los precargados pertenecen a una tarjeta concreta; al pasar a "nueva" se retiran
    curSes.items = curSes.items.filter(function(it){ return !it.preexistente; });
  }
  render();
}
function sesAutollenar(){
  if(!curSes || curSes.tipo!=="nueva") return;
  const m = buscarTarjetaPorNombre(curSes.persona);
  if(m){
    if(!curSes.correo) curSes.correo = m.correo||"";
    if(!curSes.empleado) curSes.empleado = m.empleado||"";
    // en una provisional no se toma el número de la tarjeta real de la persona
    if(!curSes.provisional && !curSes.numero && m.numero) curSes.numero = m.numero;
  }
  render();
}
function sesSetLoc(l){ curSes.loc=l; render(); }
function sesSetProvisional(v){ curSes.provisional=!!v; if(v) curSes.numero=""; render(); }
function renderSession(v){
  const s = curSes; if(!s){ goHome(); return; }
  let h = '<div class="sestop"><button class="backbtn" onclick="cancelSession()">‹ Inicio</button>'
    +(sesTieneAlgo(s)?'<span class="moretog" style="color:var(--rojo)" onclick="sesDescartar()">'+icon('trash',13)+' Descartar</span>':'')+'</div>';
  if(s.recuperada) h += '<div class="desasigaviso">'+icon('clock',15)+'<div><b>Toma sin terminar.</b> Aquí está todo lo que llevaba anotado: siga y guárdela.</div></div>';
  h += '<div class="item" style="border-left-color:var(--titulo)"><div class="fform">';
  h += '<label>¿A qué tarjeta pasan estos bienes?</label>';
  h += '<div class="toggle2">'
    + '<div class="tbtn '+(s.tipo==="existente"?"sel":"")+'" onclick="sesSetTipo(\'existente\')">'+icon('refreshCw',15,'margin-right:5px')+'Tarjeta existente</div>'
    + '<div class="tbtn '+(s.tipo==="nueva"?"sel":"")+'" onclick="sesSetTipo(\'nueva\')">'+icon('plusCircle',15,'margin-right:5px')+'Tarjeta nueva</div>'
    + '</div>';
  if(s.tipo==="existente"){
    h += '<button class="tpickbtn" style="margin-top:10px" onclick="openTarjetaPicker()">'
       + (s.tarjetaId ? ('Tarjeta '+esc(s.numero||"(pendiente)")+' — '+esc(TARJETAS[s.tarjetaId]?TARJETAS[s.tarjetaId].responsable:"")) : "Toque para elegir la tarjeta")
       + '<span class="sub">'+(s.tarjetaId? "Puede cambiar el responsable abajo si la persona cambió":"Buscar por número o nombre actual")+'</span></button>';
    if(s.tarjetaId){
      h += '<label>Responsable (el mismo, o elija otro si cambió)</label>'
         + '<input id="sp_persona" value="'+esc(s.persona)+'" oninput="curSes.persona=this.value">'
         + '<button class="act o" style="margin-top:6px" onclick="abrirPersonaPicker()">'+icon('users',15,'margin-right:6px')+'Elegir persona del listado</button>';
    }
  } else {
    h += '<label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-top:6px"><input type="checkbox" '+(s.provisional?"checked":"")+' onchange="sesSetProvisional(this.checked)" style="width:auto"> Tarjeta provisional (aún no tiene número)</label>';
    if(s.provisional){
      h += '<div class="note">Se creará una tarjeta <b>provisional</b> sin número. Cuando tenga el número real, se lo asigna desde la ficha del responsable (botón "Asignar número de tarjeta").</div>';
    } else {
      h += '<label>No. de tarjeta nuevo (déjelo vacío si aún no lo asignan)</label>'
         + '<input id="sp_numero" value="'+esc(s.numero)+'" oninput="curSes.numero=this.value" placeholder="Ej. 40960">';
    }
    h += '<label>Responsable (persona) *</label>'
       + '<input id="sp_persona" value="'+esc(s.persona)+'" oninput="curSes.persona=this.value" onblur="sesAutollenar()" placeholder="Nombre completo">'
       + '<button class="act o" style="margin-top:6px" onclick="abrirPersonaPicker()">'+icon('users',15,'margin-right:6px')+'Elegir persona del listado</button>';
    const coincide = (s.persona && !s.provisional) ? buscarTarjetaPorNombre(s.persona) : null;
    if(coincide) h += '<div class="pill-mail">✓ Ya existe una tarjeta con el nombre exacto "'+esc(coincide.responsable)+'" y sin número asignado — se le agregarán estos bienes ahí (mismo correo, mismo empleado).</div>';
    if(s.provisional && s.persona && buscarTarjetaPorNombre(s.persona)) h += '<div class="note">Esta persona ya tiene otra tarjeta; la provisional se crea <b>aparte</b> y no toca la existente.</div>';
  }
  h += '</div></div>';
  const precargados = s.items.filter(function(it){ return it.preexistente; }).length;
  const labelAdd = precargados
    ? '¿Falta algún bien? Agréguelo por número (nuevo, o que le pasaron de otra persona)'
    : 'Números de bien que tiene esta persona';
  h += '<div class="item"><label style="font-size:12px;color:var(--gris);font-weight:700">'+labelAdd+'</label>'
     + '<div style="display:flex;gap:8px;margin-top:6px"><input id="invin" style="flex:1;padding:12px;border:1.5px solid #E2E6EC;border-radius:10px;font-size:17px;font-weight:700" placeholder="Léalo del bien y escríbalo" onkeydown="if(event.key===\'Enter\'){event.preventDefault();addInv();}">'
          + '<button class="act p" style="margin:0;width:auto;padding:0 18px" onclick="addInv()">Agregar</button></div>'
     + '<button class="act q" style="margin-top:8px" onclick="abrirEscaner({toma:true})">'+icon('scan',17,'margin-right:7px')+'Agregar escaneando las etiquetas</button>'
     + '<div style="font-size:11.5px;color:var(--gris2);margin-top:6px" id="sescount">'+sesResumenTxt()+'</div></div>';
  h += '<div class="sestotal" id="sestotal">'+sesTotalTxt()+'</div>';
  if(s.tarjetaId && precargados){
    h += '<div class="hint" style="margin:2px 2px 8px">Abajo están los bienes de esta tarjeta, ya marcados <b>Aún lo tiene</b>. Cambie a <b>Ya no lo tiene</b> los que la persona ya no tenga.</div>';
  }
  h += '<div id="sesitems">'+s.items.map(sesItemCard).join("")+'</div>';
  const opc = [s.empleado?"empleado":"", s.correo?"correo":"", s.foto?"foto":"", s.firmaB64?"firma":""].filter(Boolean);
  h += '<details class="item sesopc" id="sesopc" '+(s.opcAbierto?"open":"")+' ontoggle="curSes.opcAbierto=this.open; if(this.open) initFirmaPad();">'
     + '<summary>Correo, foto y firma de recibido <small>'+(opc.length?('Listo: '+opc.join(", ")):'Opcional')+'</small></summary><div class="fform">'
     + '<label>No. de empleado</label><input id="sp_emp" value="'+esc(s.empleado)+'" oninput="curSes.empleado=this.value" inputmode="numeric">'
     + '<label>Correo electrónico (para el aviso automático)</label><input id="sp_mail" type="email" value="'+esc(s.correo)+'" oninput="curSes.correo=this.value" placeholder="nombre@igss.gob.gt">'
     + '<div class="tools" style="margin-top:10px"><button class="fotobtn" id="fb_Lses" data-label="Foto de la persona" onclick="takePhoto(\'Lses\')">'+icon('camera',15)+' Foto de la persona</button>'
     + '<img class="thumb" id="th_Lses" style="display:none" onclick="viewPhoto(\'Lses\')"></div>'
     + '<label style="margin-top:10px">Firma de recibido</label>'
     + '<div style="font-size:11.5px;color:var(--gris2);margin-bottom:6px">Si el responsable está presente, que firme aquí como constancia de que recibió los bienes.</div>'
     + '<canvas id="firmaPad" style="width:100%;height:140px;border:1.5px dashed #C7CEDA;border-radius:10px;background:#fff;touch-action:none;cursor:crosshair"></canvas>'
     + '<div style="display:flex;justify-content:space-between;align-items:center;margin-top:6px">'
     + '<span style="font-size:11.5px;color:var(--gris2)" id="firmaEstado">Sin firmar</span>'
     + '<span class="moretog" onclick="limpiarFirma()">Borrar firma</span></div></div></details>';
  h += '<div class="ofbar"><span class="ofbar-n"><span id="sessavecount">'+sesConteo().tiene+'</span> bienes</span>'
     + '<button class="ofbar-go" id="sesguardar" onclick="saveSession()">'+icon('check',16,'margin-right:6px')+'Guardar toma</button></div>';
  v.innerHTML = h; loadThumbs();
  if(s.opcAbierto) setTimeout(initFirmaPad, 50);
}
/* ================= FIRMA DE RECIBIDO (canvas) ================= */
let firmaCtx=null, firmaDibujando=false, firmaTieneTrazo=false;
function initFirmaPad(){
  const cv = document.getElementById("firmaPad"); if(!cv || !curSes) return;
  const rect = cv.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width)), h2 = Math.max(1, Math.round(rect.height));
  cv.width = w*2; cv.height = h2*2;
  firmaCtx = cv.getContext("2d");
  firmaCtx.scale(2,2);
  firmaCtx.fillStyle="#fff"; firmaCtx.fillRect(0,0,w,h2);
  firmaCtx.strokeStyle="#17202e"; firmaCtx.lineWidth=2.2; firmaCtx.lineCap="round"; firmaCtx.lineJoin="round";
  firmaDibujando=false; firmaTieneTrazo=false;
  if(curSes.firmaB64){
    const img=new Image();
    img.onload=function(){ firmaCtx.drawImage(img,0,0,w,h2); };
    img.src="data:image/jpeg;base64,"+curSes.firmaB64;
    firmaTieneTrazo=true;
  }
  actualizarFirmaEstado();
  function pos(e){
    const r=cv.getBoundingClientRect();
    const p = (e.touches&&e.touches[0]) ? e.touches[0] : e;
    return {x:p.clientX-r.left, y:p.clientY-r.top};
  }
  function start(e){ e.preventDefault(); firmaDibujando=true; const p=pos(e); firmaCtx.beginPath(); firmaCtx.moveTo(p.x,p.y); }
  function move(e){ if(!firmaDibujando) return; e.preventDefault(); const p=pos(e); firmaCtx.lineTo(p.x,p.y); firmaCtx.stroke(); firmaTieneTrazo=true; actualizarFirmaEstado(); }
  function end(){ if(!firmaDibujando) return; firmaDibujando=false; guardarFirmaCanvas(); }
  cv.onpointerdown=start; cv.onpointermove=move; cv.onpointerup=end; cv.onpointerleave=end; cv.onpointercancel=end;
}
function actualizarFirmaEstado(){
  const el=document.getElementById("firmaEstado"); if(el) el.textContent = firmaTieneTrazo?"✓ Firmado":"Sin firmar";
}
function guardarFirmaCanvas(){
  if(!curSes || !firmaTieneTrazo) return;
  const cv=document.getElementById("firmaPad"); if(!cv) return;
  curSes.firmaB64 = cv.toDataURL("image/jpeg",0.85).split(",")[1];
}
function limpiarFirma(){
  if(curSes) curSes.firmaB64=null;
  initFirmaPad();
}
function sesConteo(){
  const tiene = curSes.items.filter(function(it){ return it.tiene!==false; }).length;
  return { tiene:tiene, yano:curSes.items.length-tiene, total:curSes.items.length };
}
function sesResumenTxt(){
  const c = sesConteo();
  return c.tiene+' con la persona' + (c.yano? (' · '+c.yano+' ya no') : '');
}
function sesTotalValor(){
  return curSes.items.filter(function(it){ return it.tiene!==false; })
    .reduce(function(a,it){ return a + Number(it.valor||0); }, 0);
}
function sesTotalTxt(){
  const c = sesConteo();
  return 'Total de la tarjeta: '+c.tiene+' bien'+(c.tiene===1?'':'es')+' · '+money(sesTotalValor());
}
function renderSesItems(){
  const c=document.getElementById("sesitems"); if(!c){ render(); return; }
  c.innerHTML = curSes.items.map(sesItemCard).join("");
  const cc=document.getElementById("sescount"); if(cc) cc.textContent=sesResumenTxt();
  const st=document.getElementById("sestotal"); if(st) st.textContent=sesTotalTxt();
  const sc=document.getElementById("sessavecount"); if(sc) sc.textContent=sesConteo().tiene;
  loadThumbs();
}
function openTarjetaPicker(){
  const list = tarjetasActivas().filter(function(t){ return bienesDe(t.id).length > 0; });
  let h = '<div class="grip"></div><h3>Elegir tarjeta existente</h3>'
    + '<div class="fld"><input id="tpq" type="text" placeholder="Buscar por número o nombre…" oninput="filterTpick()" style="width:100%;padding:11px 13px;border:1.5px solid #E2E6EC;border-radius:10px;font-size:16px"></div>'
    + '<div id="tpicklist">' + list.map(tpickRow).join("") + '</div>'
    + '<button class="act o" onclick="closeMenu()">Cancelar</button>';
  document.getElementById("sheet").innerHTML = h;
  showSheet();
  setTimeout(function(){ const q=document.getElementById("tpq"); if(q) q.focus(); },150);
}
function tpickRow(t){
  return '<div class="tlist-item" onclick="pickTarjeta(\''+t.id+'\')"><div><b>'+esc(t.responsable||"(sin nombre)")+'</b>'
    +'<small>Tarjeta '+(t.numero?esc(t.numero):(t.provisional?"provisional":"(pendiente)"))+' · '+esc(t.puesto||"")+'</small></div><span style="color:var(--chev)">›</span></div>';
}
function filterTpick(){
  const q = document.getElementById("tpq").value.toLowerCase();
  const list = tarjetasActivas().filter(function(t){
    return bienesDe(t.id).length > 0 &&
      ((t.numero||"").toLowerCase().indexOf(q)>=0 || (t.responsable||"").toLowerCase().indexOf(q)>=0);
  });
  document.getElementById("tpicklist").innerHTML = list.map(tpickRow).join("") || '<div class="empty">Sin resultados</div>';
}
// Construye un ítem de toma a partir de un bien que la tarjeta YA tiene (precargado).
function sesItemDeBien(b){
  return { iid: "i"+Date.now()+Math.random().toString(36).slice(2,7), codigo: b.codigo,
    desc: b.descripcion||"", valor: b.valor||0, esNuevo:false, estabaPendiente:false,
    origenTarjetaId: b.tarjetaId||null, origenTarjetaNumero: b.tarjetaNumero||"", origenResponsable: b.responsable||"",
    tipoOrig: b.tipo||"INDIVIDUAL", estado: b.estado||"", obs: b.observaciones||"", ubic: b.ubicacion||"",
    preexistente:true, tiene:true, foto:0, fotoUrl: b.fotoUrl||undefined };
}
function pickTarjeta(id){
  const t = TARJETAS[id]; if(!t) return;
  curSes.tarjetaId=id; curSes.numero=t.numero||""; curSes.persona=t.responsable||""; curSes.empleado=t.empleado||""; curSes.correo=t.correo||"";
  // Se cargan abajo todos los bienes que la tarjeta ya tiene, marcados "aún lo tiene", para
  // confirmarlos en vez de teclearlos. Se retiran los precargados de una tarjeta anterior y no
  // se duplica lo que el usuario ya haya agregado a mano.
  curSes.items = curSes.items.filter(function(it){ return !it.preexistente; });
  var yaEn = {}; curSes.items.forEach(function(it){ yaEn[bienDocId(it.codigo)]=true; });
  var pre = bienesDe(id).filter(function(b){ return !yaEn[bienDocId(b.codigo)]; })
    .sort(function(a,b){ return (a.codigo||"").localeCompare(b.codigo||""); })
    .map(sesItemDeBien);
  curSes.items = pre.concat(curSes.items);
  closeMenu(); render();
}

/* ---------- Elegir persona del listado (evita reescribir el nombre) ---------- */
function _sinAcentos(s){ return String(s==null?"":s).toLowerCase().normalize("NFD").replace(new RegExp("[\u0300-\u036f]","g"),""); }
function personasParaElegir(){
  const mapa = {};
  if(typeof listaPersonal==="function"){
    listaPersonal().forEach(function(p){ const k=norm(p.nombre); if(k) mapa[k]={nombre:p.nombre, empleado:p.empleado||"", correo:p.correo||""}; });
  }
  Object.values(TARJETAS).forEach(function(t){
    if(t.activa===false) return; const k=norm(t.responsable); if(!k) return;
    if(!mapa[k]) mapa[k]={nombre:t.responsable, empleado:t.empleado||"", correo:t.correo||""};
    else { if(!mapa[k].empleado) mapa[k].empleado=t.empleado||""; if(!mapa[k].correo) mapa[k].correo=t.correo||""; }
  });
  return Object.keys(mapa).map(function(k){ return mapa[k]; }).sort(function(a,b){ return (a.nombre||"").localeCompare(b.nombre||""); });
}
function abrirPersonaPicker(){
  if(typeof asegurarPersonal==="function"){ asegurarPersonal(_pintarPersonaPicker); } else { _pintarPersonaPicker(); }
}
function _pintarPersonaPicker(){
  const lista = personasParaElegir();
  window.__ppVista = lista;
  const h = '<div class="grip"></div><h3>Elegir persona</h3>'
    + '<div class="note">Elija a la persona del listado para no reescribir el nombre y evitar duplicados. Si no está, cierre y escríbalo a mano.</div>'
    + '<div class="fld"><input id="ppq" type="text" placeholder="Buscar por nombre o No. de empleado…" oninput="filterPersonaPick()" style="width:100%;padding:11px 13px;border:1.5px solid var(--linea);border-radius:10px;font-size:16px"></div>'
    + '<div id="ppicklist">' + (lista.length? lista.map(ppickRow).join("") : '<div class="empty">No hay personal cargado todavía</div>') + '</div>'
    + '<button class="act o" onclick="closeMenu()">Cancelar</button>';
  document.getElementById("sheet").innerHTML = h; showSheet();
  setTimeout(function(){ const q=document.getElementById("ppq"); if(q) q.focus(); }, 150);
}
function ppickRow(p, i){
  return '<div class="tlist-item" onclick="pickPersona('+i+')"><div><b>'+esc(p.nombre)+'</b>'
    + '<small>'+(p.empleado?('No. '+esc(p.empleado)):'sin No. de empleado')+(p.correo?(' · '+esc(p.correo)):'')+'</small></div><span style="color:var(--chev)">›</span></div>';
}
function filterPersonaPick(){
  const q = _sinAcentos(document.getElementById("ppq").value);
  const f = (window.__ppVista||[]).filter(function(p){ return !q || _sinAcentos(p.nombre).indexOf(q)>=0 || _sinAcentos(p.empleado).indexOf(q)>=0; });
  window.__ppFiltrada = f;
  document.getElementById("ppicklist").innerHTML = f.length ? f.map(ppickRow).join("") : '<div class="empty">Sin resultados</div>';
}
function pickPersona(i){
  const fuente = (document.getElementById("ppq") && document.getElementById("ppq").value) ? (window.__ppFiltrada||[]) : (window.__ppVista||[]);
  const p = fuente[i]; if(!p || !curSes) return;
  curSes.persona = p.nombre;
  if(p.empleado) curSes.empleado = p.empleado;
  if(p.correo)   curSes.correo   = p.correo;
  closeMenu(); render();
}

/* ---------- Asignar el número real a una tarjeta provisional ---------- */
function asignarNumeroTarjeta(id){
  if(!requiereEdicion()) return;
  const t = TARJETAS[id]; if(!t) return;
  pedirTexto("Asignar número de tarjeta", "Escriba el número real de la tarjeta de responsabilidad de "+(t.responsable||"esta persona")+".", t.numero||"", "text", function(val){
    const num = (val||"").trim(); if(!num) return;
    const batch = loteLargo();
    batch.set(db.collection("tarjetas").doc(id), { numero:num, provisional:false, actualizada: firebase.firestore.FieldValue.serverTimestamp() }, {merge:true});
    bienesDe(id).forEach(function(b){ batch.update(db.collection("bienes").doc(b.id), { tarjetaNumero:num }); });
    batch.commit().then(function(){ toast("Número de tarjeta asignado ✓"); }).catch(function(){ toast("No se pudo guardar (revise conexión)"); });
  });
}

function buscarBienPorCodigoOSiges(raw){
  const cn = bienDocId(raw);
  if(BIENES[cn]) return BIENES[cn];
  const n = norm(raw);
  return Object.values(BIENES).find(function(b){ return b.codigoSiges && norm(b.codigoSiges)===n; }) || null;
}
/* Agrega un bien a la toma por su número. La usan el campo de texto y el escáner. */
function addInv(){
  const el = document.getElementById("invin"); const raw = (el?el.value:"").trim(); if(!raw) return;
  sesAgregar(raw);
  el.value=""; el.focus();
}
function sesAgregar(raw){
  const enBaja = BAJAS[bienDocId(raw)];
  if(enBaja){
    toast('El bien '+enBaja.codigo+' está dado de BAJA ('+(enBaja.bajaDocumento||"baja autorizada")+'). No se agrega.');
    return;
  }
  const existing = buscarBienPorCodigoOSiges(raw);
  const cn = existing ? existing.id : bienDocId(raw);
  if(curSes.items.some(function(it){ return bienDocId(it.codigo)===cn; })){
    toast("Ese bien ya está en la lista de esta toma");
    return;
  }
  const item = { iid: "i"+Date.now()+Math.random().toString(36).slice(2,6), codigo: existing? existing.codigo : raw,
    desc: existing? existing.descripcion : "", valor: existing? existing.valor:0,
    esNuevo: !existing,
    estabaPendiente: !!(existing && !existing.tarjetaId),
    origenTarjetaId: existing? existing.tarjetaId : null,
    origenTarjetaNumero: existing? existing.tarjetaNumero : "",
    origenResponsable: existing? existing.responsable : "",
    tipoOrig: existing? existing.tipo : "INDIVIDUAL",
    estado: existing? (existing.estado||"") : "",
    obs: existing? (existing.observaciones||"") : "",
    ubic: existing? (existing.ubicacion||"") : "",
    foto:0 };
  curSes.items.unshift(item);
  renderSesItems(); sesGuardarBorrador();
  // El bien ya es el mismo bien físico: si ya tenía foto guardada, se trae para que no se pierda al reasignarlo
  if(existing && existing.fotoBien){
    fotoGet("B"+existing.id).then(function(r){
      if(!r) return;
      return fotoPut({k:"A"+item.iid, b64:r.b64, name:r.name, ts:Date.now()}).then(function(){
        item.foto = 1; item.fotoB64 = r.b64; item.fotoName = r.name;
        if(existing.fotoUrl) item.fotoUrl = existing.fotoUrl;
        renderSesItems();
      });
    }).catch(function(){});
  }
}
function sesItemCard(it){
  const yaNo = it.preexistente && it.tiene===false;
  let badge;
  if(it.esNuevo){ badge='<span class="chip c-hz">NUEVO · no está en el sistema</span>'; }
  else if(it.estabaPendiente){ badge='<span class="chip c-ind">PENDIENTE · se asigna ahora por primera vez</span>'; }
  else if(it.preexistente){ badge='<span class="chip c-ind">Ya en esta tarjeta</span>'; }
  else {
    let esTraslado;
    if(curSes.tipo==="nueva"){ esTraslado = true; }
    else { esTraslado = it.origenTarjetaId !== curSes.tarjetaId; }
    badge = '<span class="chip '+(esTraslado?"c-dup":"c-ind")+'">'+(esTraslado?"TRASLADO":"YA ESTABA AQUÍ")+'</span>'
      + '<div class="powner">Estaba cargado a: '+esc(it.origenResponsable||"—")+' (Tarj. '+esc(it.origenTarjetaNumero||"—")+')</div>';
  }
  // Bienes precargados: interruptor "Aún lo tiene / Ya no lo tiene".
  const toggle = it.preexistente
    ? '<div class="bgrp tienetog">'
        +'<button class="btn b-si '+(!yaNo?"sel":"")+'" onclick="sesItemTiene(\''+it.iid+'\',true)">'+icon('check',15)+' Aún lo tiene</button>'
        +'<button class="btn b-no '+(yaNo?"sel":"")+'" onclick="sesItemTiene(\''+it.iid+'\',false)">'+icon('x',15)+' Ya no lo tiene</button>'
      +'</div>'
    : '';
  // Cuerpo (estado, foto, observación) solo si el bien se queda con la persona.
  let cuerpo;
  if(yaNo){
    cuerpo = '<div class="abaviso" style="margin-top:8px">'+icon('logOut',13,'margin-right:4px')
      +'Al guardar pasará a <b>Pendientes de asignar</b> (o queda con quien ya lo tenga registrado).</div>';
  } else {
    cuerpo = '<div class="bgrp estado">'
      +['BUENO','REGULAR','MALO','PARA BAJA'].map(function(e){ const cl=e==="PARA BAJA"?"baja":e.toLowerCase();
        return '<button class="btn est e-'+cl+' '+(it.estado===e?"sel":"")+'" onclick="sesItemEstado(\''+it.iid+'\',\''+e+'\')">'+(e==="PARA BAJA"?"Baja":e.charAt(0)+e.slice(1).toLowerCase())+'</button>'; }).join("")
    +'</div>'
    +'<div class="tools"><button class="fotobtn" id="fb_A'+it.iid+'" onclick="takePhoto(\'A'+it.iid+'\')">'+icon('camera',15)+' Foto</button>'
      +'<img class="thumb" id="th_A'+it.iid+'" style="display:none" onclick="viewPhoto(\'A'+it.iid+'\')">'
       +(it.fotoUrl?'<a class="drivefoto" href="'+it.fotoUrl+'" target="_blank" rel="noopener"><img class="dthumb" src="'+driveThumbUrl(it.fotoUrl)+'" loading="lazy" alt="foto">🖼️ Ver foto</a>':'')
      +(it.preexistente?'':'<span class="moretog" style="color:var(--rojo)" onclick="delSesItem(\''+it.iid+'\')">'+icon('trash',13)+' Quitar</span>')
    +'</div>'
    +'<div class="extra open" style="margin-top:8px">'
      +'<label>Ubicación física</label>'+ubicBotones(it.ubic,'sesItemUbic',it.iid)
      +'<label>Observación</label><input type="text" value="'+esc(it.obs||"")+'" oninput="sesItemObs(\''+it.iid+'\',this.value)" placeholder="Observación (opcional)">'
    +'</div>';
  }
  return '<div class="item'+(yaNo?' yano':'')+'" style="border-left-color:'+(it.esNuevo?"#B5651D":(yaNo?"#B23B3B":"#1F3864"))+'">'
    +'<div class="itop"><span class="inv">'+esc(it.codigo)+'</span></div>'
    +'<div class="ochips">'+badge+'</div>'
    +(it.esNuevo
      ? '<input type="text" value="'+esc(it.desc||"")+'" oninput="sesItemDesc(\''+it.iid+'\',this.value)" placeholder="Descripción del bien *" style="width:100%;padding:9px 11px;border:1.4px solid #E2E6EC;border-radius:9px;font-size:14px;margin:4px 0 2px">'
      : (it.desc?'<div class="desc">'+esc(it.desc)+'</div>':''))
    +toggle
    +cuerpo
  +'</div>';
}
function sesItemTiene(iid,val){ const it=curSes.items.find(function(x){return x.iid===iid;}); if(!it) return; it.tiene = (val!==false); renderSesItems(); }
function sesItemEstado(iid,val){ const it=curSes.items.find(function(x){return x.iid===iid;}); if(!it) return; it.estado = it.estado===val?"":val; renderSesItems(); }
function sesItemObs(iid,val){ const it=curSes.items.find(function(x){return x.iid===iid;}); if(it) it.obs=val; }
function sesItemUbic(iid,val){ const it=curSes.items.find(function(x){return x.iid===iid;}); if(!it) return; it.ubic = (it.ubic===val? "" : val); renderSesItems(); }
function sesItemDesc(iid,val){ const it=curSes.items.find(function(x){return x.iid===iid;}); if(it) it.desc=val; }
function delSesItem(iid){ curSes.items = curSes.items.filter(function(x){return x.iid!==iid;}); fotoDel("A"+iid); renderSesItems(); }
function tarjetaDocId(numero){ return (numero && String(numero).trim()) ? bienDocId(numero) : null; }
function buscarTarjetaPorNombre(nombre){
  const n = norm(nombre);
  if(!n) return null;
  return Object.values(TARJETAS).find(function(t){ return t.activa!==false && norm(t.responsable)===n; }) || null;
}
/* A qué tarjeta van los bienes de la toma y qué se le escribe. No guarda nada por su cuenta: la
   tarjeta y sus bienes se guardan juntos, para que no pueda quedar una sin los otros. */
function tarjetaDestino(s){
  const sello = firebase.firestore.FieldValue.serverTimestamp();
  if(s.tipo==="existente" && s.tarjetaId){
    return { id:s.tarjetaId, numero:s.numero||"", data:{ responsable:s.persona, empleado:s.empleado||"", correo:s.correo||"", actualizada:sello } };
  }
  const nueva = { responsable:s.persona, empleado:s.empleado||"", correo:s.correo||"", puesto:"", tipo:"INDIVIDUAL", activa:true, creada:sello, actualizada:sello };
  // Provisional explícita: SIEMPRE una tarjeta aparte, aunque la persona ya tenga otra.
  // Se usa un id único para no pisar ninguna tarjeta existente (ni la real ni otra provisional).
  if(s.provisional) return { id:"PROV_"+bienDocId(s.persona)+"_"+Date.now(), numero:"", data:Object.assign(nueva, {numero:"", provisional:true}) };
  let id = tarjetaDocId(s.numero), numero = s.numero||"";
  if(!id){
    const previa = buscarTarjetaPorNombre(s.persona);
    if(previa){ id = previa.id; numero = previa.numero||""; }
    else id = "PEND_"+bienDocId(s.persona);
  }
  return { id:id, numero:numero, data:Object.assign(nueva, {numero:numero, provisional:!numero}) };
}
function saveSession(){
  if(!requiereEdicion()) return;
  const s = curSes;
  if(!s.persona || !s.persona.trim()){ toast("Escriba el nombre del responsable"); return; }
  if(s.items.length===0){ toast("Agregue al menos un número de bien"); return; }
  if(s.guardando) return;   // un segundo toque no debe guardar la misma toma dos veces
  s.guardando = true;
  const btn = document.getElementById("sesguardar"); if(btn){ btn.disabled = true; btn.textContent = "Guardando…"; }
  const dest = tarjetaDestino(s);
  const batch = loteLargo();
  const nowTxt = today();
  const fotos = [];   // fotos tomadas en esta toma: pasan a la llave del bien y se suben a Drive
  batch.set(db.collection("tarjetas").doc(dest.id), dest.data, {merge:true});
  if(s.firmaB64){
    batch.set(db.collection("tarjetas").doc(dest.id), {firmaRecibida:true, firmaFecha:nowTxt, firmaPersona:s.persona}, {merge:true});
  }
  s.items.forEach(function(it){
    const cn = bienDocId(it.codigo);
    const ref = db.collection("bienes").doc(cn);
    // "Ya no lo tiene": si el bien sigue en ESTA tarjeta, se suelta a Pendientes de asignar
    // (guardando de quién era). Si ya lo tiene otra persona (lo trasladaron), se respeta.
    if(it.preexistente && it.tiene===false){
      const actual = BIENES[cn];
      if(actual && actual.tarjetaId === dest.id){
        batch.set(ref, {
          tarjetaId:null, tarjetaNumero:"", responsable:"", existe:"",
          tarjetaAnteriorNumero: actual.tarjetaNumero||dest.numero||"",
          responsableAnterior: actual.responsable||s.persona||"",
          actualizado: firebase.firestore.FieldValue.serverTimestamp()
        }, {merge:true});
        const movRefD = db.collection("movimientos").doc();
        batch.set(movRefD, {
          codigo: it.codigo, tipoMovimiento:"DESCARGADO",
          tarjetaAnteriorNumero: actual.tarjetaNumero||dest.numero||"", responsableAnterior: actual.responsable||s.persona||"",
          tarjetaNuevaNumero:"", responsableNuevo:"",
          estado: actual.estado||"", ubicacion: actual.ubicacion||"", observaciones: it.obs||"Ya no lo tenía en la toma física",
          fecha: firebase.firestore.FieldValue.serverTimestamp(), fechaTxt: nowTxt, capturadoPor: META.by||"", cuenta: miCuenta()
        });
      }
      // si ya está con otra persona o en pendientes, no se toca (queda vinculado a quien lo tenga)
      return;
    }
    const huboTraslado = !it.esNuevo && it.origenTarjetaId && it.origenTarjetaId!==dest.id;
    const tieneFoto = !!(it.fotoB64 || it.foto);
    const datosBien = {
      codigo: it.codigo, descripcion: it.desc||it.codigo, valor: it.valor||0,
      tarjetaId: dest.id, tarjetaNumero: dest.numero||"", responsable: s.persona,
      tipo: it.esNuevo? "INDIVIDUAL": (it.tipoOrig||"INDIVIDUAL"),
      estado: it.estado||"", existe: "SÍ",
      fechaVerificacion: nowTxt, verificadoPor: META.by||"",
      esNuevo: !!it.esNuevo, observaciones: it.obs||"", notaDuplicado: "",
      tarjetaAnteriorNumero: huboTraslado? (it.origenTarjetaNumero||"") : "",
      responsableAnterior: huboTraslado? (it.origenResponsable||"") : "",
      actualizado: firebase.firestore.FieldValue.serverTimestamp()
    };
    if(it.ubic) datosBien.ubicacion = it.ubic;   // ubicación elegida en la toma
    if(tieneFoto) datosBien.fotoBien = 1;
    if(it.fotoUrl) datosBien.fotoUrl = it.fotoUrl;
    batch.set(ref, datosBien, {merge:true});
    const movRef = db.collection("movimientos").doc();
    batch.set(movRef, {
      // Un bien que ya estaba en esta tarjeta no cambió de manos: es una verificación, no un traslado.
      codigo: it.codigo, tipoMovimiento: it.esNuevo ? "HALLAZGO_ASIGNADO" : (it.origenTarjetaId===dest.id ? "VERIFICACION" : "REASIGNACION"),
      existe: "SÍ",
      tarjetaAnteriorNumero: it.origenTarjetaNumero||"", responsableAnterior: it.origenResponsable||"",
      tarjetaNuevaNumero: dest.numero||"", responsableNuevo: s.persona,
      estado: it.estado||"", ubicacion: it.ubic || (BIENES[cn]&&BIENES[cn].ubicacion)||"", observaciones: it.obs||"",
      fecha: firebase.firestore.FieldValue.serverTimestamp(), fechaTxt: nowTxt, capturadoPor: META.by||"", cuenta: miCuenta()
    });
    if(tieneFoto) fotos.push({cn:cn, it:it, nombre: it.fotoName||("BIEN_"+sanit(it.codigo)+".jpg")});
  });
  batch.commit().then(function(){
    // La foto deja la llave temporal de la toma y pasa a la del bien; la cola la sube a Drive.
    fotos.forEach(function(f){
      (f.it.fotoB64 ? Promise.resolve({b64:f.it.fotoB64}) : fotoGet("A"+f.it.iid)).then(function(r){
        if(!r) return;
        return fotoPut({k:"B"+f.cn, b64:r.b64, name:f.nombre, ts:Date.now()}).then(function(){
          fotoDel("A"+f.it.iid);
          if(!f.it.fotoUrl) colaFoto("B"+f.cn, f.nombre);
        });
      }).catch(function(){});
    });
    if(s.firmaB64){
      const nombreFirma = "FIRMA_"+sanit(s.persona)+"_"+dest.id+".jpg";
      fotoPut({k:"S"+dest.id, b64:s.firmaB64, name:nombreFirma, ts:Date.now()}).then(function(){ colaFoto("S"+dest.id, nombreFirma); }).catch(function(){});
    }
    curSes = null; sesOlvidarBorrador();
    toast("Toma guardada ✓ ("+s.items.length+" bienes)"+(navigator.onLine===false?" — se sube al volver la señal":""));
    goHome();
    notificarPersona(s, dest.numero||"");
  }).catch(function(e){
    s.guardando = false;
    if(btn){ btn.disabled = false; btn.textContent = "Guardar toma"; }
    toast("No se pudo guardar: "+(e.message||e));
  });
}
function notificarPersona(s, numeroReal){
  if(!s || !s.correo){ return Promise.resolve(); }
  if(!META.gsUrl){ toast("⚠️ Bienes guardados, pero falta configurar Apps Script para enviar el correo (menú ☰)"); return Promise.resolve(); }
  const itemsMail = s.items.map(function(it){
    return { codigo: it.codigo, desc: it.desc||"", valor: Number(it.valor||0), estado: it.estado||"", fotoUrl: it.fotoUrl||"" };
  });
  const detalle = s.items.map(function(it){
    return "• "+it.codigo+(it.desc?(" — "+it.desc):"")+(it.valor?(" — Q"+Number(it.valor).toLocaleString("es-GT",{minimumFractionDigits:2})):"")
      +(it.estado?(" — Estado: "+it.estado):"");
  }).join("\n");
  // Recolectar fotos: preferir el b64 en memoria (tomado en esta sesión); si no, leer de IndexedDB
  const fotoPromesas = [];
  s.items.forEach(function(it){
    if(it.fotoB64){ fotoPromesas.push(Promise.resolve({name: it.fotoName||("BIEN_"+it.codigo+".jpg"), b64: it.fotoB64})); }
    else if(it.foto){ fotoPromesas.push(fotoGet("A"+it.iid).then(function(r){ return r || fotoGet("B"+bienDocId(it.codigo)); }).then(function(r){ return r?{name:r.name,b64:r.b64}:null; }).catch(function(){return null;})); }
  });
  if(s.fotoB64){ fotoPromesas.push(Promise.resolve({name: s.fotoName||"PERSONA.jpg", b64: s.fotoB64})); }
  else if(s.foto){ fotoPromesas.push(fotoGet("Lses").then(function(r){ return r?{name:r.name,b64:r.b64}:null; }).catch(function(){return null;})); }
  if(s.firmaB64){ fotoPromesas.push(Promise.resolve({name: "FIRMA_"+sanit(s.persona)+".jpg", b64: s.firmaB64})); }
  const conFoto = fotoPromesas.length;
  return Promise.all(fotoPromesas).then(function(fotos){
    const payload = { type:"notificar", correo:s.correo, persona:s.persona, tarjeta:numeroReal||"(pendiente)",
      ubicacion:(s.items.find(function(it){return it.ubic;})||{}).ubic||s.loc||"", fecha: today(), capturadoPor: META.by||"", detalle: detalle, items: itemsMail,
      fotos: fotos.filter(Boolean) };
    if(navigator.onLine===false){ colaCorreo(payload); toast("Sin señal: el correo a "+s.correo+" saldrá al volver la conexión"); return null; }
    return fetch(META.gsUrl, {method:"POST", body: JSON.stringify(payload)}).catch(function(){ colaCorreo(payload); return null; });
  }).then(function(r){
    if(!r) return null;
    return r.json().catch(function(){ return null; });
  }).then(function(j){
    if(j && j.ok===false){ toast("⚠️ Los bienes SÍ se guardaron, pero Apps Script no pudo enviar el correo: "+(j.error||"error desconocido")); return; }
    if(!j) return;
    toast("✉️ Correo enviado a "+s.correo+(conFoto?" con "+conFoto+" foto(s)":""));
  }).catch(function(e){
    toast("⚠️ Los bienes SÍ se guardaron, pero el correo no se pudo enviar (revise conexión/Apps Script)");
  });
}

/* ================= FOTOS (cámara + IndexedDB) ================= */
let idb=null;
function openIDB(){ return new Promise(function(res,rej){
  if(idb) return res(idb);
  const rq = indexedDB.open("inv_fotos_ai_v3",1);
  rq.onupgradeneeded=function(e){ e.target.result.createObjectStore("fotos",{keyPath:"k"}); };
  rq.onsuccess=function(e){ idb=e.target.result; res(idb); };
  rq.onerror=function(e){ rej(e); };
});}
/* Las fotos se recuerdan en memoria: cada dibujado de una lista consultaba la base de fotos
   una vez por bien (una transacción por tarjeta, en cada dibujado). Al escribir o al
   sincronizar eso se repetía sin necesidad. El recuerdo se actualiza al guardar o borrar. */
const _fotoCache = new Map();
const _FOTO_CACHE_MAX = 60; // las fotos pesan; se recuerdan solo las últimas usadas
function _fotoCacheSet(k, r){
  if(_fotoCache.has(k)) _fotoCache.delete(k);   // reinsertar la deja como la más reciente
  _fotoCache.set(k, r);
  while(_fotoCache.size > _FOTO_CACHE_MAX){
    _fotoCache.delete(_fotoCache.keys().next().value); // sale la más antigua
  }
}
function fotoPut(rec){ return openIDB().then(function(d2){ return new Promise(function(res,rej){
  const tx=d2.transaction("fotos","readwrite"); tx.objectStore("fotos").put(rec);
  tx.oncomplete=function(){ _fotoCacheSet(rec.k, rec); res(); }; tx.onerror=rej; }); }); }
function fotoGet(k){
  if(_fotoCache.has(k)){
    const r = _fotoCache.get(k);
    _fotoCacheSet(k, r); // marcarla como recién usada
    return Promise.resolve(r);
  }
  return openIDB().then(function(d2){ return new Promise(function(res,rej){
    const rq=d2.transaction("fotos").objectStore("fotos").get(k);
    rq.onsuccess=function(){ const r=rq.result||null; _fotoCacheSet(k,r); res(r); }; rq.onerror=rej; }); });
}
function fotoDel(k){ return openIDB().then(function(d2){ return new Promise(function(res,rej){
  const tx=d2.transaction("fotos","readwrite"); tx.objectStore("fotos").delete(k);
  tx.oncomplete=function(){ _fotoCacheSet(k, null); res(); }; tx.onerror=rej; }); }); }
let camTarget=null;
function takePhoto(k){ if(!requiereEdicion()) return; camTarget=k; const c=document.getElementById("camin"); c.value=""; c.click(); }
document.getElementById("camin").addEventListener("change", function(){
  const f=this.files&&this.files[0]; if(!f||!camTarget) return;
  const tgt = camTarget;
  compressImage(f,function(b64){
    const name = fotoName(tgt);
    // Guardar el b64 en memoria para que el correo no dependa de releer IndexedDB
    if(tgt[0]==="A" && curSes){ const it=curSes.items.find(function(x){return x.iid===tgt.slice(1);}); if(it){ it.fotoB64=b64; it.fotoName=name; } }
    else if(tgt==="Lses" && curSes){ curSes.fotoB64=b64; curSes.fotoName=name; }
    fotoPut({k:tgt,b64:b64,name:name,ts:Date.now()}).then(function(){
      marcarFotoFlag(tgt);
      toast("Foto guardada ✓"); refreshFotoUI(tgt);
      // La de un bien o hallazgo va a la cola (js/envios.js), que reintenta hasta subirla.
      if(tgt[0]==="B" || tgt[0]==="H") colaFoto(tgt, name);
      else subirFoto(name,b64).then(function(url){
        if(!url || !curSes) return;
        if(tgt==="Lses") curSes.fotoUrl = url;
        else { const it=curSes.items.find(function(x){return x.iid===tgt.slice(1);}); if(it) it.fotoUrl=url; }
      });
    }).catch(function(){ toast("No se pudo guardar la foto"); });
  });
});

/* ================= IMPORTAR BIENES NUEVOS DESDE EXCEL ================= */
document.getElementById("excelin").addEventListener("change", function(){
  const f = this.files && this.files[0]; const self=this; if(!f) return;
  toast("Leyendo archivo…");
  const rd = new FileReader();
  rd.onload = function(e){
    try{
      const wb = XLSX.read(e.target.result, {type:"array", cellDates:true});
      // El reporte oficial del AS-400 no es una lista de bienes nuevos: importarlo aquí crearía
      // registros con el número de fila. Se ofrece la sincronización, que es lo que corresponde.
      if(typeof esReporteAS400==="function" && esReporteAS400(wb)){
        self.value="";
        if(confirm("Este archivo es el reporte oficial del AS-400.\n\nNo se importa como bienes nuevos. ¿Desea abrir la Sincronización con AS-400 (asigna No. SICOIN y responsable oficial sin tocar el avance)?")) syncAS400DesdeLibro(wb, f.name);
        return;
      }
      const elegida = elegirMejorHoja(wb);
      if(!elegida){ toast("No encontré una hoja con una columna de No. de Inventario reconocible."); return; }
      procesarFilasImportadas(elegida.rows, elegida.nombre, wb.SheetNames.length);
    }catch(err){ toast("No se pudo leer el archivo: "+(err.message||err)); }
    self.value="";
  };
  rd.readAsArrayBuffer(f);
});
function elegirMejorHoja(wb){
  let mejor = null;
  wb.SheetNames.forEach(function(nombre){
    const ws = wb.Sheets[nombre];
    const rows = XLSX.utils.sheet_to_json(ws, {defval:""});
    if(!rows.length) return;
    const {colCod} = leerColumnas(rows);
    if(!colCod) return;
    const validas = rows.filter(function(r){ return esCodigoValido(r[colCod]); }).length;
    if(!mejor || validas > mejor.validas){ mejor = {nombre:nombre, rows:rows, validas:validas}; }
  });
  return mejor;
}
function esCodigoValido(v){
  const s = String(v==null?"":v).trim();
  if(!s) return false;
  if(s.length>20) return false;
  if((s.match(/ /g)||[]).length>1) return false;
  return true;
}
function hallarColumna(row, claves){
  const keys = Object.keys(row);
  for(let i=0;i<keys.length;i++){
    const kn = keys[i].toUpperCase().trim();
    for(let j=0;j<claves.length;j++){ if(kn===claves[j]) return keys[i]; }
  }
  for(let i=0;i<keys.length;i++){
    const kn = keys[i].toUpperCase();
    for(let j=0;j<claves.length;j++){ if(claves[j].length>=4 && kn.indexOf(claves[j])>=0) return keys[i]; }
  }
  return null;
}
/* Fecha de compra desde Excel: si la celda es una fecha real la vuelve DD/MM/AAAA;
   si es texto la deja como está. */
function _fechaCompraImport(v){
  if(v instanceof Date && !isNaN(v)){ return String(v.getDate()).padStart(2,"0")+"/"+String(v.getMonth()+1).padStart(2,"0")+"/"+v.getFullYear(); }
  return String(v==null?"":v).trim();
}
function leerColumnas(rows){
  const first = rows[0];
  const colCod = hallarColumna(first, ["NO_BIEN","INVENTARIO","CÓDIGO","CODIGO","NO."]);
  const colDesc = hallarColumna(first, ["DESCRIPCION","DESCRIP"]);
  const colVal = hallarColumna(first, ["MONTO","VALOR","PRECIO","COSTO"]);
  const colNombre = hallarColumna(first, ["NOMBRE"]);
  const colTarjeta = hallarColumna(first, ["TARJETA"]);
  const colSiges = hallarColumna(first, ["BIESIC","NO. SICOIN","SICOIN","SIGES"]);
  const colMarca = hallarColumna(first, ["MARCA"]);
  const colModelo = hallarColumna(first, ["MODELO"]);
  const colSerie = hallarColumna(first, ["SERIE"]);
  const colFecha = hallarColumna(first, ["FECHA DE COMPRA","FECHA COMPRA","ADQUISICION","ADQUISICIÓN","COMPRA"]);
  return {colCod, colDesc, colVal, colNombre, colTarjeta, colSiges, colMarca, colModelo, colSerie, colFecha};
}
function procesarFilasImportadas(rows, nombreHoja, totalHojas){
  if(!rows.length){ toast("El archivo no tiene filas de datos"); return; }
  const {colCod, colDesc, colVal, colSiges, colMarca, colModelo, colSerie, colFecha} = leerColumnas(rows);
  if(!colCod){ toast("No encontré una columna de No. de Inventario en el archivo"); return; }
  const nuevos = []; let vacios=0, existentes=0, invalidos=0;
  const vistos = {};
  rows.forEach(function(r){
    const cod = String(r[colCod]==null?"":r[colCod]).trim();
    if(!cod){ vacios++; return; }
    if(!esCodigoValido(cod)){ invalidos++; return; }
    const id = bienDocId(cod);
    if(vistos[id]) return; vistos[id]=1;
    if(BIENES[id] || BAJAS[id]){ existentes++; return; }
    nuevos.push({ id:id, codigo:cod,
      codigoSiges: colSiges? String(r[colSiges]==null?"":r[colSiges]).trim() : "",
      descripcion: colDesc? String(r[colDesc]==null?"":r[colDesc]).trim() : "",
      valor: colVal? (Number(r[colVal])||0) : 0,
      marca: colMarca? String(r[colMarca]==null?"":r[colMarca]).trim() : "",
      modelo: colModelo? String(r[colModelo]==null?"":r[colModelo]).trim() : "",
      serie: colSerie? String(r[colSerie]==null?"":r[colSerie]).trim() : "",
      fechaCompra: colFecha? _fechaCompraImport(r[colFecha]) : "" });
  });
  if(nuevos.length===0){ toast("No hay bienes nuevos para importar (¿ya estaban todos en el sistema?)"); return; }
  document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>Confirmar importación</h3>'
    +(totalHojas>1?'<div class="note">Se leyó la hoja "<b>'+esc(nombreHoja)+'</b>" (el archivo tiene '+totalHojas+' hojas).</div>':'')
    +'<div class="note">Se importarán <b>'+nuevos.length+'</b> bien(es) nuevo(s), pendientes de asignar.'
    +(existentes?('<br>'+existentes+' número(s) ya existían en el sistema y se omiten (no se sobrescriben).'):'')
    +(vacios?('<br>'+vacios+' fila(s) sin número de inventario, se omiten.'):'')
    +(invalidos?('<br>'+invalidos+' fila(s) con un valor que no parece número de inventario, se omiten.'):'')+'</div>'
    +'<div style="max-height:220px;overflow:auto;border:1px solid #E2E6EC;border-radius:9px;margin-top:8px">'
    + nuevos.slice(0,30).map(function(n){ return '<div style="padding:8px 10px;border-bottom:1px solid #F0F2F6;font-size:13px"><b>'+esc(n.codigo)+'</b> — '+esc(n.descripcion||"(sin descripción)")+'</div>'; }).join("")
    + (nuevos.length>30?('<div style="padding:8px 10px;font-size:12px;color:var(--gris2)">…y '+(nuevos.length-30)+' más</div>'):'')
    +'</div>'
    +'<button class="act g" onclick="confirmarImportacion()">✓ Importar '+nuevos.length+' bien(es)</button>'
    +'<button class="act o" onclick="closeMenu()">Cancelar</button>';
  window.__importPend = nuevos;
  showSheet();
}
function confirmarImportacion(){
  if(!requiereEdicion()) return;
  const nuevos = window.__importPend||[];
  if(!nuevos.length) return;
  closeMenu();
  toast("Importando "+nuevos.length+" bien(es)…");
  function chunk(arr,n){ const out=[]; for(let i=0;i<arr.length;i+=n) out.push(arr.slice(i,i+n)); return out; }
  const chunks = chunk(nuevos,400);
  let i=0;
  function next(){
    if(i>=chunks.length){ toast("✓ Importación completa ("+nuevos.length+" bienes)"); window.__importPend=null; goHome(); return; }
    const batch = db.batch();
    chunks[i].forEach(function(n){
      const datos = {
        codigo:n.codigo, codigoSiges:n.codigoSiges||"", descripcion:n.descripcion||n.codigo, valor:n.valor||0,
        tarjetaId:null, tarjetaNumero:"", responsable:"",
        tipo:"INDIVIDUAL", ubicacion:"", estado:"", existe:"", fechaVerificacion:"", verificadoPor:"",
        esNuevo:true, observaciones:"", notaDuplicado:"", fotoBien:0,
        actualizado: firebase.firestore.FieldValue.serverTimestamp()
      };
      // Solo se escriben si venían en el archivo, para no dejar campos vacíos de más.
      if(n.marca) datos.marca = n.marca;
      if(n.modelo) datos.modelo = n.modelo;
      if(n.serie) datos.serie = n.serie;
      if(n.fechaCompra) datos.fechaCompra = n.fechaCompra;
      batch.set(db.collection("bienes").doc(n.id), datos, {merge:true});
    });
    i++;
    batch.commit().then(next).catch(function(e){ toast("Error al importar: "+(e.message||e)); });
  }
  next();
}
/* El lector de Excel (SheetJS, ~500 KB) solo hace falta al importar, que es algo ocasional.
   Antes se bajaba en cada arranque de la app; ahora se pide en el momento. */
function cargarLectorExcel(){
  if(typeof XLSX!=="undefined") return Promise.resolve(true);
  if(window.__xlsxPromesa) return window.__xlsxPromesa;
  toast("Preparando el lector de Excel…");
  window.__xlsxPromesa = new Promise(function(res){
    // Primero la copia local (ya está en el caché de la app, funciona sin internet);
    // si por algún motivo falta, se recurre al CDN.
    function cargar(src, respaldo){
      const s = document.createElement("script"); s.src = src;
      s.onload = function(){ res(true); };
      s.onerror = function(){ if(respaldo){ cargar(respaldo, null); } else { window.__xlsxPromesa = null; res(false); } };
      document.head.appendChild(s);
    }
    cargar("js/vendor/xlsx-js-style.min.js", "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js");
  });
  return window.__xlsxPromesa;
}
function importarExcel(){
  closeMenu();
  if(!requiereEdicion()) return;
  cargarLectorExcel().then(function(ok){
    if(!ok){ toast("No se pudo cargar el lector de Excel (revise su conexión)"); return; }
    mostrarImportarExcel();
  });
}
function mostrarImportarExcel(){
  window.__excelMode = "importar";
  document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>📥 Importar bienes desde Excel</h3>'
    +'<div class="note"><b>¿No sabe qué columnas llevar?</b> Descargue la plantilla, llénela con sus bienes y súbala. Ya trae las columnas correctas: <b>No. de Inventario</b>, <b>No. SICOIN</b>, <b>Descripción</b>, <b>Marca</b>, <b>Modelo</b>, <b>No. de Serie</b>, <b>Fecha de compra</b> y <b>Valor</b>.</div>'
    +'<div class="note">Solo el <b>No. de Inventario</b> es obligatorio; lo demás es opcional. No importa el orden ni el nombre exacto de la columna, la app las reconoce sola. Los bienes se crean <b>sin responsable</b> (después los asigna con 🧍 Nueva toma). Esta opción solo AGREGA, nunca elimina nada.</div>'
    +'<button class="act g" onclick="descargarPlantillaBienes()">⬇️ Descargar plantilla Excel</button>'
    +'<button class="act p" onclick="document.getElementById(\'excelin\').click()">📎 Elegir archivo y subir</button>'
    +'<button class="act o" onclick="closeMenu()">Cancelar</button>';
  showSheet();
}
/* Genera y descarga una plantilla Excel con las columnas que la app reconoce y dos
   filas de ejemplo, para que no haya que adivinar el formato. */
function descargarPlantillaBienes(){
  if(!requiereEdicion()) return;
  cargarLectorExcel().then(function(ok){
    if(!ok || typeof XLSX==="undefined"){ toast("No se pudo preparar la plantilla (revise su conexión)"); return; }
    try{
      const headers = ["No. de Inventario","No. SICOIN","Descripción","Marca","Modelo","No. de Serie","Fecha de compra","Valor"];
      const ejemplos = [
        ["255483","","LOCKER METAL 3 COMPARTIMIENTOS COLOR BEIGE","Argueta","S/M","S/S","22/01/1997",320],
        ["INV-1001","BS-77012","Computadora portátil","HP","ProBook 450 G8","5CD1234ABC","10/05/2022",6400]
      ];
      const ws = XLSX.utils.aoa_to_sheet([headers].concat(ejemplos));
      ws["!cols"] = [{wch:18},{wch:14},{wch:42},{wch:16},{wch:18},{wch:18},{wch:15},{wch:12}];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Bienes");
      XLSX.writeFile(wb, "Plantilla_Bienes_Inventario.xlsx");
      toast("Plantilla descargada ✓ — llénela y súbala aquí mismo");
    }catch(e){ console.error(e); toast("No se pudo descargar la plantilla"); }
  });
}
function compressImage(file,cb){
  const rd=new FileReader();
  rd.onload=function(){ const img=new Image();
    img.onload=function(){
      const MAX=1100; let w=img.width,h=img.height;
      if(w>h && w>MAX){ h=Math.round(h*MAX/w); w=MAX; } else if(h>=w && h>MAX){ w=Math.round(w*MAX/h); h=MAX; }
      const cv=document.createElement("canvas"); cv.width=w; cv.height=h;
      cv.getContext("2d").drawImage(img,0,0,w,h);
      cb(cv.toDataURL("image/jpeg",0.65).split(",")[1]);
    };
    img.onerror=function(){ toast("Imagen no válida"); };
    img.src=rd.result;
  };
  rd.readAsDataURL(file);
}
function sanit(s){ return String(s||"").replace(/[^A-Za-z0-9._-]/g,"_").slice(0,40); }
function fotoName(k){
  if(k[0]==="B"){ const b=BIENES[k.slice(1)]; return "INV_"+sanit(b?b.codigo:k.slice(1))+"_T"+sanit(b?b.tarjetaNumero:"")+".jpg"; }
  if(k[0]==="H"){ return "HALLAZGO_"+sanit(k.slice(1))+".jpg"; }
  if(k==="Lses"){ return "PERSONA_"+sanit(curSes?curSes.persona:"")+"_"+Date.now()+".jpg"; }
  if(k[0]==="A"){ const it=curSes?curSes.items.find(function(x){return x.iid===k.slice(1);}):null; return "BIEN_"+sanit(it?it.codigo:k.slice(1))+"_"+sanit(curSes?curSes.persona:"")+".jpg"; }
  return "FOTO_"+sanit(k)+".jpg";
}
function marcarFotoFlag(k){
  if(k[0]==="B"){ db.collection("bienes").doc(k.slice(1)).update({fotoBien:1}).catch(function(){}); }
  else if(k[0]==="H"){ db.collection("hallazgos").doc(k.slice(1)).update({foto:1}).catch(function(){}); }
  else if(k[0]==="A" && curSes){ const it=curSes.items.find(function(x){return x.iid===k.slice(1);}); if(it) it.foto=1; }
  else if(k==="Lses" && curSes){ curSes.foto=1; }
}
function driveThumbUrl(u){ if(!u) return ""; var m=String(u).match(/[-\w]{25,}/); return m?("https://drive.google.com/thumbnail?id="+m[0]+"&sz=w160"):""; }
function refreshFotoUI(k){
  fotoGet(k).then(function(r){
    // El mismo bien puede estar en la lista y, encima, en la pantalla de asignar: se actualizan los dos.
    document.querySelectorAll('[id="fb_'+k+'"]').forEach(function(btn){
      // Se respeta la etiqueta propia del botón (p. ej. "Foto de la persona").
      const etq=btn.getAttribute("data-label")||"Foto";
      btn.classList.toggle("has",!!r); btn.innerHTML=icon('camera',15)+' '+etq+(r?' '+icon('check',13,'margin-left:2px'):'');
    });
    document.querySelectorAll('[id="th_'+k+'"]').forEach(function(th){
      if(r){ th.src="data:image/jpeg;base64,"+r.b64; th.style.display=""; } else th.style.display="none";
    });
  });
}
function loadThumbs(cont){ (cont||document).querySelectorAll("[id^='fb_']").forEach(function(el){ refreshFotoUI(el.id.slice(3)); }); }
let photoKey=null;
function viewPhoto(k){ photoKey=k; fotoGet(k).then(function(r){ if(!r) return;
  document.getElementById("pmimg").src="data:image/jpeg;base64,"+r.b64;
  document.getElementById("pmodal").classList.add("show"); }); }
function closePhoto(){ document.getElementById("pmodal").classList.remove("show"); }
function retakePhoto(){ closePhoto(); if(photoKey) takePhoto(photoKey); }
function deletePhoto(){ if(!requiereEdicion()) return; if(!photoKey) return;
  fotoDel(photoKey).then(function(){ closePhoto(); refreshFotoUI(photoKey); toast("Foto eliminada"); }); }
function subirFoto(name,b64){
  if(!META.gsUrl) return Promise.resolve(null);
  return fetch(META.gsUrl,{method:"POST", body: JSON.stringify({type:"foto", name:name, b64:b64})})
    .then(function(r){ return r.json().catch(function(){return null;}); })
    .then(function(j){ return (j && j.url) ? j.url : null; })
    .catch(function(){ return null; });
}

/* ================= APPS SCRIPT (correo + fotos a Drive) ================= */
const GS_CODE =
'function doGet(e){ return _out({ok:true, app:"Inventario AI IGSS", version:5}); }\n'+
'function doPost(e){\n'+
'  try{\n'+
'    var d = JSON.parse(e.postData.contents);\n'+
'    if(d.type === "notificar"){ enviarCorreo(d); return _out({ok:true}); }\n'+
'    else if(d.type === "foto"){ var url = guardarFoto(d.name, d.b64); return _out({ok:true, url:url}); }\n'+
'    else if(d.type === "correoExcel"){ enviarExcelPorCorreo(d); return _out({ok:true}); }\n'+
'    return _out({ok:true});\n'+
'  }catch(err){ return _out({ok:false, error:String(err)}); }\n'+
'}\n'+
'function enviarCorreo(d){\n'+
'  if(!d.correo) return;\n'+
'  var asunto = "IGSS Auditoria Interna: bien(es) cargado(s) a su nombre";\n'+
'  var filas = "";\n'+
'  var items = d.items || [];\n'+
'  for(var i=0;i<items.length;i++){\n'+
'    var it = items[i];\n'+
'    var val = it.valor ? ("Q" + Number(it.valor).toFixed(2)) : "";\n'+
'    var fotoCell = it.fotoUrl ? ("<a href=\\""+it.fotoUrl+"\\" target=\\"_blank\\">Ver foto</a>") : "";\n'+
'    filas += "<tr>"\n'+
'      + "<td style=\\"border:1px solid #ccc;padding:6px 8px;font-weight:bold\\">" + (it.codigo||"") + "</td>"\n'+
'      + "<td style=\\"border:1px solid #ccc;padding:6px 8px\\">" + (it.desc||"(sin descripcion)") + "</td>"\n'+
'      + "<td style=\\"border:1px solid #ccc;padding:6px 8px;text-align:right\\">" + val + "</td>"\n'+
'      + "<td style=\\"border:1px solid #ccc;padding:6px 8px\\">" + (it.estado||"") + "</td>"\n'+
'      + "<td style=\\"border:1px solid #ccc;padding:6px 8px\\">" + fotoCell + "</td>"\n'+
'      + "</tr>";\n'+
'  }\n'+
'  var tabla = "<table style=\\"border-collapse:collapse;width:100%;font-size:13px;margin:10px 0\\">"\n'+
'    + "<tr style=\\"background:#1F3864;color:#fff\\">"\n'+
'    + "<th style=\\"border:1px solid #ccc;padding:6px 8px;text-align:left\\">No. Inventario</th>"\n'+
'    + "<th style=\\"border:1px solid #ccc;padding:6px 8px;text-align:left\\">Descripcion del bien</th>"\n'+
'    + "<th style=\\"border:1px solid #ccc;padding:6px 8px;text-align:right\\">Valor</th>"\n'+
'    + "<th style=\\"border:1px solid #ccc;padding:6px 8px;text-align:left\\">Estado</th>"\n'+
'    + "<th style=\\"border:1px solid #ccc;padding:6px 8px;text-align:left\\">Foto</th>"\n'+
'    + "</tr>" + filas + "</table>";\n'+
'  var html = "<div style=\\"font-family:Arial,sans-serif;color:var(--ink);font-size:14px\\">"\n'+
'    + "<p>Estimado(a) <b>" + d.persona + "</b>,</p>"\n'+
'    + "<p>Le informamos que el/los siguiente(s) bien(es) de inventario ha(n) sido cargado(s) a su tarjeta de responsabilidad:</p>"\n'+
'    + tabla\n'+
'    + "<p><b>Tarjeta No.:</b> " + (d.tarjeta || "(pendiente)") + "<br>"\n'+
'    + "<b>Ubicacion:</b> " + (d.ubicacion || "-") + "<br>"\n'+
'    + "<b>Fecha:</b> " + d.fecha + "<br>"\n'+
'    + "<b>Registrado por:</b> " + (d.capturadoPor || "Auditoria Interna") + "</p>"\n'+
'    + (d.fotos && d.fotos.length ? "<p>Se adjunta(n) " + d.fotos.length + " fotografia(s) de referencia. Tambien puede verlas desde los enlaces de la tabla.</p>" : "")\n'+
'    + "<p style=\\"color:var(--gris)\\">Si considera que esta asignacion es incorrecta, comuniquese con Auditoria Interna.<br>"\n'+
'    + "Este es un mensaje automatico, por favor no responda a este correo.</p></div>";\n'+
'  var cuerpo = "Estimado(a) " + d.persona + ",\\n\\n" + (d.detalle||"") + "\\n\\nTarjeta: " + (d.tarjeta||"") + " | Ubicacion: " + (d.ubicacion||"") + " | Fecha: " + d.fecha;\n'+
'  var opciones = { htmlBody: html };\n'+
'  if(d.fotos && d.fotos.length){\n'+
'    opciones.attachments = d.fotos.map(function(f){\n'+
'      var limpio = String(f.b64||"").replace(/^data:image\\/(png|jpe?g);base64,/, "");\n'+
'      return Utilities.newBlob(Utilities.base64Decode(limpio), "image/jpeg", f.name || "foto_inventario.jpg");\n'+
'    });\n'+
'  }\n'+
'  MailApp.sendEmail(d.correo, asunto, cuerpo, opciones);\n'+
'}\n'+
'function enviarExcelPorCorreo(d){\n'+
'  if(!d.correo || !d.b64) return;\n'+
'  var limpio = String(d.b64||"").replace(/^data:application\\/[^;]+;base64,/, "");\n'+
'  var blob = Utilities.newBlob(Utilities.base64Decode(limpio), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", d.filename || "Inventario.xlsx");\n'+
'  MailApp.sendEmail(d.correo, d.asunto || "Reporte de Inventario - Auditoria Interna", d.cuerpo || "Se adjunta el reporte de inventario generado desde la app.", {attachments:[blob]});\n'+
'}\n'+
'function guardarFoto(nombre, b64){\n'+
'  var CARPETA = "FOTOS_INVENTARIO_AI";\n'+
'  var it = DriveApp.getFoldersByName(CARPETA);\n'+
'  var fol = it.hasNext() ? it.next() : DriveApp.createFolder(CARPETA);\n'+
'  try{ fol.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }catch(e){}\n'+
'  var viejos = fol.getFilesByName(nombre);\n'+
'  while(viejos.hasNext()){ viejos.next().setTrashed(true); }\n'+
'  var limpio = String(b64||"").replace(/^data:image\\/(png|jpe?g);base64,/, "");\n'+
'  var file = fol.createFile(Utilities.newBlob(Utilities.base64Decode(limpio), "image/jpeg", nombre));\n'+
'  return file.getUrl();\n'+
'}\n'+
'function _out(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }';

/* ================= MENÚ ================= */
function openMenu(){
  const sec = function(txt){ return '<div class="msec">'+txt+'</div>'; };
  document.getElementById("sheet").innerHTML =
    '<div class="grip"></div><h3>Menú</h3>'
    + (META.by && !window.__menuNombre
        ? '<div class="mquien">Anota como <b>'+esc(META.by)+'</b> <span class="moretog" onclick="window.__menuNombre=1;openMenu();window.__menuNombre=0">Cambiar</span></div>'
        : '<div class="fld"><label>'+icon('user',14)+' ¿Quién realiza el inventario? (se anota en cada bien)</label><input id="byin" type="text" value="'+esc(META.by||"")+'" placeholder="Su nombre" oninput="META.by=this.value; saveMeta();"></div>')

    + sec("Revisar")
    +'<div class="mitem" onclick="abrirAvanceUbicacion()"><span class="ic">'+icon('mapPin',20)+'</span><div><b>Avance por ubicación</b><small>Cuánto falta por verificar en cada lugar</small></div></div>'
    /* Discrepancias no se repite aquí: se abre desde su tarjeta en el panel de inicio. */
    +'<div class="mitem" onclick="verNuevos()"><span class="ic">'+icon('package',20)+'</span><div><b>Bienes nuevos</b><small>Por año o mes de compra, para asignarlos rápido</small></div></div>'
    +'<div class="mitem" onclick="abrirActividadReciente()"><span class="ic">'+icon('clock',20)+'</span><div><b>Actividad reciente</b><small>Últimos movimientos de todos los bienes</small></div></div>'
    +'<div class="mitem" onclick="abrirAsistente()"><span class="ic">'+icon('chat',20)+'</span><div><b>Asistente del inventario</b><small>Pregunte cantidades, valores o listados en lenguaje natural</small></div></div>'
    +'<div class="mitem" onclick="closeMenu();openHall()"><span class="ic">'+icon('camera',20)+'</span><div><b>Hallazgos</b><small>Bienes encontrados que no están en ninguna tarjeta</small></div></div>'

    /* Las opciones de esta sección las agrega js/herramientas-module.js. */
    + sec("Herramientas")

    + sec("Oficios y correcciones")
    +'<div class="mitem" onclick="abrirOficioEgreso()"><span class="ic">'+icon('clipboardCheck',20)+'</span><div><b>Oficio de egreso de bienes</b><small>Elija los bienes y genere el oficio en Word</small></div></div>'
    +'<div class="mitem" onclick="abrirBajas()"><span class="ic">'+icon('trash',20)+'</span><div><b>Bajas autorizadas</b><small>Bienes dados de baja con su documento; fuera del monto total</small></div></div>'
    +(puedeEditar()?'<div class="mitem" onclick="abrirCorregirNumero()"><span class="ic">'+icon('refreshCw',20)+'</span><div><b>Corregir número de un bien</b><small>Cuando un No. de bien quedó mal escrito</small></div></div>':'')

    + sec("Reportes")
    +'<div class="mitem" onclick="abrirTrasladosAS400()"><span class="ic">'+icon('swap',20)+'</span><div><b>Traslados por operar en AS-400</b><small>Bienes que tiene alguien distinto al de su tarjeta oficial</small></div></div>'
    +'<div class="mitem" onclick="imprimirReporteEjecutivo()"><span class="ic">'+icon('clipboardCheck',20)+'</span><div><b>Reporte ejecutivo (PDF)</b><small>Resumen de una página: avance, diferencias y carga al AS-400</small></div></div>'
    +'<div class="mitem" onclick="generarExcel()"><span class="ic">'+icon('barChart',20)+'</span><div><b>Generar reporte en Excel</b><small>Resumen, bienes, discrepancias, tarjetas, personal, movimientos y hallazgos</small></div></div>'
    +'<div class="mitem" onclick="importarExcel()"><span class="ic">'+icon('upload',20)+'</span><div><b>Importar bienes nuevos desde Excel</b><small>Los crea como pendientes de asignar</small></div></div>'
    +(puedeEditar()?'<div class="mitem" onclick="abrirSyncAS400()"><span class="ic">'+icon('refreshCw',20)+'</span><div><b>Sincronizar con reporte AS-400</b><small>Asigna No. SICOIN y responsable oficial; no toca el avance</small></div></div>':'')

    + sec("Respaldo y cierre")
    +'<div class="mitem" onclick="abrirRespaldo()"><span class="ic">'+icon('shield',20)+'</span><div><b>Respaldo completo</b><small>Descargar todo en un archivo, o restaurarlo</small></div></div>'
    +(puedeEditar()?'<div class="mitem" onclick="abrirCierre()"><span class="ic">'+icon('archive',20)+'</span><div><b>Cerrar auditoría y empezar otra</b><small>Guarda el resultado de este año y deja lista la siguiente</small></div></div>':'')

    + sec("Configuración")
    +'<div class="fld"><label>'+icon('mail',14)+' URL de Apps Script (correos y fotos a Drive)</label>'
      +'<input id="gsin" type="url" value="'+esc(META.gsUrl||"")+'" placeholder="https://script.google.com/macros/s/…/exec" oninput="META.gsUrl=this.value; saveMeta();"></div>'
    +'<div class="mitem" onclick="verCodigoGS()"><span class="ic">'+icon('code',20)+'</span><div><b>Ver código para Apps Script</b><small>Cópielo y péguelo una sola vez</small></div></div>'
    +'<div class="mitem" onclick="probarGS()"><span class="ic">'+icon('zap',20)+'</span><div><b>Probar conexión de correo/fotos</b><small>'+(META.gsUrl?"Configurado":"Sin configurar")+'</small></div></div>'

    + sec("Cuenta")
    +'<div class="mitem" onclick="cerrarSesion()"><span class="ic">'+icon('logOut',20)+'</span><div><b>Cerrar sesión</b><small>'+esc(firebase.auth().currentUser?firebase.auth().currentUser.email:"")+'</small></div></div>'
    +'<div class="note">Los datos viven en la nube y se sincronizan solos entre dispositivos. Aun así, descargue un respaldo cada semana (Respaldo y cierre).</div>';
  showSheet();
}
function verCodigoGS(){
  document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>Código para Apps Script</h3>'
    +'<div class="note b">Péguelo en Extensiones → Apps Script de una hoja de Google (aunque no la use para nada más), guarde, e Implemente como Aplicación web con acceso "Cualquier persona". Copie la URL que termina en /exec y péguela en el menú.</div>'
    +'<button class="act p" onclick="copyGS()">📋 Copiar código</button>'
    +'<textarea class="csv" style="height:220px" onclick="this.select()">'+esc(GS_CODE)+'</textarea>'
    +'<button class="act q" onclick="openMenu()">‹ Volver</button>';
  showSheet();
}
function copyGS(){
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(GS_CODE).then(function(){ toast("Código copiado ✓"); }).catch(function(){ toast("Selecciónelo y copie manual"); });
  } else toast("Selecciónelo y copie manual");
}
const GS_VERSION_ESPERADA = 5;
function verificarVersionGS(){
  if(!META.gsUrl) return Promise.resolve({ok:false, motivo:"sin-url"});
  return fetch(META.gsUrl,{method:"GET"}).then(function(r){return r.json();}).then(function(j){
    if(!j || !j.ok) return {ok:false, motivo:"sin-conexion"};
    const version = Number(j.version||0);
    if(version < GS_VERSION_ESPERADA) return {ok:false, motivo:"desactualizado", version:version};
    return {ok:true, version:version};
  }).catch(function(){ return {ok:false, motivo:"sin-conexion"}; });
}
function avisoGSDesactualizado(){
  toast("⚠️ El código de Apps Script está desactualizado. ☰ → \"Ver código para Apps Script\" → copiar → pegar en Apps Script → Implementar → Nueva versión.");
}
function probarGS(){
  if(!META.gsUrl){ toast("Primero pegue la URL en el menú"); return; }
  toast("Probando…");
  verificarVersionGS().then(function(r){
    if(r.ok) toast("✓ Conexión correcta (versión "+r.version+")");
    else if(r.motivo==="desactualizado") avisoGSDesactualizado();
    else toast("Sin conexión o mal configurado");
  });
}
function repararUbicaciones(){
  if(!requiereEdicion()) return;
  const updates = [];
  Object.values(BIENES).forEach(function(b){
    const raw = (b.ubicacion||"").trim();
    if(LOC_ALIASES[raw]) updates.push({id:b.id, nueva:LOC_ALIASES[raw]});
  });
  if(!updates.length){ toast("No había ubicaciones antiguas que corregir"); return; }
  if(!confirm('¿Actualizar la ubicación de '+updates.length+' bien(es) al nombre nuevo? (por ejemplo, "A.I. EDIFICIO OFICINAS CENTRALES" → "Oficinas Centrales")')) return;
  function chunk(arr,n){ const out=[]; for(let i=0;i<arr.length;i+=n) out.push(arr.slice(i,i+n)); return out; }
  const chunks = chunk(updates,400);
  let i=0;
  function next(){
    if(i>=chunks.length){ toast("✓ "+updates.length+" ubicación(es) actualizadas"); abrirAvanceUbicacion(); return; }
    const batch = db.batch();
    chunks[i].forEach(function(u){ batch.update(db.collection("bienes").doc(u.id), {ubicacion:u.nueva, actualizado: firebase.firestore.FieldValue.serverTimestamp()}); });
    i++;
    batch.commit().then(next).catch(function(e){ toast("Error: "+(e.message||e)); });
  }
  next();
}

/* ================= DISCREPANCIAS (los bienes marcados NO, en un solo lugar) =================
   "NO UBICADO" se retiró como opción, pero se siguen incluyendo los bienes que quedaron con ese
   valor de antes, para no esconder hallazgos ya registrados. Hay una herramienta para pasarlos a NO. */
function bienesNoUbicadoAntiguos(){
  return Object.values(BIENES).filter(function(b){ return b.existe==="NO UBICADO"; });
}
function discrepancias(){
  return Object.values(BIENES).filter(function(b){ return b.existe==="NO" || b.existe==="NO UBICADO"; })
    .sort(function(a,b){
      if(a.existe!==b.existe) return a.existe==="NO" ? -1 : 1;
      return (a.responsable||"").localeCompare(b.responsable||"");
    });
}
function convertirNoUbicado(){
  if(!requiereEdicion()) return;
  const items = bienesNoUbicadoAntiguos();
  if(!items.length){ toast("No hay bienes marcados NO UBICADO"); return; }
  if(!confirm('¿Pasar a "NO" los '+items.length+' bien(es) que quedaron marcados como NO UBICADO? Queda registrado en el historial de cada bien.')) return;
  closeMenu();
  toast("Actualizando "+items.length+" bien(es)…");
  function chunk(arr,n){ const out=[]; for(let i=0;i<arr.length;i+=n) out.push(arr.slice(i,i+n)); return out; }
  const chunks = chunk(items,200);
  let i=0;
  function next(){
    if(i>=chunks.length){ toast("✓ "+items.length+" bien(es) actualizados a NO"); render(); return; }
    const batch = db.batch();
    chunks[i].forEach(function(b){
      batch.update(db.collection("bienes").doc(b.id), {existe:"NO", actualizado: firebase.firestore.FieldValue.serverTimestamp()});
      const movRef = db.collection("movimientos").doc();
      batch.set(movRef, { codigo:b.codigo, tipoMovimiento:"VERIFICACION",
        tarjetaAnteriorNumero:"", responsableAnterior:"",
        tarjetaNuevaNumero:b.tarjetaNumero||"", responsableNuevo:b.responsable||"",
        existe:"NO", estado:b.estado||"", ubicacion:b.ubicacion||"",
        observaciones:'Se retiró la opción "NO UBICADO"; el bien pasó a NO',
        fecha: firebase.firestore.FieldValue.serverTimestamp(), fechaTxt: today(), capturadoPor: META.by||"", cuenta: miCuenta() });
    });
    i++;
    batch.commit().then(next).catch(function(e){ toast("Error al actualizar: "+(e.message||e)); });
  }
  next();
}
function abrirDiscrepancias(){
  const items = discrepancias();
  const antiguos = bienesNoUbicadoAntiguos();
  const totalValor = items.reduce(function(s,b){ return s+Number(b.valor||0); },0);
  let h = '<div class="grip"></div><h3>Discrepancias</h3>'
    + '<div class="note">Todos los bienes marcados NO en la auditoría completa, para revisar sin entrar tarjeta por tarjeta.</div>';
  if(antiguos.length){
    h += '<div class="warnbox">'+icon('alertTriangle',13,'margin-right:4px')+antiguos.length+' bien(es) quedaron marcados como “NO UBICADO”, opción que ya se retiró.</div>'
      + (puedeEditar()?'<button class="act n" onclick="convertirNoUbicado()">Pasarlos todos a NO</button>':'');
  }
  if(!items.length){
    h += emptyState("No hay discrepancias registradas", "Todo lo verificado hasta ahora está en orden");
  } else {
    h += '<div class="hint">'+items.length+' bien(es) · '+money(totalValor)+' en total</div>';
    h += items.map(function(b){
      return '<div class="tlist-item" style="display:block">'
        + '<div style="display:flex;justify-content:space-between;gap:8px"><b>'+esc(b.codigo)+'</b>'
          + '<span style="font-weight:700;font-size:11.5px;color:'+(b.existe==="NO"?"var(--rojo)":"var(--naranja)")+'">'+esc(b.existe)+'</span></div>'
        + '<div class="powner">'+esc(b.descripcion||"(sin descripción)")+'</div>'
        + '<div class="powner">'+esc(b.responsable||"(sin responsable)")+(b.tarjetaNumero?" · Tarj. "+esc(b.tarjetaNumero):"")+' · '+money(b.valor)+'</div>'
      +'</div>';
    }).join("");
  }
  h += (items.length?'<button class="act p" onclick="exportarDiscrepancias()">Exportar discrepancias (CSV)</button>':"")
    + '<button class="act o" onclick="closeMenu()">Cerrar</button>';
  document.getElementById("sheet").innerHTML = h;
  showSheet();
}
function exportarDiscrepancias(){
  const items = discrepancias();
  const head=["No. INVENTARIO","DESCRIPCION","RESPONSABLE","No. TARJETA","ESTADO","VALOR","UBICACION","FECHA VERIFICACION","VERIFICADO POR"];
  function q(s){ s=(s==null?"":String(s)); return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; }
  const rows=[head.map(q).join(",")];
  items.forEach(function(b){
    rows.push([b.codigo,b.descripcion||"",b.responsable||"",b.tarjetaNumero||"",b.existe||"",b.valor||0,b.ubicacion||"",b.fechaVerificacion||"",b.verificadoPor||""].map(q).join(","));
  });
  const csv = "\uFEFF"+rows.join("\r\n");
  const blob = new Blob([csv],{type:"text/csv;charset=utf-8;"});
  const url = URL.createObjectURL(blob); const a=document.createElement("a");
  a.href=url; a.download="discrepancias_"+new Date().toISOString().slice(0,10)+".csv";
  document.body.appendChild(a); a.click();
  setTimeout(function(){URL.revokeObjectURL(url); a.remove();},1500);
  toast("Discrepancias exportadas ✓");
}
function abrirAvanceUbicacion(){
  const groups = {};
  let hayAliasViejos = false;
  Object.values(BIENES).forEach(function(b){
    const raw = (b.ubicacion||"").trim();
    if(LOC_ALIASES[raw]) hayAliasViejos = true;
    const label = raw || "Sin ubicación registrada";
    if(!groups[label]) groups[label] = { total:0, si:0, no:0, nu:0 };
    const g = groups[label];
    g.total++;
    if(b.existe==="SÍ") g.si++;
    else if(b.existe==="NO") g.no++;
    else if(b.existe==="NO UBICADO") g.nu++;
  });
  const keys = Object.keys(groups).sort(function(a,b){
    if(a==="Sin ubicación registrada") return 1;
    if(b==="Sin ubicación registrada") return -1;
    return groups[b].total - groups[a].total;
  });
  let h = '<div class="grip"></div><h3>Avance por ubicación</h3>'
    + '<div class="note">Según el campo "Ubicación física real" de cada bien — se llena al abrir "＋ Ubicación / observación" en la tarjeta, o automáticamente al hacer una Nueva toma.</div>'
    + (hayAliasViejos ? '<button class="act n" onclick="repararUbicaciones()">Unificar nombres antiguos de ubicación</button>' : '');
  if(!keys.length){
    h += emptyState("Todavía no hay bienes registrados");
  } else {
    h += keys.map(function(label){
      const g = groups[label];
      const pct = g.total ? Math.round(g.si/g.total*100) : 0;
      const pend = g.total-g.si-g.no-g.nu;
      const sub = [];
      if(g.si) sub.push(g.si+" verificado(s)");
      if(g.no) sub.push(g.no+" no está(n)");
      if(g.nu) sub.push(g.nu+" no ubicado(s)");
      if(pend) sub.push(pend+" pendiente(s)");
      const esSinUbicar = label==="Sin ubicación registrada";
      return '<div style="margin-bottom:16px">'
        +'<div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">'
          +'<b style="font-size:14px;color:'+(esSinUbicar?"var(--gris2)":"#17202e")+'">'+esc(label)+'</b>'
          +'<span style="font-size:12px;color:var(--gris2);flex:none">'+g.si+' / '+g.total+' ('+pct+'%)</span>'
        +'</div>'
        +'<div class="locbarwrap"><div class="locbar" style="width:'+pct+'%"></div></div>'
        +'<div style="font-size:11.5px;color:var(--gris2);margin-top:4px">'+sub.join(" · ")+'</div>'
      +'</div>';
    }).join("");
  }
  h += '<button class="act o" onclick="closeMenu()">Cerrar</button>';
  document.getElementById("sheet").innerHTML = h;
  showSheet();
}

/* El reporte en Excel se genera en js/excel-report.js, con formato institucional. */
