/* ================= COLA DE ENVÍOS: FOTOS A DRIVE Y CORREOS =================
   Las fotos se subían a Drive en el momento de tomarlas y una sola vez: sin señal, la foto se
   quedaba para siempre en ese teléfono y nadie se enteraba. Ahora cada envío pendiente queda
   anotado y se reintenta al volver la señal y al abrir la app, hasta que se logra.
   Al arrancar también se rescatan las fotos tomadas ANTES de esta mejora que nunca subieron. */
(function(){
  "use strict";
  var LLAVE = "inv_ai_cola_envios", ocupado = false, tReintento = null;

  function leer(){ try{ return JSON.parse(localStorage.getItem(LLAVE)||"[]"); }catch(e){ return []; } }
  function escribir(c){ try{ localStorage.setItem(LLAVE, JSON.stringify(c)); }catch(e){} }
  function agregar(x, id){
    var c = leer().filter(function(y){ return y.id!==id; });
    x.id = id; c.push(x); escribir(c); procesar();
  }
  function quitar(id){ escribir(leer().filter(function(y){ return y.id!==id; })); }

  // k: llave de la foto local. "B"+bien, "H"+hallazgo, "S"+tarjeta (firma).
  window.colaFoto = function(k, nombre){ agregar({t:"foto", k:k, nombre:nombre}, "f:"+k); };
  window.colaCorreo = function(datos){
    var d = Object.assign({}, datos, {fotos:[]});   // van los enlaces de las fotos, no las fotos: no cabrían en la cola
    agregar({t:"correo", datos:d}, "c:"+Date.now()+Math.random().toString(36).slice(2,6));
  };
  // El bien cambió de número (js/numeros.js): su foto pendiente sigue siendo suya.
  window.colaRenombrar = function(de, a){ escribir(leer().map(function(x){ return x.k===de ? Object.assign({}, x, {k:a, id:"f:"+a}) : x; })); };
  window.enviosPendientes = function(){
    var c = leer(); return { fotos: c.filter(function(x){return x.t==="foto";}).length, correos: c.filter(function(x){return x.t==="correo";}).length };
  };

  function enviarFoto(x){
    return fotoGet(x.k).then(function(r){
      if(!r) return true;                          // la foto se borró: ya no hay qué subir
      return subirFoto(x.nombre, r.b64).then(function(url){
        if(!url) return false;
        var id = x.k.slice(1), tipo = x.k[0];
        if(tipo==="B" && !BIENES[id] && !BAJAS[id]){ var b = buscarBienPorCodigoOSiges(id); if(b) id = b.id; }   // cambió de número mientras se subía
        var ref = tipo==="B" ? db.collection("bienes").doc(id) : tipo==="H" ? db.collection("hallazgos").doc(id) : db.collection("tarjetas").doc(id);
        return ref.update(tipo==="S" ? {firmaUrl:url} : {fotoUrl:url}).catch(function(){}).then(function(){ return true; });
      });
    });
  }
  function enviarCorreo(x){
    return fetch(META.gsUrl, {method:"POST", body:JSON.stringify(x.datos)}).then(function(r){ return r.ok; });
  }
  function procesar(){
    if(ocupado || navigator.onLine===false || !META.gsUrl || !firebase.auth().currentUser) return;
    var c = leer(); if(!c.length) return;
    ocupado = true; clearTimeout(tReintento);
    var hechos = 0;
    (function sig(i){
      if(i >= c.length) return fin(false);
      (c[i].t==="foto" ? enviarFoto(c[i]) : enviarCorreo(c[i])).catch(function(){ return false; }).then(function(ok){
        if(ok){ quitar(c[i].id); hechos++; }
        // Si una falla casi siempre es la señal: se para y se reintenta después, sin gastar batería.
        return ok ? sig(i+1) : fin(true);
      });
    })(0);
    function fin(fallo){
      ocupado = false;
      if(hechos > 1) toast(hechos+" envíos pendientes subidos ✓");
      if(fallo) tReintento = setTimeout(procesar, 60000);
      else if(leer().length) procesar();            // entró algo nuevo mientras se enviaba
      if(mode.view==="home") renderPronto();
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
      if(c.length && mode.view==="home") renderPronto();
    }).catch(function(){});
  };
  window.addEventListener("online", function(){ setTimeout(procesar, 1500); });
})();
