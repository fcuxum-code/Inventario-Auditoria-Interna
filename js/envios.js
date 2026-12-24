/* ================= COLA DE ENVÍOS: FOTOS A DRIVE Y CORREOS =================
   Cada foto y cada correo pendiente queda anotado y se reintenta hasta que se logra: al abrir la app,
   al volver a ella, al recuperar la señal y cada cierto tiempo.

   Reglas para que nada se atore:
   · Una que falla NO detiene a las demás: queda anotado por qué y pasa al final de la fila.
   · Ningún envío espera para siempre: pasado un minuto se da por fallido y se reintenta después.
   · Lo que está pendiente se ve en el encabezado y en el inicio, con el motivo (abrirEnvios). */
(function(){
  "use strict";
  var LLAVE = "inv_ai_cola_envios", ocupado = false, tReintento = null, vueltas = 0;
  window.gsEspera = 60000;

  function leer(){ try{ return JSON.parse(localStorage.getItem(LLAVE)||"[]"); }catch(e){ return []; } }
  function escribir(c){ try{ localStorage.setItem(LLAVE, JSON.stringify(c)); }catch(e){} if(window.nubePintar) nubePintar(); }
  function agregar(x, id){
    var c = leer().filter(function(y){ return y.id!==id; });
    x.id = id; x.v = Date.now()+Math.random(); c.push(x); escribir(c); vueltas = 0; procesar();
  }
  // Solo se toca ESE envío: si mientras subía se repitió la foto, la nueva sigue pendiente.
  function quitar(x){ escribir(leer().filter(function(y){ return y.id!==x.id || y.v!==x.v; })); }
  function anotarFallo(x, e){ escribir(leer().map(function(y){ return y.id===x.id && y.v===x.v ? Object.assign({}, y, {n:(y.n||0)+1, e:e.tipo||"local", d:String(e.detalle||"").slice(0,200)}) : y; })); }

  // k: llave de la foto local. "B"+bien, "H"+hallazgo, "S"+tarjeta (firma), "P"+tarjeta (persona que recibió).
  window.colaFoto = function(k, nombre){ agregar({t:"foto", k:k, nombre:nombre}, "f:"+k); };
  window.colaCorreo = function(datos){
    var d = Object.assign({}, datos, {fotos:[]});   // van los enlaces de las fotos, no las fotos: no cabrían en la cola
    agregar({t:"correo", datos:d}, "c:"+Date.now()+Math.random().toString(36).slice(2,6));
  };
  // El bien cambió de número (js/numeros.js): su foto pendiente sigue siendo suya.
  window.colaRenombrar = function(de, a){ escribir(leer().map(function(x){ return x.k===de ? Object.assign({}, x, {k:a, id:"f:"+a}) : x; })); };
  window.enviosPendientes = function(){
    var c = leer(); return { fotos: c.filter(function(x){return x.t==="foto";}).length, correos: c.filter(function(x){return x.t==="correo";}).length, fallidos: c.filter(function(x){return x.n;}).length };
  };

  /* Lo que se le pide a Apps Script. Si falla, dice de qué tipo fue: "red" (no hubo respuesta),
     "respuesta" (contestó algo que no es de la app) o "script" (contestó con un error). */
  function fallo(tipo, detalle){ return { tipo:tipo, detalle:detalle||"" }; }
  window.gsPedir = function(datos){
    var ab = new AbortController(), t = setTimeout(function(){ ab.abort(); }, window.gsEspera);
    return fetch(META.gsUrl, {method:"POST", body:JSON.stringify(datos), signal:ab.signal}).then(function(r){ return r.text(); }).then(function(txt){
      clearTimeout(t); var j = null; try{ j = JSON.parse(txt); }catch(e){}
      if(!j) throw fallo("respuesta", txt.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim());
      if(j.ok===false) throw fallo("script", j.error);
      return j;
    }, function(){ clearTimeout(t); throw fallo("red"); });
  };

  function enviarFoto(x){
    return fotoGet(x.k).then(function(r){
      if(!r || !r.b64) return;                     // la foto se borró: ya no hay qué subir
      return gsPedir({type:"foto", name:x.nombre, b64:r.b64}).then(function(j){
        if(!j.url) throw fallo("script", "No devolvió el enlace de la foto");
        var id = x.k.slice(1), tipo = x.k[0];
        if(tipo==="P") return fotoDel(x.k);        // la de la persona solo se archiva en Drive
        if(tipo==="B" && !BIENES[id] && !BAJAS[id]){ var b = buscarBienPorCodigoOSiges(id); if(b) id = b.id; }   // cambió de número mientras se subía
        var ref = tipo==="B" ? db.collection("bienes").doc(id) : tipo==="H" ? db.collection("hallazgos").doc(id) : db.collection("tarjetas").doc(id);
        return ref.update(tipo==="S" ? {firmaUrl:j.url} : {fotoUrl:j.url}).catch(function(){});
      });
    });
  }
  // Un correo que ya falló varias veces solo se reintenta si se pide: pudo haber salido y no conviene repetirlo.
  function tocaIntentar(x){ return x.t==="foto" || !(x.n>=3); }

  function procesar(manual){
    if(ocupado || navigator.onLine===false || !META.gsUrl || !firebase.auth().currentUser) return;
    // Primero lo que menos veces ha fallado: lo nuevo no espera detrás de lo que da problemas.
    var c = leer().filter(function(x){ return manual===true || tocaIntentar(x); }).sort(function(a,b){ return (a.n||0)-(b.n||0); });
    if(!c.length) return;
    ocupado = true; clearTimeout(tReintento); repintar();
    var hechos = 0, seguidos = 0;
    (function sig(i){
      // Tres fallos seguidos: es la señal o Drive, no la foto. Se descansa y se reintenta luego.
      if(i >= c.length || seguidos >= 3 || navigator.onLine===false) return fin(seguidos >= 3);
      (c[i].t==="foto" ? enviarFoto(c[i]) : gsPedir(c[i].datos)).then(function(){ quitar(c[i]); hechos++; seguidos = 0; },
        function(e){ anotarFallo(c[i], e||{}); seguidos++; }).then(function(){ repintar(); sig(i+1); });
    })(0);
    function fin(descansar){
      ocupado = false;
      if(hechos > 1) toast(hechos+" envíos pendientes subidos ✓");
      var q = leer().filter(tocaIntentar); vueltas = hechos ? 1 : vueltas+1;
      if(!descansar && q.some(function(x){ return !x.n; })) procesar();       // entró algo nuevo mientras se enviaba
      else if(q.length) tReintento = setTimeout(procesar, Math.min(60000*Math.pow(2, vueltas-1), 600000));
      repintar(); if(mode.view==="home") renderPronto();
    }
  }
  window.enviosProcesar = procesar;

  /* Fotos guardadas en este teléfono cuyo bien todavía no tiene enlace de Drive. */
  window.enviosRescatar = function(){
    openIDB().then(function(d){ return new Promise(function(res, rej){
      var rq = d.transaction("fotos").objectStore("fotos").getAllKeys(); rq.onsuccess = function(){ res(rq.result||[]); }; rq.onerror = rej;
    }); }).then(function(llaves){
      var c = leer(), ya = {}; c.forEach(function(x){ ya[x.id] = 1; });
      llaves.forEach(function(k){
        k = String(k); var id = k.slice(1), falta = false;
        if(k[0]==="B") falta = BIENES[id] && !BIENES[id].fotoUrl;
        else if(k[0]==="H") falta = HALLAZGOS[id] && !HALLAZGOS[id].fotoUrl;
        else if(k[0]==="S") falta = TARJETAS[id] && TARJETAS[id].firmaRecibida && !TARJETAS[id].firmaUrl;
        if(falta && !ya["f:"+k]) c.push({ id:"f:"+k, t:"foto", k:k, nombre: k[0]==="S" ? "FIRMA_"+sanit(TARJETAS[id].responsable)+"_"+id+".jpg" : fotoName(k) });
      });
      escribir(c); procesar();
      // Mientras haya fotos sin subir, se pide al navegador que no las borre para hacer espacio.
      if(c.length && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function(){});
      if(c.length && mode.view==="home") renderPronto();
    }).catch(function(){});
  };
  window.addEventListener("online", function(){ vueltas = 0; setTimeout(procesar, 1500); });
  document.addEventListener("visibilitychange", function(){ if(!document.hidden){ vueltas = 0; setTimeout(procesar, 800); } });

  /* ---------- lo pendiente, con su motivo ---------- */
  function motivo(x){
    if(!x.n) return ocupado ? "En camino…" : "En espera";
    var d = x.d||"";
    if(x.e==="red") return "Google no contestó";
    if(x.e==="local") return "No se pudo leer de este teléfono; se vuelve a intentar";
    if(x.e==="respuesta") return "La dirección de Drive contestó otra cosa"+(d?": "+d.slice(0,80):"");
    if(/autoriz|permission|permis/i.test(d)) return "Google pide autorizar de nuevo el código de Apps Script";
    if(/too many times|quota|cuota|demasiadas veces|limit/i.test(d)) return "Google puso límite por hoy; sigue solo más tarde";
    if(/storage|almacenamiento|espacio/i.test(d)) return "Drive está lleno";
    return "Google respondió: "+(d||"error sin detalle");
  }
  function titulo(x){
    if(x.t==="correo") return "Correo a "+(x.datos.correo||"");
    var id = x.k.slice(1), b = BIENES[id]||BAJAS[id];
    if(x.k[0]==="B") return b ? b.codigo+" · "+(b.descripcion||"") : "Bien "+id;
    if(x.k[0]==="H") return "Hallazgo · "+((HALLAZGOS[id]||{}).desc||"");
    return (x.k[0]==="S"?"Firma de ":"Foto de ")+((TARJETAS[id]||{}).responsable||id);
  }
  window.abrirEnvios = function(){
    document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>Fotos y correos por enviar</h3><div id="envCuerpo"></div>'
      + '<button class="act g" id="envYa" onclick="enviosAhora()"></button><button class="act o" onclick="closeMenu()">Cerrar</button>';
    repintar(); showSheet();
  };
  function repintar(){
    var el = document.getElementById("envCuerpo"); if(!el) return;
    var c = leer(), bt = document.getElementById("envYa");
    el.innerHTML = !c.length ? '<div class="siguenada">'+icon('check',18,'margin-right:7px')+'Ya se envió todo.</div>'
      : '<div class="note">'+(META.gsUrl ? 'Están guardadas en este teléfono y se envían solas. No borre los datos de la app ni la desinstale hasta que esta lista quede vacía.' : '<b>En este teléfono falta la dirección de Drive</b>, por eso no salen. Péguela en Menú → Configuración → «URL de Apps Script».')+'</div><div id="envDiag"></div>'
        + c.slice(0,60).map(function(x){ return '<div class="envfila">'+(x.t==="foto"?'<img class="thumb" id="th_'+esc(x.k)+'" style="display:none" alt="">':'')+'<div><b>'+esc(titulo(x))+'</b><small'+(x.n?' class="mal"':'')+'>'+esc(motivo(x))+'</small></div></div>'; }).join("")
        + (c.length>60?'<div class="hint">y '+(c.length-60)+' más</div>':'');
    el.querySelectorAll(".thumb").forEach(function(t){ refreshFotoUI(t.id.slice(3)); });
    bt.style.display = c.length ? "" : "none"; bt.disabled = ocupado; bt.textContent = !META.gsUrl ? "Ir al menú" : ocupado ? "Enviando… quedan "+c.length : "Enviar ahora";
  }
  window.enviosAhora = function(){
    if(!META.gsUrl){ openMenu(); return; }
    if(navigator.onLine===false){ toast("No hay señal en este momento"); return; }
    vueltas = 0; procesar(true); diagnosticar();
  };
  /* Si no hubo respuesta: ¿es esta red, o es que Google no deja pasar? Una petición sin leer el
     contenido llega aunque falte el permiso, así que distingue los dos casos. */
  function diagnosticar(){
    if(!leer().some(function(x){ return x.e==="red"; })) return;
    verificarVersionGS().then(function(r){
      if(r.ok || r.motivo==="desactualizado") return r.motivo ? "El código de Apps Script es una versión anterior. Cópielo otra vez desde Menú → «Ver código para Apps Script»." : "";
      return fetch(META.gsUrl, {mode:"no-cors", cache:"no-store"}).then(function(){ return "Google contesta, pero no deja entrar a la app. En Apps Script: Implementar → Administrar implementaciones → que diga acceso «Cualquier persona», y que la dirección sea la misma que está en el menú."; },
        function(){ return "Desde esta red no se llega a Google. Pruebe con los datos del teléfono en vez del wifi."; });
    }).then(function(t){ var el = document.getElementById("envDiag"); if(el && t) el.innerHTML = '<div class="desasigaviso">'+icon('alertTriangle',15)+'<div>'+esc(t)+'</div></div>'; });
  }
})();
