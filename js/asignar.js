/* ================= ASIGNAR BIENES NUEVOS, UNO POR UNO =================
   Los bienes nuevos van cada uno con una persona distinta. Esta pantalla sigue el orden en que se
   trabaja frente al bien: foto, datos, a quién se le asigna, y pasa sola al siguiente. El que ya se
   asignó sale de la lista. Se puede empezar por cualquiera (el que se tenga enfrente) y saltar.
   Lo que se escribe se guarda en el momento: si se deja a medias, no se pierde. */
(function(){
  "use strict";
  var A = null;   // { ids, i, destino, hechos:[], saltados:{} }
  var recientes = [];
  function $(id){ return document.getElementById(id); }
  function bien(){ return A && BIENES[A.ids[A.i]]; }

  /* ids: la lista que se está viendo. desde: el bien por el que se empieza. */
  window.abrirAsignar = function(ids, desde){
    if(!requiereEdicion()) return;
    ids = ids.filter(function(id){ return BIENES[id] && !BIENES[id].tarjetaId; });
    if(!ids.length){ toast("Esos bienes ya están asignados"); return; }
    if(typeof asegurarPersonal==="function") asegurarPersonal(function(){ if(A && !A.destino && $("asgQ")) window.asignarBuscar(); });
    A = { ids:ids, i:Math.max(0, ids.indexOf(desde)), destino:null, hechos:[], saltados:{} };
    var d = $("asignar"); if(!d){ d = document.createElement("div"); d.id = "asignar"; document.body.appendChild(d); }
    document.body.style.overflow = "hidden";
    pintar();
  };
  // Desde una tarjeta de la lista: se empieza por ese y se sigue con los demás de la misma lista.
  window.asignarDesde = function(id){ var l = _tanda.ids.map(function(x){ return x && x.id ? x.id : x; }); abrirAsignar(l.indexOf(id)>=0 ? l : [id], id); };
  window.asignarLista = function(){ abrirAsignar(_tanda.ids.map(function(x){ return x && x.id ? x.id : x; })); };
  window.asignarCerrar = function(){ var d = $("asignar"); if(!d) return; guardarDatos(); d.remove(); A = null; document.body.style.overflow = ""; render(); };

  function quedan(){ return A.ids.filter(function(id){ return BIENES[id] && !BIENES[id].tarjetaId; }).length; }
  function campo(k, et, ph){ var b = bien(); return '<label class="asgc"><span>'+et+'</span><input data-k="'+k+'" value="'+esc(b[k]||"")+'" placeholder="'+(ph||"")+'" autocomplete="off" onchange="asignarCampo(this)"></label>'; }
  function pintar(){
    var b = bien(), n = quedan();
    if(!b || b.tarjetaId) return n ? avanzar(1, true) : fin();
    A.destino = null; A.ubicTocada = !!b.ubicacion;
    $("asignar").innerHTML = '<div class="esctop"><button class="mrx" onclick="asignarCerrar()" aria-label="Volver a la lista">'+icon('x',20)+'</button>'
        + '<div class="esctit"><b>'+(n===1?'Último por asignar':'Quedan '+n+' por asignar')+'</b><small>'+(A.hechos.length?A.hechos.length+(A.hechos.length===1?' asignado':' asignados')+' hasta ahora':'Foto, datos y a quién')+'</small></div>'
        + (n>1?'<button class="asgsalta" onclick="asignarSaltar()">Saltar ›</button>':'')+'</div>'
      + '<div class="asgcuerpo"><div class="asgid">'+numerosHtml(b)+'<span>'+money(b.valor)+'</span></div>'
        + numeros(b)
        + (b.fechaCompra?'<div class="asgfecha">Comprado: '+esc(b.fechaCompra)+'</div>':'')
        + '<div class="asgfoto"><button class="fotobtn" id="fb_B'+b.id+'" data-label="Tomar foto" onclick="takePhoto(\'B'+b.id+'\')">'+icon('camera',18)+' Tomar foto</button><img class="thumb" id="th_B'+b.id+'" style="display:none" onclick="viewPhoto(\'B'+b.id+'\')" alt="Foto del bien">'
          + (b.fotoUrl?'<a class="drivefoto" href="'+esc(b.fotoUrl)+'" target="_blank" rel="noopener">Ya tiene foto en Drive ›</a>':'')+'</div>'
        + campo("descripcion","Descripción")
        + '<div class="asgdos">'+campo("marca","Marca")+campo("modelo","Modelo")+campo("serie","No. de serie")+campo("fechaCompra","Fecha de compra","DD/MM/AAAA")+'</div>'
        + '<div class="asgt">Estado</div><div class="escest" id="asgEst"></div>'
        + '<div class="asgt">Ubicación</div><div class="escest dos" id="asgUb"></div>'
        + campo("observaciones","Observaciones","Opcional")
        + '<div class="asgt">¿A quién se le asigna?</div><div id="asgPer"></div></div>'
      + '<div class="asgpie"><button class="act g" id="asgOk" onclick="asignarOk()"></button></div>';
    botones(); persona(); $("asignar").querySelector(".asgcuerpo").scrollTop = 0;
    refreshFotoUI("B"+b.id);
  }
  /* Si le falta el No. AS-400 o el SICOIN, se pide aquí mismo. */
  function numeros(b){
    var n = numerosDe(b); if(!n.faltaAs400 && !n.faltaSicoin) return "";
    function c(k, et, ej){ return '<label class="asgc"><span>'+et+' <b class="falta">falta</b></span><input data-num="'+k+'" placeholder="'+ej+'" autocomplete="off" autocapitalize="characters" '+(k==="as400"?'inputmode="numeric" ':'')+'onchange="asignarNumero(this,1)"><small class="numerr"></small></label>'; }
    return '<div class="asgdos asgnum">'+(n.faltaAs400?c("as400","No. AS-400","Si ya lo tiene"):"")+(n.faltaSicoin?c("sicoin","No. SICOIN","Si ya lo tiene"):"")+'</div>';
  }
  /* alSalir: viene de tocar otra cosa. Los avisos se pintan un momento después: si la pantalla se
     corre mientras el dedo está tocando, ese toque se pierde. */
  window.asignarNumero = function(el, alSalir){
    var id = A.ids[A.i], r = guardarNumero(id, el.dataset.num, el.value), nid = r.id;
    if(alSalir) setTimeout(avisos, 350); else avisos();
    function avisos(){
      el.parentNode.querySelector(".numerr").textContent = r.error||""; if(r.error) return;
      if(el.value.trim()) el.parentNode.querySelector(".falta").textContent = "✓";
      var v = el.isConnected && A && A.ids[A.i]===nid && $("asignar").querySelector(".asgid .inv"); if(v) v.outerHTML = numerosHtml(bien());
    }
    if(r.error) return false;
    if(el.value.trim()) el.readOnly = true;
    if(r.id!==id){
      // Se cambian los datos en su lugar, sin redibujar: así no se pierde el toque que venía después.
      A.ids[A.i] = r.id; A.hechos.forEach(function(h){ if(h.id===id) h.id = r.id; });
      var f = $("asignar").querySelector(".asgfoto .fotobtn"), t = $("asignar").querySelector(".asgfoto .thumb");
      f.id = "fb_B"+r.id; f.setAttribute("onclick","takePhoto('B"+r.id+"')"); t.id = "th_B"+r.id; t.setAttribute("onclick","viewPhoto('B"+r.id+"')");
    }
    return true;
  };
  function numerosBien(){ return Array.prototype.every.call(document.querySelectorAll("#asignar input[data-num]"), function(i){ if(i.readOnly || !i.value.trim() || asignarNumero(i)) return true; i.focus(); return false; }); }
  function botones(){
    var b = bien();
    $("asgEst").innerHTML = [["BUENO","Bueno"],["REGULAR","Regular"],["MALO","Malo"]].map(function(e){ return '<button class="'+(b.estado===e[0]?"sel":"")+'" onclick="asignarPoner(\'estado\',\''+e[0]+'\')">'+e[1]+'</button>'; }).join("");
    $("asgUb").innerHTML = LOCS.map(function(L,i){ return '<button class="'+(b.ubicacion===L?"sel":"")+'" onclick="asignarPoner(\'ubicacion\','+i+')">'+esc(L)+'</button>'; }).join("");
  }
  /* Cada dato se guarda al salir del campo. */
  function guardar(k, v){ var b = bien(); if(!b || (b[k]||"")===v) return; b[k] = v; markCampo(b.id, k, v); }
  window.asignarCampo = function(el){ guardar(el.dataset.k, el.value.trim()); };
  window.asignarPoner = function(k, v){ if(k==="ubicacion"){ v = LOCS[v]; A.ubicTocada = true; } guardar(k, bien()[k]===v ? "" : v); botones(); };
  function guardarDatos(){ if(bien()) document.querySelectorAll("#asignar input[data-k]").forEach(window.asignarCampo); }

  /* ---------- persona ---------- */
  function filaPersona(d, i, lista){ return '<button class="asgp" onclick="asignarElegir('+i+',\''+lista+'\')"><b>'+esc(d.nombre)+'</b><small>'+moverDetalle(d)+'</small></button>'; }
  function persona(){
    var d = A.destino;
    $("asgPer").innerHTML = d
      ? '<div class="asgsel"><div><b>'+esc(d.nombre)+'</b><small>'+(d.numero?'Tarjeta '+esc(d.numero):'La tarjeta se indica después')+'</small></div><button onclick="asignarElegir(-1)">Cambiar</button></div>'
      : '<input id="asgQ" class="offld" type="text" autocomplete="off" placeholder="Nombre, No. de tarjeta o de empleado" oninput="asignarBuscar()"><div id="asgL"></div>';
    var ok = $("asgOk"), ultimo = quedan()===1;
    ok.disabled = !d;
    ok.innerHTML = d ? icon('check',17,'margin-right:7px')+'Asignar a '+esc(d.soloNumero?d.nombre.toLowerCase():d.nombre.split(" ")[0])+(ultimo?'':' y seguir') : 'Elija a quién se le asigna';
    if(!d) window.asignarBuscar();
  }
  window.asignarBuscar = function(){
    var txt = ($("asgQ")||{value:""}).value.trim(), nueva = moverPersonaNueva(txt);
    if(!normNombre(txt)){ A.vista = recientes; $("asgL").innerHTML = recientes.length ? '<div class="asgrec">Recientes</div>'+recientes.map(function(d,i){ return filaPersona(d,i,"r"); }).join("") : ""; return; }
    A.vista = moverBuscarPersona(txt).slice(0,6);
    $("asgL").innerHTML = A.vista.map(function(d,i){ return filaPersona(d,i,"v"); }).join("") || (nueva ? '<button class="asgp" onclick="asignarElegir(-2)"><b>'+(nueva.soloNumero?'Usar empleado No. '+esc(txt):'Usar «'+esc(txt)+'»')+'</b><small>'+(nueva.soloNumero?'Su nombre y su tarjeta se completan después':'Persona nueva; su tarjeta se indica después')+'</small></button>' : '<div class="hint">Sin coincidencias.</div>');
  };
  window.asignarElegir = function(i, de){
    var b = bien();
    A.destino = i===-1 ? null : i===-2 ? moverPersonaNueva($("asgQ").value) : (de==="r"?recientes:A.vista)[i];
    // Si no se ha elegido ubicación, se propone la de la persona (la de su ficha en Personal).
    if(A.destino && !A.ubicTocada){ var u = ubicacionDePersona(A.destino.nombre); if(LOCS.indexOf(u)>=0){ guardar("ubicacion", u); botones(); } }
    persona();
    if(i===-1){ var q = $("asgQ"); if(q) q.focus(); } else { var c = $("asignar").querySelector(".asgcuerpo"); c.scrollTop = c.scrollHeight; }
  };

  /* ---------- asignar y pasar al siguiente ---------- */
  window.asignarOk = function(){
    var d = A && A.destino; if(!bien() || !d || A.ocupado || !numerosBien()) return;   // un número repetido o mal escrito se corrige antes
    var b = bien();
    guardarDatos(); A.ocupado = true; var yo = A, id = b.id;
    moverA([id], d, { verif:true, ubic:null, alFallar:function(){ yo.ocupado = false; },
      alTerminar:function(tid){
        yo.ocupado = false; var x = Object.assign({}, d, {id:tid});
        recientes = [x].concat(recientes.filter(function(r){ return r.nombre!==x.nombre; })).slice(0,4);
        yo.hechos.push({ id:id, d:x }); delete yo.saltados[id];
        if(A===yo) avanzar(1);
      },
      alDeshacer:function(){ yo.hechos = yo.hechos.filter(function(h){ return h.id!==id; }); if(A===yo){ A.i = A.ids.indexOf(id); pintar(); } } });
  };
  function avanzar(){
    if(!quedan()) return fin();
    var n = A.ids.length, k = 0;
    do { A.i = (A.i+1)%n; k++; } while(k<=n && (!BIENES[A.ids[A.i]] || BIENES[A.ids[A.i]].tarjetaId));
    pintar();
  }
  window.asignarSaltar = function(){ guardarDatos(); avanzar(); };

  function fin(){
    var g = {}; A.hechos.forEach(function(h){ (g[h.d.nombre] = g[h.d.nombre]||{d:h.d,ids:[]}).ids.push(h.id); });
    var L = Object.values(g), conCorreo = META.gsUrl ? L.filter(function(x){ return correoDe(x.d); }) : [];
    A.grupos = conCorreo;
    $("asignar").innerHTML = '<div class="esctop"><button class="mrx" onclick="asignarCerrar()" aria-label="Cerrar">'+icon('x',20)+'</button><div class="esctit"><b>Listo</b><small>No queda ninguno por asignar en esta lista</small></div></div>'
      + '<div class="asgcuerpo"><div class="asgid"><b>'+A.hechos.length+(A.hechos.length===1?' bien asignado':' bienes asignados')+'</b></div>'
      + L.map(function(x){ return '<div class="tlist-item"><div><b>'+esc(x.d.nombre)+'</b><small>'+x.ids.map(function(i){ return esc((BIENES[i]||{}).codigo||i); }).join(", ")+'</small></div></div>'; }).join("")
      + (conCorreo.length?'<button class="act q" id="asgCorreo" onclick="asignarAvisar()">'+icon('mail',16,'margin-right:7px')+'Avisar por correo a '+conCorreo.length+(conCorreo.length===1?' persona':' personas')+'</button>':'')
      + '</div><div class="asgpie"><button class="act g" onclick="asignarCerrar()">Terminar</button></div>';
  }
  function correoDe(d){ return d.correo || (TARJETAS[d.id]||{}).correo || ""; }
  /* El mismo aviso que manda Nueva toma: a cada persona, solo lo que se le asignó. */
  window.asignarAvisar = function(){
    var bt = $("asgCorreo"); if(bt) bt.remove();
    A.grupos.forEach(function(x){
      notificarPersona({ correo:correoDe(x.d), persona:x.d.nombre, items:x.ids.map(function(i){ var b = BIENES[i]; return { codigo:b.codigo, desc:b.descripcion, valor:b.valor, estado:b.estado, ubic:b.ubicacion, fotoUrl:b.fotoUrl||"", foto:b.fotoBien?1:0, iid:"" }; }) }, x.d.numero||"");
    });
  };
})();
