/* ================= RESPALDO, RESTAURACIÓN Y CIERRE DE AUDITORÍA =================
   La información vivía en un solo lugar (la nube) y el plan gratuito de Firebase no hace copias.
   - Respaldo: un archivo con TODO (bienes, tarjetas, historial, hallazgos, personal y sus fotos).
   - Restaurar: compara el archivo con lo que hay hoy y muestra las diferencias antes de tocar nada.
     Lo normal es "solo lo que falta"; volver todo como estaba pide confirmación escrita. Nunca borra.
   - Cierre: guarda el resultado de la auditoría dentro de cada bien y deja la verificación en blanco
     para empezar la siguiente. Se puede deshacer. */
(function(){
  "use strict";
  var COLS = ["tarjetas","bienes","hallazgos","movimientos","personal","personalFoto"];
  var NOM = {tarjetas:"tarjetas",bienes:"bienes",hallazgos:"hallazgos",movimientos:"movimientos del historial",personal:"empleados",personalFoto:"fotos de empleados"};
  var MARCA = "inv_ai_ultimo_respaldo", R = null;
  function hoja(h){ document.getElementById("sheet").innerHTML = '<div class="grip"></div>'+h; showSheet(); }
  function prog(t){ hoja('<h3>'+esc(t)+'</h3><div class="hint">No cierre la app.</div>'); }

  function aPlano(v){
    if(v && typeof v.toMillis==="function") return {__ts:v.toMillis()};
    if(Array.isArray(v)) return v.map(aPlano);
    if(v && typeof v==="object"){ var o = {}; Object.keys(v).sort().forEach(function(k){ o[k] = aPlano(v[k]); }); return o; }
    return v===undefined ? null : v;
  }
  function dePlano(v){
    if(v && typeof v==="object"){
      if(typeof v.__ts==="number") return firebase.firestore.Timestamp.fromMillis(v.__ts);
      if(Array.isArray(v)) return v.map(dePlano);
      var o = {}; Object.keys(v).forEach(function(k){ o[k] = dePlano(v[k]); }); return o;
    }
    return v;
  }
  /* Lee todo del servidor. Si solo contesta la copia del teléfono, se detiene: un respaldo a medias
     es peor que ninguno, porque se cree que está completo. */
  function leerTodo(){
    if(navigator.onLine===false) return Promise.reject(new Error("se necesita conexión a internet"));
    var datos = {};
    return COLS.reduce(function(p,c){ return p.then(function(){ return db.collection(c).get({source:"server"}); }).then(function(s){ datos[c] = {}; s.forEach(function(d){ datos[c][d.id] = aPlano(d.data()); }); }); }, Promise.resolve()).then(function(){ return datos; });
  }
  function sello(){ var d = new Date(), z = function(n){ return String(n).padStart(2,"0"); }; return d.getFullYear()+"-"+z(d.getMonth()+1)+"-"+z(d.getDate())+"_"+z(d.getHours())+z(d.getMinutes()); }
  function descargar(datos, pref){
    var txt = JSON.stringify({ tipo:"respaldo-inventario", formato:1, fecha:new Date().toISOString(), por:META.by||miCuenta(), colecciones:datos });
    descargarBlob(new Blob([txt], {type:"application/json"}), (pref||"Respaldo_inventario")+"_"+sello()+".json");
    try{ localStorage.setItem(MARCA, new Date().toISOString()); }catch(e){}
  }
  window.respaldoDias = function(){ try{ var t = localStorage.getItem(MARCA); return t ? Math.floor((Date.now()-new Date(t).getTime())/86400000) : null; }catch(e){ return null; } };
  function cuenta(d){ return COLS.filter(function(c){ return d[c] && Object.keys(d[c]).length; }).map(function(c){ return Object.keys(d[c]).length+" "+NOM[c]; }).join(", "); }

  window.abrirRespaldo = function(){
    var dias = respaldoDias();
    hoja('<h3>Respaldo completo</h3><div class="hint" style="margin-top:-8px">Un archivo con todo: bienes, tarjetas, historial, hallazgos y personal. Guárdelo en Drive o en su computadora.</div>'
      + '<div class="note b">'+(dias===null?'Aún no se ha hecho ninguno desde este equipo.':dias===0?'El último se hizo hoy.':'El último se hizo hace '+dias+(dias===1?' día.':' días.'))+'</div>'
      + '<button class="act g" onclick="respaldoHacer()">'+icon('download',16,'margin-right:6px')+'Descargar respaldo</button>'
      + (puedeEditar()?'<button class="act q" onclick="respaldoElegir()">'+icon('upload',16,'margin-right:6px')+'Restaurar desde un archivo…</button>':'')
      + '<div class="hint">Las fotos de los bienes no van en el archivo: están en Drive y en el teléfono donde se tomaron.</div><button class="act o" onclick="closeMenu()">Cerrar</button>');
  };
  window.respaldoHacer = function(){
    prog("Reuniendo la información…");
    return leerTodo().then(function(d){ descargar(d); hoja('<h3>Respaldo descargado ✓</h3><div class="hint">Incluye '+esc(cuenta(d))+'.</div><button class="act o" onclick="closeMenu()">Cerrar</button>'); return true; })
      .catch(function(e){ hoja('<h3>No se hizo el respaldo</h3><div class="syncbox warn">No se pudo leer todo: '+esc(e.message||e)+'</div><button class="act o" onclick="closeMenu()">Cerrar</button>'); return false; });
  };

  /* ---------- restaurar ---------- */
  window.respaldoElegir = function(){
    if(!requiereEdicion()) return;
    var i = document.createElement("input"); i.type = "file"; i.accept = ".json,application/json"; i.id = "respIn"; i.hidden = true; document.body.appendChild(i);
    i.onchange = function(){ var f = i.files[0]; i.remove(); if(!f) return; f.text().then(respaldoComparar); };
    i.click();
  };
  window.respaldoComparar = function(txt){
    var a; try{ a = JSON.parse(txt); }catch(e){}
    if(!a || a.tipo!=="respaldo-inventario" || !a.colecciones || !a.colecciones.bienes){ toast("Ese archivo no es un respaldo de esta app"); return; }
    prog("Comparando con lo que hay hoy…");
    return leerTodo().then(function(hoy){
      R = { falta:[], distinto:[], hoy:hoy, fecha:a.fecha, por:a.por, n:{} };
      COLS.forEach(function(c){
        var viejo = a.colecciones[c]||{}, n = {falta:0, distinto:0, extra:0};
        Object.keys(viejo).forEach(function(id){
          if(!(id in hoy[c])){ R.falta.push([c,id,viejo[id]]); n.falta++; }
          else if(JSON.stringify(aPlano(viejo[id]))!==JSON.stringify(hoy[c][id])){ R.distinto.push([c,id,viejo[id]]); n.distinto++; }
        });
        n.extra = Object.keys(hoy[c]).filter(function(id){ return !(id in viejo); }).length; R.n[c] = n;
      });
      hoja('<h3>Restaurar respaldo</h3><div class="hint" style="margin-top:-8px">Del '+esc(new Date(a.fecha).toLocaleString("es-GT"))+(a.por?' · '+esc(a.por):'')+'</div>'
        + '<table class="resptab"><tr><th></th><th>Faltan hoy</th><th>Cambiaron</th><th>Nuevos</th></tr>'+COLS.map(function(c){ var n = R.n[c]; return '<tr><td>'+NOM[c]+'</td><td>'+n.falta+'</td><td>'+n.distinto+'</td><td>'+n.extra+'</td></tr>'; }).join("")+'</table>'
        + '<div class="hint">Lo «nuevo» (creado después del respaldo) no se toca en ningún caso.</div>'
        + (R.falta.length?'<button class="act g" onclick="respaldoRestaurar(false)">Recuperar solo lo que falta ('+R.falta.length+')</button>':'<div class="note b">No falta nada de lo que había en el respaldo.</div>')
        + (R.distinto.length?'<div class="syncbox warn"><b>Volver todo como estaba.</b> También regresa '+R.distinto.length+' registros que cambiaron desde entonces: se perderían esos cambios. Antes se descarga un respaldo de hoy.<input id="respOk" class="offld" style="margin-top:8px" placeholder="Escriba RESTAURAR" autocapitalize="characters"><button class="act n" onclick="respaldoRestaurar(true)">Volver todo como estaba</button></div>':'')
        + '<button class="act o" onclick="closeMenu()">Cancelar</button>');
    }).catch(function(e){ closeMenu(); toast("No se pudo comparar: "+(e.message||e)); });
  };
  window.respaldoRestaurar = function(todo){
    if(!R || !requiereEdicion()) return;
    if(todo){
      if((document.getElementById("respOk").value||"").trim().toUpperCase()!=="RESTAURAR"){ toast("Escriba RESTAURAR para confirmar"); return; }
      descargar(R.hoy, "Respaldo_antes_de_restaurar");
    }
    var ops = todo ? R.falta.concat(R.distinto) : R.falta, lote = loteLargo(); R = null; prog("Restaurando "+ops.length+" registros…");
    ops.forEach(function(o){ lote.set(db.collection(o[0]).doc(o[1]), dePlano(o[2])); });
    return lote.commit().then(function(){ closeMenu(); toast(ops.length+" registros restaurados ✓"); if(typeof cargarPersonalOtraVez==="function") cargarPersonalOtraVez(); render(); })
      .catch(function(e){ closeMenu(); toast("La restauración no terminó: "+(e.message||e)); });
  };

  /* ---------- cierre de auditoría ---------- */
  function periodos(){ var p = {}; Object.values(BIENES).concat(Object.values(BAJAS)).forEach(function(b){ Object.keys(b.auditorias||{}).forEach(function(k){ p[k] = 1; }); }); return Object.keys(p).sort(); }
  window.auditoriasAnteriores = periodos;
  window.abrirCierre = function(){
    if(!requiereEdicion()) return;
    var s = statsGlobales(), h = new Date(), an = h.getMonth()<2 ? h.getFullYear()-1 : h.getFullYear(), ps = periodos(), falta = s.total-s.done;
    hoja('<h3>Cerrar auditoría y empezar otra</h3>'
      + '<div class="syncbox"><b>Al cerrar:</b><ul><li>El resultado de cada bien (SÍ/NO, estado, lugar, con quién y quién lo verificó) queda guardado en su ficha y en el Excel.</li><li>La verificación queda en blanco para la nueva auditoría.</li><li>No cambian las tarjetas, ubicaciones, fotos, observaciones ni bajas.</li><li>Se puede deshacer.</li></ul></div>'
      + (falta?'<div class="syncbox warn"><b>Todavía faltan '+falta+' bienes por verificar</b> ('+s.pct+'% de avance). Quedarán como «sin verificar» en esta auditoría.</div>':'')
      + '<label class="oflbl">Nombre de la auditoría que termina</label><input id="cieNom" class="offld" value="'+an+'" maxlength="20">'
      + '<div class="hint">Primero se descarga un respaldo completo. Le recomiendo generar también el reporte en Excel antes de cerrar.</div>'
      + '<button class="act q" onclick="closeMenu();generarExcel()">Generar reporte en Excel</button>'
      + '<button class="act n" onclick="cierreAplicar()">Respaldar y cerrar</button>'
      + (ps.length?'<div class="msec">Auditorías cerradas</div>'+ps.map(function(p){ return '<div class="tlist-item"><div><b>'+esc(p)+'</b></div><span class="moretog" onclick="cierreDeshacer(\''+esc(p)+'\')">Deshacer</span></div>'; }).join(""):'')
      + '<button class="act o" onclick="closeMenu()">Cancelar</button>');
  };
  window.cierreAplicar = function(){
    var nom = (document.getElementById("cieNom").value||"").trim().replace(/[^\wÁÉÍÓÚÑáéíóúñ -]/g,"").replace(/ /g,"_");
    if(!nom){ toast("Escriba el nombre de la auditoría"); return; }
    if(periodos().indexOf(nom)>=0){ toast("Ya hay una auditoría cerrada con ese nombre"); return; }
    var L = Object.values(BIENES);
    if(!confirm("¿Cerrar la auditoría «"+nom+"»?\n\n"+L.length+" bienes quedarán listos para verificarse de nuevo. El resultado actual se conserva.")) return;
    prog("Respaldando…");
    return leerTodo().then(function(d){
      descargar(d, "Respaldo_cierre_"+nom); prog("Cerrando la auditoría…");
      var lote = loteLargo();
      L.forEach(function(b){
        var u = { existe:"", fechaVerificacion:"", verificadoPor:"" };
        u["auditorias."+nom] = { existe:b.existe||"", estado:b.estado||"", ubicacion:b.ubicacion||"", responsable:b.responsable||"", tarjeta:b.tarjetaNumero||"", fecha:b.fechaVerificacion||"", por:b.verificadoPor||"" };
        lote.update(db.collection("bienes").doc(b.id), u);
      });
      return lote.commit();
    }).then(function(){ closeMenu(); homeTab = "pend"; goHome(); toast("Auditoría «"+nom+"» cerrada ✓"); })
      .catch(function(e){ closeMenu(); toast("No se cerró: "+(e.message||e)); });
  };
  /* Solo regresa la verificación a los bienes que no se hayan vuelto a revisar; a los demás se les
     respeta lo nuevo y conservan el resultado anterior. */
  window.cierreDeshacer = function(p){
    var L = Object.values(BIENES).filter(function(b){ return b.auditorias && b.auditorias[p] && !b.existe; });
    if(!L.length){ toast("Todos los bienes ya se volvieron a verificar"); return; }
    if(!confirm("¿Deshacer el cierre de «"+p+"»?\n\n"+L.length+" bienes recuperan su verificación anterior.")) return;
    var lote = loteLargo(), FV = firebase.firestore.FieldValue;
    L.forEach(function(b){ var a = b.auditorias[p], u = { existe:a.existe||"", fechaVerificacion:a.fecha||"", verificadoPor:a.por||"" }; u["auditorias."+p] = FV.delete(); lote.update(db.collection("bienes").doc(b.id), u); });
    return lote.commit().then(function(){ closeMenu(); render(); toast("Cierre deshecho ✓"); }).catch(function(){ toast("No se pudo deshacer"); });
  };
})();
