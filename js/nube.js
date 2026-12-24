/* ================= GUARDAR SIN QUEDARSE ESPERANDO A LA NUBE =================
   Firestore aplica cada cambio en el teléfono al instante y lo deja en cola para subirlo,
   pero la promesa que devuelve solo se cumple cuando el servidor contesta. Sin señal eso no
   pasa nunca: la app se quedaba en "Guardando…", los pasos que venían después (por ejemplo,
   guardar los bienes de una toma luego de crear la tarjeta) no se ejecutaban y, si se
   cerraba la app, ese trabajo se perdía. Al no ver respuesta, un segundo toque duplicaba.

   Aquí se corrige en un solo lugar para toda la app: guardar "termina" cuando el servidor
   responde o, si no hay señal, en cuanto el cambio quedó en la cola del teléfono. La cola
   sobrevive al cierre de la app y se sube sola. Se lleva la cuenta de lo que falta por subir
   para mostrar el estado REAL en el encabezado.

   Debe cargar después del SDK de Firebase y antes de app.js. */
(function(){
  "use strict";
  var F = firebase.firestore;
  /* Con señal se espera un poco la respuesta, para avisar ahí mismo si algo se rechaza; con señal
     mala no se retiene a la persona más que esto (el rechazo, si llega, se avisa después). */
  window.nubeEspera = 1200;
  var ESPERA_SIN_RED = 120;
  var enVuelo = 0, heredadas = false, tPinta = null;

  function rechazo(e){
    console.error("La nube rechazó un cambio:", e);
    if(typeof toast !== "function") return;
    toast(e && e.code==="permission-denied"
      ? "Un cambio no se guardó: su cuenta no tiene permiso"
      : "Un cambio no se pudo guardar en la nube — revíselo");
  }
  function acompanar(orig){
    return function(){
      if(window.nubeSinContar) return orig.apply(this, arguments);   // la señal de "en línea" no es trabajo de nadie
      var real = orig.apply(this, arguments);
      enVuelo++; pintarPronto();
      return new Promise(function(res, rej){
        var listo = false;
        var t = setTimeout(function(){ listo = true; res(); }, navigator.onLine===false ? ESPERA_SIN_RED : window.nubeEspera);
        real.then(function(v){ enVuelo--; pintarPronto(); clearTimeout(t); if(!listo){ listo=true; res(v); } },
                  function(e){ enVuelo--; pintarPronto(); clearTimeout(t); if(!listo){ listo=true; rej(e); } else rechazo(e); });
      });
    };
  }
  ["set","update","delete"].forEach(function(m){ F.DocumentReference.prototype[m] = acompanar(F.DocumentReference.prototype[m]); });
  F.WriteBatch.prototype.commit = acompanar(F.WriteBatch.prototype.commit);
  F.CollectionReference.prototype.add = function(d){ var r = this.doc(); return r.set(d).then(function(){ return r; }); };

  /* Cambios que quedaron en cola de una vez anterior (se cerró la app sin señal). */
  window.nubeVigilarCola = function(db){
    var t = setTimeout(function(){ heredadas = true; pintarPronto(); }, 1500);
    db.waitForPendingWrites().then(function(){ clearTimeout(t); heredadas = false; pintarPronto(); }).catch(function(){ clearTimeout(t); });
  };
  window.nubePendientes = function(){ return enVuelo + (heredadas ? 1 : 0); };

  /* Estado del encabezado: lo que de verdad pasa con los datos. */
  function pintar(){
    if(typeof setSync !== "function" || typeof firstSyncDone === "undefined" || !firstSyncDone) return;
    var n = window.nubePendientes();
    if(navigator.onLine===false) setSync("off", "Sin conexión" + (n ? " · "+n+" por subir" : ""));
    else if(n) setSync("busy", "Guardando… ("+n+")");
    else {
      // Los datos ya están en la nube, pero una foto que no ha llegado a Drive no está a salvo: se dice.
      var f = typeof enviosPendientes === "function" ? enviosPendientes().fotos : 0;
      if(f) setSync("busy", f+(f===1 ? " foto por subir ›" : " fotos por subir ›")); else setSync("on", "Todo guardado");
    }
  }
  // Se espera un instante para no parpadear en cada toque.
  function pintarPronto(){ clearTimeout(tPinta); tPinta = setTimeout(pintar, 350); }
  window.nubePintar = pintarPronto;
  window.addEventListener("online", pintarPronto);
  window.addEventListener("offline", pintarPronto);
})();
