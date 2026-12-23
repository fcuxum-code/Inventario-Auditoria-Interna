(function(){
  "use strict";
  // Herramientas de administración: ver bienes por ubicación y asignar tarjeta en lote.
  // Se integran como dos entradas más del menú ☰ (mismo look que el resto de la app),
  // en vez de un botón flotante con un panel propio.
  var norm=function(s){return (s||'').toString().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();};
  var UBIC = ["Oficinas Centrales","Anexo C.C. z.4","Anexo Torre Café","Archivo General"];

  /* Trabajan con los datos vivos de la app. Antes hacían su propia copia de toda la base: gastaba
     cientos de lecturas, no veía los cambios hechos después e incluía bienes dados de baja. */
  function buscarPersona(q){
    var nq=norm(q); if(!nq) return [];
    return Object.values(BIENES).filter(function(b){ return [b.responsable,b.colaborador,b.observaciones,b.tarjetaNumero,b.tarjetaId].some(function(x){ return norm(x).indexOf(nq)>=0; }); });
  }
  /* Pone bienes en una tarjeta por su número y deja el movimiento de cada uno en el historial. */
  function asignarTarjeta(ids,numero,responsable){
    var tid=bienDocId(numero), t=TARJETAS[tid]||Object.values(TARJETAS).find(function(x){ return x.activa!==false && norm(x.numero)===norm(numero); });
    var resp=responsable||(t&&t.responsable)||'';
    if(!resp) return Promise.reject(new Error('Esa tarjeta es nueva: escriba también el responsable'));
    var FV=firebase.firestore.FieldValue, sello=FV.serverTimestamp(), lote=loteLargo(), n=0; if(t) tid=t.id;
    lote.set(db.collection('tarjetas').doc(tid), t?{responsable:resp,actualizada:sello}:{numero:numero,activa:true,responsable:resp,tipo:'INDIVIDUAL',creada:sello,actualizada:sello},{merge:true});
    ids.forEach(function(id){
      var b=BIENES[id]; if(!b) return; n++;
      lote.update(db.collection('bienes').doc(id),{tarjetaId:tid,tarjetaNumero:numero,responsable:resp,tarjetaAnteriorNumero:b.tarjetaNumero||'',responsableAnterior:b.responsable||'',actualizado:sello});
      lote.set(db.collection('movimientos').doc(),{codigo:b.codigo,tipoMovimiento:'REASIGNACION',tarjetaAnteriorNumero:b.tarjetaNumero||'',responsableAnterior:b.responsable||'',tarjetaNuevaNumero:numero,responsableNuevo:resp,
        estado:b.estado||'',ubicacion:b.ubicacion||'',observaciones:'Asignación de tarjeta en lote',fecha:sello,fechaTxt:today(),capturadoPor:META.by||'',cuenta:miCuenta()});
    });
    return lote.commit().then(function(){ return n; });
  }

  /* ---------- Ver bienes por ubicación ---------- */
  window.herrAbrirUbicacion=function(){
    var h='<div class="grip"></div><h3>Bienes por ubicación</h3>'
      +'<div class="note">Elige una ubicación para ver los bienes registrados ahí.</div>'
      +'<div style="display:flex;flex-wrap:wrap;gap:8px;margin:10px 0">'
      + UBIC.map(function(u){ return '<button type="button" class="herrUbicBtn btn" style="flex:0 0 auto;padding:9px 14px" data-u="'+u.replace(/"/g,'&quot;')+'">'+u+'</button>'; }).join('')
      +'</div>'
      +'<button class="act o" onclick="closeMenu()">Cerrar</button>';
    document.getElementById('sheet').innerHTML=h;
    showSheet();
    document.querySelectorAll('.herrUbicBtn').forEach(function(btn){
      btn.addEventListener('click', function(){ herrVerUbicacion(btn.dataset.u); });
    });
  };
  // Se abre como filtro de la búsqueda: las mismas tarjetas de siempre, con todas sus acciones.
  window.herrVerUbicacion=function(u){
    closeMenu(); mode.view='home'; mode.q=''; document.getElementById('search').value='';
    resetFiltrosBusqueda(); searchFiltros.ubic=u; mostrarFiltros=true; render(); window.scrollTo(0,0);
  };

  /* ---------- Asignar tarjeta en lote ---------- */
  window.herrAbrirAsignarLote=function(){
    if(typeof requiereEdicion==='function' && !requiereEdicion()) return;
    var h='<div class="grip"></div><h3>Asignar tarjeta en lote</h3>'
      +'<div class="note">Busca por empleado o número de tarjeta, marca los bienes y asígnales un número de tarjeta a todos de una vez.</div>'
      +'<div class="fld"><input id="herrPersQ" type="text" placeholder="Nombre de empleado o No. de tarjeta"></div>'
      +'<button class="act p" onclick="herrBuscarLote()">Buscar</button>'
      +'<div id="herrPersResult" style="margin-top:8px"></div>'
      +'<div id="herrPersAssign" style="display:none;border-top:1px solid var(--linea);padding-top:10px;margin-top:10px">'
        +'<label>No. de tarjeta *</label><input id="herrAsgNum" type="text" style="width:100%;padding:10px;border:1.4px solid var(--linea);border-radius:9px;margin-bottom:8px">'
        +'<label>Responsable</label><input id="herrAsgResp" type="text" style="width:100%;padding:10px;border:1.4px solid var(--linea);border-radius:9px;margin-bottom:10px">'
        +'<button class="act g" onclick="herrConfirmarLote()">Asignar a seleccionados</button>'
        +'<div id="herrAsgMsg" style="margin-top:8px;font-weight:600;font-size:13px"></div>'
      +'</div>'
      +'<button class="act o" onclick="closeMenu()">Cerrar</button>';
    document.getElementById('sheet').innerHTML=h;
    showSheet();
    setTimeout(function(){
      var q=document.getElementById('herrPersQ');
      if(q){ q.focus(); q.addEventListener('keydown',function(e){ if(e.key==='Enter') herrBuscarLote(); }); }
    },150);
  };
  window.herrBuscarLote=function(){
    var q=document.getElementById('herrPersQ').value;
    var box=document.getElementById('herrPersResult');
    var asg=document.getElementById('herrPersAssign');
    if(!q.trim()){ box.innerHTML='<div class="hint">Escribe un nombre o número.</div>'; asg.style.display='none'; return; }
    var list=buscarPersona(q);
    if(!list.length){ box.innerHTML=emptyState('Sin resultados'); asg.style.display='none'; return; }
    box.innerHTML='<div class="hint">'+list.length+' bien(es) encontrados</div>'
      +'<label style="display:flex;align-items:center;gap:6px;font-size:13px;margin:4px 0 8px"><input type="checkbox" id="herrSelAll" checked> Seleccionar todos</label>'
      + list.map(function(b){
          return '<label class="tlist-item" style="cursor:pointer"><span style="display:flex;align-items:center;gap:10px;flex:1;min-width:0">'
            +'<input type="checkbox" class="herrBchk" data-id="'+esc(b.id)+'" checked>'
            +'<span style="min-width:0"><b>'+esc(b.id)+'</b><small style="display:block">'+esc(b.responsable||'—')+' · Tarj. '+esc(b.tarjetaNumero||'—')+(b.ubicacion?' · '+esc(b.ubicacion):'')+'</small></span></span></label>';
        }).join('');
    asg.style.display='block';
    var selAll=document.getElementById('herrSelAll');
    selAll.onchange=function(){ document.querySelectorAll('.herrBchk').forEach(function(c){c.checked=selAll.checked;}); };
    var cnt={}; list.forEach(function(b){ if(b.responsable) cnt[b.responsable]=(cnt[b.responsable]||0)+1; });
    var top=Object.entries(cnt).sort(function(a,b){return b[1]-a[1];})[0];
    if(top) document.getElementById('herrAsgResp').value=top[0];
  };
  window.herrConfirmarLote=async function(){
    if(typeof requiereEdicion==='function' && !requiereEdicion()) return;
    var num=document.getElementById('herrAsgNum').value.trim();
    var resp=document.getElementById('herrAsgResp').value.trim();
    var msg=document.getElementById('herrAsgMsg');
    var ids=Array.prototype.slice.call(document.querySelectorAll('.herrBchk')).filter(function(c){return c.checked;}).map(function(c){return c.dataset.id;});
    if(!num){ msg.style.color='var(--rojo)'; msg.textContent='Escribe el número de tarjeta.'; return; }
    if(!ids.length){ msg.style.color='var(--rojo)'; msg.textContent='Selecciona al menos un bien.'; return; }
    if(!confirm('¿Asignar la tarjeta '+num+' a '+ids.length+' bien(es)?')) return;
    msg.style.color='var(--gris)'; msg.textContent='Asignando…';
    try{
      var n=await asignarTarjeta(ids,num,resp);
      msg.style.color='var(--verde)'; msg.textContent='✓ Tarjeta '+num+' asignada a '+n+' bien(es).';
      herrBuscarLote();
    }catch(e){ msg.style.color='var(--rojo)'; msg.textContent='Error: '+e.message; }
  };

  /* ---------- Inyectar entradas en el menú ☰ ---------- */
  var origOpenMenu=window.openMenu;
  if(typeof origOpenMenu==='function'){
    window.openMenu=function(){
      origOpenMenu.apply(this,arguments);
      var sheet=document.getElementById('sheet'); if(!sheet) return;
      if(sheet.querySelector('#herrMenuMarker')) return;
      /* Antes se colgaba de la opción "Fusionar tarjetas duplicadas". Al quitarse esa opción
         estas dos se iban al final del menú, debajo de Cerrar sesión, así que ahora se
         cuelgan del encabezado "Herramientas", que es su sección. */
      var anchor=null;
      var secciones=sheet.querySelectorAll('.msec');
      for(var i=0;i<secciones.length;i++){
        if(/Herramientas/i.test(secciones[i].textContent)){ anchor=secciones[i]; break; }
      }
      var html='<div class="mitem" onclick="herrAbrirUbicacion()"><span class="ic">'+icon('search',20)+'</span><div><b id="herrMenuMarker">Ver bienes por ubicación</b><small>Buscar todo lo que hay en un lugar</small></div></div>'
        +'<div class="mitem" onclick="herrAbrirAsignarLote()"><span class="ic">'+icon('layers',20)+'</span><div><b>Asignar tarjeta en lote</b><small>Por empleado o No. de tarjeta, varios bienes a la vez</small></div></div>';
      if(anchor) anchor.insertAdjacentHTML('afterend', html);
      else sheet.insertAdjacentHTML('beforeend', html);
    };
  }
})();
