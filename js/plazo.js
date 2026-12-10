/* ══════════════════════════════════════════════════════════
   CONTROL · NUMMEROS — La Paz · plazo NIT (v108)
   A los de La Paz se les paga sin factura solo durante 30 días desde su
   primer pago, mientras abren su NIT (regla automática «La Paz · plazo NIT»
   en Excepciones). Esta página muestra:
   · quiénes están en plazo y cuántos días les quedan;
   · quiénes ya vencieron y recibieron pagos sin factura (deben regularizar);
   · quiénes ya vencieron y tienen pagos retenidos.
   Solo lee: no cambia pagos ni facturas.
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var X = window.CTRL, S = X.S, D = X.D;
  var esc = X.esc, ic = X.ic, entero = X.entero, bs = X.bs;
  var V = { filtro: 'plazo', buscar: '' };
  var FILTROS = [['plazo', 'En plazo'], ['vencSinFac', 'Vencidos · pagos sin factura'], ['vencRet', 'Vencidos · pagos retenidos'], ['conNit', 'Ya facturan · pagos sin factura']];
  var YA = { aprobada: 1, contax: 1 };   // pagos sin factura que ya regularizaron

  function datos() {
    var sf = {};
    (X.pagosSinFactura ? X.pagosSinFactura() : []).forEach(function (x) { if (YA[x.estado]) return; (sf[x.id] = sf[x.id] || []).push(x); });
    var l = [];
    X.lista().forEach(function (r) {
      var id = String(r.id || '').trim();
      if (!id || X.ciudadRep(id) !== 'LPZ' || X.clienteDe(r)) return;
      var pz = X.plazoLPZ(id); if (!pz || !pz.empezo) return;
      var ev = X.evaluar(r), ret = ev.semanas.filter(function (s) { return !s.ok; }), sin = sf[id] || [];
      var exc = ev.semanas.filter(function (s) { return s.estado === 'excepcion'; });
      var suma = function (a, f) { return X.redondear(a.reduce(function (t, x) { return t + (Number(f(x)) || 0); }, 0)); };
      l.push({ r: r, id: id, nombre: r.nombre || '', celular: X.celularDe(id), pz: pz,
        sin: sin, sinT: suma(sin, function (x) { return x.importe; }),
        ret: ret, retT: suma(ret, function (s) { return s.p.importe; }),
        exc: exc, excT: suma(exc, function (s) { return s.p.importe; }) });
    });
    return l;
  }
  function filtrar(l, f) {
    return l.filter(function (x) {
      // v109 · Quien ya emitió facturas tiene NIT: no le corre el plazo; solo se listan sus pagos sin factura
      if (f === 'conNit') return x.pz.conNit && x.sin.length;
      if (x.pz.conNit) return false;
      if (f === 'plazo') return x.pz.vigente;
      if (f === 'vencSinFac') return !x.pz.vigente && x.sin.length;
      return !x.pz.vigente && x.ret.length;
    });
  }
  function diasTxt(pz) {
    if (pz.vigente) return pz.dias === 0 ? 'Vence hoy' : 'Quedan ' + entero(pz.dias) + (pz.dias === 1 ? ' día' : ' días');
    return 'Vencido hace ' + entero(-pz.dias) + (pz.dias === -1 ? ' día' : ' días');
  }
  function semanas(a, f) { return a.map(function (x) { return esc(X.semanaCorta(f(x))); }).join(', '); }

  X.pagina('plazolpz', {
    t: 'La Paz · plazo NIT', i: 'excepcion', sec: 'CONTAX',
    render: function () {
      var cab = X.titulo('La Paz · plazo NIT', 'A los de La Paz se les paga sin factura solo ' + X.PLAZO_LPZ + ' días desde su primer pago, mientras abren su NIT. Pasado el plazo, sus pagos quedan retenidos hasta que presenten factura, y deben regularizar los pagos que recibieron sin factura.',
        D.repartidores && D.hist ? '<button class="btn sec" id="pzExcel">' + ic('descargar') + 'Excel</button>' : '');
      if (!S.portalUsuario) return cab + '<div class="card">' + X.vacio('Sin acceso al Portal', 'Esta página necesita el historial de pagos.') + '</div>';
      if (!D.repartidores || !D.hist) return cab + X.esqueleto(3);
      var todo = datos(), b = X.normal(V.buscar);
      var regla = (D.excepciones || []).some(function (e) { return e.grupo === 'lpzPlazo' && e.activa; });
      var kpis = '<div class="rejilla r4 mb">' + FILTROS.map(function (f) {
        var l = filtrar(todo, f[0]), t = l.reduce(function (s, x) { return s + (f[0] === 'vencRet' ? x.retT : f[0] === 'vencSinFac' ? x.sinT : x.excT); }, 0);
        if (f[0] === 'conNit') t = l.reduce(function (s, x) { return s + x.sinT; }, 0);
        var sub = f[0] === 'plazo' ? 'habilitado sin factura hoy: ' + bs(t) : f[0] === 'vencSinFac' || f[0] === 'conNit' ? bs(t) + ' por regularizar' : bs(t) + ' retenido';
        return '<button class="kpi mini' + (V.filtro === f[0] ? ' activo' : '') + '" data-pz="' + f[0] + '"><small>' + esc(f[1]) + '</small><b class="num">' + entero(l.length) + '</b><em>' + sub + '</em></button>';
      }).join('') + '</div>';
      var l = filtrar(todo, V.filtro).filter(function (x) { return !b || (X.normal(x.nombre) + ' ' + x.id + ' ' + x.celular).indexOf(b) >= 0; })
        .sort(function (a, z) { return a.pz.dias - z.pz.dias || X.normal(a.nombre).localeCompare(X.normal(z.nombre)); });
      l.forEach(function (x, i) { x._n = i + 1; });
      var cols = [
        { t: 'N.º', clase: 'monto', html: function (x) { return '<span class="num muted">' + x._n + '</span>'; } },
        { t: 'Repartidor', html: function (x) { return '<b>' + esc(x.nombre || '—') + '</b><span class="sub num">ID ' + esc(x.id) + (x.celular ? ' · ' + esc(x.celular) : '') + '</span>'; } },
        { t: 'Primer pago', html: function (x) { return esc(X.fecha(x.pz.primer)); } },
        { t: 'Vence', html: function (x) { return esc(X.fecha(x.pz.vence)); } },
        { t: 'Plazo', html: function (x) { return x.pz.conNit ? X.chip('ok', 'Ya factura (tiene NIT)') : X.chip(x.pz.vigente ? (x.pz.dias <= 7 ? 'pend' : 'ok') : 'mal', diasTxt(x.pz)); } },
        { t: 'Pagos sin factura', clase: 'monto', html: function (x) { return x.sin.length ? '<b class="num">' + bs(x.sinT) + '</b><span class="sub">' + entero(x.sin.length) + ' · ' + semanas(x.sin, function (s) { return s.semana; }) + '</span>' : '<span class="muted">—</span>'; } },
        V.filtro === 'plazo' || V.filtro === 'conNit'
          ? { t: 'Habilitado por el plazo', clase: 'monto', html: function (x) { return x.exc.length ? '<b class="num">' + bs(x.excT) + '</b><span class="sub">' + semanas(x.exc, function (s) { return s.p.semana; }) + '</span>' : '<span class="muted">—</span>'; } }
          : { t: 'Pagos retenidos', clase: 'monto', html: function (x) { return x.ret.length ? '<b class="num">' + bs(x.retT) + '</b><span class="sub">' + entero(x.ret.length) + ' · ' + semanas(x.ret, function (s) { return s.p.semana; }) + '</span>' : '<span class="muted">—</span>'; } }
      ];
      return cab +
        (regla ? '' : '<div class="aviso-caja mb">' + ic('excepcion') + '<div><b>La regla automática está apagada</b>Créala en Excepciones → «Excepción por grupo» → «' + esc('La Paz · plazo NIT 30 días') + '». Mientras tanto, esta lista solo informa.</div></div>') +
        kpis + '<div class="card"><div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bPz" placeholder="Buscar por nombre, ID o celular" value="' + esc(V.buscar) + '"></div></div>' +
        (V.filtro === 'conNit' ? '<p class="muted mb">Ya emitieron facturas (tienen NIT), así que no les corre el plazo ni la excepción automática. Igual recibieron pagos sin factura (por ejemplo, por excepciones hechas a mano) y deben regularizarlos.</p>' : '') +
        (l.length ? X.tabla(cols, l, { tam: 200 }) : X.vacio('Nadie en esta lista', V.filtro === 'plazo' ? 'Ningún repartidor de La Paz está dentro de su plazo.' : 'Ningún repartidor de La Paz en este caso.')) + '</div>';
    },
    despues: function (el) {
      el.querySelectorAll('[data-pz]').forEach(function (b) { b.addEventListener('click', function () { V.filtro = b.getAttribute('data-pz'); X.refrescar(); }); });
      var be = el.querySelector('#bPz'); if (be) be.addEventListener('input', X.debounce(function () { V.buscar = be.value; X.refrescar(); X.setFoco('#bPz'); }, 300));
      var bx = el.querySelector('#pzExcel'); if (bx) bx.addEventListener('click', function () { excel(); });
    }
  });

  function excel() {
    var todo = datos(), cab = ['ID Yango', 'Nombre', 'Celular', 'Primer pago', 'Vence', 'Plazo'];
    var base = function (x) { return [x.id, x.nombre, x.celular, X.fecha(x.pz.primer), X.fecha(x.pz.vence), x.pz.conNit ? 'Ya factura (tiene NIT)' : diasTxt(x.pz)]; };
    var hojas = [
      { nombre: 'En plazo', importe: 7, filas: [cab.concat(['Habilitado sin factura (Bs)', 'Semanas habilitadas', 'Pagos sin factura (Bs)'])].concat(filtrar(todo, 'plazo').map(function (x) {
        return base(x).concat([x.excT, x.exc.map(function (s) { return X.semanaCorta(s.p.semana); }).join(', '), x.sinT]); })) },
      { nombre: 'Vencidos sin factura', importe: 8, filas: [cab.concat(['Semana', 'Fecha de pago', 'Importe (Bs)', 'Estado de la factura'])].concat([].concat.apply([], filtrar(todo, 'vencSinFac').map(function (x) {
        return x.sin.map(function (s) { return base(x).concat([X.semanaCorta(s.semana), X.fecha(s.fecha), s.importe, s.estado === 'subida' ? 'Subida, por revisar' : s.estado === 'observada' ? 'Observada' : 'Falta factura']); }); }))) },
      { nombre: 'Vencidos retenidos', importe: 7, filas: [cab.concat(['Semana', 'Importe (Bs)', 'Motivo'])].concat([].concat.apply([], filtrar(todo, 'vencRet').map(function (x) {
        return x.ret.map(function (s) { return base(x).concat([X.semanaCorta(s.p.semana), X.redondear(Number(s.p.importe) || 0), 'Plazo NIT vencido · falta factura']); }); }))) },
      { nombre: 'Ya facturan sin factura', importe: 8, filas: [cab.concat(['Semana', 'Fecha de pago', 'Importe (Bs)', 'Estado de la factura'])].concat([].concat.apply([], filtrar(todo, 'conNit').map(function (x) {
        return x.sin.map(function (s) { return base(x).concat([X.semanaCorta(s.semana), X.fecha(s.fecha), s.importe, s.estado === 'subida' ? 'Subida, por revisar' : s.estado === 'observada' ? 'Observada' : 'Falta factura']); }); }))) }
    ];
    X.excel(hojas, 'La Paz plazo NIT ' + X.hoyISO(), X.banco && X.banco.estiloDetalle).then(function () { X.bitacora('Descargó La Paz · plazo NIT', X.hoyISO()); });
  }
  X.plazoLpzDatos = datos;
})();
