/* ================= PERSONAS CON TARJETA PENDIENTE =================
   En el recorrido se asigna rápido, solo con el nombre o el número de empleado: la persona queda con
   una tarjeta provisional. Aquí están todas juntas para completarlas después: su nombre (si solo se
   puso el número) y a qué tarjeta van. Si esa tarjeta ya existe, los bienes se pasan a ella. */
(function(){
  "use strict";
  function sinNombre(t){ return /^EMPLEADO \d+$/.test(t.responsable||""); }
  function pl(n){ return n+(n===1?" bien":" bienes"); }
  window.tarjetasPendientes = function(){ return tarjetasActivas().filter(function(t){ return (t.provisional || !t.numero) && bienesDe(t.id).length; }); };
  function dePersonal(t){ return !t.empleado || typeof listaPersonal!=="function" ? null : listaPersonal().find(function(p){ return String(p.empleado).trim()===String(t.empleado).trim(); }); }

  window.abrirTarjetasPendientes = function(){
    var L = tarjetasPendientes(); if(!L.length){ closeMenu(); return; }
    document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>Falta su número de tarjeta</h3><div class="hint" style="margin-top:-8px">Toque a la persona para indicar a qué tarjeta van sus bienes.</div>'
      + L.map(function(t){ return '<div class="tlist-item" onclick="asignarNumeroTarjeta(\''+t.id+'\',1)"><div><b>'+esc(t.responsable||"(sin nombre)")+'</b><small>'+(sinNombre(t)?'Falta el nombre · ':t.empleado?'Empleado '+esc(t.empleado)+' · ':'')+pl(bienesDe(t.id).length)+'</small></div><span style="color:var(--chev)">›</span></div>'; }).join("")
      + '<button class="act o" onclick="closeMenu()">Cerrar</button>';
    showSheet();
  };
  /* lista=1: al guardar regresa a la lista, para seguir con la siguiente. */
  window.asignarNumeroTarjeta = function(id, lista){
    if(!requiereEdicion()) return;
    var t = TARJETAS[id]; if(!t) return;
    var p = sinNombre(t) && dePersonal(t);
    document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>¿A qué tarjeta van?</h3><div class="hint" style="margin-top:-8px">'+pl(bienesDe(id).length)+(t.empleado?' · Empleado '+esc(t.empleado):'')+'</div>'
      + '<label class="asgc"><span>Nombre</span><input id="tpNom" value="'+esc(p?p.nombre:sinNombre(t)?"":t.responsable||"")+'" placeholder="Nombre completo" autocomplete="off"></label>'
      + '<label class="asgc"><span>No. de tarjeta</span><input id="tpNum" value="'+esc(t.numero||"")+'" placeholder="Si aún no lo tiene, déjelo vacío" autocomplete="off" inputmode="numeric"></label>'
      + '<button class="act g" onclick="tarjetaPendOk(\''+id+'\','+(lista?1:0)+')">Guardar</button><button class="act o" onclick="'+(lista?'abrirTarjetasPendientes()':'closeMenu()')+'">'+(lista?'Volver':'Cancelar')+'</button>';
    showSheet();
    setTimeout(function(){ var n = document.getElementById("tpNom"), i = n && !n.value ? n : document.getElementById("tpNum"); if(i) i.focus(); }, 200);
  };
  window.tarjetaPendOk = function(id, lista){
    var t = TARJETAS[id], nom = document.getElementById("tpNom").value.trim() || t.responsable || "", num = document.getElementById("tpNum").value.trim();
    var otra = num && tarjetasActivas().find(function(x){ return x.id!==id && norm(x.numero)===norm(num); });
    var bs = bienesDe(id), sello = firebase.firestore.FieldValue.serverTimestamp(), l = loteLargo(), dic;
    if(otra){
      if(!confirm("La tarjeta "+otra.numero+" ya existe, a nombre de "+(otra.responsable||"(sin nombre)")+".\n\n¿Pasar ahí "+(bs.length===1?"el bien":"los "+bs.length+" bienes")+" de "+nom+"?")) return;
      bs.forEach(function(b){
        l.update(db.collection("bienes").doc(b.id), { tarjetaId:otra.id, tarjetaNumero:otra.numero, responsable:otra.responsable||"" });
        l.set(db.collection("movimientos").doc(), { codigo:b.codigo, tipoMovimiento:"REASIGNACION", tarjetaAnteriorNumero:"", responsableAnterior:t.responsable||"", tarjetaNuevaNumero:otra.numero, responsableNuevo:otra.responsable||"",
          existe:b.existe||"", estado:b.estado||"", ubicacion:b.ubicacion||"", observaciones:"Se indicó su tarjeta (estaba en una provisional)", fecha:sello, fechaTxt:today(), capturadoPor:META.by||"", cuenta:miCuenta() });
      });
      // La provisional ya cumplió: no se borra, solo deja de aparecer. Lo que sabía de la persona pasa a su tarjeta.
      l.set(db.collection("tarjetas").doc(id), { activa:false, unidaA:otra.id, actualizada:sello }, {merge:true});
      dic = {}; if(t.empleado && !otra.empleado) dic.empleado = t.empleado; if(t.correo && !otra.correo) dic.correo = t.correo;
      if(Object.keys(dic).length) l.set(db.collection("tarjetas").doc(otra.id), dic, {merge:true});
    } else {
      dic = { responsable:nom, actualizada:sello }; if(num){ dic.numero = num; dic.provisional = false; }
      var p = dePersonal(t); if(p && p.correo && !t.correo) dic.correo = p.correo;
      l.set(db.collection("tarjetas").doc(id), dic, {merge:true});
      bs.forEach(function(b){ l.update(db.collection("bienes").doc(b.id), { tarjetaNumero:num||b.tarjetaNumero||"", responsable:nom }); });
    }
    l.commit().then(function(){
      toast(otra?"Pasados a la tarjeta "+otra.numero+" ✓":num?"Tarjeta "+num+" guardada ✓":"Nombre guardado ✓");
      if(otra && mode.tarjetaId===id) openPerson(otra.id); else render();
      if(lista) abrirTarjetasPendientes(); else closeMenu();
    }).catch(function(e){ toast("No se pudo guardar: "+(e.message||e)); });
  };
})();
