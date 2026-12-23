/* ================= MOVER BIENES A OTRA PERSONA, EN UN PASO =================
   Antes eran dos trámites: quitar el bien de la tarjeta y luego abrir una Nueva toma para
   dárselo a alguien más. Aquí se elige a quién y listo: cambia el bien, queda el movimiento en
   el historial de cada uno, se puede ajustar la ubicación y hay unos segundos para deshacer. */
(function(){
  "use strict";
  var M = null;   // { ids, destino, ubic, verif, alTerminar }
  var CAMPOS = ["tarjetaId","tarjetaNumero","responsable","tarjetaAnteriorNumero","responsableAnterior","ubicacion","existe","estado","fechaVerificacion","verificadoPor","colaborador","esNuevo"];
  function hoja(){ return document.getElementById("sheet"); }
  function plural(n){ return n+(n===1?" bien":" bienes"); }

  /* A quién se le puede dar: todas las tarjetas activas y, además, el personal que aún no tiene. */
  function destinos(){
    // Muchas tarjetas no guardan el No. de empleado ni el correo: se toman de su ficha en Personal.
    var P = typeof listaPersonal==="function" ? listaPersonal() : [], porNom = {}, porNum = {};
    P.forEach(function(p){ porNom[normNombre(p.nombre)] = p; if(p.empleado) porNum["#"+p.empleado] = p; });
    var lista = tarjetasActivas().map(function(t){ var p = porNom[normNombre(t.responsable)] || (t.empleado && porNum["#"+t.empleado]) || {};
      return { id:t.id, numero:t.numero||"", nombre:t.responsable||"", empleado:String(t.empleado||p.empleado||""), correo:t.correo||p.correo||"", n:bienesDe(t.id).length, otro:p.nombre||"" }; });
    var con = {}; lista.forEach(function(d){ con[normNombre(d.nombre)] = 1; if(d.empleado) con["#"+d.empleado] = 1; });
    P.forEach(function(p){
      if(con[normNombre(p.nombre)] || (p.empleado && con["#"+p.empleado])) return;
      lista.push({ id:null, numero:"", nombre:p.nombre, empleado:String(p.empleado||""), correo:p.correo||"", n:0 });
    });
    return lista.filter(function(d){ return d.nombre; }).sort(function(a,b){ return a.nombre.localeCompare(b.nombre); });
  }
  /* Busca por nombre, No. de tarjeta o de empleado. Con un número, el que coincide exacto va primero. */
  window.moverBuscarPersona = function(txt){
    var q = normNombre(txt), pal = q.split(" ").filter(Boolean);
    function exacto(d){ return q && (String(d.empleado)===q || String(d.numero)===q) ? 0 : 1; }
    return destinos().filter(function(d){ var t = [normNombre(d.nombre), normNombre(d.otro), d.numero, d.empleado].join(" "); return pal.every(function(p){ return t.indexOf(p)>=0; }); })
      .map(function(d,i){ return [exacto(d), i, d]; }).sort(function(a,b){ return a[0]-b[0] || a[1]-b[1]; }).map(function(x){ return x[2]; });
  };
  /* Lo escrito no coincide con nadie: persona nueva. Si es un número, es su No. de empleado y el nombre queda pendiente. */
  window.moverPersonaNueva = function(txt){
    txt = txt.trim(); var num = /^\d{3,}$/.test(txt);
    return num || txt.length>4 ? { id:null, numero:"", nombre:num?"EMPLEADO "+txt:txt, empleado:num?txt:"", correo:"", n:0, soloNumero:num } : null;
  };
  window.moverDetalle = function(d){ return (d.numero ? 'Tarjeta '+esc(d.numero) : d.id ? 'Tarjeta provisional' : 'Aún sin tarjeta: se le crea una provisional')+(d.empleado && d.nombre!=="EMPLEADO "+d.empleado ? ' · Empleado '+esc(d.empleado) : ''); };
  // Con la persona ya elegida (js/asignar.js). destino.id vacío = se le crea tarjeta provisional.
  window.moverA = function(ids, destino, opc){ if(requiereEdicion()) ejecutar(Object.assign({ ids:ids, destino:destino, verif:true, ubic:null }, opc||{})); };
  window.moverBienes = function(ids, opc){
    if(!requiereEdicion()) return;
    ids = ids.filter(function(id){ return BIENES[id]; });
    if(!ids.length){ toast("Esos bienes ya no están disponibles"); return; }
    M = Object.assign({ ids:ids, destino:null, ubic:null, verif:true, vista:[] }, opc||{});
    if(typeof asegurarPersonal==="function") asegurarPersonal(function(){ if(M && !M.destino && document.getElementById("mvLista")) filtrar(); });
    var origenes = {}; ids.forEach(function(id){ var b = BIENES[id]; origenes[b.responsable||"Sin asignar"] = 1; });
    hoja().innerHTML = '<div class="grip"></div><h3>'+(BIENES[ids[0]].tarjetaId?'Mover ':'Asignar ')+plural(ids.length)+'</h3>'
      + '<div class="hint" style="margin-top:-8px">'+(ids.length===1 ? '<b>'+esc(BIENES[ids[0]].codigo)+'</b> '+esc(BIENES[ids[0]].descripcion||"") : ids.slice(0,6).map(function(i){ return esc(BIENES[i].codigo); }).join(", ")+(ids.length>6?"…":""))
        + '<br>Ahora: '+esc(Object.keys(origenes).slice(0,3).join(", "))+'</div>'
      + '<div class="fld"><input id="mvQ" type="text" autocomplete="off" placeholder="¿A quién? Nombre, No. de tarjeta o de empleado" oninput="moverFiltrar()" class="offld"></div>'
      + '<div id="mvLista"></div><button class="act o" onclick="closeMenu()">Cancelar</button>';
    filtrar(); showSheet();
    setTimeout(function(){ var q = document.getElementById("mvQ"); if(q) q.focus(); }, 200);
  };
  function filtrar(){
    var libre = (document.getElementById("mvQ")||{value:""}).value.trim(), nueva = moverPersonaNueva(libre);
    var unico = M.ids.every(function(i){ return BIENES[i] && BIENES[i].tarjetaId===BIENES[M.ids[0]].tarjetaId; }) ? BIENES[M.ids[0]].tarjetaId : null;
    M.vista = moverBuscarPersona(libre).filter(function(d){ return !(d.id && d.id===unico); }).slice(0,60);   // unico: ya lo tiene esa persona
    document.getElementById("mvLista").innerHTML = M.vista.map(function(d,i){
      return '<div class="tlist-item" onclick="moverElegir('+i+')"><div><b>'+esc(d.nombre)+'</b><small>'
        + moverDetalle(d)+(d.id ? ' · '+plural(d.n) : '')
        + '</small></div><span style="color:var(--chev)">›</span></div>'; }).join("")
      || (nueva ? '<div class="hint">'+(nueva.soloNumero?'Nadie con ese número.':'Nadie con ese nombre.')+'</div><button class="act q" onclick="moverNuevo()">'+(nueva.soloNumero?'Usar empleado No. '+esc(libre)+' (nombre pendiente)':'Usar «'+esc(libre)+'» como persona nueva')+'</button>' : '<div class="hint">Sin coincidencias.</div>');
  }
  window.moverFiltrar = filtrar;
  window.moverElegir = function(i){ M.destino = M.vista[i]; if(M.destino) confirmar(); };
  window.moverNuevo = function(){ M.destino = moverPersonaNueva(document.getElementById("mvQ").value); if(M.destino) confirmar(); };
  function confirmar(){
    var d = M.destino;
    hoja().innerHTML = '<div class="grip"></div><h3>'+plural(M.ids.length)+' → '+esc(d.nombre)+'</h3>'
      + '<div class="hint" style="margin-top:-8px">'+(d.numero?'Tarjeta '+esc(d.numero):'Tarjeta provisional'+(d.id?'':' nueva'))+'</div>'
      + '<label class="oflbl">¿Cambia de ubicación?</label><div class="bgrp ubic" id="mvUbic">'
        + [""].concat(LOCS).map(function(L){ return '<button type="button" class="btn ubicbtn '+((M.ubic||"")===L?"sel":"")+'" data-u="'+esc(L)+'" onclick="moverUbic(this)">'+(L?esc(L):"Sigue igual")+'</button>'; }).join("")+'</div>'
      + '<label class="synccheck" style="margin-top:12px"><input type="checkbox" id="mvVerif" '+(M.verif?"checked":"")+'><span><b>Ya comprobé que lo tiene.</b> Queda verificado (SÍ) con fecha de hoy. Quítelo si solo es un cambio en papel.</span></label>'
      + '<button class="act g" onclick="moverAplicar()">'+icon('check',16,'margin-right:6px')+'Confirmar</button>'
      + '<button class="act o" onclick="moverVolver()">Elegir a otra persona</button>';
    showSheet();
  }
  window.moverUbic = function(el){ M.ubic = el.dataset.u || null; el.parentNode.querySelectorAll(".btn").forEach(function(x){ x.classList.toggle("sel", x===el); }); };
  window.moverVolver = function(){ moverBienes(M.ids, { alTerminar:M.alTerminar }); };
  window.moverAplicar = function(){
    if(!M || !M.destino) return;
    M.verif = !!(document.getElementById("mvVerif")||{}).checked;
    var m = M; M = null; closeMenu();
    ejecutar(m);
  };
  // Sin preguntar: la usa el escáner cuando ya se sabe con quién se está.
  window.moverDirecto = function(ids, tarjetaId, opc){
    var t = TARJETAS[tarjetaId]; if(!t || !requiereEdicion()) return;
    ejecutar(Object.assign({ ids:ids, verif:true, ubic:null, destino:{ id:t.id, numero:t.numero||"", nombre:t.responsable||"" } }, opc||{}));
  };

  function ejecutar(m){
    var FV = firebase.firestore.FieldValue, sello = FV.serverTimestamp(), lote = loteLargo(), d = m.destino;
    var previos = [], movs = [], tarjetaNueva = null, tid = d.id;
    if(!tid){
      tid = "PEND_"+bienDocId(d.nombre);
      if(!TARJETAS[tid]) tarjetaNueva = tid;
      lote.set(db.collection("tarjetas").doc(tid), { numero:"", responsable:d.nombre, empleado:d.empleado||"", correo:d.correo||"", puesto:"", tipo:"INDIVIDUAL",
        activa:true, provisional:true, creada:sello, actualizada:sello }, {merge:true});
    }
    m.ids.forEach(function(id){
      var b = BIENES[id]; if(!b || b.tarjetaId===tid) return;
      previos.push({ id:id, b:Object.assign({}, b) });
      var upd = { tarjetaId:tid, tarjetaNumero:d.numero||"", responsable:d.nombre,
        tarjetaAnteriorNumero:b.tarjetaNumero||"", responsableAnterior:b.responsable||"", actualizado:sello };
      if(m.ubic) upd.ubicacion = m.ubic;
      // "Lo usa" se refería a alguien del lugar anterior; si era el mismo responsable ya no aplica.
      if(b.colaborador && (normNombre(b.colaborador)===normNombre(b.responsable) || normNombre(b.colaborador)===normNombre(d.nombre))) upd.colaborador = "";
      if(b.esNuevo) upd.esNuevo = false;   // ya tiene dueño: deja de ser "nuevo", igual que en Nueva toma
      if(m.verif){ upd.existe = "SÍ"; upd.fechaVerificacion = today(); upd.verificadoPor = META.by||""; } else upd.existe = "";
      lote.update(db.collection("bienes").doc(id), upd);
      var ref = db.collection("movimientos").doc(); movs.push(ref);
      lote.set(ref, { codigo:b.codigo, tipoMovimiento:"REASIGNACION", tarjetaAnteriorNumero:b.tarjetaNumero||"", responsableAnterior:b.responsable||"",
        tarjetaNuevaNumero:d.numero||"", responsableNuevo:d.nombre, existe:upd.existe, estado:b.estado||"", ubicacion:m.ubic||b.ubicacion||"",
        observaciones: b.tarjetaId ? "Movido a otra persona" : "Asignado a una persona", fecha:sello, fechaTxt:today(), capturadoPor:META.by||"", cuenta:miCuenta() });
    });
    if(!previos.length){ toast("Ya los tiene esa persona"); return; }
    if(typeof eligeModo!=="undefined"){ eligeModo = null; eligeSel.clear(); }
    lote.commit().then(function(){
      toastAccion(plural(previos.length)+' con '+d.nombre+' ✓', "Deshacer", function(){ deshacer(previos, movs, tarjetaNueva, m.alDeshacer); });
      render(); if(m.alTerminar) m.alTerminar(tid);
    }).catch(function(e){ if(m.alFallar) m.alFallar(); toast("No se pudo mover: "+(e.message||e)); });
  }
  function deshacer(previos, movs, tarjetaNueva, alDeshacer){
    var FV = firebase.firestore.FieldValue, lote = loteLargo();
    previos.forEach(function(p){
      var upd = { actualizado: p.b.actualizado || FV.serverTimestamp() };
      CAMPOS.forEach(function(c){ upd[c] = p.b[c]===undefined ? FV.delete() : p.b[c]; });
      lote.update(db.collection("bienes").doc(p.id), upd);
    });
    movs.forEach(function(r){ lote.delete(r); });
    if(tarjetaNueva) lote.delete(db.collection("tarjetas").doc(tarjetaNueva));
    lote.commit().then(function(){ toast("Listo: quedó como estaba"); render(); if(alDeshacer) alDeshacer(); }).catch(function(){ toast("No se pudo deshacer"); });
  }
})();
