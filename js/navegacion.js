/* ================= BOTÓN ATRÁS DEL TELÉFONO =================
   Atrás retrocede un paso: cierra lo que esté encima (foto, panel, escáner, búsqueda, ficha…) y
   solo sale de la app cuando ya se está en el inicio.

   Antes se llevaba una pila aparte: cada función que abría o cerraba algo tenía que avisarle. Si una
   pantalla se redibujaba con un panel abierto, o dos cosas pasaban seguidas (registrar una baja), la
   pila dejaba de coincidir con la pantalla y atrás cerraba de más o de menos. Ahora no se anota nada:
   se MIRA qué está abierto (NIVELES) y se ajusta el historial del navegador a esa cantidad. */
(function(){
  "use strict";
  function $(id){ return document.getElementById(id); }
  function visible(id){ var e = $(id); return !!(e && e.classList.contains("show")); }
  function buscando(){ return !!(mode.q || filtrosActivos() || mostrarFiltros || (oficioModo && !enPersonal())); }

  /* De abajo hacia arriba. 'abierto' mira la pantalla; 'cerrar' es lo mismo que haría su botón. */
  var NIVELES = [
    { id:"vista",      abierto:function(){ return mode.view!=="home"; }, cerrar:function(){ mode.view==="ses" ? cancelSession() : mode.view==="person" ? salirDePersona() : goHome(); } },
    { id:"elegir",     abierto:function(){ return !!eligeModo && eligeModo!=="BUSCA" && !buscando(); }, cerrar:function(){ eligeCancelar(); } },
    { id:"perficha",   abierto:function(){ return mode.view==="empleado"; },          cerrar:function(){ openPersonal(); } },
    { id:"busqueda",   abierto:buscando, cerrar:function(){
        $("search").value = ""; mode.q = ""; resetFiltrosBusqueda(); window.__oficioReset(); render(); } },
    { id:"elegirbusca", abierto:function(){ return eligeModo==="BUSCA"; },             cerrar:function(){ eligeCancelar(); } },
    { id:"asignar",    abierto:function(){ return !!$("asignar"); },                  cerrar:function(){ asignarCerrar(); } },
    { id:"modorapido", abierto:function(){ return !!$("mrap"); },                     cerrar:function(){ mrCerrar(); } },
    { id:"escaner",    abierto:function(){ return !!$("escaner"); },                  cerrar:function(){ cerrarEscaner(); } },
    { id:"guias",      abierto:function(){ return guiasNivel()>=1; },                 cerrar:function(){ guiasCerrar(); } },
    { id:"guiasproc",  abierto:function(){ return guiasNivel()>=2; },                 cerrar:function(){ guiasVolver(); } },
    { id:"abajas",     abierto:function(){ return abNivel()>=1; },                    cerrar:function(){ abCerrar(); } },
    { id:"abcaso",     abierto:function(){ return abNivel()>=2; },                    cerrar:function(){ abVolver(); } },
    { id:"abtipo",     abierto:function(){ return abNivel()>=3; },                    cerrar:function(){ abVolver(); } },
    { id:"tips",       abierto:function(){ return !!$("tips"); },                     cerrar:function(){ tipsCerrar(); } },
    { id:"panel",      abierto:function(){ return visible("sheet"); },                cerrar:function(){ closeMenu(); } },
    { id:"foto",       abierto:function(){ return visible("pmodal"); },               cerrar:function(){ closePhoto(); } }
  ];
  function abiertos(){ return NIVELES.filter(function(n){ try{ return n.abierto(); }catch(e){ return false; } }); }

  var prof = 0;            // cuántas entradas nuestras hay en el historial
  var retrocediendo = 0;   // history.go() es asíncrono: hasta que termina no se toca nada más
  var tPedido = null, tSeguro = null;

  function ajustar(){
    tPedido = null;
    if(retrocediendo) return;                    // al terminar se vuelve a ajustar
    var d = abiertos().length;
    while(prof < d){ prof++; try{ history.pushState({inv:prof}, ""); }catch(e){} }
    if(prof > d){
      var n = prof-d; prof = d; retrocediendo++;
      clearTimeout(tSeguro); tSeguro = setTimeout(function(){ retrocediendo = 0; pedir(); }, 500);   // por si el navegador no avisa
      try{ history.go(-n); }catch(e){ retrocediendo = 0; }
    }
  }
  function pedir(){ if(!tPedido) tPedido = setTimeout(ajustar, 0); }

  window.addEventListener("popstate", function(e){
    if(retrocediendo){ retrocediendo = 0; clearTimeout(tSeguro); pedir(); return; }
    prof = Math.max(0, prof-1);
    var a = abiertos(), arriba = a[a.length-1];
    if(arriba){ try{ arriba.cerrar(); }catch(err){ console.error(err); } }
    // Entradas que quedaron de antes de recargar la página: no corresponden a nada, se saltan.
    else if(e.state && e.state.inv > 0) history.back();
    pedir();
  });

  function iniciar(){
    try{ history.replaceState({inv:0}, ""); }catch(e){}
    // La posición de cada lista la recuerda la app; si no, el navegador la recoloca después y la pierde.
    try{ history.scrollRestoration = "manual"; }catch(e){}
    // Todo lo que abre o cierra algo pasa por un toque o cambia una de estas partes de la pantalla.
    document.addEventListener("click", pedir);
    var mo = new MutationObserver(pedir);
    mo.observe($("view"), {childList:true});
    mo.observe(document.body, {childList:true});
    [$("sheet"), $("pmodal")].forEach(function(x){ if(x) mo.observe(x, {attributes:true, attributeFilter:["class"]}); });
    pedir();
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();

  window.__navPila = function(){ return abiertos().map(function(n){ return n.id; }); };
  window.__navProf = function(){ return prof; };
})();
