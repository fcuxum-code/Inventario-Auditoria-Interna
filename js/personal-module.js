/* ===== MODULO PERSONAL + ALARMAS INTELIGENTES (anadido; no altera logica existente) ===== */
(function(){
  function db(){ return firebase.firestore(); }
  var PERSONAL=[], PACTIVOS=null, perFiltro='todos', perQ='', perScroll=0;
  function esc(x){ return (x==null?'':String(x)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
  function normNombre(s){ return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim().toUpperCase(); }
  var STOP={de:1,la:1,los:1,las:1,y:1,del:1,e:1};
  // La fecha de baja se guarda como AAAA-MM-DD (formato del <input type="date">) y se muestra DD/MM/AAAA.
  function hoyISO(){ var d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
  function fmtFechaISO(iso){ var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||'')); return m?(m[3]+'/'+m[2]+'/'+m[1]):''; }
  // Antigüedad en el departamento. Se mide desde la fecha de ingreso hasta hoy, o
  // hasta la fecha de baja si el empleado ya no labora (así el dato queda congelado).
  function parseISO(iso){ var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||'')); if(!m)return null;
    var d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3])); return isNaN(d)?null:d; }
  function antiguedad(desdeISO,hastaISO){
    var a=parseISO(desdeISO); if(!a)return null;
    var b=hastaISO?parseISO(hastaISO):new Date(); if(!b)b=new Date();
    if(b<a) return null; // ingreso posterior a la baja: dato inconsistente, no se muestra
    var anios=b.getFullYear()-a.getFullYear(), meses=b.getMonth()-a.getMonth();
    if(b.getDate()<a.getDate()) meses--;
    if(meses<0){ anios--; meses+=12; }
    return {anios:anios,meses:meses};
  }
  function antiguedadTexto(desdeISO,hastaISO){
    var r=antiguedad(desdeISO,hastaISO); if(!r)return '';
    var pa=r.anios===1?'1 año':(r.anios+' años'), pm=r.meses===1?'1 mes':(r.meses+' meses');
    if(r.anios&&r.meses) return pa+' y '+pm;
    if(r.anios) return pa;
    return pm;
  }
  function antiguedadCorta(desdeISO,hastaISO){
    var r=antiguedad(desdeISO,hastaISO); if(!r)return '';
    if(r.anios&&r.meses) return r.anios+'a '+r.meses+'m';
    if(r.anios) return r.anios+(r.anios===1?' año':' años');
    return r.meses+(r.meses===1?' mes':' meses');
  }
  function diasDesde(iso){ var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso||'')); if(!m)return null;
    var d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3])); if(isNaN(d))return null;
    return Math.floor((Date.now()-d.getTime())/86400000); }
  function tset(s){ var o={}; String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z\s]/g,' ').split(/\s+/).forEach(function(w){ if(w&&!STOP[w])o[w]=1; }); return o; }
  // ---- Foto de empleado: se guarda como dataURL JPEG comprimido en el campo "foto" ----
  var perFotoActual='', perFotoThumb='', perFotoTocada=false;   // tocada: se cambió o quitó en esta ficha
  function comprimirImagen(file,cb){
    var reader=new FileReader();
    reader.onload=function(e){
      var img=new Image();
      img.onload=function(){
        var max=480,w=img.width,h=img.height;
        if(w>h){ if(w>max){ h=Math.round(h*max/w); w=max; } }
        else    { if(h>max){ w=Math.round(w*max/h); h=max; } }
        try{
          var c=document.createElement('canvas'); c.width=w; c.height=h;
          c.getContext('2d').drawImage(img,0,0,w,h);
          cb(c.toDataURL('image/jpeg',0.8));
        }catch(err){ console.error(err); cb(null); }
      };
      img.onerror=function(){ cb(null); };
      img.src=e.target.result;
    };
    reader.onerror=function(){ cb(null); };
    reader.readAsDataURL(file);
  }
  // Miniatura muy liviana (~72px) para las tarjetas del listado; la foto completa se
  // guarda aparte y solo se carga en la ficha, para que abrir Personal no baje todas
  // las fotos en cada refresco.
  function hacerThumb(dataUrl,cb){
    if(!dataUrl){ cb(''); return; }
    var img=new Image();
    img.onload=function(){
      var max=72,w=img.width,h=img.height;
      if(w>h){ if(w>max){ h=Math.round(h*max/w); w=max; } } else { if(h>max){ w=Math.round(w*max/h); h=max; } }
      try{ var c=document.createElement('canvas'); c.width=w; c.height=h; c.getContext('2d').drawImage(img,0,0,w,h); cb(c.toDataURL('image/jpeg',0.62)); }
      catch(e){ cb(''); }
    };
    img.onerror=function(){ cb(''); };
    img.src=dataUrl;
  }
  function plBien(n){ return n+(n===1?' bien':' bienes'); }
  function inicialNombre(n){
    // Iniciales del nombre y del primer apellido: "JUAN PEREZ" -> "JP"
    var ps=String(n||'').trim().split(/\s+/).filter(Boolean);
    if(!ps.length) return '?';
    if(ps.length===1) return ps[0].charAt(0).toUpperCase();
    return (ps[0].charAt(0)+ps[1].charAt(0)).toUpperCase();
  }
  // estado: true=activo, false=baja, null/undefined=no mostrar punto (p.ej. en el formulario)
  function avatarHtml(p,size,estado){
    size=size||46;
    var dot = (estado===true||estado===false)
      ? '<span class="per-dot'+(estado?'':' off')+'" title="'+(estado?'Activo':'De baja')+'"></span>' : '';
    var _f = p && (p.fotoThumb || p.foto);
    var inner = _f
      ? '<img class="per-av-img" src="'+esc(_f)+'" alt="" style="width:'+size+'px;height:'+size+'px">'
      : '<div class="per-av-ini" style="width:'+size+'px;height:'+size+'px;font-size:'+Math.round(size*0.36)+'px">'+esc(inicialNombre(p&&p.nombre))+'</div>';
    return '<div class="per-avatar" style="width:'+size+'px;height:'+size+'px">'+inner+dot+'</div>';
  }
  function pintarPreviewFoto(){
    var wrap=document.getElementById('pf_fotoWrap'); if(!wrap)return;
    wrap.innerHTML=avatarHtml({foto:perFotoActual,nombre:(document.getElementById('pf_nombre')||{}).value},104);
    var qb=document.getElementById('pf_fotoQuitar'); if(qb)qb.style.display=perFotoActual?'inline-block':'none';
  }
  window.perFotoSeleccionar=function(input){
    var f=input&&input.files&&input.files[0]; if(!f){return;}
    if(!/^image\//.test(f.type)){ if(window.toast)toast('Selecciona una imagen'); input.value=''; return; }
    comprimirImagen(f,function(dataUrl){
      input.value='';
      if(!dataUrl){ if(window.toast)toast('No se pudo procesar la imagen'); return; }
      perFotoTocada=true; perFotoActual=dataUrl; hacerThumb(dataUrl,function(t){ perFotoThumb=t||dataUrl; }); pintarPreviewFoto();
    });
  };
  window.enPersonal=function(){ return mode.view==='personal'||mode.view==='empleado'; };
  window.perFotoQuitar=function(){ perFotoTocada=true; perFotoActual=''; perFotoThumb=''; pintarPreviewFoto(); };
  // ---- Ubicación física de la persona (dónde se encuentra) ----
  // Se reusan las mismas opciones que el resto de la app (LOCS de app.js) para que
  // coincidan con la ubicación de los bienes; con respaldo por si aún no cargó app.js.
  var LOCS_PER = (typeof LOCS!=='undefined' && LOCS && LOCS.length) ? LOCS : ["Oficinas Centrales","Anexo C.C. z.4","Anexo Torre Café","Archivo General"];
  var perUbicActual='';
  function ubicBotonesPer(actual){
    var a=(actual||'').trim();
    var vals=LOCS_PER.slice();
    if(a && vals.indexOf(a)<0) vals.unshift(a);   // conserva un valor no estándar
    return vals.map(function(L){
      var jl=String(L).replace(/\\/g,'\\\\').replace(/'/g,"\\'");
      return '<button type="button" class="per-ubicbtn'+(a===L?' sel':'')+'" onclick="perSetUbic(\''+jl+'\')">'+esc(L)+'</button>';
    }).join('');
  }
  window.perSetUbic=function(val){
    perUbicActual = (perUbicActual===val ? '' : val);   // volver a tocar la misma la quita
    var wrap=document.getElementById('pf_ubicWrap'); if(wrap) wrap.innerHTML=ubicBotonesPer(perUbicActual);
  };
  /* ===== IMPORTAR PERSONAL DESDE EXCEL =====
     Reconoce las columnas No. Empleado / Nombre / Renglón / Cargo / DPI / Ubicación (en
     cualquier orden) y crea o actualiza los empleados. Se usa MERGE para no borrar datos
     ya cargados (foto, fecha de ingreso, situación laboral); solo refresca los campos del
     archivo. No da de baja a nadie. */
  function normHdr(s){ return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/\s+/g,' ').trim(); }
  function hallarCol(hdr, incluye){
    for(var i=0;i<hdr.length;i++){ var h=normHdr(hdr[i]); for(var j=0;j<incluye.length;j++){ if(h.indexOf(incluye[j])>=0) return i; } }
    return -1;
  }
  window.perImportarExcel=function(){
    if(typeof requiereEdicion==='function' && !requiereEdicion())return;
    var inp=document.createElement('input'); inp.type='file'; inp.accept='.xlsx,.xls,.csv'; inp.style.display='none';
    document.body.appendChild(inp);
    inp.onchange=function(){
      var f=inp.files&&inp.files[0]; if(!f){ document.body.removeChild(inp); return; }
      var listo = (typeof cargarLectorExcel==='function') ? cargarLectorExcel() : Promise.resolve(typeof XLSX!=='undefined');
      listo.then(function(){
        if(typeof XLSX==='undefined'){ toast('No se pudo cargar el lector de Excel (revise conexión)'); return; }
        var rd=new FileReader();
        rd.onload=function(e){
          try{
            var wb=XLSX.read(e.target.result,{type:'array'});
            var ws=wb.Sheets[wb.SheetNames[0]];
            var filas=XLSX.utils.sheet_to_json(ws,{header:1,defval:''});
            perProcesarFilas(filas);
          }catch(err){ console.error(err); toast('No se pudo leer el archivo: '+(err.message||err)); }
          finally{ if(inp.parentNode) document.body.removeChild(inp); }
        };
        rd.onerror=function(){ toast('No se pudo leer el archivo'); if(inp.parentNode) document.body.removeChild(inp); };
        rd.readAsArrayBuffer(f);
      });
    };
    inp.click();
  };
  function perProcesarFilas(filas){
    if(!filas || !filas.length){ toast('El archivo no tiene filas'); return; }
    // Buscar la fila de encabezados (la que tiene Nombre y No. de empleado)
    var hi=-1, hdr=null;
    for(var i=0;i<Math.min(filas.length,15);i++){
      var fila=filas[i]||[];
      var tieneNom=fila.some(function(c){return normHdr(c).indexOf('nombre')>=0;});
      var tieneEmp=fila.some(function(c){return normHdr(c).indexOf('emplead')>=0;});
      if(tieneNom&&tieneEmp){ hi=i; hdr=fila; break; }
    }
    if(hi<0){ toast('No encontré columnas de Nombre y No. de empleado en el archivo'); return; }
    var cEmp=hallarCol(hdr,['emplead']), cNom=hallarCol(hdr,['nombre']),
        cRen=hallarCol(hdr,['rengl']), cCar=hallarCol(hdr,['cargo']),
        cDpi=hallarCol(hdr,['dpi']), cUbi=hallarCol(hdr,['ubicac']);
    var val=function(fila,idx){ return idx>=0 ? String(fila[idx]==null?'':fila[idx]).trim() : ''; };
    var existentesId={}; PERSONAL.forEach(function(x){ existentesId[x.__id]=1; if(x.noEmpleado) existentesId[String(x.noEmpleado).replace(/[^\w-]/g,'_')]=1; });
    var upserts=[], nuevos=0, actualizados=0, omitidos=0, vistos={}, porUbic={};
    for(var r=hi+1;r<filas.length;r++){
      var fila=filas[r]||[];
      var noEmp=val(fila,cEmp), nom=val(fila,cNom);
      if(!noEmp && !nom){ continue; }               // fila vacía
      if(!noEmp){ omitidos++; continue; }           // sin No. no se puede identificar
      var docId=noEmp.replace(/[^\w-]/g,'_');
      if(vistos[docId]){ continue; } vistos[docId]=1;
      var esNuevo=!existentesId[docId];
      if(esNuevo) nuevos++; else actualizados++;
      var ubic=val(fila,cUbi);
      if(ubic) porUbic[ubic]=(porUbic[ubic]||0)+1;
      upserts.push({docId:docId, esNuevo:esNuevo,
        data:{ nombre:nom, noEmpleado:noEmp, renglon:val(fila,cRen), cargo:val(fila,cCar), dpi:val(fila,cDpi), ubicacion:ubic }});
    }
    if(!upserts.length){ toast('No hay empleados válidos en el archivo'); return; }
    window.__perImport=upserts;
    var ubicTxt=Object.keys(porUbic).sort().map(function(u){ return esc(u)+': '+porUbic[u]; }).join(' · ');
    var sheet=document.getElementById('sheet');
    if(!sheet){ perImportConfirmar(); return; }   // sin hoja de UI, importa directo
    sheet.innerHTML='<div class="grip"></div><h3>Confirmar importación de personal</h3>'
      +'<div class="note">Se procesarán <b>'+upserts.length+'</b> empleado(s): <b>'+nuevos+'</b> nuevo(s) y <b>'+actualizados+'</b> que se actualizan.'
      +(omitidos?' ('+omitidos+' fila(s) sin No. de empleado se omiten.)':'')+'</div>'
      +(ubicTxt?'<div class="note">Por ubicación — '+ubicTxt+'</div>':'')
      +'<div class="note">No se borra ninguna foto, fecha de ingreso ni situación laboral ya registradas; solo se refrescan nombre, cargo, renglón, DPI y ubicación.</div>'
      +'<button class="per-guardar" style="margin-top:12px" onclick="perImportConfirmar()">Importar '+upserts.length+' empleado(s)</button>'
      +'<button class="per-toggle" style="color:var(--gris)" onclick="if(typeof closeMenu===\'function\')closeMenu()">Cancelar</button>';
    if(typeof showSheet==='function') showSheet();
  }
  window.perImportConfirmar=function(){
    if(typeof requiereEdicion==='function' && !requiereEdicion())return;
    var lista=window.__perImport||[]; if(!lista.length) return;
    if(typeof closeMenu==='function') closeMenu();
    toast('Importando '+lista.length+' empleado(s)...');
    var ahora=new Date().toISOString();
    var grupos=[]; for(var i=0;i<lista.length;i+=400) grupos.push(lista.slice(i,i+400));
    grupos.reduce(function(cad,grupo){
      return cad.then(function(){
        var lote=db().batch();
        grupo.forEach(function(u){
          var d=Object.assign({},u.data,{actualizado:ahora});
          if(u.esNuevo){ d.activo=true; d.creado=ahora; }   // los nuevos entran activos; a los existentes no se les toca la situación
          lote.set(db().collection('personal').doc(u.docId), d, {merge:true});
        });
        return lote.commit();
      });
    },Promise.resolve()).then(function(){
      window.__perImport=null;
      toast('✓ Importados '+lista.length+' empleado(s)');
      openPersonal();
    }).catch(function(e){ console.error(e); toast('Error al importar: '+(e.message||e)); });
  };
  var _activoRecuerdo={};   // se consulta por cada responsable en cada dibujo del inicio
  function esActivo(nombre){ if(!PACTIVOS)return true; if(!(nombre in _activoRecuerdo)) _activoRecuerdo[nombre]=calcularActivo(nombre); return _activoRecuerdo[nombre]; }
  window.responsableFuera=function(nombre){ nombre=(nombre||'').trim(); if(/^EMPLEADO \d+$/.test(nombre)) return false; return !!(nombre && PACTIVOS && PACTIVOS.length && !esActivo(nombre)); };   // sin listado cargado no se puede afirmar que alguien ya no está
  window.ubicacionDePersona=function(nombre){ var n=normNombre(nombre), p=PERSONAL.find(function(x){ return normNombre(x.nombre)===n; }); return (p&&p.ubicacion)||""; };
  function calcularActivo(nombre){ var ns=tset(nombre),ka=Object.keys(ns); if(!ka.length)return true;
    return PACTIVOS.some(function(p){ var i=0,kb=Object.keys(p); ka.forEach(function(t){if(p[t])i++;}); return (i/Math.min(ka.length,kb.length))>=0.6; }); }
  /* El listado se escucha en vivo, igual que los bienes: sale de inmediato lo guardado en el teléfono,
     aunque no haya señal, y se actualiza solo. Antes se pedía a la nube cada vez y había que esperarla. */
  var _escucha=null, _esperan=[], _hayPersonal=false;
  function cargarPersonal(cb){
    if(cb){ if(_hayPersonal) cb(); else _esperan.push(cb); }
    if(_escucha) return;
    _escucha=db().collection('personal').orderBy('nombre').onSnapshot(function(s){
      PERSONAL=[]; s.forEach(function(d){ PERSONAL.push(Object.assign({__id:d.id},d.data())); });
      PACTIVOS=PERSONAL.filter(function(p){return p.activo!==false;}).map(function(p){return tset(p.nombre);});
      _activoRecuerdo={}; _hayPersonal=true;
      _esperan.splice(0).forEach(function(f){ f(); });
      // Solo se actualiza la pantalla que lo usa, y sin sacar a nadie de donde está.
      if(mode.view==='home'||mode.view==='personal'||mode.view==='empleado') renderPronto();
    },function(e){ console.error(e); _escucha=null; _esperan.splice(0).forEach(function(f){ f(); }); if(mode.view==='personal'&&window.toast)toast('No se pudo cargar el personal'); }); }
  function soltarPersonal(){ if(_escucha){ _escucha(); _escucha=null; } _hayPersonal=false; }

  // Expuesto para que otros módulos (p.ej. el campo "Colaborador actual") puedan
  // sugerir nombres de empleados sin depender de su propia consulta a Firestore.
  window.listaNombresPersonal=function(){
    return PERSONAL.filter(function(p){return p.activo!==false;}).map(function(p){return p.nombre;}).filter(Boolean);
  };
  // Lista de personal activo con sus datos, para elegir a la persona en "Nueva toma" y no
  // reescribir el nombre (evita duplicados por diferencias de escritura).
  window.listaPersonal=function(){
    return PERSONAL.filter(function(p){return p.activo!==false && p.nombre;}).map(function(p){
      return { nombre:p.nombre, empleado:p.noEmpleado||"", correo:p.correo||"", puesto:p.cargo||"" };
    });
  };
  // Asegura que el personal esté cargado (por si aún no se abrió esa pantalla).
  window.asegurarPersonal=function(cb){
    cargarPersonal(function(){ if(cb) cb(); });
  };

  /* Personal (la lista) y la ficha de un empleado son pantallas de la app, como las demás: render()
     las dibuja según 'mode'. Si ya están puestas, solo se renueva lo que cambia, nunca lo que se está
     escribiendo. Antes se escribían encima del inicio y cualquier cambio de datos las borraba. */
  function irA(vista,id){
    if(mode.view==='home') _scrollInicio=window.scrollY||0;
    if(mode.view==='personal') perScroll=window.scrollY||0;
    eligeModo=null; eligeSel.clear(); resetFiltrosBusqueda();
    mode={view:vista,perId:id||null,tarjetaId:null,filter:'todos',q:''}; document.getElementById('search').value='';
    document.getElementById('view').innerHTML=''; render();
  }
  window.openPersonal=function(){ var vuelve=mode.view==='empleado'; if(!vuelve){ perQ=''; perScroll=0; if(perFiltro==='sinfecha')perFiltro='todos'; }
    cargarPersonal(); irA('personal'); window.scrollTo(0,vuelve?perScroll:0); };
  window.renderPersonal=function(view){
    if(document.getElementById('perList')){ pintarPersonal(); return; }
    view.innerHTML='<div style="padding:8px 2px 20px"><button class="backbtn" onclick="goHome()">&lsaquo; Volver</button>'
      +'<div class="per-head"><h2 id="perTitulo">Personal</h2><span class="per-count" id="perCount"></span></div>'
      +'<div class="per-search"><span class="per-searchic">&#128269;</span>'
        +'<input id="perSearch" value="'+esc(perQ)+'" placeholder="Buscar por nombre, No., cargo o correo..." oninput="filtrarPersonal()" autocomplete="off"></div>'
      +'<div class="per-tabs">'
        +'<div class="perTab" data-f="todos" onclick="perSetFiltro(\'todos\')">Todos <span class="per-tabn" id="perN_todos"></span></div>'
        +'<div class="perTab" data-f="activos" onclick="perSetFiltro(\'activos\')">Activos <span class="per-tabn" id="perN_activos"></span></div>'
        +'<div class="perTab" data-f="inactivos" onclick="perSetFiltro(\'inactivos\')">Baja <span class="per-tabn" id="perN_inactivos"></span></div>'
      +'</div>'
      +((typeof puedeEditar!=='function'||puedeEditar())?'<div class="per-acc">'+'<button class="per-add" onclick="editarPersonal(null)">&#65291; Agregar empleado</button>'+'<button class="per-import" onclick="perImportarExcel()" title="Importar desde Excel">&#128228; Importar Excel</button>'+'</div>':'')
      +'<div id="perList"></div></div>';
    pintarPersonal(); };
  window.perSetFiltro=function(f){ perFiltro=f; pintarPersonal(); };
  window.filtrarPersonal=function(){ pintarPersonal(); };
  /* ===== PANEL DE ANTIGÜEDAD =====
     La fecha de ingreso sirve para trámites (bono de antigüedad, días de vacaciones,
     reconocimientos), así que conviene ver de un vistazo quién cumple años de servicio
     este mes y a quién le falta el dato. Solo aparece si hay algo que mostrar. */
  var MESES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
  function aniversariosDelMes(){
    var hoy=new Date(), mes=hoy.getMonth(), anio=hoy.getFullYear(), diaHoy=hoy.getDate();
    return PERSONAL.filter(function(p){ return p.activo!==false && p.fechaIngreso; })
      .map(function(p){
        var d=parseISO(p.fechaIngreso); if(!d||d.getMonth()!==mes)return null;
        var cumple=anio-d.getFullYear(); if(cumple<=0)return null; // ingresó este mismo año
        return {p:p, dia:d.getDate(), anios:cumple, estado:(d.getDate()<diaHoy?'pasado':(d.getDate()===diaHoy?'hoy':'proximo'))};
      }).filter(Boolean)
      .sort(function(a,b){ return a.dia-b.dia; });
  }
  function panelAntiguedad(){
    var aniv=aniversariosDelMes();
    var sinFecha=PERSONAL.filter(function(p){ return p.activo!==false && !p.fechaIngreso; }).length;
    if(!aniv.length && !sinFecha) return '';
    var filas=aniv.slice(0,4).map(function(a){
      var etq = a.estado==='hoy' ? '<span class="per-chip verde">&#127881; hoy</span>'
              : a.estado==='pasado' ? '<span class="per-chip">'+a.dia+' '+MESES[new Date().getMonth()].slice(0,3)+'</span>'
              : '<span class="per-chip azul">'+a.dia+' '+MESES[new Date().getMonth()].slice(0,3)+'</span>';
      return '<div class="per-aniv-fila" onclick="editarPersonal(\''+esc(a.p.__id)+'\')">'
        +avatarHtml(a.p,30,true)
        +'<div class="per-aniv-info"><div class="per-aniv-nom">'+esc(a.p.nombre)+'</div>'
        +'<div class="per-aniv-sub">cumple '+a.anios+(a.anios===1?' año':' años')+' de servicio</div></div>'
        +etq+'</div>';
    }).join('');
    var masAniv = aniv.length>4 ? '<div class="per-aniv-mas">y '+(aniv.length-4)+' más este mes</div>' : '';
    var cab = aniv.length
      ? '<div class="per-panel-t">&#127874; Aniversarios de '+MESES[new Date().getMonth()]+'</div>' : '';
    var falta = sinFecha
      ? '<div class="per-panel-falta" onclick="perSetFiltro(\'sinfecha\')">&#9888;&#65039; '
        +sinFecha+(sinFecha===1?' empleado activo sin fecha de ingreso':' empleados activos sin fecha de ingreso')
        +' <span class="per-panel-ver">Ver &rsaquo;</span></div>' : '';
    return '<div class="per-panel">'+cab+filas+masAniv+falta+'</div>';
  }

  function pintarPersonal(){ var cont=document.getElementById('perList'); if(!cont)return;
    perQ=(document.getElementById('perSearch')||{}).value||'';
    var q=perQ.trim(), pal=normNombre(q).split(' ').filter(Boolean);
    document.querySelectorAll('.perTab').forEach(function(el){ el.classList.toggle('sel', el.getAttribute('data-f')===perFiltro); });
    if(!_hayPersonal){ cont.innerHTML='<div class="per-vacio"><div class="per-vacio-s">Cargando el listado…</div></div>'; return; }
    var arr=PERSONAL.filter(function(p){ if(perFiltro==='activos'&&p.activo===false)return false; if(perFiltro==='inactivos'&&p.activo!==false)return false;
      if(perFiltro==='sinfecha'&&(p.activo===false||p.fechaIngreso))return false;
      if(!pal.length)return true;
      var t=normNombre([p.nombre,p.noEmpleado,p.correo,p.cargo].join(' ')); return pal.every(function(w){ return t.indexOf(w)>=0; }); });

    // Contadores del encabezado y de cada pestaña
    var nAct=PERSONAL.filter(function(p){return p.activo!==false;}).length, nIna=PERSONAL.length-nAct;
    var tit=document.getElementById('perTitulo'); if(tit) tit.textContent='Personal';
    var cnt=document.getElementById('perCount');
    if(cnt) cnt.textContent=PERSONAL.length+' registrados · '+nAct+' activos'+(nIna?' · '+nIna+' de baja':'');
    var setN=function(id,n){ var e=document.getElementById(id); if(e)e.textContent=n; };
    setN('perN_todos',PERSONAL.length); setN('perN_activos',nAct); setN('perN_inactivos',nIna);

    var panel=(perFiltro==='sinfecha')
      ? '<div class="per-filtro-act">Mostrando solo <b>sin fecha de ingreso</b>'
        +'<span class="per-filtro-x" onclick="perSetFiltro(\'todos\')">Quitar filtro</span></div>'
      : panelAntiguedad();
    if(!arr.length){
      cont.innerHTML=panel+'<div class="per-vacio"><div class="per-vacio-ic">&#128101;</div>'
        +'<div class="per-vacio-t">'+(q?'Sin coincidencias':'Nada por aquí')+'</div>'
        +'<div class="per-vacio-s">'+(q?'No hay empleados que coincidan con “'+esc(q)+'”.':'Agregue al primer empleado con el botón de arriba.')+'</div></div>';
      return;
    }

    cont.innerHTML=panel+arr.map(function(p){ var ina=p.activo===false;
      var fb=ina?fmtFechaISO(p.fechaBaja):'';
      // La antigüedad se congela en la fecha de baja cuando el empleado ya no labora.
      var ant=antiguedadCorta(p.fechaIngreso, ina?p.fechaBaja:'');
      var chips='';
      if(p.noEmpleado) chips+='<span class="per-chip azul">No. '+esc(p.noEmpleado)+'</span>';
      if(p.renglon)    chips+='<span class="per-chip">Renglón '+esc(p.renglon)+'</span>';
      if(p.ubicacion)  chips+='<span class="per-chip azul" title="Ubicación física">&#128205; '+esc(p.ubicacion)+'</span>';
      if(ant)          chips+='<span class="per-chip'+(ina?'':' verde')+'" title="Antigüedad en el departamento">&#128197; '+esc(ant)+'</span>';
      if(ina)          chips+='<span class="per-chip roja">&#9679; Baja'+(fb?' '+esc(fb):'')+'</span>';
      return '<div class="per-card'+(ina?' baja':'')+'" onclick="editarPersonal(\''+esc(p.__id)+'\')">'
        +avatarHtml(p,48,!ina)
        +'<div class="per-body">'
          +'<div class="per-nombre">'+esc(p.nombre)+'</div>'
          +'<div class="per-linea">'+esc(p.cargo||'Sin cargo asignado')+'</div>'
          +(chips?'<div class="per-chips">'+chips+'</div>':'')
        +'</div><div class="per-chev">&rsaquo;</div></div>';
    }).join(''); }
  function tarjetasDePersonal(p){
    if(!p||typeof TARJETAS!=='object') return [];
    var nn=normNombre(p.nombre);
    return Object.values(TARJETAS).filter(function(t){
      if(t.activa===false) return false;
      if(p.noEmpleado&&t.empleado&&String(t.empleado).trim()===String(p.noEmpleado).trim()) return true;
      return nn&&normNombre(t.responsable)===nn;
    });
  }
  function bienesAsignadosHtml(p){
    var tarjs=tarjetasDePersonal(p);
    if(!tarjs.length){
      return '<div class="per-vacio" style="padding:20px 12px"><div class="per-vacio-ic">&#128230;</div>'
        +'<div class="per-vacio-t">Sin bienes asignados</div>'
        +'<div class="per-vacio-s">No se encontró ninguna tarjeta de responsabilidad a su nombre.</div></div>';
    }
    var totalBienes=0, totalQ=0;
    var estColor={'SÍ':'var(--verde)','NO':'var(--rojo)','NO UBICADO':'var(--naranja,#B5651D)'};
    var estTxt={'SÍ':'✓ verificado','NO':'✗ no encontrado','NO UBICADO':'? no ubicado'};
    var bloques=tarjs.map(function(t){
      var items=(typeof BIENES==='object'?Object.values(BIENES):[]).filter(function(b){return b.tarjetaId===t.id;})
        .sort(function(a,b){return (a.codigo||'').localeCompare(b.codigo||'');});
      totalBienes+=items.length;
      var subQ=0; items.forEach(function(b){ var v=Number(b.valor||0); totalQ+=v; subQ+=v; });
      // Monto individual de ESTA tarjeta (además del total general de abajo).
      var subTxt = subQ ? 'Q'+subQ.toLocaleString('es-GT',{minimumFractionDigits:2}) : '';
      var head='<div class="per-tarj-h">'
        +'<b>Tarjeta '+esc(t.numero||'(pendiente)')+' &middot; '+plBien(items.length)
        +(subTxt?' <span class="per-tarj-monto">'+subTxt+'</span>':'')+'</b>'
        +'<span class="per-vf" onclick="openPerson(\''+t.id+'\')">Ver ficha &rsaquo;</span></div>';
      var rows=items.length?items.map(function(b){
        return '<div class="per-bien">'
          +'<div class="per-bien-h"><span class="per-bien-cod">'+esc(b.codigo)+'</span>'
          +'<span class="per-bien-est" style="color:'+(estColor[b.existe]||'var(--gris2)')+'">'+(estTxt[b.existe]||'pendiente')+'</span></div>'
          +(b.descripcion?'<div class="per-bien-desc">'+esc(b.descripcion)+'</div>':'')
          +(b.valor?'<div class="per-bien-val">Q'+Number(b.valor).toLocaleString('es-GT',{minimumFractionDigits:2})+'</div>':'')
        +'</div>';
      }).join(''):'<div class="per-bien-val" style="padding:4px 2px">Tarjeta sin bienes cargados.</div>';
      return head+rows;
    }).join('');
    var resumen='<div class="per-resumen">'+plBien(totalBienes)+' en '+tarjs.length+(tarjs.length===1?' tarjeta':' tarjetas')
      +(totalQ?' &middot; Q'+totalQ.toLocaleString('es-GT',{minimumFractionDigits:2})+' en total':'')+'</div>';
    return resumen+bloques;
  }
  // Si el empleado ya está de baja pero todavía tiene bienes a su nombre, hay que reasignarlos.
  function avisoBajaPendiente(p){
    if(!p||p.activo!==false) return '';
    var tarjs=tarjetasDePersonal(p); if(!tarjs.length) return '';
    var ids={}; tarjs.forEach(function(t){ ids[t.id]=1; });
    var n=(typeof BIENES==='object'?Object.values(BIENES):[]).filter(function(b){return ids[b.tarjetaId];}).length;
    if(!n) return '';
    var d=diasDesde(p.fechaBaja);
    var cuando=p.fechaBaja?('Está de baja desde el '+esc(fmtFechaISO(p.fechaBaja))+(d!==null&&d>0?' ('+d+(d===1?' día':' días')+')':'')):'Está de baja (sin fecha registrada)';
    return '<div class="per-aviso roja">'
      +'<b>&#9888;&#65039; '+plBien(n)+(n===1?' sigue':' siguen')+' a su nombre</b>'
      +'<div class="per-aviso-s">'+cuando+'. Hay que reasignar estos bienes a otro responsable.</div>'
      +((typeof puedeEditar!=='function'||puedeEditar())
        ? '<button class="per-reasignar" onclick="perReasignar(\''+esc(p.__id)+'\')">&#8644; Reasignar '+(n===1?'este bien':'estos bienes')+'</button>' : '')
      +'</div>'; }
  function bienesDePersonal(p){
    var tarjs=tarjetasDePersonal(p); if(!tarjs.length) return [];
    var ids={}; tarjs.forEach(function(t){ ids[t.id]=1; });
    return (typeof BIENES==='object'?Object.values(BIENES):[]).filter(function(b){ return ids[b.tarjetaId]; });
  }
  // Reasignar los bienes de quien causó baja: es el mismo "Mover" del resto de la app (js/mover.js).
  window.perReasignar=function(id){
    var org=PERSONAL.find(function(x){return x.__id===id;}); if(!org)return;
    var ids=bienesDePersonal(org).map(function(b){ return b.id; });
    if(!ids.length){ toast('Esta persona ya no tiene bienes a su nombre'); return; }
    moverBienes(ids);   // al terminar, render() renueva los bienes de esta misma ficha
  };

  window.editarPersonal=function(id){ if(id&&!PERSONAL.some(function(x){return x.__id===id;})){ openPersonal(); return; } irA('empleado',id); window.scrollTo(0,0); };
  window.renderEmpleado=function(view){ var id=mode.perId, p=id?PERSONAL.find(function(x){return x.__id===id;}):{renglon:'011',cargo:'',noEmpleado:'',nombre:'',dpi:'',correo:'',activo:true,fechaIngreso:'',fechaBaja:''};
    if(!p){ openPersonal(); return; }
    if(view.querySelector('.per-form')){ if(id){ document.getElementById('pf_aviso').innerHTML=avisoBajaPendiente(p); document.getElementById('pf_bienes').innerHTML=bienesAsignadosHtml(p); } return; }
    perFotoTocada=false; perFotoActual=p.foto||'';
    perFotoThumb=p.fotoThumb||'';
    perUbicActual=p.ubicacion||'';
    function f(l,k,val,tipo,hint){
      return '<label class="per-fld"><span class="per-lbl">'+l+'</span>'
        +'<input type="'+(tipo||'text')+'" id="pf_'+k+'" value="'+esc(val||'')+'"'+(tipo==='date'?' max="'+hoyISO()+'"':'')+'>'
        +(hint?'<span class="per-hint">'+hint+'</span>':'')+'</label>'; }

    var act=p.activo!==false;
    var antTxt=antiguedadTexto(p.fechaIngreso, act?'':p.fechaBaja);
    var hintIngreso=antTxt
      ? '&#128197; '+(act?'Lleva ':'Estuvo ')+antTxt+' en el departamento.'
      : 'Sirve para calcular la antigüedad en el departamento.';

    var fotoBox='<div class="per-foto-box">'
      +'<div id="pf_fotoWrap">'+avatarHtml(p,104)+'</div>'
      +'<div class="per-foto-acc">'
        +'<label class="per-fbtn prim">&#128247; Tomar foto'
          +'<input type="file" accept="image/*" capture="user" onchange="perFotoSeleccionar(this)" style="display:none"></label>'
        +'<label class="per-fbtn sec">&#128444;&#65039; Subir foto'
          +'<input type="file" accept="image/*" onchange="perFotoSeleccionar(this)" style="display:none"></label>'
        +'<button type="button" class="per-fbtn del" id="pf_fotoQuitar" onclick="perFotoQuitar()" style="display:'+(perFotoActual?'inline-flex':'none')+'">Quitar</button>'
      +'</div></div>';

    view.innerHTML='<div class="per-form"><button class="backbtn" onclick="openPersonal()">&lsaquo; Personal</button>'
      +'<h2>'+(id?'Editar empleado':'Nuevo empleado')+'</h2>'
      +fotoBox
      +'<div class="per-sec"><h3>&#128100; Datos personales</h3>'
        +f('Nombre completo','nombre',p.nombre)
        +f('DPI','dpi',p.dpi)
        +f('Correo','correo',p.correo,'email')
      +'</div>'
      +'<div class="per-sec"><h3>&#128188; Datos laborales</h3>'
        +f('No. de empleado','noEmpleado',p.noEmpleado)
        +f('Renglón','renglon',p.renglon)
        +f('Cargo nominal','cargo',p.cargo)
        +'<div class="per-fld"><span class="per-lbl">Ubicación física (dónde se encuentra)</span>'
          +'<div id="pf_ubicWrap" class="per-ubicgrp">'+ubicBotonesPer(perUbicActual)+'</div></div>'
        +f('Fecha de ingreso al departamento','fechaIngreso',p.fechaIngreso,'date',hintIngreso)
      +'</div>'
      +'<div class="per-sec"><h3>&#128203; Situación laboral</h3>'
        +'<label class="per-switch"><input type="checkbox" id="pf_activo" '+(act?'checked':'')+'>'
          +'<span><span class="per-sw-t">Empleado activo</span>'
          +'<span class="per-sw-s">Desmárquelo si la persona ya no labora en el departamento.</span></span></label>'
        +f('Fecha de baja','fechaBaja',p.fechaBaja,'date','Déjela vacía si sigue laborando.')
      +'</div>'
      +'<button class="per-guardar" onclick="guardarPersonal(\''+(id||'')+'\')">Guardar</button>'
      +(id?'<button class="per-toggle" onclick="togglePersonal(\''+id+'\','+act+')">'+(act?'Marcar INACTIVO (ya no labora)':'Reactivar empleado')+'</button>':'')
      +(id?'<div id="pf_aviso">'+avisoBajaPendiente(p)+'</div>':'')
      +(id?'<div class="per-sec"><h3>&#128230; Bienes asignados</h3><div id="pf_bienes">'+bienesAsignadosHtml(p)+'</div></div>':'')
      +'</div>';
    // Foto completa: si el empleado ya existe y su foto vive aparte, se trae para la
    // vista previa; y si viene de un registro viejo (foto embebida sin miniatura), se
    // genera la miniatura para migrarlo al guardar.
    if(id){
      if(!perFotoActual && (p.tieneFoto || p.fotoThumb)){
        db().collection('personalFoto').doc(id).get().then(function(snap){
          var full=snap&&snap.exists?(snap.data().foto||''):'';
          if(full && mode.perId===id && !perFotoTocada){ perFotoActual=full; if(!perFotoThumb){ hacerThumb(full,function(t){perFotoThumb=t||'';}); } pintarPreviewFoto(); }
        }).catch(function(){});
      } else if(perFotoActual && !perFotoThumb){
        hacerThumb(perFotoActual,function(t){ perFotoThumb=t||''; });
      }
    }
  };
  var _guardando=false;
  window.guardarPersonal=function(id){ if(typeof requiereEdicion==='function' && !requiereEdicion())return; if(_guardando)return;
    var g=function(k){var el=document.getElementById('pf_'+k);return el?el.value.trim():'';};
    var noEmp=g('noEmpleado'),nom=g('nombre'); if(!nom){toast('El nombre es obligatorio');return;} if(!noEmp){toast('El No. de empleado es obligatorio');return;}
    var dup=PERSONAL.find(function(x){return x.noEmpleado===noEmp&&x.__id!==id;}); if(dup){toast('Ya existe un empleado con ese No.: '+dup.nombre);return;}
    var act=document.getElementById('pf_activo').checked;
    var fIng=g('fechaIngreso');
    if(fIng && parseISO(fIng) && parseISO(fIng)>new Date()){ toast('La fecha de ingreso no puede ser futura'); return; }
    // Si sigue activo no puede quedar fecha de baja; si se marca de baja sin fecha, se asume hoy.
    var fBaja=act?'':(g('fechaBaja')||hoyISO());
    // La baja no puede ser anterior al ingreso: dejaría una antigüedad negativa.
    if(fIng && fBaja && parseISO(fIng) && parseISO(fBaja) && parseISO(fBaja)<parseISO(fIng)){
      toast('La fecha de baja no puede ser anterior al ingreso'); return; }
    var data={nombre:nom,noEmpleado:noEmp,renglon:g('renglon'),cargo:g('cargo'),dpi:g('dpi'),correo:g('correo'),ubicacion:perUbicActual||'',
      fechaIngreso:fIng,activo:act,fechaBaja:fBaja,actualizado:new Date().toISOString()};
    var docId=id||noEmp.replace(/[^\w-]/g,'_'); if(!id)data.creado=new Date().toISOString();
    // La foto solo se escribe si se cambió aquí (o si venía en el formato viejo, dentro de la ficha).
    // Antes se guardaba siempre lo que hubiera en pantalla: sin señal la foto no había llegado a
    // cargar y guardar cualquier otro dato la dejaba en blanco.
    var ant=PERSONAL.find(function(x){return x.__id===id;})||{}, foto=perFotoActual;
    if(perFotoTocada || ant.foto || !id){
      data.fotoThumb=perFotoThumb||''; data.tieneFoto=!!foto; data.foto='';   // completa va en 'personalFoto', por peso
      db().collection('personalFoto').doc(docId).set({foto:foto||''},{merge:true}).catch(function(){});
    }
    _guardando=true; setTimeout(function(){ _guardando=false; },2500);
    db().collection('personal').doc(docId).set(data,{merge:true}).then(function(){
      _guardando=false; toast('Empleado guardado'); if(mode.view==='empleado') openPersonal();
    }).catch(function(e){_guardando=false;toast('No se pudo guardar');console.error(e);}); };
  function aplicarBaja(id,activo,fechaBaja){
    return db().collection('personal').doc(id).set({activo:activo,fechaBaja:fechaBaja,actualizado:new Date().toISOString()},{merge:true})
      .then(function(){ toast(activo?'Reactivado':('Marcado de baja'+(fechaBaja?' el '+fmtFechaISO(fechaBaja):'')));if(mode.view==='empleado') openPersonal(); })
      .catch(function(e){ console.error(e); toast('No se pudo guardar'); }); }
  window.togglePersonal=function(id,a){ if(typeof requiereEdicion==='function' && !requiereEdicion())return;
    if(!a){ aplicarBaja(id,true,''); return; } // reactivar: se limpia la fecha de baja
    var p=PERSONAL.find(function(x){return x.__id===id;});
    var sug=(p&&p.fechaBaja)||hoyISO();
    if(typeof pedirTexto==='function'){
      pedirTexto('Fecha de baja','¿Desde qué fecha ya no labora '+((p&&p.nombre)||'este empleado')+'? Se guarda para dejar constancia de cuándo dejó de ser responsable de sus bienes.',sug,'date',function(val){
        aplicarBaja(id,false,(val||'').trim()||sug);
      });
    } else { aplicarBaja(id,false,sug); } };

  function sugerirEnFicha(){ var view=document.getElementById('view'); if(!view||typeof TARJETAS==='undefined'||!PACTIVOS)return;
    var back=view.querySelector('.backbtn'); if(!back||mode.view!=='person')return; if(document.getElementById('sugCambio'))return;
    var header=view.children[1]; if(!header)return; var nombre=(header.textContent||'').trim();
    var orphanNom=null; Object.keys(TARJETAS).forEach(function(id){ var rn=(TARJETAS[id].responsable||'').trim(); if(rn&&nombre.indexOf(rn)>=0&&responsableFuera(rn))orphanNom=rn; }); if(!orphanNom)return;
    var cand={}; if(typeof BIENES==='object'){ Object.keys(BIENES).forEach(function(id){ var b=BIENES[id]; if(b&&(b.responsable||'').trim()===orphanNom){ var v=(b.observaciones||'').trim(); if(v)cand[v]=(cand[v]||0)+1; } }); }
    var lista=Object.keys(cand).sort(function(a,b){return cand[b]-cand[a];});
    var box=document.createElement('div'); box.id='sugCambio'; box.style.cssText='background:var(--amarbg);border:1px solid var(--naranjab);border-radius:12px;padding:12px 14px;margin:8px 2px';
    box.innerHTML='<b style="color:var(--amar)">&#9888;&#65039; Este responsable ya no está en el listado</b><div style="font-size:13px;color:var(--gris);margin-top:4px">Hay que reasignar sus bienes.'
      +(lista.length?' Según tus anotaciones, posibles nuevos responsables:</div><div style="margin-top:6px">'+lista.slice(0,5).map(function(c){return '<span style="display:inline-block;background:var(--amarbg);border:1px solid var(--naranjab);border-radius:8px;padding:3px 9px;margin:2px;font-size:12.5px;color:var(--amar)">'+esc(c)+' ('+cand[c]+')</span>';}).join('')+'</div>':' No hay anotaciones de quién los tiene.</div>');
    header.parentNode.insertBefore(box,header.nextSibling); }

  // Aviso en la ficha de un responsable que ya no está en el listado.
  var _rp=window.renderPerson; window.renderPerson=function(){ var r=_rp.apply(this,arguments); setTimeout(sugerirEnFicha,0); return r; };
  firebase.auth().onAuthStateChanged(function(u){ if(u) setTimeout(function(){ cargarPersonal(); },1200); else soltarPersonal(); });
})();
