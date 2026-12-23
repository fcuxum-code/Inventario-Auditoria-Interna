/* ================= ESCÁNER DE ETIQUETAS =================
   La app imprimía las etiquetas con QR, pero para verificar había que leer el número y teclearlo.
   Ahora la cámara las lee y la app resuelve ahí mismo, según con quién se esté:

   - Con una persona ({tarjetaId}): el bien que es suyo queda verificado solo. Si está a nombre de
     alguien más, se ofrece pasárselo con un toque. Al terminar dice cuáles faltaron.
   - En una Nueva toma ({toma:true}): cada etiqueta se agrega a la lista.
   - Suelto ({}): muestra de quién es y deja verificarlo, moverlo o abrir su ficha.

   Usa el lector del propio teléfono (BarcodeDetector) y, donde no existe (iPhone), jsQR, que va
   dentro de la app. También hay un campo para escribir el número si la etiqueta está dañada. */
(function(){
  "use strict";
  var E = null, sonido = null;
  var FORMATOS = ["qr_code","code_128","code_39","code_93","codabar","itf","ean_13","data_matrix"];
  function $(id){ return document.getElementById(id); }

  /* La etiqueta de la app trae la ficha completa ("No: 311968", "SICOIN: …"); otras traen solo el número. */
  function leerTexto(t){
    t = String(t||"").trim();
    var m = /^\s*No\.?\s*:\s*(.+)$/mi.exec(t), s = /^\s*SICOIN\s*:\s*(.+)$/mi.exec(t);
    return { codigo:(m?m[1]:t.split("\n")[0]).trim(), sicoin:s?s[1].trim():"" };
  }
  function buscar(x){
    var ops = [x.codigo, x.sicoin, x.codigo.replace(/^0+(?=\d)/,"")].filter(Boolean);
    for(var i=0;i<ops.length;i++){
      var b = buscarBienPorCodigoOSiges(ops[i]); if(b) return { bien:b };
      var j = BAJAS[bienDocId(ops[i])]; if(j) return { baja:j };
    }
    return {};
  }
  window.escanerInterpretar = function(t){ var x = leerTexto(t); return Object.assign(x, buscar(x)); };

  window.abrirEscaner = function(ctx){
    if(typeof closeMenu==="function") closeMenu();
    cerrar(true);
    E = { ctx:ctx||{}, vistos:{}, n:0, ultimo:"", ultimoTs:0, vivo:true };
    var t = E.ctx.tarjetaId ? TARJETAS[E.ctx.tarjetaId] : null;
    var d = document.createElement("div"); d.id = "escaner";
    d.innerHTML = '<div class="esctop"><button class="mrx" onclick="cerrarEscaner()" aria-label="Cerrar">'+icon('x',20)+'</button>'
        + '<div class="esctit"><b>'+esc(t?t.responsable:(E.ctx.toma?"Agregar a la toma":"Escanear bien"))+'</b><small id="escCuenta"></small></div>'
        + '<button class="mrx" id="escLuz" style="display:none" onclick="escanerLuz()" aria-label="Linterna">'+icon('zap',19)+'</button></div>'
      + '<div class="escvid"><video id="escVideo" playsinline muted></video><div class="escmarco"></div><div class="escmsg" id="escMsg">Abriendo la cámara…</div></div>'
      + '<div class="escpie"><div id="escRes"></div>'
        + '<form class="escman" onsubmit="event.preventDefault();escanerManual()"><input id="escNum" autocomplete="off" autocapitalize="characters" placeholder="O escriba el número"><button type="submit">Buscar</button></form>'
        + (E.ctx.tarjetaId ? '<button class="act g" style="margin-top:8px" onclick="escanerTerminar()">Terminar con esta persona</button>' : '')
      + '</div>';
    document.body.appendChild(d); document.body.style.overflow = "hidden";
    contar(); camara();
  };
  function cerrar(sinDibujar){
    if(E){ E.vivo = false; apagar(); E = null; }
    var d = $("escaner"); if(d){ d.remove(); document.body.style.overflow = ""; if(!sinDibujar && typeof render==="function") render(); }
  }
  window.cerrarEscaner = function(){ cerrar(false); };
  function msg(t){ var m = $("escMsg"); if(m){ m.textContent = t||""; m.style.display = t?"":"none"; } }

  /* ---------- cámara y lectura ---------- */
  function camara(){
    var yo = E;
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){ msg("Este navegador no permite usar la cámara. Escriba el número abajo."); return; }
    navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:{ideal:"environment"}, width:{ideal:1280}, height:{ideal:720} } }).then(function(st){
      if(!yo.vivo){ st.getTracks().forEach(function(t){ t.stop(); }); return; }
      yo.flujo = st; var v = $("escVideo"); v.srcObject = st; v.play().catch(function(){});
      var pista = st.getVideoTracks()[0], cap = pista.getCapabilities ? pista.getCapabilities() : {};
      if(cap && cap.torch) $("escLuz").style.display = "";
      return lector().then(function(leer){ msg(""); ciclo(yo, v, leer); });
    }).catch(function(e){
      if(!yo.vivo) return;
      msg(e && (e.name==="NotAllowedError"||e.name==="SecurityError") ? "Falta el permiso de la cámara: actívelo en el candado de la barra del navegador. Mientras, escriba el número abajo."
        : "No se pudo abrir la cámara. Escriba el número abajo.");
    });
  }
  function apagar(){ if(E){ clearTimeout(E.reloj); if(E.flujo){ E.flujo.getTracks().forEach(function(t){ t.stop(); }); E.flujo = null; } } }
  function lector(){
    if("BarcodeDetector" in window){
      return window.BarcodeDetector.getSupportedFormats().then(function(f){
        f = FORMATOS.filter(function(x){ return f.indexOf(x)>=0; }); if(f.indexOf("qr_code")<0) return conJsQR();
        var det = new window.BarcodeDetector({formats:f});
        return function(v){ return det.detect(v).then(function(r){ return r.length ? r[0].rawValue : null; }); };
      }).catch(conJsQR);
    }
    return conJsQR();
  }
  function conJsQR(){
    return (window.jsQR ? Promise.resolve() : new Promise(function(res, rej){
      var s = document.createElement("script"); s.src = "js/vendor/jsQR.js"; s.onload = res; s.onerror = rej; document.head.appendChild(s);
    })).then(function(){
      var c = document.createElement("canvas"), g = c.getContext("2d", {willReadFrequently:true});
      return function(v){
        var k = Math.min(1, 720/Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth*k); c.height = Math.round(v.videoHeight*k);
        if(!c.width) return Promise.resolve(null);
        g.drawImage(v,0,0,c.width,c.height); var r = window.jsQR(g.getImageData(0,0,c.width,c.height).data, c.width, c.height, {inversionAttempts:"dontInvert"});
        // Las primeras etiquetas se imprimieron en Latin-1; con tildes jsQR las entrega vacías pero trae los bytes.
        return Promise.resolve(r ? (r.data || new TextDecoder("latin1").decode(new Uint8Array(r.binaryData))) : null);
      };
    });
  }
  function ciclo(yo, v, leer){
    if(!yo.vivo || E!==yo) return;
    var ocupado = document.hidden || $("sheet").classList.contains("show") || v.readyState<2;   // con un panel abierto encima no se lee
    (ocupado ? Promise.resolve(null) : leer(v).catch(function(){ return null; })).then(function(t){
      if(t && E===yo) detectado(t);
      yo.reloj = setTimeout(function(){ ciclo(yo, v, leer); }, 140);
    });
  }
  window.escanerLuz = function(){
    var p = E && E.flujo && E.flujo.getVideoTracks()[0]; if(!p) return; E.luz = !E.luz;
    p.applyConstraints({advanced:[{torch:E.luz}]}).catch(function(){}); $("escLuz").classList.toggle("on", E.luz);
  };
  function detectado(t){
    var ahora = Date.now();
    if(t===E.ultimo && ahora-E.ultimoTs < 2500){ E.ultimoTs = ahora; return; }   // la misma etiqueta sigue frente a la cámara
    E.ultimo = t; E.ultimoTs = ahora; procesar(t);
  }
  window.escanerManual = function(){ var i = $("escNum"), t = i.value.trim(); if(!t) return; i.value = ""; i.blur(); procesar(t); };
  function pita(bien){
    try{ if(navigator.vibrate) navigator.vibrate(bien?60:[70,60,70]);
      sonido = sonido || new (window.AudioContext||window.webkitAudioContext)(); var o = sonido.createOscillator(), g = sonido.createGain();
      o.frequency.value = bien?1200:320; g.gain.value = 0.06; o.connect(g); g.connect(sonido.destination); o.start(); o.stop(sonido.currentTime+(bien?0.09:0.22)); }catch(e){}
  }

  /* ---------- qué hacer con lo leído ---------- */
  function procesar(t){
    var x = window.escanerInterpretar(t), b = x.bien; E.actual = b ? b.id : null; E.codigo = x.codigo;
    if(x.baja){ pita(false); return ficha("mal", x.baja, "Dado de baja: "+(x.baja.bajaDocumento||"baja autorizada"), ""); }
    if(E.ctx.toma) return enToma(x);
    if(!b){
      pita(false);
      return resultado("mal", '<b>'+esc(x.codigo)+'</b><small>No está en el inventario.</small>'
        + (puedeEditar()?'<div class="escacc"><button onclick="escanerHallazgo()">Anotar como hallazgo</button></div>':''));
    }
    if(!puedeEditar()){ pita(true); return ficha("", b, quien(b), ""); }
    if(E.ctx.tarjetaId) return conPersona(b);
    pita(true); suelto(b);
  }
  function quien(b){ return b.tarjetaId ? "Con "+(b.responsable||"")+(b.tarjetaNumero?" · Tarj. "+b.tarjetaNumero:"") : "Sin asignar a nadie"; }
  function resultado(cl, html){ $("escRes").innerHTML = '<div class="escres '+cl+'">'+html+'</div>'; }
  function ficha(cl, b, linea, botones){
    resultado(cl, '<b>'+esc(b.codigo)+'</b><span>'+esc(b.descripcion||"(sin descripción)")+'</span><small>'+esc(linea)+'</small>'+botones);
  }
  function estados(b){
    return '<div class="escest">'+[["BUENO","Bueno"],["REGULAR","Regular"],["MALO","Malo"],["PARA BAJA","Para baja"]].map(function(e){
      return '<button class="'+(b.estado===e[0]?"sel":"")+'" onclick="escanerEstado(\''+e[0]+'\')">'+e[1]+'</button>'; }).join("")+'</div>';
  }
  function conPersona(b){
    var t = TARJETAS[E.ctx.tarjetaId];
    if(b.tarjetaId===t.id){
      var ya = b.existe==="SÍ";
      if(!ya) verificarBien(b, "SÍ");
      E.vistos[b.id] = 1; pita(true); contar();
      return ficha("ok", b, (ya?"Ya estaba verificado":"Verificado ✓")+" · estado:", estados(b));
    }
    pita(false);
    ficha("ojo", b, quien(b), '<div class="escacc"><button class="p" onclick="escanerPasar()">'+(b.tarjetaId?'Pasarlo a ':'Asignarlo a ')+esc((t.responsable||"").split(" ")[0])+'</button><button onclick="escanerListo()">Dejarlo así</button></div>');
  }
  function suelto(b){
    ficha(b.existe==="SÍ"?"ok":"", b, quien(b)+(b.existe?" · verificado: "+b.existe:" · sin verificar"),
      '<div class="escacc"><button class="p" onclick="escanerSi()">'+icon('check',16,'margin-right:5px')+'Sí, está aquí</button><button onclick="moverBienes([\''+b.id+'\'])">'+(b.tarjetaId?'Mover a…':'Asignar a…')+'</button><button onclick="escanerVer()">Ver ficha</button></div>');
  }
  window.escanerSi = function(){ var b = BIENES[E.actual]; if(!b) return; verificarBien(b, "SÍ"); E.n++; pita(true); contar(); ficha("ok", b, "Verificado ✓ · estado:", estados(b)); };
  window.escanerEstado = function(e){
    var b = BIENES[E.actual]; if(!b) return;
    b.estado = e; db.collection("bienes").doc(b.id).update({estado:e, actualizado:firebase.firestore.FieldValue.serverTimestamp()}).catch(function(){ toast("No se pudo guardar"); });
    ficha("ok", b, "Verificado ✓ · estado:", estados(b));
  };
  window.escanerPasar = function(){
    var id = E.actual, yo = E; if(!id) return;
    moverDirecto([id], E.ctx.tarjetaId, { alTerminar:function(){ if(E!==yo) return; E.vistos[id] = 1; contar(); var b = BIENES[id]; if(E.actual===id) ficha("ok", b, "Ahora es de "+(b.responsable||"")+" ✓ · estado:", estados(b)); } });
  };
  window.escanerListo = function(){ $("escRes").innerHTML = ""; };
  window.escanerVer = function(){ var b = BIENES[E.actual]; if(!b) return; cerrar(true); mode.view = "home"; mode.q = b.codigo; $("search").value = b.codigo; render(); window.scrollTo(0,0); };
  window.escanerHallazgo = function(){ var c = E.codigo; cerrar(true); render(); newHallazgo(c); };
  function enToma(x){
    var b = x.bien, codigo = b ? b.codigo : x.codigo;
    if(curSes.items.some(function(it){ return bienDocId(it.codigo)===bienDocId(codigo); })){ pita(true); return resultado("", '<b>'+esc(codigo)+'</b><small>Ya está en la lista.</small>'); }
    if(!b){ pita(false); return resultado("ojo", '<b>'+esc(codigo)+'</b><small>No está en el inventario.</small><div class="escacc"><button class="p" onclick="escanerNuevo()">Agregarlo como nuevo</button></div>'); }
    sesAgregar(codigo); pita(true); contar(); ficha("ok", b, "Agregado ✓"+(b.tarjetaId && b.tarjetaId!==curSes.tarjetaId ? " · lo tenía "+(b.responsable||"") : ""), "");
  }
  window.escanerNuevo = function(){ sesAgregar(E.codigo); contar(); resultado("ok", '<b>'+esc(E.codigo)+'</b><small>Agregado como nuevo ✓</small>'); };
  function contar(){
    var c = $("escCuenta"); if(!c || !E) return;
    if(E.ctx.toma){ c.textContent = sesConteo().tiene+" en la lista"; return; }
    if(E.ctx.tarjetaId){ var l = bienesDe(E.ctx.tarjetaId); c.textContent = Object.keys(E.vistos).length+" escaneados · "+l.filter(function(b){ return !b.existe; }).length+" por verificar"; return; }
    c.textContent = E.n ? E.n+" verificados en este recorrido" : "Apunte a la etiqueta";
  }
  /* Al terminar con una persona: qué faltó, para no irse sin resolverlo. */
  window.escanerTerminar = function(){
    var id = E.ctx.tarjetaId, faltan = bienesDe(id).filter(function(b){ return !b.existe; }), n = Object.keys(E.vistos).length;
    cerrar(false);
    if(!faltan.length){ toast(n ? "Todo verificado ✓" : "No queda nada pendiente ✓"); return; }
    $("sheet").innerHTML = '<div class="grip"></div><h3>Faltan '+faltan.length+(faltan.length===1?' bien':' bienes')+'</h3>'
      + '<div class="hint" style="margin-top:-8px">Escaneó '+n+'. Estos siguen sin verificar:</div>'
      + faltan.slice(0,40).map(function(b){ return '<div class="tlist-item"><div><b>'+esc(b.codigo)+'</b><small>'+esc(b.descripcion||"")+'</small></div></div>'; }).join("")
      + '<button class="act n" onclick="closeMenu();marcarPendientesNo(\''+id+'\')">No están aquí: marcarlos NO</button>'
      + '<button class="act o" onclick="closeMenu()">Dejarlos pendientes</button>';
    showSheet();
  };
  document.addEventListener("visibilitychange", function(){ if(!E) return; if(document.hidden) apagar(); else if(!E.flujo) camara(); });
})();
