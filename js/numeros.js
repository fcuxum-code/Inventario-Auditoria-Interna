/* ================= NÚMEROS DEL BIEN: AS-400 Y SICOIN =================
   Cada bien tiene dos números oficiales. A los nuevos suele faltarles uno: se registran con el que
   traen puesto y el otro llega después. Aquí se agrega el que haga falta, revisando que no lo tenga
   ya otro bien.

   El No. AS-400 es la llave del registro (con él se cruza el reporte oficial). Por eso agregarlo a un
   bien registrado con su SICOIN pasa todo a su nueva llave: datos, historial y foto. El número con que
   estaba queda guardado en 'numerosAnteriores', así una etiqueta ya impresa se sigue leyendo. */
(function(){
  "use strict";
  function esSicoin(v){ return /^0[0-9A-F]{7}$/i.test(v) && /[A-F]/i.test(v); }
  function limpio(v){ return String(v||"").replace(/\s/g,"").toUpperCase(); }

  /* Los dos números como van en los oficios. */
  window.numerosOficiales = function(b){
    var cod = String(b.codigo||"").trim(), sic = String(b.codigoSiges||"").trim();
    var codEsSicoin = !b.as400Sync && cod && (
      (sic && cod.toUpperCase()===sic.toUpperCase()) || (/^0[0-9A-F]{7}$/i.test(cod) && /[A-F]/i.test(cod)));
    return {
      as400: codEsSicoin ? "" : cod,
      sicoin: sic || (codEsSicoin ? cod : "")
    };
  };

  /* Qué números tiene y cuál le falta. Los del AS-400 son siempre solo dígitos: si se registró con
     otra cosa (su SICOIN, "S/N-3"…), el del AS-400 está pendiente. */
  window.numerosDe = function(b){
    var n = numerosOficiales(b), ok = !!b.as400Sync || /^\d+$/.test(n.as400);
    return { as400: ok ? n.as400 : "", sicoin: n.sicoin, otro: ok ? "" : n.as400, faltaAs400: !ok, faltaSicoin: !n.sicoin };
  };

  /* Cambia la llave de un bien conservándolo todo. Devuelve el id nuevo; en pantalla se ve de inmediato. */
  window.cambiarCodigo = function(b, nuevo, extra, mov){
    var id = b.id, viejo = b.codigo||"", nid = bienDocId(nuevo), lote = db.batch();
    var antes = (b.numerosAnteriores||[]).concat(viejo).filter(function(x,i,l){ return x && norm(x)!==norm(nuevo) && l.indexOf(x)===i; });
    var datos = Object.assign({}, b, {codigo:nuevo, numerosAnteriores:antes}, extra||{}); delete datos.id;
    lote.set(db.collection("bienes").doc(nid), datos);
    if(nid!==id) lote.delete(db.collection("bienes").doc(id));
    lote.set(db.collection("movimientos").doc(), Object.assign({ codigo:nuevo, tarjetaAnteriorNumero:"", responsableAnterior:"", tarjetaNuevaNumero:b.tarjetaNumero||"", responsableNuevo:b.responsable||"",
      estado:b.estado||"", ubicacion:b.ubicacion||"", fecha:firebase.firestore.FieldValue.serverTimestamp(), fechaTxt:today(), capturadoPor:META.by||"", cuenta:miCuenta() }, mov));
    if(nid!==id){
      delete BIENES[id];
      [eligeSel, oficioSel, _extraAbiertos].forEach(function(s){ if(s.delete(id)) s.add(nid); });
      _tanda.ids = _tanda.ids.map(function(x){ return x===id ? nid : x; });
      fotoGet("B"+id).then(function(r){ if(!r) return; return fotoPut(Object.assign({}, r, {k:"B"+nid})).then(function(){ colaRenombrar("B"+id, "B"+nid); fotoDel("B"+id); refreshFotoUI("B"+nid); }); }).catch(function(){});
    }
    BIENES[nid] = Object.assign({}, datos, {id:nid}); soltarIndice();
    lote.commit().catch(function(e){ toast("No se pudo cambiar el número: "+(e.message||e)); });
    // El historial se pasa al número nuevo. Si no hay señal, igual se encuentra por numerosAnteriores.
    db.collection("movimientos").where("codigo","==",viejo).get().then(function(s){
      if(!s.size) return; var l = loteLargo(); s.forEach(function(d){ l.update(d.ref, {codigo:nuevo}); }); return l.commit();
    }).catch(function(){});
    return nid;
  };

  function duenio(x){ return (x.codigo||"")+" "+(x.descripcion||"").slice(0,40)+(BAJAS[x.id] ? " (dado de baja)" : x.responsable ? ", con "+x.responsable : ", sin asignar"); }
  /* Agrega un número. Devuelve {id} si quedó o {error} con lo que hay que corregir. */
  window.guardarNumero = function(id, cual, valor){
    var b = BIENES[id], v = limpio(valor), n, otro; if(!b) return {error:"Ese bien ya no está disponible"}; if(!v) return {id:id};
    n = numerosDe(b);
    if(cual==="as400"){
      if(v===n.as400) return {id:id};
      if(esSicoin(v)) return {error:"Ese parece un No. SICOIN: va en la otra casilla"};
      if(!/^\d+$/.test(v)) return {error:"El No. AS-400 lleva solo números"};
      var k = v.replace(/^0+(?=\d)/,"");
      otro = Object.values(BIENES).concat(Object.values(BAJAS)).find(function(x){ return x.id!==id && /^\d+$/.test(x.id) && x.id.replace(/^0+(?=\d)/,"")===k; });
      if(otro) return {error:"Ese número ya lo tiene otro bien: "+duenio(otro)};
      return { id: cambiarCodigo(b, v, n.sicoin && !b.codigoSiges ? {codigoSiges:n.sicoin} : null, { tipoMovimiento:"NUMERO_AGREGADO", observaciones:"Se agregó el No. AS-400 "+v+" (estaba registrado como "+(b.codigo||"")+")" }) };
    }
    v = v.replace(/O/g,"0");                       // el SICOIN no usa la letra O: siempre es un cero
    if(v===limpio(n.sicoin)) return {id:id};
    if(v===limpio(n.as400)) return {error:"Ese es el No. AS-400, no el SICOIN"};
    otro = Object.values(BIENES).concat(Object.values(BAJAS)).find(function(x){ return x.id!==id && (limpio(x.codigoSiges)===v || limpio(x.codigo)===v); });
    if(otro) return {error:"Ese SICOIN ya lo tiene otro bien: "+duenio(otro)};
    if(!/^[0-9A-F]{8}$/.test(v) && !confirm("El No. SICOIN suele tener 8 caracteres, como 007419C9, y usted escribió «"+v+"».\n\n¿Guardarlo así?")) return {error:"Revise el No. SICOIN"};
    var ant = b.codigoSiges||""; b.codigoSiges = v;
    db.collection("bienes").doc(id).update({codigoSiges:v}).catch(function(){ toast("No se pudo guardar"); });
    logMovimiento(b, {tipoMovimiento:"NUMERO_AGREGADO", estado:b.estado||"", ubicacion:b.ubicacion||"", observaciones:ant ? "No. SICOIN corregido de "+ant+" a "+v : "Se agregó el No. SICOIN "+v});
    return {id:id};
  };

  /* ---------- en las tarjetas ---------- */
  window.numerosHtml = function(b){
    var n = numerosDe(b), h = '<span class="inv">'+esc(b.codigo);
    if(n.sicoin && limpio(n.sicoin)!==limpio(b.codigo)) h += ' <small class="invs">· SICOIN '+esc(n.sicoin)+'</small>';
    else if(n.sicoin) h += ' <small class="invs">SICOIN</small>';
    return h+'</span>';
  };
  window.numerosFaltan = function(b){
    if(b.bajaAutorizada || !puedeEditar()) return "";
    var n = numerosDe(b), f = [n.faltaAs400?"No. AS-400":"", n.faltaSicoin?"No. SICOIN":""].filter(Boolean);
    return f.length ? '<button type="button" class="numfalta" onclick="agregarNumeros(\''+b.id+'\')">+ Agregar '+f.join(" y ")+'</button>' : '';
  };
  window.agregarNumeros = function(id){
    if(!requiereEdicion()) return;
    var b = BIENES[id]; if(!b) return; var n = numerosDe(b);
    function c(cual, et, v, falta, ej){ return '<label class="asgc"><span>'+et+(falta?' <b class="falta">falta</b>':'')+'</span><input id="num_'+cual+'" value="'+esc(v)+'" placeholder="'+ej+'" autocomplete="off" autocapitalize="characters" '+(cual==="as400"?'inputmode="numeric"':'')+'></label><div class="numerr" id="numerr_'+cual+'"></div>'; }
    document.getElementById("sheet").innerHTML = '<div class="grip"></div><h3>Números del bien</h3><div class="hint" style="margin-top:-8px">'+esc(b.descripcion||"")+(n.otro?'<br>Está registrado como <b>'+esc(n.otro)+'</b>':'')+'</div>'
      + c("as400","No. AS-400",n.as400,n.faltaAs400,"Ej. 408158")+c("sicoin","No. SICOIN",n.sicoin,n.faltaSicoin,"Ej. 0074203C")
      + '<button class="act g" onclick="agregarNumerosOk(\''+id+'\')">Guardar</button><button class="act o" onclick="closeMenu()">Cancelar</button>';
    showSheet();
    setTimeout(function(){ var i = document.getElementById(n.faltaAs400?"num_as400":"num_sicoin"); if(i && (n.faltaAs400||n.faltaSicoin)) i.focus(); }, 200);
  };
  window.agregarNumerosOk = function(id){
    var va = document.getElementById("num_as400").value, vs = document.getElementById("num_sicoin").value, n = numerosDe(BIENES[id]);
    // Cambiar uno que ya estaba bien es otra cosa que agregar: se confirma aparte.
    if(n.as400 && limpio(va)!==limpio(n.as400) && limpio(va) && !confirm("¿Cambiar el No. AS-400 de "+n.as400+" a "+limpio(va)+"?\n\nSe conserva toda la información y el historial.")) return;
    var r = guardarNumero(id, "sicoin", vs); document.getElementById("numerr_sicoin").textContent = r.error||"";
    var q = r.error ? {} : guardarNumero(id, "as400", va); document.getElementById("numerr_as400").textContent = q.error||"";
    if(r.error || q.error) return;
    closeMenu(); render(); toast("Números guardados ✓");
  };

  /* Desde el menú "Corregir número": por si quedó mal escrito. */
  window.cambiarNumeroBien = function(id){
    if(!requiereEdicion()) return;
    var b = BIENES[id]; if(!b) return; var viejo = b.codigo||"";
    pedirTexto("Corregir número de bien","Escriba el número correcto. Se conserva todo (descripción, marca, serie, tarjeta, foto e historial).", viejo, "text", function(val){
      var nuevo = (val||"").trim(); if(!nuevo) return; if(nuevo===viejo){ toast("Es el mismo número"); return; }
      var nid = bienDocId(nuevo);
      if(nid!==id && (BIENES[nid] || BAJAS[nid])){ alert('Ya existe otro bien con el número "'+nuevo+'". Revise ese registro o use otro número.'); return; }
      if(!confirm('¿Cambiar el número de bien de "'+viejo+'" a "'+nuevo+'"?\n\nSe conserva toda la información y el historial. No se borra ningún dato.')) return;
      cambiarCodigo(b, nuevo, null, { tipoMovimiento:"CORRECCION_NUMERO", observaciones:"Número corregido de "+viejo+" a "+nuevo });
      toast("Número corregido a "+nuevo+" ✓"); render();
    });
  };
})();
