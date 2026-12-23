/* ================= INICIO: QUÉ SIGUE =================
   El inicio mostraba seis bloques de cifras antes de llegar a la primera persona, y cada pendiente
   estaba en un lugar distinto. Ahora responde una sola pregunta: ¿qué falta por hacer? Cada renglón
   aparece solo si hay algo pendiente, dice cuánto es y lleva directo a resolverlo. */
(function(){
  "use strict";
  var ULTIMA = "inv_ai_ultima_persona", verTodo = false;
  function pl(n, uno, varios){ return n===1 ? uno : varios; }

  // Se recuerda a quién se estaba revisando, para continuar ahí.
  var _abrir = window.openPerson;
  window.openPerson = function(id){ try{ localStorage.setItem(ULTIMA, id); }catch(e){} return _abrir.apply(this, arguments); };

  function pendientes(d){
    var L = [], ed = puedeEditar();
    function r(cl, ic, titulo, sub, accion){ L.push({cl:cl, ic:ic, titulo:titulo, sub:sub, accion:accion}); }
    if(ed && sesTieneAlgo(curSes)){
      var c = curSes.items.length;
      r("urg","clipboardCheck","Terminar la toma de "+(curSes.persona||"(sin nombre)"), c+pl(c," bien anotado"," bienes anotados")+" sin guardar","newSession()");
    }
    var ult = null; try{ ult = localStorage.getItem(ULTIMA); }catch(e){}
    var sig = d.faltan.filter(function(x){ return x.t.id===ult; })[0] || d.faltan[0];
    if(sig) r("prin","play",(sig.t.id===ult?"Seguir con ":"Empezar con ")+(sig.t.responsable||""), pl(sig.f,"Falta 1 bien","Faltan "+sig.f+" bienes")+" · "+d.porVerificar+" en total, "+d.faltan.length+pl(d.faltan.length," persona"," personas"),"openPerson('"+sig.t.id+"')");
    if(d.sinAsignar) r("","user",d.sinAsignar+pl(d.sinAsignar," bien sin asignar"," bienes sin asignar"), d.viejos?d.viejos+" con más de "+UMBRAL_DIAS_PENDIENTE+" días":"Nadie los tiene a su nombre","openPendientes()");
    var tp = tarjetasPendientes().length;
    if(tp && ed) r("","clipboardCheck",tp+pl(tp," persona sin número de tarjeta"," personas sin número de tarjeta"),"Ya tienen bienes; falta indicar a qué tarjeta van","abrirTarjetasPendientes()");
    var tr = trasladosAS400(), nt = tr.grupos.length;
    if(tr.total) r("","swap",tr.total+pl(tr.total," bien por trasladar en AS-400"," bienes por trasladar en AS-400"),nt+pl(nt," traslado: lo tiene"," traslados: los tiene")+" alguien distinto al de la tarjeta oficial","abrirTrasladosAS400()");
    if(d.no) r("mal","alertTriangle",d.no+pl(d.no," bien no encontrado"," bienes no encontrados"),"Marcados NO en la revisión","abrirDiscrepancias()");
    if(d.fuera.p) r("mal","users",d.fuera.p+pl(d.fuera.p," responsable ya no está"," responsables ya no están")+" en el listado", d.fuera.b+pl(d.fuera.b," bien por reasignar"," bienes por reasignar"),"inicioVerFuera()");
    var hz = Object.keys(HALLAZGOS).length;
    if(hz) r("","camera",hz+pl(hz," hallazgo anotado"," hallazgos anotados"),"Bienes encontrados que no están en ninguna tarjeta","openHall()");
    var en = enviosPendientes();
    if(en.fotos || en.correos) r("","cloudUp",[en.fotos?en.fotos+pl(en.fotos," foto"," fotos"):"", en.correos?en.correos+pl(en.correos," correo"," correos"):""].filter(Boolean).join(" y ")+" por enviar",
      META.gsUrl ? "Solo en este teléfono. Salen al haber señal; toque para intentar ahora" : "Solo en este teléfono: falta configurar Drive en el menú", META.gsUrl ? "enviosProcesar();toast('Intentando enviar…')" : "openMenu()");
    if(ed){
      var dias = respaldoDias();
      if(dias===null || dias>=7) r("","shield","Hacer un respaldo", dias===null?"Aún no hay ninguno hecho en este equipo":"El último fue hace "+dias+" días","abrirRespaldo()");
    }
    return L;
  }

  window.renderInicio = function(v){
    var s = statsGlobales(), faltan = [], completas = [], fueraP = {}, fueraB = 0;
    tarjetasActivas().forEach(function(t){
      var l = bienesDe(t.id); if(!l.length) return;    // tarjetas que se quedaron sin bienes: nada que revisar
      var h = doneCount(l), fuera = responsableFuera(t.responsable), x = { t:t, n:l.length, h:h, f:l.length-h, fuera:fuera };
      if(fuera){ fueraP[t.responsable] = 1; fueraB += l.length; }
      (x.f ? faltan : completas).push(x);
    });
    faltan.sort(function(a,b){ return b.f-a.f; });
    var fueraTotal = Object.keys(fueraP).length;
    if(homeTab==="fuera" && !fueraTotal) homeTab = "pend";
    var d = { faltan:faltan, porVerificar:faltan.reduce(function(a,x){ return a+x.f; },0), sinAsignar:s.pendCount, viejos:s.pendViejos, no:s.disc, fuera:{p:fueraTotal, b:fueraB} };
    var L = pendientes(d), visibles = verTodo ? L : L.slice(0,4);

    var h = '<div class="sigue"><div class="siguet">Qué sigue</div>'
      + (L.length ? visibles.map(function(x){
          return '<button class="siguer '+x.cl+'" onclick="'+esc(x.accion)+'"><span class="siguei">'+icon(x.ic,19)+'</span><span class="siguex"><b>'+esc(x.titulo)+'</b><small>'+esc(x.sub)+'</small></span><span class="siguev">›</span></button>'; }).join("")
        : '<div class="siguenada">'+icon('check',18,'margin-right:7px')+'Todo al día. No hay nada pendiente.</div>')
      + (L.length>4 ? '<button class="siguemas" onclick="inicioVerMas()">'+(verTodo?'Ver menos':'Ver '+(L.length-4)+' más')+'</button>' : '')+'</div>';

    h += '<div class="cifras"><div><small>Valor del inventario</small><b>'+money(s.valorTotal)+'</b><small>'+s.total+' bienes</small></div>'
      + '<div onclick="abrirPendientesAS400()" role="button"><small>Cargadas al AS-400 ›</small><b>'+s.as400Ok+' de '+s.tarjetas+' tarjetas</b><div class="locbarwrap"><div class="locbar" style="width:'+s.as400Pct+'%"></div></div></div></div>';

    function tab(id, txt, n, cl){ return '<div class="fp '+(cl||"")+' '+(homeTab===id?"on":"")+'" onclick="setHomeTab(\''+id+'\')">'+txt+' ('+n+')</div>'; }
    h += '<div class="filters homefilters">'+tab("pend","Pendientes",faltan.length)+tab("ok","Completas",completas.length)
      + tab("bajas","De baja",Object.keys(BAJAS).length,"fp-baja")+(fueraTotal?tab("fuera","Ya no están",fueraTotal,"fp-baja"):"")+'</div>';

    if(homeTab==="bajas") h += renderListaBajas();
    else if(homeTab==="fuera") h += '<div class="hint">Sus bienes siguen a su nombre. Abra la ficha y use <b>Mover o desasignar</b>.</div>'+faltan.concat(completas).filter(function(x){ return x.fuera; }).map(fila).join("");
    else if(homeTab==="ok") h += completas.length ? completas.map(fila).join("") : emptyState("Aún no hay tarjetas completas","Aparecerán aquí cuando verifique todos los bienes de un responsable.");
    else if(!faltan.length) h += emptyState("¡Todo verificado!","No queda ningún bien pendiente en las tarjetas activas.");
    else {
      // Desglose por tipo de bien: al tocar uno se abren esos pendientes listos para verificar.
      var cat = {}; faltan.forEach(function(x){ bienesDe(x.t.id).forEach(function(b){ if(b.existe) return; var c = categoriaBien(b); (cat[c.cod] = cat[c.cod]||{n:0,nombre:c.nombre}).n++; }); });
      var cs = Object.keys(cat).sort(function(a,b){ return cat[b].n-cat[a].n; });
      if(cs.length>1) h += '<div class="catfila">'+cs.map(function(c){ return '<span onclick="verPendientesCategoria(\''+c+'\')"><b>'+cat[c].n+'</b> '+esc(cat[c].nombre)+'</span>'; }).join("")+'</div>';
      h += faltan.map(fila).join("");
    }
    v.innerHTML = h;
  };
  function fila(x){
    var t = x.t, p = Math.round(x.h/x.n*100);
    return '<div class="prow'+(x.fuera?' fuera':'')+'" onclick="openPerson(\''+t.id+'\')"><div class="ring" style="--p:'+p+'"><span class="ringtxt">'+x.h+'/'+x.n+'</span></div>'
      +'<div class="pinfo"><div class="pname">'+esc(t.responsable||"(sin nombre)")+'</div><div class="pmeta">Tarjeta '+(t.numero?esc(t.numero):(t.provisional?"provisional":"(pendiente)"))
      +(t.as400Actualizado?' <span class="chip c-as400">'+icon('check',10,'margin-right:2px')+'AS-400</span>':'')
      +(x.f?' <span class="chip c-falta">'+pl(x.f,"falta 1","faltan "+x.f)+'</span>':'')
      +(x.fuera?' <span class="chip c-baja">ya no está en el listado</span>':'')+'</div></div><div style="color:var(--chev);font-size:20px">›</div></div>';
  }
  /* Novedades: se muestra una vez por equipo, para que quien ya usaba la app sepa dónde quedó todo. */
  window.inicioNovedades = function(){
    try{ if(localStorage.getItem("inv_ai_novedades")==="85") return; localStorage.setItem("inv_ai_novedades","85"); }catch(e){ return; }
    var N = [["scan","Escanear","Apunte a la etiqueta QR: el bien se verifica solo, o se pasa a la persona con quien está."],
      ["swap","Mover a otra persona","En cada bien, en un solo paso y con «Deshacer». También varios a la vez, desde la ficha de la persona."],
      ["home","Qué sigue","El inicio dice qué falta y lo lleva directo. «Responsables» ahora se llama «Inicio»."],
      ["cloudUp","Sin señal","Todo queda en el teléfono, incluso una toma a medias, y se sube solo. Arriba dice si ya está todo guardado."],
      ["shield","Respaldo y cierre","En el menú: copia completa de todo, y cerrar la auditoría para empezar la siguiente."]];
    document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>Novedades</h3><div class="novlista">'+N.map(function(n){ return '<div><span class="siguei">'+icon(n[0],18)+'</span><span><b>'+n[1]+'</b><small>'+n[2]+'</small></span></div>'; }).join("")+'</div><button class="act g" onclick="closeMenu()">Entendido</button>';
    showSheet();
  };
  window.inicioVerMas = function(){ verTodo = !verTodo; render(); };
  window.inicioVerFuera = function(){ setHomeTab("fuera"); var f = document.querySelector(".homefilters"); if(f) f.scrollIntoView({block:"start"}); window.scrollBy(0,-120); };
})();
