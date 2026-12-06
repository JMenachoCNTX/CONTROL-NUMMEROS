/* ══════════════════════════════════════════════════════════
   CONTROL · NUMMEROS — Repartidor fijado (buscador de arriba)
   En la barra de arriba se busca un repartidor (nombre, ID, celular, NIT, razón social…)
   y queda «fijado»: todas las pestañas muestran solo a ese repartidor hasta que se quita
   con la ✕. Se filtra por el ID (no por el texto), así no se mezclan nombres parecidos.
   Tecla «/» = ir al buscador. Se recuerda al recargar (sessionStorage, se borra al cerrar
   el navegador) y guarda los últimos 5 consultados en este navegador.
   Cada pestaña usa X.esFijo(id) en su filtro.
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var X = window.CTRL, S = X.S, D = X.D;
  var esc = X.esc, ic = X.ic;
  var K_FIJO = 'ctrl_fijo', K_REC = 'ctrl_fijo_rec';
  var leer = function (st, k) { try { return JSON.parse(st.getItem(k) || 'null'); } catch (e) { return null; } };
  var guardar = function (st, k, v) { try { if (v == null) st.removeItem(k); else st.setItem(k, JSON.stringify(v)); } catch (e) { } };
  var F = { fijo: leer(sessionStorage, K_FIJO), editando: false, q: '', res: [], marca: 0 };

  /* Pestañas que se filtran por el repartidor fijado (las demás muestran un aviso de que no aplica) */
  var FILTRAN = { repartidores: 1, pagos: 1, facturas: 1, conciliaciones: 1, historial: 1, excepciones: 1, clientes: 1, documentos: 1, tramites: 1, bdyango: 1, chats: 1 };

  function esFijo(id) { return !F.fijo || String(id == null ? '' : id).trim() === F.fijo.id; }
  function recientes() { var l = leer(localStorage, K_REC); return Array.isArray(l) ? l : []; }

  function buscar(q) {
    var p = X.informe && X.informe._puro;
    if (!p || !D.repartidores) return [];
    return p.buscar(q).slice(0, 8);
  }
  function fijar(id, nombre) {
    id = String(id || '').trim(); if (!id) return;
    F.fijo = { id: id, nombre: nombre || id };
    guardar(sessionStorage, K_FIJO, F.fijo);
    guardar(localStorage, K_REC, [F.fijo].concat(recientes().filter(function (x) { return x.id !== id; })).slice(0, 5));
    F.editando = false; F.q = ''; F.res = [];
    pintar();
    if (S.pagina === 'informe' && X.informe) X.informe.abrir(id); else X.refrescar();
  }
  function soltar() {
    F.fijo = null; guardar(sessionStorage, K_FIJO, null);
    F.editando = false; F.q = ''; F.res = [];
    pintar(); X.refrescar();
  }

  function lista() {
    var l = F.q.trim().length >= 2 ? F.res : recientes(), titulo = F.q.trim().length >= 2 ? '' : (l.length ? 'Últimos consultados' : '');
    if (F.q.trim().length >= 2 && !l.length) return '<div class="fijo-lista"><p class="fijo-nada">No encontramos a nadie con «' + esc(F.q) + '»</p></div>';
    if (!l.length) return '';
    return '<div class="fijo-lista" role="listbox">' + (titulo ? '<p class="fijo-sub">' + titulo + '</p>' : '') + l.map(function (x, i) {
      return '<button type="button" role="option" class="fijo-op' + (i === F.marca ? ' marca' : '') + '" data-fijar="' + esc(x.id) + '" data-nom="' + esc(x.nombre || '') + '"><b>' + esc(x.nombre || 'Sin nombre') + '</b><span class="num">ID ' + esc(x.id) + '</span></button>';
    }).join('') + '</div>';
  }
  function pintarLista() {
    var c = document.getElementById('fijo'); if (!c) return;
    var v = c.querySelector('.fijo-lista'); if (v) v.remove();
    if (document.activeElement === c.querySelector('#fijoQ')) c.insertAdjacentHTML('beforeend', lista());
  }
  function pintar() {
    var c = document.getElementById('fijo'); if (!c) return;
    if (F.fijo && !F.editando) {
      c.className = 'fijo con';
      c.innerHTML = '<button type="button" class="fijo-chip" id="fijoCambiar" title="Cambiar de repartidor (tecla /)">' + ic('persona') + '<b>' + esc(F.fijo.nombre) + '</b><span class="num">ID ' + esc(F.fijo.id) + '</span></button>' +
        '<button type="button" class="btn sec chico" id="fijoInf">Ver informe</button>' +
        '<button type="button" class="icono-btn fijo-x" id="fijoQuitar" title="Quitar: volver a ver a todos" aria-label="Quitar el repartidor fijado">✕</button>';
      return;
    }
    c.className = 'fijo';
    c.innerHTML = '<div class="buscar">' + ic('buscar') + '<input type="search" id="fijoQ" autocomplete="off" placeholder="Fijar repartidor: nombre, ID, celular, NIT…  ( / )" aria-label="Buscar y fijar un repartidor en todas las pestañas" value="' + esc(F.q) + '"></div>';
  }

  /* Aviso arriba de cada pestaña mientras hay un repartidor fijado */
  function alPintar(el, p) {
    if (!F.fijo || p === 'informe' || p === 'inicio') return;
    var txt = FILTRAN[p] ? 'Mostrando solo a <b>' + esc(F.fijo.nombre) + '</b> (ID ' + esc(F.fijo.id) + ').' : 'Tienes fijado a <b>' + esc(F.fijo.nombre) + '</b>, pero esta pestaña muestra a todos.';
    el.insertAdjacentHTML('afterbegin', '<div class="fijo-aviso">' + ic('persona') + '<span>' + txt + '</span><button type="button" class="btn sec chico" data-fijo-quitar>Ver a todos</button></div>');
  }

  /* ── Eventos (delegados: la barra se vuelve a pintar seguido) ── */
  document.addEventListener('input', function (e) {
    if (e.target.id !== 'fijoQ') return;
    F.q = e.target.value; F.marca = 0;
    clearTimeout(F.t); F.t = setTimeout(function () { F.res = F.q.trim().length >= 2 ? buscar(F.q) : []; pintarLista(); }, 150);
  });
  document.addEventListener('focusin', function (e) { if (e.target.id === 'fijoQ') { F.marca = 0; pintarLista(); } });
  document.addEventListener('focusout', function (e) {
    if (e.target.id !== 'fijoQ') return;
    setTimeout(function () {
      var c = document.getElementById('fijo'); if (!c || c.contains(document.activeElement)) return;
      var v = c.querySelector('.fijo-lista'); if (v) v.remove();
      if (F.editando && F.fijo) { F.editando = false; F.q = ''; pintar(); }
    }, 150);
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.id === 'fijoQ') {
      var ops = document.querySelectorAll('#fijo .fijo-op');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (!ops.length) return;
        F.marca = (F.marca + (e.key === 'ArrowDown' ? 1 : ops.length - 1)) % ops.length;
        ops.forEach(function (o, i) { o.classList.toggle('marca', i === F.marca); });
      } else if (e.key === 'Enter') {
        e.preventDefault(); var o = ops[F.marca] || ops[0];
        if (o) fijar(o.getAttribute('data-fijar'), o.getAttribute('data-nom'));
      } else if (e.key === 'Escape') { e.target.blur(); }
      return;
    }
    // «/» lleva al buscador de arriba (si no estás escribiendo en otro campo)
    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      var t = e.target, tag = (t.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable || !document.getElementById('fijo')) return;
      e.preventDefault(); abrirBuscador();
    }
  });
  function abrirBuscador() {
    F.editando = true; pintar();
    var q = document.getElementById('fijoQ'); if (q) { q.focus(); q.select(); }
  }
  document.addEventListener('mousedown', function (e) {
    // mousedown (no click) para que el campo no pierda el foco antes de elegir
    var o = e.target.closest && e.target.closest('#fijo .fijo-op');
    if (o) { e.preventDefault(); fijar(o.getAttribute('data-fijar'), o.getAttribute('data-nom')); }
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    if (e.target.closest('#fijoQuitar') || e.target.closest('[data-fijo-quitar]')) { soltar(); return; }
    if (e.target.closest('#fijoCambiar')) { abrirBuscador(); return; }
    if (e.target.closest('#fijoInf') && F.fijo && X.informe) { X.informe.abrir(F.fijo.id); return; }
    var b = e.target.closest('[data-fijar-rep]');
    if (b) fijar(b.getAttribute('data-fijar-rep'), b.getAttribute('data-nom'));
  });

  X.esFijo = esFijo;
  X.fijado = { pintar: pintar, alPintar: alPintar, fijar: fijar, soltar: soltar, actual: function () { return F.fijo; } };
})();
