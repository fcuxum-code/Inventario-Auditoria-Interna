/* ================= TRASLADOS POR OPERAR EN EL AS-400 =================
   La revisión dice quién tiene cada bien y el reporte oficial a nombre de quién está. Cuando no
   coinciden hay que operar el traslado en el AS-400. Aquí sale la lista ya armada, agrupada "de
   esta tarjeta a esta otra", para descargarla o copiarla y trabajar frente a la terminal. Al
   marcar un grupo como operado sale de la lista, sin esperar al próximo reporte. */
(function(){
  "use strict";
  var G = [];
  window.trasladosAS400 = function(){
    var m = {}, total = 0;
    Object.values(BIENES).forEach(function(b){
      if(mismoPoseedor(b)!==false) return;
      var k = (b.as400Tarjeta||b.as400Responsable)+"|"+b.tarjetaId; total++;
      (m[k] = m[k] || { deTarj:b.as400Tarjeta||"", deNom:b.as400Responsable||"", aId:b.tarjetaId, bienes:[] }).bienes.push(b);
    });
    var gr = Object.keys(m).map(function(k){ var g = m[k], t = TARJETAS[g.aId]||{}; g.aTarj = t.numero||""; g.aNom = t.responsable||g.bienes[0].responsable||""; g.aEmp = t.empleado||"";
      g.bienes.sort(function(a,b){ return (a.codigo||"").localeCompare(b.codigo||""); }); return g; })
      .sort(function(a,b){ return a.deNom.localeCompare(b.deNom) || a.aNom.localeCompare(b.aNom); });
    return { total:total, grupos:gr };
  };
  window.abrirTrasladosAS400 = function(){
    var x = trasladosAS400(); G = x.grupos; var ed = puedeEditar();
    var h = '<div class="grip"></div><h3>Traslados por operar en AS-400</h3>';
    if(!x.total) h += emptyState("No hay traslados pendientes","Cada bien lo tiene la persona de su tarjeta oficial, o aún no se ha sincronizado el reporte.");
    else h += '<div class="hint" style="margin-top:-8px"><b>'+x.total+'</b> bienes en <b>'+G.length+'</b> traslados. Según el reporte AS-400 están con una persona y la revisión los encontró con otra.</div>'
      + '<button class="act g" onclick="trasladosExcel()">'+icon('download',16,'margin-right:6px')+'Descargar la lista en Excel</button>'
      + G.map(function(g,i){
          return '<div class="tras"><div class="trasde"><small>De</small><b>'+esc(g.deNom||"—")+'</b><span>'+esc(g.deTarj||"sin número")+'</span></div>'
            + '<div class="trasde a"><small>A</small><b>'+esc(g.aNom||"—")+'</b><span>'+(g.aTarj?esc(g.aTarj):'sin número')+'</span></div>'
            + '<div class="trasb">'+g.bienes.map(function(b){ return '<div><b>'+esc(b.codigo)+'</b> '+esc((b.descripcion||"").slice(0,46))+'</div>'; }).join("")+'</div>'
            + '<div class="trasacc"><span class="moretog" onclick="trasladosCopiar('+i+')">'+icon('clipboardCheck',13)+' Copiar números</span>'
            + (!ed ? '' : g.aTarj ? '<span class="moretog" style="color:var(--verde)" onclick="trasladosHecho('+i+')">'+icon('check',13)+' Ya lo operé</span>'
                : '<span class="moretog" style="color:var(--naranja)" onclick="closeMenu();asignarNumeroTarjeta(\''+g.aId+'\')">'+icon('plusCircle',13)+' Falta su No. de tarjeta</span>')+'</div></div>'; }).join("");
    document.getElementById("sheet").innerHTML = h+'<button class="act o" onclick="closeMenu()">Cerrar</button>'; showSheet();
  };
  window.trasladosCopiar = function(i){
    var g = G[i], t = g.bienes.map(function(b){ return b.codigo; }).join("\n");
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function(){ toast(g.bienes.length+" números copiados ✓"); }).catch(function(){ toast("No se pudo copiar"); });
  };
  window.trasladosHecho = function(i){
    if(!requiereEdicion()) return;
    var g = G[i], n = g.bienes.length;
    if(!confirm("¿Ya operó en el AS-400 el traslado de "+n+(n===1?" bien":" bienes")+"?\n\nDe: "+g.deNom+" ("+(g.deTarj||"—")+")\nA: "+g.aNom+" ("+g.aTarj+")\n\nEl responsable oficial de esos bienes pasará a ser "+g.aNom+".")) return;
    var lote = loteLargo(), sello = firebase.firestore.FieldValue.serverTimestamp();
    g.bienes.forEach(function(b){
      lote.update(db.collection("bienes").doc(b.id), { as400Responsable:g.aNom, as400Tarjeta:g.aTarj, as400Empleado:g.aEmp, as400Sync:today(), as400SyncPor:META.by||miCuenta() });
      lote.set(db.collection("movimientos").doc(), { codigo:b.codigo, tipoMovimiento:"OPERADO_AS400", tarjetaAnteriorNumero:g.deTarj, responsableAnterior:g.deNom, tarjetaNuevaNumero:g.aTarj, responsableNuevo:g.aNom,
        estado:b.estado||"", ubicacion:b.ubicacion||"", observaciones:"Traslado operado en el AS-400", fecha:sello, fechaTxt:today(), capturadoPor:META.by||"", cuenta:miCuenta() });
    });
    lote.commit().then(function(){ toast("Traslado marcado como operado ✓"); abrirTrasladosAS400(); }).catch(function(){ toast("No se pudo guardar"); });
  };
  window.trasladosExcel = function(){
    cargarLectorExcel().then(function(ok){
      if(!ok){ toast("No se pudo preparar el Excel"); return; }
      var enc = ["No.","No. AS-400","No. SICOIN","Descripción","Valor","DE tarjeta","DE responsable","A tarjeta","A responsable","A No. empleado","Ubicación","Revisado el"], f = [enc], n = 0;
      trasladosAS400().grupos.forEach(function(g){ g.bienes.forEach(function(b){ n++;
        f.push([n, b.codigo||"", b.codigoSiges||"", b.descripcion||"", Number(b.valor)||0, g.deTarj, g.deNom, g.aTarj||"PROVISIONAL", g.aNom, g.aEmp, b.ubicacion||"", b.fechaVerificacion||""]); }); });
      var ws = XLSX.utils.aoa_to_sheet(f); ws["!cols"] = [5,13,13,44,12,11,32,13,32,13,20,12].map(function(w){ return {wch:w}; });
      enc.forEach(function(_,c){ ws[XLSX.utils.encode_cell({r:0,c:c})].s = { font:{bold:true,color:{rgb:"FFFFFF"}}, fill:{fgColor:{rgb:"1F3864"}}, alignment:{horizontal:"center",wrapText:true} }; });
      ws["!autofilter"] = { ref:XLSX.utils.encode_range({s:{r:0,c:0},e:{r:f.length-1,c:enc.length-1}}) };
      var wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "TRASLADOS AS-400");
      XLSX.writeFile(wb, "Traslados_AS400_"+today().replace(/\//g,"-")+".xlsx"); toast("Lista descargada ✓");
    });
  };
})();
