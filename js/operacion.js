/* ══════════════════════════════════════════════════════════
   CONTROL · NUMMEROS — Operación
   Tablero, Pagos (quién está listo para cobrar), Historial de pagos,
   Repartidores y Trámites. Los datos vienen del Portal (Firebase).
   ══════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var X = window.CTRL, S = X.S, D = X.D, C = X.C;
  var esc = X.esc, bs = X.bs, ic = X.ic, entero = X.entero;

  /* ══════════ REGLAS DE PAGO ══════════ */
  /* "SEM41G2026", "41", "Semana 41" → número para ordenar */
  function ordenSemana(s) {
    var t = String(s || ''), y = (t.match(/(20\d\d)/) || [])[1], w = (t.replace(/20\d\d/, '').match(/(\d{1,2})/) || [])[1];
    return (Number(y) || 0) * 100 + (Number(w) || 0);
  }
  /* «SEM13G2025» → «Sem 13 · 2025»: la gestión solo se muestra si no es la actual */
  function semanaCorta(s) {
    var t = String(s || ''), a = (t.match(/20\d\d/) || [])[0], w = (t.replace(/20\d\d/, '').match(/(\d{1,2})/) || [])[1];
    return w ? 'Sem ' + w + (a && Number(a) !== new Date().getFullYear() ? ' · ' + a : '') : String(s || '—');
  }
  function lista() { return D.repartidores ? Array.from(D.repartidores.values()).filter(function (r) { return !r.prueba; }) : []; }
  // Los que se pueden pagar: sin los excluidos de pagos (2.4.92, config/excluidos)
  function porPagar() { return lista().filter(function (r) { return !X.excluido(r.id); }); }

  /* Facturas vigentes de un repartidor por semana (la más reciente manda) */
  function facturasPorSemana(uid) {
    var m = {};
    (D.facturas || []).forEach(function (f) {
      if (f.uid !== uid || f.estado === 'anulada') return;
      (f.semanas || []).forEach(function (s) {
        var prev = m[s];
        if (!prev || (f.subidoF || 0) > (prev.subidoF || 0)) m[s] = f;
      });
    });
    return m;
  }
  /* Búsqueda común: nombre, ID, celular, NIT, CI, razón social y autorización de cada repartidor.
     Se arma una vez y se rehace solo cuando cambian los datos. */
  var IB = { firma: '', txt: {}, aut: {} };
  function indiceBusqueda() {
    var fac = D.facturas || [], hist = D.hist || [], by = (D.bdyango && D.bdyango.lista) || [];
    // Se llama por cada fila: la firma no debe recorrer ninguna lista
    var firma = [D.repartidores ? D.repartidores.size : 0, fac.length, hist.length, by.length, (D.clientes || []).length].join('|');
    if (firma === IB.firma) return IB;
    var l = lista(), txt = {}, aut = {};
    var pon = function (id) {
      id = String(id == null ? '' : id).trim(); if (!id) return;
      var s = [].slice.call(arguments, 1).filter(Boolean).map(function (v) { var n = X.normal(v); return n + ' ' + n.replace(/[^0-9A-Z]/g, ''); }).join(' ');
      if (s) txt[id] = (txt[id] || '') + ' ' + s;
    };
    l.forEach(function (r) { var c = X.clienteDe(r); pon(r.id, r.nombre, r.celular, c && c.nit, c && c.celular, c && c.nombre); });
    by.forEach(function (x) { pon(x.id, x.nombre, x.nit, x.ci, x.telefono); });
    hist.forEach(function (h) { pon(h.id, h.nit); });
    fac.forEach(function (f) {
      pon(f.id, f.razonEmisor, f.nitEmisor);
      var a = X.normal(f.autorizacion), id = String(f.id || '').trim(); if (a && id) aut[id] = (aut[id] || '') + ' ' + a;
    });
    IB = { firma: firma, txt: txt, aut: aut };
    return IB;
  }
  /* El código de autorización mezcla letras y números: con menos de 6 caracteres saldría cualquiera */
  function buscaRepartidor(id, b) {
    if (!b) return true;
    var i = indiceBusqueda(); id = String(id == null ? '' : id).trim();
    var c = b.replace(/[^0-9A-Z]/g, ''), t = (i.txt[id] || '') + ' ' + id;
    return t.indexOf(b) >= 0 || (/^\d+$/.test(c) && t.indexOf(c) >= 0) || (b.length >= 6 && (i.aut[id] || '').indexOf(b) >= 0);
  }
  function celularDe(id) { var r = D.repartidores && D.repartidores.get(X.idSeguro(id)); return r ? String(r.celular || '').replace(/\D/g, '') : ''; }
  function excepcionVigente(e) { return e.activa && !(e.hasta && e.hasta < X.hoyISO()); }
  /* Excepción por grupo (clientes CONTAX o una ciudad): una sola regla en vez de una por repartidor */
  function cubreGrupo(e, r, p) {
    // v2.4.95: «Clientes CONTAX» = los que pagaron el mes en que se cargó esa semana (la misma regla de la lista de facturación),
    // también un dado de baja que pagó; un activo sin pago de ese mes ya no entra (CONTAX no le emite la factura).
    if (e.grupo === 'contax' || e.grupo === 'contaxAuto') { if (!X.coberturaDe(r, p.semana, X.mesCarga ? X.mesCarga(p.creado) : '').ok) return false; }
    else if (e.grupo === 'lpzPlazo') { if (ciudadDe(r, p) !== 'LPZ') return false; var pz = plazoLPZ(r.id); if (!pz || !pz.vigente || pz.conNit) return false; }
    else if (ciudadDe(r, p) !== e.grupo) return false;
    // v108 · Las automáticas solo cubren semanas cargadas antes del último corte (jueves 18:00): antes se da tiempo de emitir
    if (GRUPO_AUTO[e.grupo] && !antesDelCorte(p)) return false;
    return cubreSemana(e, p);
  }
  /* v108 · Excepciones automáticas (una sola regla fija cada una, no se borran cada semana) */
  var GRUPO_AUTO = { contaxAuto: 1, lpzPlazo: 1 };
  function antesDelCorte(p) { var c = X.aFecha(p.creado); return !c || c.getTime() <= ultimoCorte(); }
  /* v108 · La Paz: 30 días desde su primer pago para abrir su NIT. Sin pagos aún = el plazo no empezó. */
  var PLAZO_LPZ = 30, PP = { hist: null, mapa: {} };
  function isoDe(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function primerPago(id) {
    if (!D.hist) return undefined;   // el historial no cargó: no se sabe
    if (PP.hist !== D.hist) {
      PP.hist = D.hist; PP.mapa = {};
      D.hist.forEach(function (h) { var d = X.aFecha(h.fecha), k = String(h.id).trim(); if (!d || !(h.importe > 0)) return; var f = isoDe(d); if (!PP.mapa[k] || f < PP.mapa[k]) PP.mapa[k] = f; });
    }
    return PP.mapa[String(id == null ? '' : id).trim()] || '';
  }
  /* v109 · ¿Ya emitió facturas? (algún pago del historial con factura): entonces tiene NIT y no le corre el plazo */
  var YF = { hist: null, ids: {} };
  function yaFactura(id) {
    if (!D.hist) return false;
    if (YF.hist !== D.hist) { YF.hist = D.hist; YF.ids = {}; D.hist.forEach(function (h) { if (h.importe > 0 && !h.sinFactura && String(h.factura || '').trim()) YF.ids[String(h.id).trim()] = 1; }); }
    return !!YF.ids[String(id == null ? '' : id).trim()];
  }
  function plazoLPZ(id) {
    var pp = primerPago(id);
    if (pp === undefined) return null;
    var conNit = yaFactura(id);
    if (!pp) return { primer: '', vence: '', dias: PLAZO_LPZ, vigente: true, empezo: false, conNit: conNit };
    var d = X.aFecha(pp); d.setDate(d.getDate() + PLAZO_LPZ);
    var vence = isoDe(d), dias = Math.round((X.aFecha(vence) - X.aFecha(X.hoyISO())) / 864e5);
    return { primer: pp, vence: vence, dias: dias, vigente: dias >= 0, empezo: true, conNit: conNit };
  }
  /* Texto corto del tipo de excepción (planilla, Detalle y PDF) */
  function etiquetaExcepcion(ex, r) {
    if (!ex) return '';
    if (ex.grupo === 'contaxAuto') return 'CONTAX gestionando facturas';
    if (ex.grupo === 'lpzPlazo') { var pz = r && plazoLPZ(r.id); return 'La Paz plazo NIT' + (pz && pz.vence ? ' (vence ' + X.fecha(pz.vence) + ')' : ''); }
    if (ex.grupo === 'contax') return 'Clientes CONTAX';
    if (ex.grupo) return 'Grupo ' + nombreCiudad(ex.grupo);
    return ex.tipo === 'contax' ? 'Individual · CONTAX' : 'Individual';
  }
  /* Las semanas antiguas no guardan ciudad: se completa con BDYango o la base propia */
  var CB = { lista: null, mapa: {} };
  function ciudadDe(r, p) {
    if (p.ciudad || r.ciudad) return p.ciudad || r.ciudad;
    var l = D.bdyango && D.bdyango.lista;
    if (l && l !== CB.lista) { CB.lista = l; CB.mapa = {}; l.forEach(function (x) { CB.mapa[String(x.id)] = x.ciudad; }); }
    var d = X.padron && X.padron.dato(r.id);
    return CB.mapa[String(r.id)] || (d && d.ciudad) || '';
  }
  /* 2.4.97 · Ciudad de un repartidor (sin semana): portal (última planilla) → BDYango → historial → base propia.
     Devuelve el código SCZ / CBBA / LPZ o ''. */
  var CR = { rep: null, by: null, hist: null, mapa: {} };
  function codCiudad(c) { var t = String(c || '').trim().toUpperCase(); return t === 'SC' ? 'SCZ' : t === 'LP' ? 'LPZ' : /^(SCZ|CBBA|LPZ)$/.test(t) ? t : ''; }
  function ciudadRep(id) {
    id = String(id == null ? '' : id).trim(); if (!id) return '';
    var by = D.bdyango && D.bdyango.lista;
    if (CR.rep !== D.repartidores || CR.by !== by || CR.hist !== D.hist) {
      CR.rep = D.repartidores; CR.by = by; CR.hist = D.hist; CR.mapa = {};
      var m = CR.mapa;
      var fh = {};
      (D.hist || []).forEach(function (h) { var c = codCiudad(h.ciudad), k = String(h.id), f = String(h.fecha || ''); if (c && !(fh[k] > f)) { m[k] = c; fh[k] = f; } }); // gana el pago más nuevo
      (by || []).forEach(function (x) { var c = codCiudad(x.ciudad); if (c) m[String(x.id)] = c; });
      if (D.repartidores) D.repartidores.forEach(function (r) { var c = codCiudad(r.ciudad); if (c) m[String(r.id)] = c; });
    }
    if (CR.mapa[id]) return CR.mapa[id];
    var d = X.padron && X.padron.dato(id);
    return (d && codCiudad(d.ciudad)) || '';
  }
  /* Celda «Ciudad» y filtro con las 3 ciudades (+ «Sin ciudad») */
  function celdaCiudad(id) { var c = ciudadRep(id); return c ? esc(nombreCiudad(c)) : '<span class="muted">—</span>'; }
  function selCiudad(idSel, valor) {
    return '<select id="' + idSel + '" aria-label="Ciudad"><option value="">Todas las ciudades</option>' + ['SCZ', 'CBBA', 'LPZ'].map(function (c) { return '<option value="' + c + '"' + (valor === c ? ' selected' : '') + '>' + nombreCiudad(c) + '</option>'; }).join('') +
      '<option value="sin"' + (valor === 'sin' ? ' selected' : '') + '>Sin ciudad</option></select>';
  }
  function deCiudad(id, valor) { return !valor || (ciudadRep(id) || 'sin') === valor; }
  function cubreSemana(e, p) {
    if (!e.semana || e.semana === '*') return true;
    if (e.yAnteriores) return ordenSemana(p.semana) <= ordenSemana(e.semana);
    return String(e.semana).trim() === String(p.semana).trim();
  }
  function excepcionDe(r, p) {
    var id = String(r.id || ''), l = (D.excepciones || []).filter(excepcionVigente);
    return l.filter(function (e) {
      return !e.grupo && String(e.idYango || '').trim() === id && cubreSemana(e, p);
    })[0] || l.filter(function (e) { return e.grupo && cubreGrupo(e, r, p); })[0] || null;
  }
  /* Estado de cada semana pendiente y del repartidor completo */
  var ESTADO_SEMANA = {
    lista: ['ok', 'Factura aprobada'],
    contax: ['contax', 'Emitida por CONTAX'],
    excepcion: ['ok', 'Habilitada por excepción'],
    preaprobada: ['pend', 'Falta verificar en Impuestos'],
    revision: ['pend', 'Factura en revisión'],
    observada: ['mal', 'Factura observada'],
    porEmitir: ['contax', 'CONTAX debe emitir'],
    tarde: ['pend', 'Factura después del corte (va a la próxima planilla)'],
    falta: ['mal', 'Falta factura']
  };
  function evaluar(r) {
    var fs = facturasPorSemana(r.uid), cli = X.clienteDe(r);
    var semanas = (r.pendientes || []).map(function (p) {
      var f = fs[p.semana], ex = excepcionDe(r, p), e;
      // Una excepción por grupo nunca libera una factura con problema: esas se deciden una por una
      if (ex && ex.grupo && f && (f.estado === 'observada' || f.estado === 'rechazada')) ex = null;
      // Corte: solo entran a la planilla las facturas subidas hasta el último jueves 18:00 (las de CONTAX no tienen corte)
      var tarde = facturaTarde(f);
      // Solo se paga con factura verificada en el Excel de Impuestos (también las de CONTAX). Aprobar a mano es una pre-aprobación.
      if (f && f.estado === 'aprobada' && f.verificacion && !tarde) e = f.origen === 'contax' ? 'contax' : 'lista';
      else if (ex) e = 'excepcion';
      else if (f && f.estado === 'aprobada' && !f.verificacion) e = 'preaprobada';
      else if (f && f.estado === 'aprobada') e = 'tarde';
      else if (f && f.estado === 'recibida') e = 'revision';
      else if (f && (f.estado === 'observada' || f.estado === 'rechazada')) e = 'observada';
      else if (X.coberturaDe(r, p.semana, X.mesCarga ? X.mesCarga(p.creado) : '').ok) e = 'porEmitir';   // v2.4.88: solo si pagó ese mes
      else e = 'falta';
      // Un grupo solo cuenta en los pagos que libera: quien ya está habilitado con su factura no figura con excepción
      if (ex && ex.grupo && e !== 'excepcion') ex = null;
      return { p: p, f: f || null, ex: ex, estado: e, ok: e === 'lista' || e === 'contax' || e === 'excepcion' };
    });
    var todas = semanas.length && semanas.every(function (s) { return s.ok; });
    var algunas = semanas.filter(function (s) { return s.ok; });
    var regla = C.reglaPago === 'semana' ? 'semana' : 'todo';
    var aPagar = regla === 'todo' ? (todas ? semanas : []) : algunas;
    var total = X.redondear(semanas.reduce(function (s, x) { return s + (Number(x.p.importe) || 0); }, 0));
    var totalPagar = X.redondear(aPagar.reduce(function (s, x) { return s + (Number(x.p.importe) || 0); }, 0));
    var motivo = '';
    if (semanas.length && !aPagar.length) {
      var malas = semanas.filter(function (s) { return !s.ok; });
      motivo = malas.map(function (s) { return semanaCorta(s.p.semana) + ': ' + ESTADO_SEMANA[s.estado][1]; }).join(' · ');
    }
    return { r: r, cliente: cli, semanas: semanas, total: total, totalPagar: totalPagar, listo: aPagar.length > 0 && (regla === 'semana' || todas), parcial: regla === 'semana' && aPagar.length && aPagar.length < semanas.length, motivo: motivo };
  }
  function chipSemana(e) { var x = ESTADO_SEMANA[e] || ['neutro', e]; return X.chip(x[0], x[1]); }

  /* Próximo corte: jueves 18:00, hora de Bolivia (UTC-4) */
  function corte() {
    var b = new Date(Date.now() - 4 * 3600e3), dia = b.getUTCDay();
    var c = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate() + ((C.corte.dia - dia + 7) % 7), C.corte.hora, 0, 0));
    if (c <= b) c = new Date(c.getTime() + 7 * 864e5);
    var ms = c - b, h = Math.floor(ms / 36e5), m = Math.floor((ms % 36e5) / 6e4);
    var dias = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    return { fecha: c, ms: ms, texto: (h >= 24 ? Math.floor(h / 24) + ' d ' + (h % 24) + ' h' : h + ' h ' + String(m).padStart(2, '0') + ' min'),
      dia: dias[c.getUTCDay()] + ' ' + String(c.getUTCDate()).padStart(2, '0') + '/' + String(c.getUTCMonth() + 1).padStart(2, '0') };
  }
  /* Último corte ya pasado (instante real): el próximo corte menos 7 días */
  function ultimoCorte() { return corte().fecha.getTime() + 4 * 3600e3 - 7 * 864e5; }
  /* Corte (instante real) que quedó justo antes de un momento dado */
  function corteAntesDe(ms) {
    var b = new Date(ms - 4 * 3600e3), atras = (b.getUTCDay() - C.corte.dia + 7) % 7;
    var c = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate() - atras, C.corte.hora, 0, 0));
    if (c > b) c = new Date(c.getTime() - 7 * 864e5);
    return c.getTime() + 4 * 3600e3;
  }
  /* ¿Se emitió antes del corte que perdió al subirla? Manda la fecha (y la hora, si la leyó la IA) de emisión, no la de subida:
     si la emitió antes del corte, está en el Excel de Impuestos de ese corte y se paga aunque la haya subido tarde.
     Sin hora y emitida el mismo día del corte, se acepta por la fecha (igual tiene que estar verificada en el Excel de Impuestos). */
  function emitidaATiempo(f) {
    if (!f || !/^\d{4}-\d{2}-\d{2}/.test(f.fechaEmision || '') || !f.subidoF) return false;
    var c = new Date(corteAntesDe(f.subidoF.getTime()) - 4 * 3600e3), dia = c.toISOString().slice(0, 10), fe = String(f.fechaEmision).slice(0, 10);
    if (fe !== dia) return fe < dia;
    return !/^\d{2}:\d{2}$/.test(f.horaEmision || '') || f.horaEmision <= String(C.corte.hora).padStart(2, '0') + ':00';
  }
  /* ¿Ya se generó la planilla del corte c antes del momento ms? Si se generó, lo que se sube después ya es para el PRÓXIMO corte
     (a tiempo). Sin la lista de planillas (todavía cargando) se usa la regla anterior: todo lo subido después del corte es tardío. */
  function planillaHecha(c, ms) {
    return (D.planillasCreadas || []).some(function (t) { return t > c && t <= ms; });
  }
  /* Factura del repartidor que llegó después del corte (va a la próxima planilla): se subió después de un jueves 18:00 y ANTES de
     generar la planilla de ese corte, o sea que esa planilla salió sin ella. Lo subido después de generar la planilla es para el
     próximo corte. todas: también las de cortes anteriores (marca de la subida) */
  function facturaTarde(f, todas) {
    if (!f || f.origen === 'contax' || f.origen === 'impuestos' || f.origen === 'migracion' || !f.subidoF) return false;
    var ms = f.subidoF.getTime(), c = corteAntesDe(ms);
    var tarde = !planillaHecha(c, ms) && (todas || c >= ultimoCorte());
    return (tarde || (todas && !!f.fueraDeCorte)) && !emitidaATiempo(f);
  }
  function tramiteAbierto(t) {
    var e = X.normal(t.estado + ' ' + t.resolucion);
    return !/RESUELT|APROBAD|VIGENTE|CERRAD|PAGAD|FINALIZ|RECHAZ|ATENDID|COMPLETAD/.test(e);
  }
  function sinPortal() {
    return !S.portalUsuario ? X.vacio('Conecta el Portal para ver estos datos', 'Usa el botón «Conectar» de arriba.', 'marca/graficos/rel-seguridad-' + (S.oscuro ? 'oscuro' : 'claro') + '.png') : '';
  }
  function cargando() { return D.repartidores ? '' : X.esqueleto(6); }

  /* ══════════ TABLERO ══════════ */
  /* ══════════ TABLERO · Resumen semanal (mismos datos que Pagos → «Reporte por semana») ══════════ */
  var TB = { sem: '' };
  function resumenSemanalHtml() {
    var SMx = X.semanas; if (!SMx || !SMx.datosReporte) return '';
    var todas = SMx.datosReporte(); if (!todas.length) return '';
    // Gestiones con datos (la más reciente primero)
    var gests = Object.keys(todas.reduce(function (o, y) { o[Math.floor(y.orden / 100)] = 1; return o; }, {})).sort().reverse();
    var deG = function (g) { return todas.filter(function (y) { return String(Math.floor(y.orden / 100)) === g; }); };
    // Valores del selector: orden de semana, «g2026» = toda esa gestión, «todo» = resumen general
    var valido = TB.sem === 'todo' || (TB.sem.charAt(0) === 'g' && gests.indexOf(TB.sem.slice(1)) >= 0) || todas.some(function (y) { return String(y.orden) === TB.sem; });
    if (!TB.sem || !valido) TB.sem = String(todas[0].orden);
    var x = TB.sem === 'todo' ? SMx.sumarReporte(todas) : TB.sem.charAt(0) === 'g' ? SMx.sumarReporte(deG(TB.sem.slice(1))) : todas.filter(function (y) { return String(y.orden) === TB.sem; })[0];
    var pct = function (a, b) { return b ? Math.round(a * 100 / b) + '%' : '—'; };
    var fila = function (txt, y, extra, cl) { return '<li' + (cl ? ' class="' + cl + '"' : '') + '><span>' + txt + '</span><b class="num">' + bs(X.redondear(y.t)) + '</b><em class="num">' + entero(y.n) + ' pagos' + (extra ? ' · ' + extra : '') + '</em></li>'; };
    var cant = function (txt, n, extra, cl) { return '<li' + (cl ? ' class="' + cl + '"' : '') + '><span>' + txt + '</span><b class="num">' + entero(n) + '</b><em>' + (extra || '') + '</em></li>'; };
    var blo = function (t, cuerpo) { return '<div class="tb-blo"><h3>' + t + '</h3><ul>' + cuerpo + '</ul></div>'; };
    var opciones = '<optgroup label="Por semana">' + todas.slice(0, 26).map(function (y) { return '<option value="' + y.orden + '"' + (String(y.orden) === TB.sem ? ' selected' : '') + '>Semana ' + (y.orden % 100) + ' · ' + Math.floor(y.orden / 100) + '</option>'; }).join('') +
      '</optgroup><optgroup label="Por gestión">' + gests.map(function (g) { return '<option value="g' + g + '"' + (TB.sem === 'g' + g ? ' selected' : '') + '>Toda la gestión ' + g + '</option>'; }).join('') +
      '</optgroup><optgroup label="General"><option value="todo"' + (TB.sem === 'todo' ? ' selected' : '') + '>Resumen general · todas las gestiones</option></optgroup>';
    return '<div class="card mb tb-semanal"><div class="h2">' + (TB.sem === 'todo' ? 'Resumen general' : TB.sem.charAt(0) === 'g' ? 'Resumen de la gestión ' + TB.sem.slice(1) : 'Resumen semanal') + ' <small>' + (x.semanas ? entero(x.semanas) + ' semanas · ' : '') + 'mismos datos del «Reporte por semana»</small>' +
        '<span class="tb-acc"><select id="tbSem" aria-label="Semana del resumen">' + opciones + '</select><button class="btn sec chico" id="tbReporte" type="button">' + ic('descargar') + 'Reporte completo</button></span></div>' +
      '<div class="tb-bloques">' +
        blo('Planilla', fila('Planilla total', x.hab, '', 'total') + fila('Total pagado', x.pag, pct(x.pag.t, x.hab.t), 'ok') + fila('Enviado a pagar', x.env) + fila('Pendiente · retenido', x.pen, '', x.pen.n ? 'mal' : '')) +
        blo('Repartidores', cant('Habilitados', x.hab.n, 'con importe') + cant('No habilitados', x.nohab, 'Bs 0 · no cumplieron las horas')) +
        blo('Por ciudad', fila('Santa Cruz', x.ciu.SCZ) + fila('Cochabamba', x.ciu.CBBA) + fila('La Paz', x.ciu.LPZ) + (x.ciu[''].n ? fila('Sin clasificación', x.ciu['']) : '')) +
        blo('Facturas', fila('Emitieron su factura', x.emit, pct(x.emit.n, x.hab.n), 'ok') + fila('Falta emitir su factura', x.falta, x.contax ? entero(x.contax) + ' CONTAX debe emitir' : '', x.falta.n ? 'mal' : '') +
          (x.porVer ? cant('Por verificar u observadas', x.porVer, 'ya emitidas, falta el RCV') : '')) +
        blo('Pagos', fila('Pagados con factura', x.pagConF, '', 'ok') + fila('Pagados sin factura · excepciones', x.pagSinF, '', x.pagSinF.n ? 'mal' : '')) +
      '</div></div>';
  }
  /* Inicio (v101): portada como la del Panel, con una foto al azar de los clásicos según el modo claro u oscuro */
  var INICIO_IMGS = {
    claro: ['arquimedes-saludo-claro', 'reunion-sala', 'apreton-manos-claro', 'los-cuatro-oscuro', 'pitagoras-muestra-sistema'],
    oscuro: ['los-cuatro-oscuro', 'pitagoras-muestra-sistema', 'contrato-euclides-oscuro', 'pitagoras-saludo-oscuro', 'apreton-arquimedes', 'portal-repartidores-arquimedes']
  };
  X.pagina('inicio', {
    t: 'Inicio', i: 'inicio', orden: 0.5, sec: 'Operación',
    render: function () {
      var h = Number(new Date().toLocaleString('en-US', { timeZone: 'America/La_Paz', hour: 'numeric', hour12: false })) % 24;
      var saludo = h < 12 ? 'Buenos días' : (h < 19 ? 'Buenas tardes' : 'Buenas noches');
      var nombre = String(S.nombre || '').split(/\s+/)[0];
      var l = S.oscuro ? INICIO_IMGS.oscuro : INICIO_IMGS.claro, img = l[Math.floor(Math.random() * l.length)];
      return '<section class="inicio-hero"><img src="marca/colaboracion/' + img + '.jpg" alt="Los clásicos de NUMMEROS junto al Contador Virtual de CONTAX">' +
        '<div class="inicio-txt"><img class="inicio-logo" src="marca/logos/nummeros-logotipo-firma-blanco.svg" alt="NUMMEROS by CONTAX">' +
        '<h1>' + saludo + (nombre ? ', ' + esc(nombre) : '') + '.</h1><p>Sistemas a la medida de tu empresa.</p></div></section>';
    }
  });

  X.pagina('tablero', {
    t: 'Tablero', i: 'tablero', orden: 1, sec: 'Operación',
    render: function () {
      var nombre = String(S.nombre || '').split(/\s+/)[0];
      var portada = '';   // v103: el Tablero ya no lleva la foto de arriba (está en Inicio)
      if (!S.portalUsuario) return portada + '<div class="card">' + sinPortal() + '</div>';
      if (!D.repartidores) return portada + X.esqueleto(6);
      var l = porPagar(), ev = l.map(evaluar);
      var conPend = ev.filter(function (e) { return e.semanas.length; });
      var totPend = X.redondear(conPend.reduce(function (s, e) { return s + e.total; }, 0));
      var listos = ev.filter(function (e) { return e.listo; }), totListos = X.redondear(listos.reduce(function (s, e) { return s + e.totalPagar; }, 0));
      var porRevisar = (D.facturas || []).filter(function (f) { return f.estado === 'recibida'; }).length;
      var observadas = (D.facturas || []).filter(function (f) { return f.estado === 'observada'; }).length;
      var tram = 0; l.forEach(function (r) { (r.tramites || []).forEach(function (t) { if (tramiteAbierto(t)) tram++; }); });
      var noHab = l.filter(function (r) { return r.habilitado === false; }).length, sinPol = l.filter(function (r) { return !r.poliza; }).length;
      var porEmitir = 0; ev.forEach(function (e) { e.semanas.forEach(function (s) { if (s.estado === 'porEmitir') porEmitir++; }); });
      var k = corte();
      return portada +
        '<div class="rejilla r4 mb">' +
          '<button class="kpi" data-ir="repartidores"><small>Repartidores</small><b class="num">' + entero(l.length) + '</b><em>' + entero(noHab) + ' no habilitados · ' + entero(sinPol) + ' sin póliza</em></button>' +
          '<button class="kpi" data-ir="pagos" data-pf="todos"><small>Por pagar</small><b class="num">' + bs(totPend) + '</b><em>' + entero(conPend.length) + ' repartidores con pendientes</em></button>' +
          '<button class="kpi" data-ir="pagos" data-pf="listos"><small>Listos para pagar</small><b class="num">' + bs(totListos) + '</b><em>' + entero(listos.length) + ' con todas sus facturas bien</em></button>' +
          '<button class="kpi' + (porRevisar ? ' alerta' : '') + '" data-ir="facturas" data-ft="recibida"><small>Facturas por revisar</small><b class="num">' + entero(porRevisar) + '</b><em>' + entero(observadas) + ' observadas esperando corrección</em></button>' +
        '</div>' + resumenSemanalHtml() +
        '<div class="rejilla r2 mb">' +
          '<div class="card"><div class="h2">Próximo corte <small>jueves 18:00</small></div><div class="corte">' +
            '<img class="relieve" src="marca/graficos/rel-vencimientos-' + (S.oscuro ? 'oscuro' : 'claro') + '.png" alt="">' +
            '<div><div class="reloj" id="relojCorte">' + esc(k.texto) + '</div><div class="muted">Cierra el ' + esc(k.dia) + ' a las 18:00. Lo que llegue después entra al pago siguiente.</div></div></div></div>' +
          '<div class="card"><div class="h2">Para hoy</div><ul class="lista-tareas">' +
            '<li>' + ic('factura') + '<span>Facturas subidas por revisar</span><b>' + entero(porRevisar) + '</b><button class="btn sec chico" data-ir="facturas" data-ft="recibida">Revisar</button></li>' +
            '<li>' + ic('cliente') + '<span>Semanas de clientes CONTAX por emitir</span><b>' + entero(porEmitir) + '</b><button class="btn sec chico" data-ir="pagos" data-pf="contax">Ver</button></li>' +
            '<li>' + ic('tramites') + '<span>Trámites abiertos</span><b>' + entero(tram) + '</b><button class="btn sec chico" data-ir="tramites">Ver</button></li>' +
          '</ul></div>' +
        '</div>' +
        '<div class="rejilla r2">' +
          '<div class="card"><div class="h2">Pagado por fecha de pago <small>últimos 12 pagos</small></div><div class="grafico"><canvas id="gPagado"></canvas></div></div>' +
          '<div class="card"><div class="h2">Pendiente por semana</div><div class="grafico"><canvas id="gPend"></canvas></div></div>' +
        '</div>';
    },
    despues: function (el) {
      // Desde el Tablero se llega a la lista ya filtrada
      el.querySelectorAll('[data-pf]').forEach(function (b) { b.addEventListener('click', function () { P.filtro = b.getAttribute('data-pf'); P.pag = 0; }); });
      el.querySelectorAll('[data-ft]').forEach(function (b) { b.addEventListener('click', function () { X.tabFacturas(b.getAttribute('data-ft')); }); });
      var ts = el.querySelector('#tbSem'); if (ts) ts.addEventListener('change', function () { TB.sem = ts.value; X.refrescar(); });
      var tr = el.querySelector('#tbReporte'); if (tr) tr.addEventListener('click', function () { X.semanas.verReporteSemanas(TB.sem === 'todo' ? 'todas' : TB.sem.charAt(0) === 'g' ? TB.sem.slice(1) : ''); });
      var t = setInterval(function () { var r = document.getElementById('relojCorte'); if (!r) return clearInterval(t); r.textContent = corte().texto; }, 30000);
      if (!D.repartidores || !S.portalUsuario) return;
      var l = lista(), pag = {}, pen = {};
      l.forEach(function (r) {
        (r.historial || []).forEach(function (h) { var k = String(h.fechaPago || ''); if (!k) return; pag[k] = (pag[k] || 0) + (Number(h.importe) || 0); });
        (r.pendientes || []).forEach(function (p) { var k = String(p.semana || '—'); pen[k] = pen[k] || { t: 0, n: 0 }; pen[k].t += Number(p.importe) || 0; pen[k].n++; });
      });
      var fechas = Object.keys(pag).sort(function (a, b) { return (X.aFecha(a) || 0) - (X.aFecha(b) || 0); }).slice(-12);
      var col = X.colores();
      var gP = el.querySelector('#gPagado');
      if (gP) X.grafico(gP, { type: 'bar', data: { labels: fechas.map(function (f) { return f.slice(0, 5); }), datasets: [{ label: 'Pagado', data: fechas.map(function (f) { return X.redondear(pag[f]); }), backgroundColor: col.fuerte, borderRadius: 6 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return bs(c.parsed.y); } } } }, scales: { y: { ticks: { callback: function (v) { return 'Bs ' + entero(v); } } } } } });
      var sem = Object.keys(pen).sort(function (a, b) { return ordenSemana(a) - ordenSemana(b); }).slice(-10);
      var gS = el.querySelector('#gPend');
      if (gS) X.grafico(gS, { type: 'bar', data: { labels: sem.map(semanaCorta), datasets: [{ label: 'Pendiente', data: sem.map(function (s) { return X.redondear(pen[s].t); }), backgroundColor: col.medio, borderRadius: 6 }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (c) { return bs(c.parsed.y) + ' · ' + pen[sem[c.dataIndex]].n + ' repartidores'; } } } }, scales: { y: { ticks: { callback: function (v) { return 'Bs ' + entero(v); } } } } } });
    }
  });

  /* ══════════ PAGOS ══════════ */
  var P = { filtro: 'todos', semana: '', ciudad: '', cliente: '', buscar: '', pag: 0, planilla: '', sel: {} };
  /* v2.4.95 · Selección en «Listos»: si hay marcados, la planilla se genera solo con ellos (los demás quedan para la próxima) */
  function selListos(ev) { return ev.filter(function (e) { return e.listo && P.sel[String(e.r.id)]; }); }
  function selTexto(ev) { var l = selListos(ev); return l.length ? entero(l.length) + ' seleccionados · ' + bs(X.redondear(l.reduce(function (t, e) { return t + e.totalPagar; }, 0))) : ''; }
  /* Pestaña «Enviado a pagar»: selección y fecha de cada planilla (se lee una vez) */
  var EP = { sel: {}, fechas: null, cargando: false, lista: [] };
  function fechasPlanillas() {
    if (EP.fechas || EP.cargando) return; EP.cargando = true;
    X.dbC.collection('pagos').orderBy('creado', 'desc').limit(80).get().then(function (q) {
      EP.fechas = {}; q.forEach(function (d) { var x = d.data(); EP.fechas[d.id] = { fecha: x.fechaProgramada || x.fecha || '', archivo: x.archivo || '', estado: x.estado || '' }; });
      EP.cargando = false; if (P.filtro === 'enviado') X.refrescar();
    }, function (e) { console.warn(e); EP.fechas = {}; EP.cargando = false; });
  }
  /* Pagos de una planilla que siguen «Enviado a pagar» (sin confirmar) */
  function enviadosDe(id) { return (D.semanas || []).filter(function (s) { return s.estado === 'en_planilla' && s.planilla === id; }); }
  function filtrarEnviados(envL) {
    var b = X.normal(P.buscar || '');
    return envL.filter(function (s) {
      if (!X.esFijo(s.id)) return false;
      if (P.planilla && s.planilla !== P.planilla) return false;   // abierta desde «Planillas generadas» → «Ver pagos»
      if (P.semana && s.semana !== P.semana) return false;
      if (P.ciudad && (s.ciudad || 'sin') !== P.ciudad) return false;
      if (P.cliente) { var r = D.repartidores && D.repartidores.get(s.uid || X.idSeguro(s.id)); if (!!(r && X.clienteDe(r)) !== (P.cliente === 'si')) return false; }
      if (b && !buscaRepartidor(String(s.id), b)) return false;
      return true;
    }).sort(function (a, b2) { return X.normal(a.nombre).localeCompare(X.normal(b2.nombre)) || (b2.orden || 0) - (a.orden || 0); });
  }
  function tablaEnviados(envL) {
    var SM = X.semanas, puede = SM.puedePagar(), l = filtrarEnviados(envL);
    fechasPlanillas(); EP.lista = l;
    var vivos = {}; envL.forEach(function (s) { vivos[s._id] = 1; }); Object.keys(EP.sel).forEach(function (k) { if (!vivos[k]) delete EP.sel[k]; });
    var tot = X.redondear(l.reduce(function (t, s) { return t + (Number(s.importe) || 0); }, 0));
    var planilla = function (s) {
      var p = EP.fechas && EP.fechas[s.planilla];
      return p ? '<span class="num">' + esc(X.fecha(p.fecha) || '—') + '</span><span class="sub">' + esc(p.archivo) + '</span>' : '<span class="muted">' + (EP.fechas ? '—' : 'Cargando…') + '</span>';
    };
    return '<div class="aviso-caja mb">' + ic('ayuda') + '<div><b>Pagos que ya salieron en una planilla del banco y todavía no se confirmaron</b>' +
        'Lo normal es confirmarlos con «Conciliar extracto» (en «Planillas generadas»). Aquí puedes elegir algunos y ' +
        'volverlos a «Pendiente de pago» (por ejemplo, si rebotaron o no salieron: entran en la próxima planilla) o marcarlos como pagados si ya se pagaron.' +
        (puede ? '' : ' Tu usuario es de solo lectura: no puede cambiarlos.') + '</div></div>' +
      (P.planilla ? '<div class="aviso-caja mb">' + ic('filtro') + '<div><b>Solo los pagos de la planilla «' + esc((EP.fechas && EP.fechas[P.planilla] && EP.fechas[P.planilla].archivo) || 'elegida') + '»</b>' +
        'Elige los que ya se pagaron y márcalos como pagados con la fecha del pago, o vuelve a pendiente los que no salieron.' +
        ' <button class="btn sec chico" id="epVerTodas" style="margin-top:6px">Ver los de todas las planillas</button></div></div>' : '') +
      (puede && l.length ? '<div class="herr" style="flex-wrap:wrap;gap:8px;align-items:center"><span id="epResumen" class="muted"></span>' +
        '<span class="fila-acc" style="flex-wrap:wrap"><button class="btn sec chico" id="epTodos">Seleccionar todos (' + entero(l.length) + ')</button>' +
        '<button class="btn sec chico" id="epNinguno">Quitar selección</button>' +
        '<button class="btn sec" id="epPend">' + ic('recargar') + 'Volver a pendiente</button>' +
        '<button class="btn" id="epPag">' + ic('check') + 'Marcar como pagados</button></span></div>' : '') +
      (l.length ? X.tabla([
        { t: puede ? '<input type="checkbox" id="epCab" aria-label="Seleccionar todos">' : '', html: function (s) { return puede ? '<input type="checkbox" data-epsel="' + esc(s._id) + '"' + (EP.sel[s._id] ? ' checked' : '') + ' aria-label="Seleccionar">' : ''; } },
        { t: 'Repartidor', html: function (s) { var r = D.repartidores && D.repartidores.get(s.uid || X.idSeguro(s.id)), cli = r && X.clienteDe(r); return '<b>' + esc(s.nombre || (r && r.nombre) || 'Sin nombre') + '</b><span class="sub num">ID ' + esc(s.id) + '</span>' + (cli ? X.chip('contax', 'Cliente CONTAX') : ''); } },
        { t: 'Semana', html: function (s) { return '<span class="num">' + esc(semanaCorta(s.semana)) + '</span> ' + X.chip('pend', 'Enviado a pagar') + (s.rebote ? ' ' + X.chip('mal', 'Rebotó en el banco') : ''); } },
        { t: 'Planilla', html: planilla },
        { t: 'Ciudad', html: function (s) { return esc((SM.CIUDADES || {})[s.ciudad] || s.ciudad || '—'); } },
        { t: 'Importe', clase: 'monto', html: function (s) { return bs(Number(s.importe) || 0); } },
        { t: '', html: function (s) { return puede ? '<div class="fila-acc" style="flex-wrap:nowrap"><button class="btn sec chico" data-epuno="pend" data-doc="' + esc(s._id) + '">' + ic('recargar') + 'A pendiente</button><button class="btn sec chico" data-epuno="pag" data-doc="' + esc(s._id) + '">' + ic('check') + 'Pagado</button></div>' : ''; } }
      ], l, { pag: P.pag, pie: '<td colspan="5">Total (' + entero(l.length) + ' pagos)</td><td class="monto">' + bs(tot) + '</td><td></td>' })
      : X.vacio('No hay pagos «Enviado a pagar»' + (envL.length ? ' con estos filtros' : ''), envL.length ? 'Prueba con otros filtros.' : 'Cuando generes una planilla del banco, sus pagos aparecen aquí hasta conciliar el extracto.', 'marca/graficos/ilu-crecimiento-reportes.png'));
  }
  function activarEnviados(el) {
    var SM = X.semanas;
    var resumen = function () {
      var sel = EP.lista.filter(function (s) { return EP.sel[s._id]; }), t = X.redondear(sel.reduce(function (a, s) { return a + (Number(s.importe) || 0); }, 0));
      var r = el.querySelector('#epResumen'); if (r) r.innerHTML = sel.length ? '<b>' + entero(sel.length) + ' seleccionados</b> · ' + bs(t) : 'Marca los pagos que quieras cambiar';
      ['#epPend', '#epPag'].forEach(function (k) { var b = el.querySelector(k); if (b) b.disabled = !sel.length; });
      var c = el.querySelector('#epCab'); if (c) { var v = el.querySelectorAll('[data-epsel]'), n = 0; v.forEach(function (x) { if (x.checked) n++; }); c.checked = v.length > 0 && n === v.length; c.indeterminate = n > 0 && n < v.length; }
      return sel.map(function (s) { return s._id; });
    };
    var marcarTodos = function (v) { EP.lista.forEach(function (s) { if (v) EP.sel[s._id] = 1; else delete EP.sel[s._id]; }); el.querySelectorAll('[data-epsel]').forEach(function (x) { x.checked = v; }); resumen(); };
    el.querySelectorAll('[data-epsel]').forEach(function (x) { x.addEventListener('change', function () { var k = x.getAttribute('data-epsel'); if (x.checked) EP.sel[k] = 1; else delete EP.sel[k]; resumen(); }); });
    var c = el.querySelector('#epCab'); if (c) c.addEventListener('change', function () { var v = c.checked; el.querySelectorAll('[data-epsel]').forEach(function (x) { x.checked = v; var k = x.getAttribute('data-epsel'); if (v) EP.sel[k] = 1; else delete EP.sel[k]; }); resumen(); });
    var bt = el.querySelector('#epTodos'); if (bt) bt.addEventListener('click', function () { marcarTodos(true); });
    var bn = el.querySelector('#epNinguno'); if (bn) bn.addEventListener('click', function () { marcarTodos(false); });
    var limpiar = function () { EP.sel = {}; };
    var vt = el.querySelector('#epVerTodas'); if (vt) vt.addEventListener('click', function () { P.planilla = ''; P.pag = 0; EP.sel = {}; X.refrescar(); });
    var bp = el.querySelector('#epPend'); if (bp) bp.addEventListener('click', function () { var d = resumen(); if (d.length) SM.enviadosAPendiente(d, limpiar); });
    var bg = el.querySelector('#epPag'); if (bg) bg.addEventListener('click', function () { var d = resumen(); if (d.length) SM.enviadosPagados(d, limpiar); });
    el.querySelectorAll('[data-epuno]').forEach(function (b) { b.addEventListener('click', function (ev) {
      ev.stopPropagation(); var d = [b.getAttribute('data-doc')];
      (b.getAttribute('data-epuno') === 'pag' ? SM.enviadosPagados : SM.enviadosAPendiente)(d, function () { delete EP.sel[d[0]]; });
    }); });
    resumen();
  }
  /* Cada pago cae en un solo grupo: así los cuadritos suman el total */
  function grupoPago(s) {
    var f = s.f, malo = f && (f.estado === 'observada' || f.estado === 'rechazada');
    return !f ? (s.ex ? 'exc' : 'falta') : malo ? 'obs' : f.verificacion ? 'ver' : 'pre';
  }
  /* Excel de Pagos pendientes: lo que se ve con la pestaña y los filtros elegidos (en «Retenidos», todos los retenidos).
     Una fila por pago (semana), con el formato del «Detalle Pagos» (X.banco.estiloDetalle). */
  var PESTANA_TXT = { todos: 'Todos', listos: 'Listos', retenidos: 'Retenidos', revision: 'En revisión', contax: 'Clientes CONTAX', ver: 'Con factura verificada', pre: 'Pre-aprobadas', falta: 'Faltan emitir' };
  function excelPagos(lista) {
    var CIU = (X.semanas && X.semanas.CIUDADES) || {}, filas = [], n = 0, total = 0, rep = {};
    var cab = ['Nro', 'ID del mensajero', 'Nombre completo', 'Celular', 'Ciudad', 'Contador', 'Semana', 'Importe', 'Estado del pago', 'Estado del repartidor', 'Motivo de retención', 'Nro Factura', 'Estado de la factura', 'Nota'];
    var estFac = { aprobada: 'Aprobada', recibida: 'En revisión', observada: 'Observada', rechazada: 'Rechazada', anulada: 'Anulada' };
    lista.forEach(function (e) {
      rep[e.r.id] = 1;
      e.semanas.forEach(function (sm) {
        var imp = Number(sm.p.importe) || 0, f = sm.f, id = String(e.r.id); total += imp;
        filas.push([++n, /^\d{1,15}$/.test(id) ? Number(id) : id, e.r.nombre || '', (X.celularDe && X.celularDe(e.r.id)) || '', CIU[ciudadDe(e.r, sm.p)] || '',
          e.cliente ? 'CONTAX' : 'Otro', String(sm.p.semana || ''), imp, (ESTADO_SEMANA[sm.estado] || ['', sm.estado])[1],
          e.listo ? (e.parcial ? 'Pago parcial' : 'Listo para pagar') : 'Retenido', e.listo ? '' : e.motivo,
          f ? (f.numero || 'Sin N.º') : '', f ? (estFac[f.estado] || f.estado || '') + (f.estado === 'aprobada' ? (f.verificacion ? ' · verificada en Impuestos' : ' · sin verificar') : '') : '',
          [sm.p.rebote ? 'Rebotó en el banco' : '', e.r.nombreSistema ? 'Nombre colocado por el sistema' : ''].filter(Boolean).join(' · ')]);
      });
    });
    filas.push(new Array(cab.length).fill(''));
    var tf = new Array(cab.length).fill(''); tf[0] = 'TOTAL'; tf[2] = entero(Object.keys(rep).length) + ' repartidores'; tf[6] = entero(n) + ' pagos'; tf[7] = X.redondear(total); filas.push(tf);
    var color = function (v) { return /Retenido/.test(v) ? ['FBE5D6', 'B54708'] : /parcial/.test(v) ? ['FFF4CC', '7A5B00'] : ['8EB69B', '051F20']; };
    var nom = 'Pagos pendientes - ' + (PESTANA_TXT[P.filtro] || 'Todos') + (P.semana ? ' - ' + P.semana : '') + ' - ' + X.hoyISO();
    X.excel([{ nombre: PESTANA_TXT[P.filtro] || 'Pagos', columnas: cab.length, importe: 7, estado: 9, colorEstado: color, filas: [cab].concat(filas) }], nom, X.banco && X.banco.estiloDetalle)
      .then(function () { X.bitacora('Descargó pagos pendientes en Excel', nom + ' · ' + n + ' pagos'); });
  }
  X.pagina('pagos', {
    t: 'Pagos pendientes', i: 'pagos', orden: 3, sec: 'Operación',
    render: function () {
      var reglaTxt = C.reglaPago === 'semana' ? 'Se paga cada semana que tenga su factura aprobada.' : 'Regla «todo o nada»: si a un repartidor le falta una factura o una está mal, se retienen todos sus pagos.';
      var SM = X.semanas, mc = SM && SM.modoControl();
      var cab = X.titulo('Pagos pendientes', reglaTxt + ' Las excepciones y los clientes CONTAX se aplican solos.',
        (SM && X.puedeEditar() ? '<button class="btn sec" id="btnImportar">' + ic('subir') + 'Importar planilla semanal</button>' : '') +
        (SM ? '<button class="btn sec" id="btnImportaciones">' + ic('historial') + 'Importaciones</button>' : '') +
        (SM ? '<button class="btn sec" id="btnPorSemana">' + ic('historial') + 'Planillas por semana</button>' : '') +
        (SM ? '<button class="btn sec" id="btnRepSemana">' + ic('descargar') + 'Reporte por semana</button>' : '') +
        (X.banco && X.puedeEditar() ? '<button class="btn sec" id="btnCuentas">' + ic('cliente') + 'Cuentas bancarias</button>' : '') +
        (X.banco ? '<button class="btn sec" data-ir="codigosBanco">' + ic('banco') + 'Códigos de banco</button>' : '') +
        '<button class="btn sec" id="btnCierres">' + ic('historial') + 'Planillas generadas</button><button class="btn" id="btnPlanilla"' + (X.puedeEditar() ? '' : ' disabled') + '>' + ic('descargar') + '<span id="plTxt">Planilla de pago</span></button>');
      if (!S.portalUsuario) return cab + '<div class="card">' + sinPortal() + '</div>';
      if (!D.repartidores) return cab + X.esqueleto(3);
      var pc = mc ? SM.porConfirmar() : null;
      cab += (mc ? '' : '<div class="aviso-caja mb">' + ic('ayuda') + '<div><b>Los pagos todavía salen de Google Sheets</b>Lo que importes queda guardado en «semanas», pero esta página sigue mostrando las hojas hasta que se cambie <code>fuentePagos</code> a <code>\'control\'</code> en config.js.</div></div>') +
        excluidosHtml() +
        (pc && pc.semanas ? '<div class="aviso-caja mb">' + ic('ayuda') + '<div><b>' + entero(pc.semanas) + ' semanas en planillas sin confirmar · ' + bs(pc.total) + '</b>Cuando llegue el extracto del banco, ábrelo en «Planillas generadas» y toca «Conciliar extracto». <button class="btn sec chico" data-filtro="enviado" type="button">Ver la lista</button></div></div>' : '');
      var ev = porPagar().map(evaluar).filter(function (e) { return e.semanas.length; });
      var envL = mc ? SM.enviados() : [];
      var semanas = {}; ev.forEach(function (e) { e.semanas.forEach(function (s) { semanas[s.p.semana] = 1; }); });
      if (P.filtro === 'enviado') { semanas = {}; envL.forEach(function (s) { semanas[s.semana] = 1; }); }
      var semLista = Object.keys(semanas).sort(function (a, b) { return ordenSemana(b) - ordenSemana(a); });
      var f = filtrarPagos(ev);
      var tot = function (l, k) { return X.redondear(l.reduce(function (s, e) { return s + e[k]; }, 0)); };
      var nSem = function (l) { return l.reduce(function (s, e) { return s + e.semanas.length; }, 0); };
      var listos = ev.filter(function (e) { return e.listo; }), ret = ev.filter(function (e) { return !e.listo; });
      var cuenta = function (k) { return { todos: nSem(ev), listos: nSem(listos), retenidos: nSem(ret), contax: nSem(ev.filter(function (e) { return e.cliente; })), revision: ev.reduce(function (n, e) { return n + e.semanas.filter(function (s) { return s.estado === 'revision'; }).length; }, 0), enviado: envL.length }[k]; };
      // Cada pago necesita su factura: Pagos = Verificadas + Pre-aprobadas + Observadas + Faltan (+ excepciones). Solo cuenta como verificada la cruzada con Impuestos.
      var pg = { ver: 0, pre: 0, obs: 0, falta: 0, exc: 0 };
      ev.forEach(function (e) { e.semanas.forEach(function (s) { pg[grupoPago(s)]++; }); });
      var kpiP = function (k, cl) { return 'class="kpi' + (cl || '') + (P.filtro === k ? ' activo' : '') + '" data-filtro="' + k + '"'; };
      return cab +
        '<div class="rejilla r4 mb">' +
          '<button ' + kpiP('todos') + '><small>Pagos pendientes</small><b class="num">' + entero(nSem(ev)) + '</b><em>una factura por cada pago' + (pg.exc ? ' · ' + entero(pg.exc) + ' por excepción' : '') + '</em></button>' +
          '<button ' + kpiP('ver') + '><small>Con factura verificada</small><b class="num">' + entero(pg.ver) + '</b><em>cruzadas con el Excel de Impuestos</em></button>' +
          '<button ' + kpiP('pre') + '><small>Pre-aprobadas</small><b class="num">' + entero(pg.pre) + '</b><em>tienen factura, falta el Excel de Impuestos</em></button>' +
          '<button ' + kpiP('falta', ' alerta') + '><small>Faltan emitir</small><b class="num">' + entero(pg.falta) + '</b><em>' + (pg.obs ? entero(pg.obs) + ' más con factura observada' : 'pagos sin factura') + '</em></button>' +
        '</div>' +
        '<div class="rejilla r4 mb">' +
          '<button ' + kpiP('todos') + '><small>Total pendiente</small><b class="num">' + bs(tot(ev, 'total')) + '</b><em>' + entero(nSem(ev)) + ' pagos · ' + entero(ev.length) + ' repartidores</em></button>' +
          '<button ' + kpiP('listos') + '><small>Listos para pagar</small><b class="num">' + bs(tot(listos, 'totalPagar')) + '</b><em>' + entero(nSem(listos)) + ' pagos · ' + entero(listos.length) + ' repartidores</em></button>' +
          // v110 · Lo que de verdad sale en la planilla del banco: los listos menos los que no tienen cuenta bancaria completa
          (function () {
            if (!X.banco || !D.cuentas) return '<div class="kpi"><small>Sale en la planilla del banco</small><b class="num">…</b><em>cargando cuentas bancarias</em></div>';
            // v117 · Sin BDYango no hay cuentas: no mostrar «Bs 0,00» como si nadie tuviera cuenta
            if (D.bdyango && D.bdyango.error) return '<div class="kpi alerta"><small>Sale en la planilla del banco</small><b class="num">…</b><em>' + (D.bdyango.reintentando ? 'BDYango no respondió: reintentando solo…' : 'No se pudieron leer las cuentas de BDYango. Recarga la página en un minuto.') + '</em></div>';
            var a = X.banco.armar(listos), sc = X.redondear(a.sinCuenta.reduce(function (t, x) { return t + (Number(x.importe) || 0); }, 0));
            return '<div class="kpi"><small>Sale en la planilla del banco</small><b class="num">' + bs(a.total) + '</b><em>' + entero(a.lineas.length) + ' pagos · ' + entero(a.pagan.length) + ' repartidores</em>' +
              (a.sinCuenta.length ? '<em style="display:block">' + entero(a.sinCuenta.length) + ' sin cuenta bancaria quedan fuera: ' + bs(sc) + '</em>' : '<em style="display:block">todos tienen cuenta bancaria</em>') + '</div>';
          })() +
          '<button ' + kpiP('retenidos', ' alerta') + '><small>Retenidos</small><b class="num">' + bs(tot(ret, 'total')) + '</b><em>' + entero(nSem(ret)) + ' pagos · ' + entero(ret.length) + ' repartidores</em></button>' +
          '<div class="kpi"><small>Corte</small><b class="num">' + esc(corte().texto) + '</b><em>' + esc(corte().dia) + ' · 18:00</em></div>' +
        '</div>' +
        '<div class="card"><div class="pestanas" role="tablist">' + [['todos', 'Todos'], ['listos', 'Listos'], ['retenidos', 'Retenidos'], ['revision', 'En revisión'], ['contax', 'Clientes CONTAX']].concat(mc ? [['enviado', 'Enviado a pagar']] : []).map(function (p) {
          return '<button role="tab" aria-selected="' + (P.filtro === p[0]) + '" data-filtro="' + p[0] + '">' + p[1] + ' <em class="num">' + entero(cuenta(p[0])) + '</em></button>';
        }).join('') + '</div>' +
        '<div class="herr"><div class="buscar">' + ic('buscar') +  '<input type="search" id="bPagos" placeholder="Buscar por nombre, ID, celular, NIT, razón social o autorización" value="' + esc(P.buscar) + '"></div>' +
          '<select id="sSemana" aria-label="Semana"><option value="">Todas las semanas</option>' + semLista.map(function (s) { return '<option' + (s === P.semana ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
          '<select id="sCiudad" aria-label="Ciudad"><option value="">Todas las ciudades</option>' + ['SCZ', 'CBBA', 'LPZ'].map(function (c) { return '<option value="' + c + '"' + (c === P.ciudad ? ' selected' : '') + '>' + esc(X.semanas.CIUDADES[c]) + '</option>'; }).join('') + '<option value="sin"' + (P.ciudad === 'sin' ? ' selected' : '') + '>Sin ciudad (inactivos)</option></select>' +
          '<select id="sCliente" aria-label="Clientes"><option value="">Clientes y no clientes</option><option value="si"' + (P.cliente === 'si' ? ' selected' : '') + '>Clientes CONTAX</option><option value="no"' + (P.cliente === 'no' ? ' selected' : '') + '>No clientes</option></select>' +
          (P.filtro !== 'enviado' && f.length ? '<button class="btn sec" id="btnPagosExcel" type="button">' + ic('descargar') + 'Excel (' + entero(nSem(f)) + ' pagos)</button>' : '') + '</div>' +
        (P.filtro === 'listos' && f.length && X.puedeEditar() ? '<div class="aviso-caja mb" style="margin-top:8px">' + ic('check') + '<div><b id="selTxt">' + (selTexto(ev) || 'Ninguno seleccionado') + '</b>Marca a quiénes quieres pagar y toca «Planilla de pago»: se genera solo con los marcados y los demás quedan en Listos para la próxima planilla. Sin marcar a nadie, van todos los listos. <button class="btn sec chico" id="selNada" type="button">Quitar selección</button></div></div>' : '') +
        (P.filtro === 'enviado' ? tablaEnviados(envL) : f.length ? X.tabla((P.filtro === 'listos' && X.puedeEditar() ? [{ t: '<input type="checkbox" id="selTodos" aria-label="Marcar todos los listos de esta lista"' + (f.every(function (e) { return P.sel[String(e.r.id)]; }) ? ' checked' : '') + '>', html: function (e) { return '<input type="checkbox" data-sel="' + esc(e.r.id) + '" aria-label="Incluir en la planilla"' + (P.sel[String(e.r.id)] ? ' checked' : '') + '>'; } }] : []).concat([
          { t: 'Repartidor', html: function (e) { return '<b>' + esc(e.r.nombre || 'Sin nombre') + '</b><span class="sub num">ID ' + esc(e.r.id) + (e.cliente ? ' · ' : '') + '</span>' + (e.cliente ? X.chip('contax', 'Cliente CONTAX') : '') + (e.r.nombreSistema ? '<span class="sub">' + X.chip('neutro', 'Nombre colocado por el sistema') + '</span>' : ''); } },
          { t: 'Ciudad', html: function (e) { var m = {}; e.semanas.forEach(function (s) { var c = codCiudad(ciudadDe(e.r, s.p)); if (c) m[c] = 1; }); var l = Object.keys(m); return l.length ? esc(l.map(nombreCiudad).join(' · ')) : celdaCiudad(e.r.id); } },
          { t: 'Semanas', html: function (e) { return e.semanas.map(function (s) { return '<div style="margin:2px 0"><span class="num">' + esc(semanaCorta(s.p.semana)) + '</span> ' + chipSemana(s.estado) + (s.p.rebote ? ' ' + X.chip('mal', 'Rebotó en el banco') : '') + '</div>'; }).join(''); } },
          { t: 'Estado', html: function (e) {
            var falta = e.listo && X.banco ? X.banco.faltaEnCuenta(X.banco.cuentaDe(e.r.id)) : [];
            return (e.listo ? X.chip('ok', e.parcial ? 'Pago parcial' : 'Listo para pagar') : X.chip('mal', 'Retenido')) + (falta.length ? '<span class="sub">' + X.chip('pend', 'No entra al banco') + ' ' + esc(falta.join(', ')) + '</span>' : '');
          } },
          { t: 'Pendiente', clase: 'monto', html: function (e) { return bs(e.total); } },
          { t: 'A pagar', clase: 'monto', html: function (e) { return '<b>' + bs(e.totalPagar) + '</b>'; } },
          { t: '', html: function (e) { return X.botonHabilitar(e.r.id); } }
        ]), f, { clic: true, pag: P.pag, pie: (P.filtro === 'listos' && X.puedeEditar() ? '<td></td>' : '') + '<td colspan="4">Total (' + entero(nSem(f)) + ' pagos · ' + entero(f.length) + ' repartidores)</td><td class="monto">' + bs(tot(f, 'total')) + '</td><td class="monto">' + bs(tot(f, 'totalPagar')) + '</td><td></td>' })
          : X.vacio('Nada que mostrar con estos filtros', '', 'marca/graficos/ilu-crecimiento-reportes.png')) +
        '</div>';
    },
    despues: function (el) {
      var ev = D.repartidores ? porPagar().map(evaluar).filter(function (e) { return e.semanas.length; }) : [];
      el.querySelectorAll('[data-filtro]').forEach(function (b) { b.addEventListener('click', function () { P.filtro = b.getAttribute('data-filtro'); P.pag = 0; P.planilla = ''; X.refrescar(); if (b.classList.contains('kpi')) X.verTabla(); }); });
      var bq = el.querySelector('#bPagos'); if (bq) bq.addEventListener('input', debounce(function () { P.buscar = bq.value; P.pag = 0; X.refrescar(); setFoco('#bPagos'); }, 300));
      var ss = el.querySelector('#sSemana'); if (ss) ss.addEventListener('change', function () { P.semana = ss.value; P.pag = 0; X.refrescar(); });
      var sl = el.querySelector('#sCliente'); if (sl) sl.addEventListener('change', function () { P.cliente = sl.value; P.pag = 0; X.refrescar(); });
      var sc = el.querySelector('#sCiudad'); if (sc) sc.addEventListener('change', function () { P.ciudad = sc.value; P.pag = 0; X.refrescar(); });
      el.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { P.pag = Number(b.getAttribute('data-pag')); X.refrescar(); }); });
      if (P.filtro === 'enviado') activarEnviados(el);
      var bx = el.querySelector('#btnPagosExcel'); if (bx) bx.addEventListener('click', function () { excelPagos(filtrarPagos(ev)); });
      el.querySelectorAll('tr[data-fila]').forEach(function (tr) {
        tr.addEventListener('click', function () {
          var filtrados = filtrarPagos(ev); var e = filtrados[Number(tr.getAttribute('data-fila'))]; if (e) detalleRepartidor(e.r.uid);
        });
      });
      // Se recalcula al hacer clic: las facturas llegan en vivo y pueden haber cambiado desde que se pintó la página
      var bp = el.querySelector('#btnPlanilla');
      // Selección en Listos: se marca sin repintar (no se pierde el lugar) y el botón dice cuántos van
      Object.keys(P.sel).forEach(function (k) { if (!ev.some(function (e) { return e.listo && String(e.r.id) === k; })) delete P.sel[k]; });   // ya no están listos
      var pintarSel = function () {
        var t = selTexto(ev), st = el.querySelector('#selTxt'), pt = el.querySelector('#plTxt');
        if (st) st.textContent = t || 'Ninguno seleccionado';
        if (pt) pt.textContent = t ? 'Planilla de pago (' + entero(selListos(ev).length) + ')' : 'Planilla de pago';
      };
      pintarSel();
      el.querySelectorAll('[data-sel]').forEach(function (c) {
        c.addEventListener('click', function (x) { x.stopPropagation(); });
        c.addEventListener('change', function () { var k = c.getAttribute('data-sel'); if (c.checked) P.sel[k] = 1; else delete P.sel[k]; pintarSel(); });
      });
      var stt = el.querySelector('#selTodos'); if (stt) {
        stt.addEventListener('click', function (x) { x.stopPropagation(); });
        stt.addEventListener('change', function () {
          filtrarPagos(ev).forEach(function (e) { if (!e.listo) return; if (stt.checked) P.sel[String(e.r.id)] = 1; else delete P.sel[String(e.r.id)]; });
          el.querySelectorAll('[data-sel]').forEach(function (c) { c.checked = !!P.sel[c.getAttribute('data-sel')]; });
          pintarSel();
        });
      }
      var sn = el.querySelector('#selNada'); if (sn) sn.addEventListener('click', function () { P.sel = {}; X.refrescar(); });
      if (bp) bp.addEventListener('click', function () {
        // Las cuentas salen de BDYango en vivo: se espera a que termine de leerse
        bp.disabled = true; bp.innerHTML = X.anilloBoton() + 'Leyendo BDYango';
        (X.banco ? X.banco.cargarBDYango() : Promise.resolve()).then(function () { bp.disabled = false; bp.innerHTML = ic('descargar') + '<span id="plTxt">Planilla de pago</span>'; pintarSel(); planilla(porPagar().map(evaluar).filter(function (e) { return e.semanas.length; })); });
      });
      var bc = el.querySelector('#btnCierres'); if (bc) bc.addEventListener('click', verCierres);
      var bi = el.querySelector('#btnImportar'); if (bi) bi.addEventListener('click', function () { X.semanas.importar(); });
      var bl = el.querySelector('#btnImportaciones'); if (bl) bl.addEventListener('click', function () { X.semanas.verImportaciones(); });
      var bps = el.querySelector('#btnPorSemana'); if (bps) bps.addEventListener('click', function () { X.semanas.verPorSemana(); });
      var brs = el.querySelector('#btnRepSemana'); if (brs) brs.addEventListener('click', function () { X.semanas.verReporteSemanas(); });
      var bcu = el.querySelector('#btnCuentas'); if (bcu) bcu.addEventListener('click', function () { X.banco.verCuentas(); });
    }
  });
  function filtrarPagos(ev) {
    return ev.filter(function (e) {
      if (!X.esFijo(e.r.id)) return false;
      if (P.semana && !e.semanas.some(function (s) { return s.p.semana === P.semana; })) return false;
      if (P.filtro === 'ver' || P.filtro === 'pre' || P.filtro === 'falta') { if (!e.semanas.some(function (s) { return grupoPago(s) === P.filtro; })) return false; }
      if (P.cliente && !!e.cliente !== (P.cliente === 'si')) return false;
      if (P.ciudad && !e.semanas.some(function (s) { return (ciudadDe(e.r, s.p) || 'sin') === P.ciudad; })) return false;
      if (P.filtro === 'listos' && !e.listo) return false;
      if (P.filtro === 'retenidos' && e.listo) return false;
      if (P.filtro === 'contax' && !e.cliente) return false;
      if (P.filtro === 'revision' && !e.semanas.some(function (s) { return s.estado === 'revision'; })) return false;
      if (P.buscar && !buscaRepartidor(e.r.id, X.normal(P.buscar))) return false;
      return true;
    }).sort(function (a, b) { return (b.listo - a.listo) || X.normal(a.r.nombre).localeCompare(X.normal(b.r.nombre)); });
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
  function setFoco(sel) { var e = document.querySelector(sel); if (e) { e.focus(); var v = e.value; e.value = ''; e.value = v; } }

  function nombreCiudad(c) { var t = String(c || '').trim().toUpperCase(), M = (X.semanas && X.semanas.CIUDADES) || {}; return M[t] || ({ SC: 'Santa Cruz', CBBA: 'Cochabamba', LP: 'La Paz' })[t] || String(c || ''); }
  /* ── Excluidos de pagos (2.4.92): cuentas de prueba u otros casos. Solo el administrador. Doc config/excluidos de CONTROL.
     No borra nada: sus semanas siguen en «semanas» y en los reportes; solo no salen por pagar, en la planilla ni en la lista de facturación. ── */
  function excluidosHtml() {
    var ids = Object.keys(D.excluidos || {}); if (!ids.length) return '';
    return '<div class="aviso-caja mb">' + ic('ayuda') + '<div><b>' + entero(ids.length) + (ids.length === 1 ? ' repartidor excluido' : ' repartidores excluidos') + ' de pagos</b>No salen por pagar ni en la planilla; los reportes los siguen contando. ' +
      ids.map(function (k) { var x = D.excluidos[k] || {}; return '<span class="sub">' + esc(x.nombre || k) + ' · ID ' + esc(k) + (x.motivo ? ' · ' + esc(x.motivo) : '') + (X.esAdmin() ? ' <button class="btn sec chico" data-incluir="' + esc(k) + '" type="button">Volver a incluir</button>' : '') + '</span>'; }).join('') + '</div></div>';
  }
  function cambiarExcluido(id, nombre, excluir, alTerminar) {
    if (!X.esAdmin()) { X.aviso('Solo un administrador puede excluir repartidores.'); return; }
    var ref = X.dbC.collection('config').doc('excluidos'), d = {};
    if (excluir) {
      X.ventana('Excluir de pagos', esc(nombre) + ' · ID ' + esc(id),
        '<div class="fm"><div class="fila"><label for="exMotivo">Motivo</label><input id="exMotivo" maxlength="120" value="Cuenta de prueba"></div></div>' +
        '<div class="aviso-caja">' + ic('ayuda') + '<div><b>Qué pasa</b>Deja de salir en Pagos pendientes, en la planilla del banco (y en «sin datos bancarios») y en la lista de facturación. No se borra nada: sus semanas siguen guardadas y los reportes las siguen contando, para que no descuadren. Se puede volver a incluir.</div></div>',
        '<button class="btn sec" data-cerrar>Cancelar</button><button class="btn" data-ok>Excluir</button>', function (v, cerrar) {
          v.querySelector('[data-ok]').addEventListener('click', function () {
            var motivo = v.querySelector('#exMotivo').value.trim(), dato = { nombre: nombre || '', motivo: motivo, quien: S.usuario.email, cuando: new Date().toISOString() };
            d['ids.' + id] = dato;
            ref.set({ ids: {} }, { merge: true }).then(function () { return ref.update(d); }).then(function () {
              D.excluidos = D.excluidos || {}; D.excluidos[id] = dato;
              return X.bitacora('Excluyó repartidor de pagos', nombre + ' · ID ' + id + (motivo ? ' · ' + motivo : ''));
            }).then(function () { cerrar(); X.aviso('Excluido de pagos'); if (alTerminar) alTerminar(); else X.refrescar(); }, function (e) { console.error(e); X.aviso('No se pudo guardar. Revisa tus permisos.'); });
          });
        });
      return;
    }
    d['ids.' + id] = firebase.firestore.FieldValue.delete();
    X.confirmar('Volver a incluir', esc(nombre || id) + ' vuelve a salir por pagar y en la planilla.', function () {
      ref.update(d).then(function () { if (D.excluidos) delete D.excluidos[id]; return X.bitacora('Volvió a incluir repartidor en pagos', (nombre || '') + ' · ID ' + id); })
        .then(function () { X.aviso('Incluido de nuevo'); X.refrescar(); }, function (e) { console.error(e); X.aviso('No se pudo guardar.'); });
    }, 'Volver a incluir');
  }
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-incluir]'); if (!b) return;
    ev.preventDefault(); var k = b.getAttribute('data-incluir'); cambiarExcluido(k, ((D.excluidos || {})[k] || {}).nombre || '', false);
  });
  /* Planilla de pago: archivo de carga masiva del Banco Ganadero (js/banco.js), una fila por semana pagada.
     Los listos sin cuenta bancaria quedan fuera y se avisan. */
  function planilla(ev) {
    // v117 · Sin cuentas de BDYango todos saldrían «sin datos bancarios»: no se genera la planilla
    if (!D.bdyango || D.bdyango.error) { X.aviso(D.bdyango ? 'No se pudieron leer las cuentas bancarias de BDYango. Espera un minuto y recarga la página antes de generar la planilla.' : 'Todavía se están cargando las cuentas bancarias de BDYango. Espera unos segundos.'); return; }
    var listos = ev.filter(function (e) { return e.listo; }), ret = ev.filter(function (e) { return !e.listo; });
    // v2.4.95: con repartidores marcados en «Listos», solo ellos (los demás listos siguen pendientes para la próxima planilla)
    var marcados = listos.filter(function (e) { return P.sel[String(e.r.id)]; }), fueraSel = marcados.length ? listos.length - marcados.length : 0;
    if (marcados.length) listos = marcados;
    var B = X.banco, a = B.armar(listos), sem = B.semanaPrincipal(a.lineas), mc = X.semanas && X.semanas.modoControl();
    var totSin = X.redondear(a.sinCuenta.reduce(function (t, x) { return t + x.importe; }, 0));
    X.ventana('Planilla de pago', 'Se descarga la planilla de carga masiva del Banco Ganadero: una fila por semana pagada, con la glosa «Pago MTG - ID Rider … Fact.Nro … SEM…».',
      '<div class="rejilla r3 mb"><div class="dato"><small>Repartidores a pagar</small><b class="num">' + entero(a.pagan.length) + '</b></div>' +
        '<div class="dato"><small>Filas para el banco</small><b class="num">' + entero(a.lineas.length) + '</b></div>' +
        '<div class="dato"><small>Total a pagar</small><b class="num">' + bs(a.total) + '</b></div></div>' +
      (a.sinCuenta.length ? '<div class="aviso-caja mb">' + ic('excepcion') + '<div><b>' + entero(a.sinCuenta.length) + ' repartidores listos no entran al banco · ' + bs(totSin) + '</b>Les faltan datos bancarios. Quedan fuera de esta planilla y en su portal verán el motivo. <button class="btn sec chico" id="plCuentas" type="button">Ver cuentas</button></div></div>' +
        '<div class="card mb">' + X.tabla([{ t: 'Repartidor', html: function (x) { return '<b>' + esc(x.nombre) + '</b><span class="sub num">ID ' + esc(x.id) + '</span>'; } },
          { t: 'Ciudad', html: function (x) { return esc(nombreCiudad(x.ciudad)) || '<span class="muted">Sin ciudad</span>'; } },
          { t: 'Semanas que no recibirá', html: function (x) { return (x.detalle || []).map(function (d) { return esc(semanaCorta(d.semana)) + ' · ' + bs(d.importe); }).join('<br>') || esc((x.semanas || []).map(semanaCorta).join(', ')); } },
          { t: 'Motivo', k: 'motivo' }, { t: 'Importe', clase: 'monto', html: function (x) { return bs(x.importe); } },
          { t: '', html: function (x) { return X.esAdmin() ? '<button class="btn sec chico" data-excluir="' + esc(x.id) + '" data-nom="' + esc(x.nombre) + '" type="button" title="Cuenta de prueba u otro caso: deja de salir por pagar y sin datos bancarios. Los reportes lo siguen contando.">Excluir</button>' : ''; } }], a.sinCuenta, { tam: 20 }) + '</div>' : '') +
      (fueraSel ? '<div class="aviso-caja mb">' + ic('check') + '<div><b>Solo los ' + entero(listos.length) + ' repartidores que marcaste</b>Los otros ' + entero(fueraSel) + ' listos no van en esta planilla: siguen en «Listos» para la próxima.</div></div>' : '') +
      '<div class="fm"><div class="dos"><div class="fila"><label for="plFecha">Fecha de pago</label><input id="plFecha" type="date" value="' + X.hoyISO() + '"></div>' +
        '<div class="fila"><label for="plNombre">Nombre del archivo</label><input id="plNombre" value="' + esc((sem ? sem.replace(/G\d{4}$/, '') + ' ' : '') + 'Planilla Banco') + '"></div></div></div>' +
      (mc
        ? '<div class="aviso-caja">' + ic('check') + '<div><b>Se guarda en «Planillas generadas»</b>Las semanas incluidas pasan a «en planilla» y no vuelven a salir en otra planilla hasta que se concilie el extracto, se confirme o se anule. También se descargan el Detalle de pagos (Excel) y el Reporte con gráficos (PDF).</div></div><input type="checkbox" id="chkCierre" checked hidden>'
        : '<label class="interruptor"><input type="checkbox" id="chkCierre" checked>Guardar esta planilla en «Planillas generadas»</label>'),
      '<button class="btn sec" data-cerrar>Cancelar</button><button class="btn" data-ok' + (a.lineas.length ? '' : ' disabled') + '>' + ic('descargar') + 'Descargar planilla del banco</button>',
      function (v, cerrar) {
        if (a.sinCuenta.length) v.style.width = 'min(940px,100%)';   // la tabla de «sin datos bancarios» tiene 6 columnas
        var pc = v.querySelector('#plCuentas'); if (pc) pc.addEventListener('click', function () { cerrar(); B.verCuentas(); });
        // Excluir de pagos desde la lista de «sin datos bancarios»: se cierra y se vuelve a armar la planilla sin él
        v.querySelectorAll('[data-excluir]').forEach(function (b) { b.addEventListener('click', function () { cambiarExcluido(b.getAttribute('data-excluir'), b.getAttribute('data-nom'), true, function () { cerrar(); planilla(porPagar().map(evaluar).filter(function (e) { return e.semanas.length; })); }); }); });
        v.querySelector('[data-ok]').addEventListener('click', function () {
          var btn = v.querySelector('[data-ok]'), fecha = v.querySelector('#plFecha').value, nombre = v.querySelector('#plNombre').value.trim() || 'Planilla Banco';
          if (!fecha) { X.aviso('Elige la fecha de pago.'); return; }
          btn.disabled = true; btn.innerHTML = X.anilloBoton() + 'Preparando';
          (mc ? X.semanas.verificarPendientes(a.lineas.map(function (l) { return l.doc; }).filter(Boolean)) : Promise.resolve()).then(function () {
            return B.descargarBanco(a.lineas, fecha, nombre);
          }).then(function () {
            X.bitacora('Descargó planilla del banco', a.pagan.length + ' repartidores · ' + a.lineas.length + ' filas · ' + bs(a.total) + (fueraSel ? ' · solo los marcados (' + fueraSel + ' listos quedaron para la próxima)' : ''));
            // Con fuentePagos 'control' la planilla siempre se guarda: sus semanas pasan a «en planilla»
            var guardar = v.querySelector('#chkCierre').checked || mc;
            var ok = function (e) { return e.semanas.filter(function (s) { return s.ok; }); };
            var filas = a.pagan.map(function (e) {
              return { id: String(e.r.id), nombre: e.r.nombre, importe: e.totalPagar, ciudad: ok(e).map(function (s) { return s.p.ciudad; }).filter(Boolean)[0] || e.r.ciudad || '',
                semanas: ok(e).map(function (s) { return s.p.semana; }),
                detalle: ok(e).map(function (s) { return { semana: s.p.semana, importe: Number(s.p.importe) || 0 }; }),
                docs: ok(e).map(function (s) { return s.p._doc; }).filter(Boolean) };
            });
            var docs = a.lineas.map(function (l) { return l.doc; }).filter(Boolean);
            var datos = {
              fecha: X.hoyISO(), fechaProgramada: fecha, archivo: nombre, semanaPrincipal: sem, creado: X.servidor(), quien: S.usuario.email,
              total: a.total, cantidad: a.pagan.length, retenidos: ret.length, seleccion: fueraSel ? { marcados: listos.length, fuera: fueraSel } : null, regla: C.reglaPago || 'todo', estado: mc ? 'enviada' : 'registro', fuente: mc ? 'control' : 'sheets',
              filas: filas, lineas: a.lineas, sinCuenta: a.sinCuenta,
              retenidosDet: ret.map(function (e) { return { id: String(e.r.id), nombre: e.r.nombre, importe: e.total, motivo: e.motivo }; })
            };
            // Un fallo en los reportes no debe parecer un fallo de la planilla: ya quedó guardada y no hay que repetirla
            var informes = function () {
              return X.banco.informesPlanilla(datos).catch(function (e) {
                console.error(e); X.aviso('La planilla está lista, pero faltó un reporte. Descárgalo desde «Planillas generadas».');
              });
            };
            if (!guardar) return informes();
            return X.dbC.collection('pagos').add(datos).then(function (ref) {
              if (D.planillasCreadas) D.planillasCreadas.unshift(Date.now());
              return mc ? X.semanas.marcarEnPlanilla(ref.id, docs).then(function () { return X.semanas.marcarFuera(ref.id, a.sinCuenta); }) : null;
            }).then(informes).then(function () { if (mc) X.recargarTodo(); });
          }).then(function () { P.sel = {}; cerrar(); X.aviso('Planilla del banco descargada'); if (mc) mensajeTelegram(); }, function (e) { console.error(e); btn.disabled = false; btn.textContent = 'Descargar planilla del banco'; X.aviso(e.message || 'No se pudo generar el Excel.'); });
        });
      });
  }
  /* ══════════ MENSAJE PARA TELEGRAM (grupos de Santa Cruz, Cochabamba y La Paz) ══════════
     Se copia con negritas (HTML): al pegarlo en Telegram quedan en negrita, sin asteriscos. */
  var MSJ_TELEGRAM = [
    ['🚀 ', '¡La planilla ya fue enviada!'], '',
    'Hola, equipo 👋', '',
    [['', 'CONTAX ya entregó la planilla de pagos a MTG.'], ' Ahora solo falta que MTG la cargue al banco para que se hagan los pagos. 🏦'], '',
    [['', '¿Cómo sé si estoy incluido?']],
    [['Revisa el ', 'Portal de repartidores'], ' 👉 portalnummeros.contaxbolivia.com'], '',
    [['📌 Si tu semana dice ', '"Enviado a pagar"'], ', estás en la planilla y tu pago está en proceso. ¡Tranquilo, ya viene! 💸'],
    [['📌 Si dice ', '"Pendiente"'], ', falta algo (por ejemplo, tu factura). Ahí mismo verás qué es y cómo resolverlo.'], '',
    'Así no necesitas escribirnos: todo lo ves en el portal, al momento. ✅', '',
    '¡Gracias por su trabajo! 🙌',
    [['', 'CONTAX – Contabilidad e Impuestos']]
  ];
  // Cada línea: texto suelto, [antes, negrita] o [[antes, negrita], después]
  function lineaMsj(l, html) {
    var b = function (t) { return html ? '<b>' + esc(t) + '</b>' : t; }, t = function (x) { return html ? esc(x) : x; };
    if (typeof l === 'string') return t(l);
    if (typeof l[0] === 'string') return t(l[0]) + b(l[1]);
    return t(l[0][0]) + b(l[0][1]) + (l[1] ? t(l[1]) : '');
  }
  function mensajeTelegram() {
    var html = MSJ_TELEGRAM.map(function (l) { return lineaMsj(l, true); }).join('<br>');
    var plano = MSJ_TELEGRAM.map(function (l) { return lineaMsj(l, false); }).join('\n');
    X.ventana('Mensaje para Telegram', 'Para los grupos de Santa Cruz, Cochabamba y La Paz. Cópialo y pégalo en cada grupo: las negritas se pegan solas.',
      '<div class="msj-tg" style="border:1px solid var(--borde);border-radius:12px;padding:14px 16px;line-height:1.55;font-size:14px;max-height:52vh;overflow:auto">' + html + '</div>',
      '<button class="btn sec" data-cerrar>Cerrar</button><button class="btn" data-copiar>' + ic('copiar') + 'Copiar mensaje</button>', function (v) {
        var bt = v.querySelector('[data-copiar]');
        bt.addEventListener('click', function () {
          var listo = function () { bt.innerHTML = ic('check') + '¡Copiado!'; X.aviso('Mensaje copiado. Pégalo en el grupo de Telegram.'); X.bitacora('Copió mensaje de Telegram', 'Planilla enviada a MTG'); };
          var div = '<div>' + html + '</div>';
          if (navigator.clipboard && window.ClipboardItem) {
            navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([div], { type: 'text/html' }), 'text/plain': new Blob([plano], { type: 'text/plain' }) })]).then(listo, function () { X.copiar(plano); listo(); });
          } else { X.copiar(plano); listo(); }
        });
      });
  }
  function verCierres() {
    var c = X.cajon('Planillas generadas', 'Cada planilla del banco que se generó. Concilia el extracto para marcar lo pagado y lo rebotado.', X.cargaBarra('Planillas', 'Trayendo…'));
    X.dbC.collection('pagos').orderBy('creado', 'desc').limit(60).get().then(function (q) {
      var l = []; q.forEach(function (d) { var x = d.data(); x._id = d.id; l.push(x); });
      c.cuerpo.innerHTML = l.length ? X.tabla([
        { t: 'Planilla', html: function (x) { return '<b>' + esc(x.archivo || ('Planilla ' + X.fecha(x.fecha))) + '</b><span class="sub">' + X.fechaHora(x.creado) + ' · ' + esc(x.quien) + '</span>'; } },
        { t: 'Repartidores', clase: 'monto', html: function (x) { return entero(x.cantidad) + (x.lineas ? '<span class="sub">' + entero(x.lineas.length) + (x.lineas.length === 1 ? ' semana' : ' semanas') + '</span>' : ''); } },
        { t: 'Total', clase: 'monto', html: function (x) { return '<b>' + bs(x.total) + '</b>'; } },
        { t: 'Estado', html: function (x) {
          return (x.estado === 'pagada' ? X.chip('ok', 'Pagada ' + X.fecha(x.fechaPago)) : x.estado === 'enviada' ? (D.semanas && !enviadosDe(x._id).length ? X.chip('ok', 'Todos pagados') : X.chip('pend', x.conciliacion ? 'Conciliada en parte' : 'Por confirmar')) : x.estado === 'anulada' ? X.chip('neutro', 'Anulada') : X.chip('neutro', 'Registro')) +
            (x.estado === 'enviada' && D.semanas && enviadosDe(x._id).length ? ' ' + X.chip('pend', entero(enviadosDe(x._id).length) + ' sin confirmar') : '') +
            // Notas en texto (no etiquetas): no son pagos que falten de esta planilla, explican quién quedó fuera
            ((x.sinCuenta || []).length ? '<span class="sub">' + entero(x.sinCuenta.length) + (x.sinCuenta.length === 1 ? ' repartidor no entró' : ' repartidores no entraron') + ' a la planilla: sin cuenta bancaria (no está en el total)</span>' : '') +
            ((x.rebotados || []).length ? '<span class="sub">' + entero(x.rebotados.length) + (x.rebotados.length === 1 ? ' pago rebotó' : ' pagos rebotaron') + ' en el banco y volvió a pendiente</span>' : '');
        } },
        { t: '', html: function (x) {
          // Si ya no queda ningún pago «Enviado a pagar», no hay nada que conciliar, confirmar ni anular
          var conf = X.semanas && x.estado === 'enviada' && X.puedeEditar() && !(D.semanas && !enviadosDe(x._id).length);
          return '<div class="fila-acc">' + (x.estado === 'enviada' ? '<button class="btn sec chico" data-telegram="1">' + ic('megafono') + 'Mensaje Telegram</button>' : '') + '<button class="btn sec chico" data-bajar="' + esc(x._id) + '">' + ic('descargar') + (x.lineas ? 'Banco' : 'Excel') + '</button>' +
            (x.lineas ? '<button class="btn sec chico" data-detalle="' + esc(x._id) + '">' + ic('descargar') + 'Detalle</button>' : '') +
            (x.lineas ? '<button class="btn sec chico" data-pdf="' + esc(x._id) + '">' + ic('grafico') + 'PDF</button>' : X.semanas ? '<button class="btn sec chico" data-reporte="' + esc(x._id) + '">' + ic('grafico') + 'Gráficos</button>' : '') +
            (X.semanas && x.estado === 'enviada' && enviadosDe(x._id).length ? '<button class="btn chico" data-verpagos="' + esc(x._id) + '">' + ic('pagos') + 'Ver pagos (' + entero(enviadosDe(x._id).length) + ')</button>' : '') +
            (conf && x.lineas ? '<button class="btn chico" data-conciliar="' + esc(x._id) + '">' + ic('cruzar') + 'Conciliar extracto</button>' : '') +
            (conf ? '<button class="btn sec chico" data-confirmar="' + esc(x._id) + '">' + ic('check') + 'Pago confirmado</button><button class="btn sec chico" data-anular="' + esc(x._id) + '">Anular</button>' : '') + '</div>';
        } }
      ], l) : X.vacio('Todavía no se guardó ninguna planilla', '', 'marca/graficos/ilu-factura-recibo.png');
      var buscarP = function (b, k) { return l.filter(function (y) { return y._id === b.getAttribute(k); })[0]; };
      c.cuerpo.querySelectorAll('[data-telegram]').forEach(function (b) { b.addEventListener('click', mensajeTelegram); });
      c.cuerpo.querySelectorAll('[data-reporte]').forEach(function (b) { b.addEventListener('click', function () { X.semanas.reporte(buscarP(b, 'data-reporte')); }); });
      c.cuerpo.querySelectorAll('[data-pdf]').forEach(function (b) { b.addEventListener('click', function () { X.reportePdf(buscarP(b, 'data-pdf')).catch(function (e) { console.error(e); X.aviso(e.message || 'No se pudo generar el PDF.'); }); }); });
      c.cuerpo.querySelectorAll('[data-detalle]').forEach(function (b) { b.addEventListener('click', function () { X.banco.detalleExcel(buscarP(b, 'data-detalle')); }); });
      c.cuerpo.querySelectorAll('[data-conciliar]').forEach(function (b) { b.addEventListener('click', function () { X.banco.conciliar(buscarP(b, 'data-conciliar'), c.cerrar); }); });
      c.cuerpo.querySelectorAll('[data-verpagos]').forEach(function (b) { b.addEventListener('click', function () {
        P.planilla = b.getAttribute('data-verpagos'); P.filtro = 'enviado'; P.pag = 0; EP.sel = {}; c.cerrar();
        if (S.pagina === 'pagos') X.refrescar(); else X.ir('pagos');
      }); });
      c.cuerpo.querySelectorAll('[data-confirmar]').forEach(function (b) { b.addEventListener('click', function () { X.semanas.confirmarPago(buscarP(b, 'data-confirmar'), c.cerrar); }); });
      c.cuerpo.querySelectorAll('[data-anular]').forEach(function (b) { b.addEventListener('click', function () { X.semanas.anularPlanilla(buscarP(b, 'data-anular'), c.cerrar); }); });
      c.cuerpo.querySelectorAll('[data-bajar]').forEach(function (b) {
        b.addEventListener('click', function () {
          var x = buscarP(b, 'data-bajar');
          if (x.lineas) { X.banco.descargarBanco(x.lineas, x.fechaProgramada || x.fecha, x.archivo || 'Planilla Banco'); return; }
          X.excel([{ nombre: 'Pagar', filas: [['N.º', 'ID Yango', 'Nombre', 'Semanas', 'Importe (Bs)']].concat((x.filas || []).map(function (f, i) { return [i + 1, f.id, f.nombre, (f.semanas || []).join(', '), f.importe]; })).concat([['', '', 'TOTAL', '', x.total]]) }], 'Planilla-pago-' + x.fecha);
        });
      });
    }, function (e) { console.error(e); c.cuerpo.innerHTML = X.vacio('No se pudieron traer las planillas', 'Revisa tus permisos.'); });
  }

  /* ══════════ IMPORTAR NIT DE FACTURAS YA APROBADAS ══════════
     Del Excel de facturas aprobadas (por ejemplo «Detalle Pagos»: ID del mensajero + NIT Factura) se crea el
     NIT de cada repartidor que todavía no lo registró. La razón social sale del Registro de Compras de
     Impuestos (opcional) o del nombre. A ellos el portal ya no les pide el NIT. No se pisa ninguno existente. */
  function leerHojas(a) {
    return X.desempacar(a).then(function (x) { a = x; return X.cargarXLSX(); }).then(function (XL) {
      return a.arrayBuffer().then(function (buf) {
        var lb = /\.csv$/i.test(a.name) ? XL.read(new TextDecoder('utf-8').decode(buf), { type: 'string', raw: true }) : XL.read(buf, { type: 'array' });
        return lb.SheetNames.map(function (n) { return XL.utils.sheet_to_json(lb.Sheets[n], { header: 1, raw: true, defval: '' }); });
      });
    });
  }
  function columna(enc, re) { for (var i = 0; i < enc.length; i++) if (re.test(X.normal(enc[i]))) return i; return -1; }
  function importarNits() {
    X.ventana('Importar NIT de repartidores', 'Sube el Excel de facturas ya aprobadas (con «ID del mensajero» y «NIT Factura»). Solo se cargan los que todavía no tienen NIT.',
      '<div class="fm"><div class="fila"><label for="inArch">Facturas aprobadas</label><input id="inArch" type="file" accept=".xlsx,.xls,.csv"></div>' +
      '<div class="fila"><label for="inRcv">Registro de Compras de Impuestos (opcional, para la razón social)</label><input id="inRcv" type="file" accept=".xlsx,.xls,.csv,.zip"></div><div id="inRes"></div></div>',
      '<button class="btn sec" data-cerrar>Cancelar</button><button class="btn" data-ok disabled>' + ic('check') + 'Guardar</button>', function (v, cerrar) {
        var ok = v.querySelector('[data-ok]'), caja = v.querySelector('#inRes'), nuevos = [];
        var revisar = function () {
          var a = v.querySelector('#inArch').files[0], rcv = v.querySelector('#inRcv').files[0]; if (!a) return;
          caja.innerHTML = X.anillo('Leyendo…'); ok.disabled = true;
          Promise.all([leerHojas(a), rcv ? leerHojas(rcv) : Promise.resolve([]), X.dbP.collection('perfiles').get()]).then(function (r) {
            var porId = {}, conflictos = 0, razon = {}, ya = {};
            r[0].forEach(function (f) {
              var i0 = f.findIndex(function (x) { return columna(x, /ID DEL MENSAJERO|^ID YANGO|^ID$/) >= 0 && columna(x, /NIT/) >= 0; }); if (i0 < 0) return;
              var e = f[i0], cId = columna(e, /ID DEL MENSAJERO|^ID YANGO|^ID$/), cNit = columna(e, /^NIT FACTURA|^NIT/), cNom = columna(e, /^NOMBRE/);
              f.slice(i0 + 1).forEach(function (x) {
                var id = String(x[cId]).trim().replace(/\.0+$/, ''), nit = String(x[cNit]).replace(/\D/g, '');
                if (!id || !/^\d{5,15}$/.test(nit)) return;
                if (porId[id] && porId[id].nit !== nit) conflictos++;
                porId[id] = { nit: nit, nombre: cNom >= 0 ? String(x[cNom]).trim() : '' };
              });
            });
            r[1].forEach(function (f) {
              var i0 = f.findIndex(function (x) { return columna(x, /^NIT/) >= 0 && columna(x, /^RAZON/) >= 0; }); if (i0 < 0) return;
              var cNit = columna(f[i0], /^NIT/), cRaz = columna(f[i0], /^RAZON/);
              f.slice(i0 + 1).forEach(function (x) { var n = String(x[cNit]).replace(/\D/g, '').replace(/^0+/, ''); if (n) razon[n] = String(x[cRaz]).trim(); });
            });
            r[2].forEach(function (d) { ya[d.id] = 1; });
            nuevos = Object.keys(porId).filter(function (id) { return !ya[X.idSeguro(id)]; }).map(function (id) {
              var p = porId[id], rep = D.repartidores && D.repartidores.get(X.idSeguro(id));
              return { uid: X.idSeguro(id), id: id, nit: p.nit, razonSocial: (razon[p.nit.replace(/^0+/, '')] || p.nombre || (rep && rep.nombre) || '').slice(0, 160) };
            });
            var sinRazon = nuevos.filter(function (x) { return !x.razonSocial; }).length;
            caja.innerHTML = '<div class="rejilla r3 mb"><div class="dato"><small>Con NIT en el archivo</small><b class="num">' + entero(Object.keys(porId).length) + '</b></div>' +
              '<div class="dato"><small>Ya registrados</small><b class="num">' + entero(Object.keys(porId).length - nuevos.length) + '</b></div>' +
              '<div class="dato"><small>Se cargan</small><b class="num">' + entero(nuevos.length) + '</b></div></div>' +
              (conflictos ? '<p class="muted">' + entero(conflictos) + ' repartidores aparecen con dos NIT distintos: se toma el último.</p>' : '') +
              (sinRazon ? '<p class="muted">' + entero(sinRazon) + ' sin razón social (sube el Registro de Compras para completarla).</p>' : '');
            ok.disabled = !nuevos.length; ok.innerHTML = ic('check') + 'Guardar ' + entero(nuevos.length);
          }).catch(function (e) { console.error(e); caja.innerHTML = '<p class="login-err">' + esc(e.message || 'No se pudo leer.') + '</p>'; });
        };
        v.querySelector('#inArch').addEventListener('change', revisar);
        v.querySelector('#inRcv').addEventListener('change', revisar);
        ok.addEventListener('click', function () {
          ok.disabled = true; ok.innerHTML = X.anilloBoton() + 'Guardando';
          var quien = S.usuario.email, ops = nuevos.map(function (x) { return { tipo: 'set', ref: X.dbP.collection('perfiles').doc(x.uid), datos: { nit: x.nit, razonSocial: x.razonSocial, origen: 'facturas aprobadas', editadoPor: quien, editado: X.servidor() } }; });
          X.semanas.escribir(ops).then(function () { return X.bitacora('Importó NIT de repartidores', ops.length + ' repartidores'); })
            .then(function () { cerrar(); X.aviso(ops.length + ' NIT cargados'); }, function (e) { console.error(e); ok.disabled = false; ok.innerHTML = ic('check') + 'Reintentar'; X.aviso('No se pudo guardar. Revisa las reglas del Portal (perfiles).'); });
        });
      });
  }

  /* ══════════ HISTORIAL DE PAGOS ══════════ */
  var H = { buscar: '', ciudad: '', pagT: 0, sub: 'fechas', fecha: '', buscarF: '', pagF: 0, buscarS: '', pagS: 0, contS: '', estS: '' };
  /* ── Pagos sin factura: pagados (vacío o «Pago Retenido») cruzados con la lista de facturación ── */
  var EST_LF = { falta: ['mal', 'Falta factura'], porEmitir: ['contax', 'CONTAX debe emitir'], subida: ['pend', 'Subida · por revisar'], observada: ['mal', 'Observada'], aprobada: ['ok', 'Emitida ✅'], contax: ['contax', 'Emitida por CONTAX ✅'], fuera: ['mal', 'No está en la lista'] };
  function pagosSinFactura() {
    var lf = {}; (X.listaFacturacionDatos ? X.listaFacturacionDatos() : []).forEach(function (x) { lf[x.id + '|' + x.semana] = x; });
    completarNombres();
    return (D.hist || []).filter(function (h) { return h.sinFactura; }).map(function (h) {
      var x = lf[String(h.id) + '|' + h.semana];
      return { h: h, id: String(h.id), nombre: h.nombre, semana: h.semana, importe: h.importe, fecha: h.fecha, lf: x || null, estado: x ? x.estado : 'fuera', contador: x ? x.contador : '' };
    });
  }
  function filtrarSinFac(l) {
    var b = X.normal(H.buscarS);
    return l.filter(function (x) {
      if (!X.esFijo(x.id)) return false;
      if (H.contS && x.contador !== H.contS) return false;
      if (H.estS === 'falta' && !(x.estado === 'falta' || x.estado === 'porEmitir' || x.estado === 'observada' || x.estado === 'fuera')) return false;
      if (H.estS === 'con' && !(x.estado === 'subida' || x.estado === 'aprobada' || x.estado === 'contax')) return false;
      if (H.estS === 'fuera' && x.estado !== 'fuera') return false;
      if (b && (X.normal(x.nombre) + ' ' + x.id + ' ' + X.normal(x.semana)).indexOf(b) < 0 && !buscaRepartidor(x.id, b)) return false;
      return true;
    }).sort(function (a, z) { return X.normal(a.nombre).localeCompare(X.normal(z.nombre)) || (ordenSemana(a.semana) - ordenSemana(z.semana)); });
  }
  function htmlSinFac() {
    var todas = pagosSinFactura(), l = filtrarSinFac(todas); H.listaS = l;
    var cnt = function (fn) { var x = todas.filter(fn); return { n: x.length, t: X.redondear(x.reduce(function (s, y) { return s + (Number(y.importe) || 0); }, 0)) }; };
    var tot = cnt(function () { return true; }), fal = cnt(function (x) { return ['falta', 'porEmitir', 'observada', 'fuera'].indexOf(x.estado) >= 0; }),
      con = cnt(function (x) { return ['subida', 'aprobada', 'contax'].indexOf(x.estado) >= 0; }), fue = cnt(function (x) { return x.estado === 'fuera'; }),
      ctx = cnt(function (x) { return x.contador === 'CONTAX' && ['falta', 'porEmitir', 'observada'].indexOf(x.estado) >= 0; });
    var kp = function (k, t, c, em, cl) { return '<button class="kpi' + (cl || '') + (H.estS === k ? ' activo' : '') + '" data-ests="' + k + '"><small>' + t + '</small><b class="num">' + entero(c.n) + '</b><em>' + bs(c.t) + (em ? ' · ' + em : '') + '</em></button>'; };
    var tl = X.redondear(l.reduce(function (s, x) { return s + (Number(x.importe) || 0); }, 0));
    return '<div class="aviso-caja mb">' + ic('ayuda') + '<div><b>Pagos ya realizados que todavía no tienen factura</b>En el historial dicen «Falta factura» (antes la hoja ponía «Pago Retenido» o lo dejaba vacío). Cada uno debe estar en Facturas → Lista de facturación; aquí ves en qué quedó.</div></div>' +
      '<div class="rejilla r4 mb">' + kp('', 'Pagados sin factura', tot, '') + kp('falta', 'Todavía falta la factura', fal, entero(ctx.n) + ' CONTAX debe emitir', ' alerta') + kp('con', 'Ya llegó la factura', con, 'subida o emitida') + kp('fuera', 'No están en la lista', fue, fue.n ? 'revisar' : 'todo cruzado', fue.n ? ' alerta' : '') + '</div>' +
      '<div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bHistS" placeholder="Buscar por nombre, ID, celular o semana" value="' + esc(H.buscarS) + '"></div>' +
        '<select id="sContS" aria-label="Contador"><option value="">Clientes y no clientes</option><option value="CONTAX"' + (H.contS === 'CONTAX' ? ' selected' : '') + '>Clientes CONTAX</option><option value="OTRO"' + (H.contS === 'OTRO' ? ' selected' : '') + '>No clientes (otro contador)</option></select>' +
        '<button class="btn sec chico" id="btnExpSinFac">' + ic('descargar') + 'Excel (' + entero(l.length) + ')</button></div>' +
      '<p class="muted" style="margin:0 0 10px"><b>' + entero(l.length) + ' pagos · ' + bs(tl) + '</b> · toca un pago para ver el informe del repartidor</p>' +
      '<div class="tabla-ancha">' + X.tabla([
        { t: 'Repartidor', html: function (x) { return '<b>' + esc(x.nombre || 'Sin nombre') + '</b><span class="sub num">ID ' + esc(x.id) + '</span>'; } },
        { t: 'Semana', html: function (x) { return '<span class="num">' + esc(semanaCorta(x.semana)) + '</span><span class="sub">' + esc(x.h.rango || '') + '</span>'; } },
        { t: 'Importe', clase: 'monto', html: function (x) { return bs(x.importe); } },
        { t: 'Fecha de pago', html: function (x) { return '<span class="num">' + esc(X.fecha(x.fecha)) + '</span>'; } },
        { t: 'Contador', html: function (x) { return x.contador === 'CONTAX' ? X.chip('contax', 'CONTAX') : x.contador ? 'Otro' : '<span class="muted">—</span>'; } },
        { t: 'En la lista de facturación', html: function (x) { var e = EST_LF[x.estado] || ['neutro', x.estado]; return X.chip(e[0], e[1]) + (x.lf && x.lf.f && x.lf.f.numero ? '<span class="sub num">Factura N.º ' + esc(x.lf.f.numero) + '</span>' : ''); } }
      ], l, { clic: true, tam: 50, pag: H.pagS, pie: '<td colspan="2">Total (' + entero(l.length) + ' pagos)</td><td class="monto">' + bs(tl) + '</td><td colspan="3"></td>' }) + '</div>';
  }
  /* Todos los pagos con las columnas de HistPagosMTG (lo que puede pedir auditoría) */
  var COLS_HIST = [['Fecha de pago', function (h) { return X.fecha(h.fecha); }], ['Semana', 'semana'], ['Rango (Días)', 'rango'], ['ID del mensajero', 'id'], ['Nombre completo', 'nombre'], ['Ciudad', function (h) { return nombreCiudad(codCiudad(h.ciudad) || ciudadRep(h.id)); }],
    ['Importe total', 'importe'], ['Comentarios', 'comentario'], ['Nro Factura', 'factura'], ['Fecha Factura', 'fechaFactura'], ['NIT Factura', 'nit'],
    ['Nro Autorización', 'autorizacion'], ['Mes de Pago', 'mes'], ['Gestión SEM', 'gestion']];
  function valorHist(h, c) { return typeof c[1] === 'function' ? c[1](h) : (h[c[1]] == null ? '' : h[c[1]]); }
  /* Pagos del historial que vinieron sin nombre: se completa con el del portal o el de BDYango */
  function completarNombres() {
    var by = {}; ((D.bdyango && D.bdyango.lista) || []).forEach(function (b) { by[b.id] = b.nombre; });
    (D.hist || []).forEach(function (h) {
      if (h.nombre) return;
      var r = D.repartidores && D.repartidores.get(X.idSeguro(h.id));
      h.nombre = (r && r.nombre) || by[h.id] || '';
    });
  }
  function ciudadHist(h) { return !H.ciudad || (codCiudad(h.ciudad) || ciudadRep(h.id) || 'sin') === H.ciudad; }
  function filtrarHist() {
    completarNombres();
    var b = X.normal(H.buscar);
    return (D.hist || []).filter(function (h) { return X.esFijo(h.id) && ciudadHist(h) && (!b || (X.normal(h.nombre) + ' ' + h.id + ' ' + h.semana + ' ' + h.factura + ' ' + h.nit).indexOf(b) >= 0 || buscaRepartidor(h.id, b)); })
      .sort(function (a, z) { return String(z.fecha).localeCompare(String(a.fecha)) || X.normal(a.nombre).localeCompare(X.normal(z.nombre)); });
  }
  function pagosPorFecha() {
    var m = {};
    // Historial propio de CONTROL («historialPagos», migrado de HistPagosMTG)
    if (D.hist && D.hist.length) {
      completarNombres();
      D.hist.forEach(function (h) {
        var k = h.fecha;
        m[k] = m[k] || { fecha: X.fecha(k), iso: k, total: 0, filas: [], semanas: {} };
        m[k].total += h.importe; m[k].filas.push({ r: { id: h.id, nombre: h.nombre }, h: h }); m[k].semanas[h.semana] = 1;
      });
      return Object.keys(m).map(function (k) { m[k].total = X.redondear(m[k].total); return m[k]; }).sort(function (a, b) { return String(b.iso).localeCompare(String(a.iso)); });
    }
    lista().forEach(function (r) {
      (r.historial || []).forEach(function (h) {
        var k = String(h.fechaPago || '—');
        m[k] = m[k] || { fecha: k, total: 0, filas: [], semanas: {} };
        m[k].total += Number(h.importe) || 0; m[k].filas.push({ r: r, h: h }); m[k].semanas[h.semana] = 1;
      });
    });
    return Object.keys(m).map(function (k) { m[k].total = X.redondear(m[k].total); return m[k]; }).sort(function (a, b) { return (X.aFecha(b.fecha) || 0) - (X.aFecha(a.fecha) || 0); });
  }
  X.pagina('historial', {
    t: 'Historial de pagos', i: 'historial', orden: 4, sec: 'Operación',
    render: function () {
      var propio = D.hist && D.hist.length;
      var cab = X.titulo('Historial de pagos', (propio ? 'Pagos ya realizados, guardados en CONTROL (migrados de HistPagosMTG y confirmados aquí).' : 'Pagos ya realizados (copia de la hoja HistPagosMTG). Usa Pagos → «Migrar desde Sheets» para guardarlos en CONTROL.'), (X.semanas && X.semanas.puedePagar() && D.hist && D.hist.length ? '<button class="btn sec" id="btnAuditoria">' + ic('banco') + 'Revisar con extracto de auditoría</button>' : '') + '<button class="btn sec" id="btnExpHist">' + ic('descargar') + 'Excel completo</button>');
      if (!S.portalUsuario) return cab + '<div class="card">' + sinPortal() + '</div>';
      if (!D.repartidores) return cab + X.esqueleto(3);
      var l = pagosPorFecha(), total = X.redondear(l.reduce(function (s, x) { return s + x.total; }, 0)), nPagos = l.reduce(function (s, x) { return s + x.filas.length; }, 0);
      var anio = new Date().getFullYear(), delAnio = l.filter(function (x) { var d = X.aFecha(x.iso || x.fecha); return d && d.getFullYear() === anio; });
      if (!H.fecha || !l.some(function (x) { return (x.iso || x.fecha) === H.fecha; })) H.fecha = l[0] ? (l[0].iso || l[0].fecha) : '';
      var kpis = '<div class="rejilla r4 mb">' +
          '<div class="kpi"><small>Pagado ' + anio + '</small><b class="num">' + bs(delAnio.reduce(function (s, x) { return s + x.total; }, 0)) + '</b><em>' + entero(delAnio.length) + ' fechas de pago</em></div>' +
          '<div class="kpi"><small>Último pago</small><b class="num">' + (l[0] ? bs(l[0].total) : '—') + '</b><em>' + (l[0] ? esc(l[0].fecha) + ' · ' + entero(l[0].filas.length) + ' pagos' : '') + '</em></div>' +
          '<div class="kpi"><small>Promedio por fecha</small><b class="num">' + bs(l.length ? total / l.length : 0) + '</b><em>sobre ' + entero(l.length) + ' fechas</em></div>' +
          '<div class="kpi"><small>Total histórico</small><b class="num">' + bs(total) + '</b><em>' + entero(nPagos) + ' pagos</em></div>' +
        '</div>';
      var graficos = '<div class="graf-rejilla">' +
        '<div class="card"><div class="h2">Pagado por fecha de pago <small>últimas 20 fechas</small></div><div class="grafico"><canvas id="gHist"></canvas></div></div>' +
        '<div class="card"><div class="h2">Pagado por mes <small>últimos 12 meses</small></div><div class="grafico"><canvas id="gMes"></canvas></div></div>' +
        '<div class="card"><div class="h2">Repartidores pagados <small>por fecha de pago</small></div><div class="grafico"><canvas id="gCant"></canvas></div></div>' +
        '<div class="card"><div class="h2">Los que más cobraron <small>total histórico</small></div><div class="grafico"><canvas id="gTop"></canvas></div></div>' +
      '</div>';
      var nF = l.filter(function (x) { return (x.iso || x.fecha) === H.fecha; })[0];
      var todos = filtrarHist(); H.lista = todos;
      var sub = '<div class="subpestanas" role="tablist">' +
        '<button role="tab" data-sub="graficos" aria-selected="' + (H.sub === 'graficos') + '">' + ic('grafico') + 'Gráficos</button>' +
        '<button role="tab" data-sub="fechas" aria-selected="' + (H.sub === 'fechas') + '">' + ic('reloj') + 'Fechas de pago <em class="num">' + entero(l.length) + '</em></button>' +
        '<button role="tab" data-sub="todos" aria-selected="' + (H.sub === 'todos') + '">' + ic('historial') + 'Todos los pagos <em class="num">' + entero(nPagos) + '</em></button>' +
        '<button role="tab" data-sub="sinfac" aria-selected="' + (H.sub === 'sinfac') + '">' + ic('factura') + 'Pagos sin factura <em class="num">' + entero((D.hist || []).filter(function (h) { return h.sinFactura; }).length) + '</em></button></div>';
      var cuerpo;
      if (H.sub === 'graficos') cuerpo = graficos;
      else if (H.sub === 'sinfac') cuerpo = htmlSinFac();
      else if (H.sub === 'fechas') {
        var filasF = filasFecha(nF).filter(function (h) { return X.esFijo(h.id) && ciudadHist(h); }); H.listaF = filasF;
        var totF = filasF.reduce(function (s, h) { return s + (Number(h.importe) || 0); }, 0);
        cuerpo = '<div class="herr">' +
            '<select id="sFecha" aria-label="Fecha de pago">' + l.map(function (x) { var k = x.iso || x.fecha; return '<option value="' + esc(k) + '"' + (k === H.fecha ? ' selected' : '') + '>' + esc(x.fecha) + ' · ' + entero(x.filas.length) + ' pagos · ' + bs(x.total) + '</option>'; }).join('') + '</select>' +
            '<div class="buscar">' + ic('buscar') + '<input type="search" id="bHistF" placeholder="Buscar en esta fecha: nombre, ID, celular, NIT, razón social, autorización, semana o factura" value="' + esc(H.buscarF) + '"></div>' + selCiudad('sHistCiu', H.ciudad) +
            '<button class="btn sec chico" id="btnExpFecha">' + ic('descargar') + 'Excel de esta fecha</button>' +
            (X.esAdmin() && X.semanas && D.hist && D.hist.length ? '<button class="btn sec chico" id="btnCambiarFecha">' + ic('reloj') + 'Cambiar fecha de pago</button>' : '') + '</div>' +
          (nF ? '<p class="muted" style="margin:0 0 10px">Semanas: ' + esc(Object.keys(nF.semanas).map(semanaCorta).join(', ')) + ' · <b>' + entero(filasF.length) + ' pagos · ' + bs(totF) + '</b> · toca un pago para ver el informe del repartidor</p>' : '') +
          tablaHist(filasF, H.pagF, '<td colspan="6">Total</td><td class="monto">' + bs(totF) + '</td><td colspan="7"></td>');
      } else {
        cuerpo = '<div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bHist" placeholder="Buscar por nombre, ID, celular, NIT, razón social, autorización, semana o factura" value="' + esc(H.buscar) + '"></div>' + selCiudad('sHistCiu', H.ciudad) +
            '<button class="btn sec chico" id="btnExpTodo">' + ic('descargar') + 'Excel (' + entero(todos.length) + ')</button></div>' +
          '<p class="muted" style="margin:0 0 10px"><b>' + entero(todos.length) + ' pagos · ' + bs(todos.reduce(function (s, h) { return s + h.importe; }, 0)) + '</b> · toca un pago para ver el informe del repartidor</p>' +
          tablaHist(todos, H.pagT);
      }
      return cab + kpis + sub + (H.sub === 'graficos' ? cuerpo : '<div class="card">' + cuerpo + '</div>');
    },
    despues: function (el) {
      if (!D.repartidores) return;
      var l = pagosPorFecha(), col = X.colores(), g = l.slice(0, 20).reverse();
      var eje = { y: { ticks: { callback: function (v) { return 'Bs ' + entero(v); } } } };
      var tipBs = { callbacks: { label: function (c) { return bs(c.parsed[c.chart.options.indexAxis === 'y' ? 'x' : 'y']); } } };
      var cv = el.querySelector('#gHist');
      if (cv) X.grafico(cv, { type: 'bar', data: { labels: g.map(function (x) { return x.fecha.slice(0, 5); }), datasets: [{ label: 'Pagado', data: g.map(function (x) { return x.total; }), backgroundColor: col.fuerte }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tipBs }, scales: eje } });
      var mes = {}; l.forEach(function (x) { var d = X.aFecha(x.iso || x.fecha); if (!d) return; var k = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2); mes[k] = (mes[k] || 0) + x.total; });
      var meses = Object.keys(mes).sort().slice(-12), NOM = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
      var cm = el.querySelector('#gMes');
      if (cm) X.grafico(cm, { type: 'bar', data: { labels: meses.map(function (k) { return NOM[Number(k.slice(5)) - 1] + ' ' + k.slice(2, 4); }), datasets: [{ label: 'Pagado', data: meses.map(function (k) { return X.redondear(mes[k]); }), backgroundColor: meses.map(function (k, i) { return i % 2 ? col.medio : col.fuerte; }) }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tipBs }, scales: eje } });
      var cc = el.querySelector('#gCant');
      if (cc) X.grafico(cc, { type: 'line', data: { labels: g.map(function (x) { return x.fecha.slice(0, 5); }), datasets: [{ label: 'Repartidores', data: g.map(function (x) { return x.filas.length; }), borderColor: col.fuerte, fill: true, cubicInterpolationMode: 'monotone' }] },
        options: { maintainAspectRatio: false, plugins: { legend: { display: false } } } });
      var por = {}; (D.hist || []).forEach(function (h) { var k = String(h.id); por[k] = por[k] || { n: h.nombre || k, t: 0 }; por[k].t += h.importe; });
      var top = Object.keys(por).map(function (k) { return por[k]; }).sort(function (a, z) { return z.t - a.t; }).slice(0, 8);
      var ct = el.querySelector('#gTop');
      if (ct) X.grafico(ct, { type: 'bar', data: { labels: top.map(function (x) { var n = String(x.n).split(' '); return (n[0] + ' ' + (n[1] || '')).trim().toUpperCase(); }), datasets: [{ label: 'Cobrado', data: top.map(function (x) { return X.redondear(x.t); }), backgroundColor: top.map(function (x, i) { return i % 2 ? col.medio : col.fuerte; }), maxBarThickness: 22 }] },
        options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tipBs }, scales: { x: { ticks: { callback: function (v) { return 'Bs ' + entero(v); } } } } } });
      el.querySelectorAll('[data-sub]').forEach(function (b) { b.addEventListener('click', function () { H.sub = b.getAttribute('data-sub'); X.refrescar(); }); });
      var lst = H.sub === 'fechas' ? H.listaF : H.sub === 'sinfac' ? H.listaS : H.lista;
      el.querySelectorAll('.tabla-ancha tr[data-fila]').forEach(function (tr) {
        tr.addEventListener('click', function () { var h = (lst || [])[Number(tr.getAttribute('data-fila'))]; if (h && X.informe) X.informe.abrir(h.id); });
      });
      el.querySelectorAll('.tabla-ancha [data-pag]').forEach(function (b) { b.addEventListener('click', function (ev) { ev.stopPropagation(); var n = Number(b.getAttribute('data-pag')); if (H.sub === 'fechas') H.pagF = n; else if (H.sub === 'sinfac') H.pagS = n; else H.pagT = n; X.refrescar(); }); });
      el.querySelectorAll('[data-ests]').forEach(function (b) { b.addEventListener('click', function () { H.estS = b.getAttribute('data-ests'); H.pagS = 0; X.refrescar(); }); });
      var bs2 = el.querySelector('#bHistS'); if (bs2) bs2.addEventListener('input', debounce(function () { H.buscarS = bs2.value; H.pagS = 0; X.refrescar(); setFoco('#bHistS'); }, 300));
      var sc2 = el.querySelector('#sContS'); if (sc2) sc2.addEventListener('change', function () { H.contS = sc2.value; H.pagS = 0; X.refrescar(); });
      var bxs = el.querySelector('#btnExpSinFac'); if (bxs) bxs.addEventListener('click', function () {
        X.excel([{ nombre: 'Pagos sin factura', filas: [['ID Yango', 'Nombre', 'Semana', 'Rango', 'Importe (Bs)', 'Fecha de pago', 'Contador', 'En la lista de facturación', 'N.º factura']].concat((H.listaS || []).map(function (x) {
          return [x.id, x.nombre, x.semana, x.h.rango || '', x.importe, X.fecha(x.fecha), x.contador === 'CONTAX' ? 'CONTAX' : x.contador ? 'Otro' : '', (EST_LF[x.estado] || ['', x.estado])[1], (x.lf && x.lf.f && x.lf.f.numero) || ''];
        })) }], 'Pagos-sin-factura-' + X.hoyISO());
      });
      var sf = el.querySelector('#sFecha'); if (sf) sf.addEventListener('change', function () { H.fecha = sf.value; H.pagF = 0; X.refrescar(); });
      var bf = el.querySelector('#bHistF'); if (bf) bf.addEventListener('input', debounce(function () { H.buscarF = bf.value; H.pagF = 0; X.refrescar(); setFoco('#bHistF'); }, 300));
      var shc = el.querySelector('#sHistCiu'); if (shc) shc.addEventListener('change', function () { H.ciudad = shc.value; H.pagT = 0; H.pagF = 0; X.refrescar(); });
      var bh = el.querySelector('#bHist'); if (bh) bh.addEventListener('input', debounce(function () { H.buscar = bh.value; H.pagT = 0; X.refrescar(); setFoco('#bHist'); }, 350));
      var enc = COLS_HIST.map(function (c) { return c[0]; }), fila = function (h) { return COLS_HIST.map(function (c) { return valorHist(h, c); }); };
      var bxf = el.querySelector('#btnExpFecha'); if (bxf) bxf.addEventListener('click', function () {
        X.excel([{ nombre: 'Pago ' + X.fecha(H.fecha).replace(/\//g, '-'), filas: [enc].concat((H.listaF || []).map(fila)) }], 'Pago-' + X.fecha(H.fecha).replace(/\//g, '-'));
      });
      var bcf = el.querySelector('#btnCambiarFecha'); if (bcf) bcf.addEventListener('click', function () { X.semanas.cambiarFecha(H.fecha, function (nueva) { H.fecha = nueva; }); });
      var bt = el.querySelector('#btnExpTodo'); if (bt) bt.addEventListener('click', function () {
        X.excel([{ nombre: 'HistPagos', filas: [enc].concat((H.lista || []).map(fila)) }], 'Historial-pagos-completo-' + X.hoyISO());
      });
      var bau = el.querySelector('#btnAuditoria'); if (bau) bau.addEventListener('click', function () { X.auditoria.abrir(); });
      var be = el.querySelector('#btnExpHist');
      if (be) be.addEventListener('click', function () {
        var filas = [enc]; l.forEach(function (x) { filasFecha(x, true).forEach(function (h) { filas.push(fila(h)); }); });
        X.excel([{ nombre: 'Por fecha', filas: [['Fecha de pago', 'Pagos', 'Total (Bs)']].concat(l.map(function (x) { return [x.fecha, x.filas.length, x.total]; })) }, { nombre: 'Detalle', filas: filas }], 'Historial-pagos-' + X.hoyISO());
      });
    }
  });
  /* Pagos de una fecha con todas las columnas (filtrados por la búsqueda de esa fecha) */
  function filasFecha(x, sinFiltro) {
    if (!x) return [];
    var b = sinFiltro ? '' : X.normal(H.buscarF);
    return x.filas.map(function (f) { return Object.assign({ fecha: x.iso || x.fecha, id: f.r.id, nombre: f.r.nombre }, f.h); })
      .filter(function (h) { return !b || (X.normal(h.nombre) + ' ' + h.id + ' ' + h.semana + ' ' + h.factura + ' ' + h.nit).indexOf(b) >= 0 || buscaRepartidor(h.id, b); })
      .sort(function (a, z) { return X.normal(a.nombre).localeCompare(X.normal(z.nombre)); });
  }
  function tablaHist(filas, pag, pie) {
    var acc = X.semanas && X.semanas.puedePagar() ? [{ t: 'Corregir', html: function (h) { return X.semanas.accionesPago(h); } }] : [];
    return '<div class="tabla-ancha">' + X.tabla(acc.concat(COLS_HIST.map(function (c) {
      return { t: c[0], clase: c[1] === 'importe' ? 'monto' : '', html: function (h) { var v = valorHist(h, c); return c[1] === 'importe' ? bs(v) : c[1] === 'nombre' ? '<b>' + esc(v) + '</b>' : c[1] === 'rango' ? '<span style="white-space:nowrap">' + esc(v) + '</span>' : c[1] === 'autorizacion' ? '<span class="sub num" style="max-width:180px;display:block;overflow:hidden;text-overflow:ellipsis" title="' + esc(v) + '">' + esc(v) + '</span>' : esc(v); } };
    })), filas, { clic: true, tam: 50, pag: pag || 0, pie: pie && acc.length ? '<td></td>' + pie : pie }) + '</div>';
  }

  /* ══════════ REPARTIDORES ══════════ */
  var R = { buscar: '', filtro: 'todos', ciudad: '', pag: 0 };
  function filtrarRep() {
    var b = X.normal(R.buscar);
    return lista().filter(function (r) {
      if (!X.esFijo(r.id)) return false;
      if (R.filtro === 'pendientes' && !(r.pendientes || []).length) return false;
      if (R.filtro === 'nohab' && r.habilitado !== false) return false;
      if (R.filtro === 'sinpoliza' && r.poliza) return false;
      if (R.filtro === 'contax' && !X.clienteDe(r)) return false;
      if (!deCiudad(r.id, R.ciudad)) return false;
      if (b && !buscaRepartidor(r.id, b)) return false;
      return true;
    }).sort(function (a, b2) { return X.normal(a.nombre).localeCompare(X.normal(b2.nombre)); });
  }
  X.pagina('repartidores', {
    t: 'Repartidores', i: 'repartidor', orden: 5, sec: 'Operación',
    render: function () {
      var cab = X.titulo('Repartidores', 'Busca por nombre, ID, celular, NIT, razón social o autorización y toca a un repartidor para ver su informe (pagos, facturas, gráficos y PDF).', (X.puedeEditar() ? '<button class="btn sec" id="btnImpNit">' + ic('subir') + 'Importar NIT</button>' : '') + '<button class="btn sec" id="btnExpRep">' + ic('descargar') + 'Excel</button>');
      if (!S.portalUsuario) return cab + '<div class="card">' + sinPortal() + '</div>';
      if (!D.repartidores) return cab + X.esqueleto(3);
      var f = filtrarRep(), l = lista();
      var n = { todos: l.length, pendientes: l.filter(function (r) { return (r.pendientes || []).length; }).length, nohab: l.filter(function (r) { return r.habilitado === false; }).length, sinpoliza: l.filter(function (r) { return !r.poliza; }).length, contax: l.filter(function (r) { return X.clienteDe(r); }).length };
      return cab + '<div class="card"><div class="pestanas">' + [['todos', 'Todos'], ['pendientes', 'Con pendientes'], ['nohab', 'No habilitados'], ['sinpoliza', 'Sin póliza'], ['contax', 'Clientes CONTAX']].map(function (p) {
        return '<button aria-selected="' + (R.filtro === p[0]) + '" data-f="' + p[0] + '">' + p[1] + ' <em class="num">' + entero(n[p[0]]) + '</em></button>';
      }).join('') + '</div>' +
        '<div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bRep" placeholder="Buscar por nombre, ID, celular, NIT, razón social o autorización" value="' + esc(R.buscar) + '"></div>' + selCiudad('sRepCiu', R.ciudad) + '</div>' +
        (f.length ? X.tabla([
          { t: 'Repartidor', html: function (r) { return '<b>' + esc(r.nombre || 'Sin nombre') + '</b><span class="sub num">ID ' + esc(r.id) + '</span>' + (r.nombreSistema ? '<span class="sub">' + X.chip('neutro', 'Nombre colocado por el sistema') + '</span>' : ''); } },
          { t: 'Celular', html: function (r) { return '<span class="num">' + esc(X.telVisible(r.celular)) + '</span>'; } },
          { t: 'Ciudad', html: function (r) { return celdaCiudad(r.id); } },
          { t: 'Situación', html: function (r) { return (r.habilitado === false ? X.chip('mal', 'No habilitado') : X.chip('ok', 'Habilitado')) + ' ' + (r.poliza ? '' : X.chip('pend', 'Sin póliza')) + (X.clienteDe(r) ? ' ' + X.chip('contax', 'CONTAX') : ''); } },
          { t: 'Pendiente', clase: 'monto', html: function (r) { var p = (r.resumen || {}).pendientes || {}; var nh = (r.noHab || [])[0]; return p.cantidad ? '<b>' + bs(p.total) + '</b><span class="sub">' + p.cantidad + ' sem.</span>' : nh ? '<span class="muted">Bs 0</span><span class="sub">' + esc(nh.semana) + ' no hab.</span>' : '<span class="muted">—</span>'; } },
          { t: 'Último pago', clase: 'monto', html: function (r) { var h = (r.historial || [])[0]; return h ? bs(h.importe) + '<span class="sub">' + esc(h.fechaPago) + '</span>' : '<span class="muted">—</span>'; } }
          ,{ t: '', html: function (r) { return X.botonHabilitar(r.id); } }
        ], f, { clic: true, pag: R.pag }) : X.vacio('No hay repartidores con ese filtro', '', 'marca/graficos/rel-equipo-' + (S.oscuro ? 'oscuro' : 'claro') + '.png')) + '</div>';
    },
    despues: function (el) {
      if (!D.repartidores) return;
      el.querySelectorAll('[data-f]').forEach(function (b) { b.addEventListener('click', function () { R.filtro = b.getAttribute('data-f'); R.pag = 0; X.refrescar(); }); });
      var sc = el.querySelector('#sRepCiu'); if (sc) sc.addEventListener('change', function () { R.ciudad = sc.value; R.pag = 0; X.refrescar(); });
      var bq = el.querySelector('#bRep'); if (bq) bq.addEventListener('input', debounce(function () { R.buscar = bq.value; R.pag = 0; X.refrescar(); setFoco('#bRep'); }, 300));
      el.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { R.pag = Number(b.getAttribute('data-pag')); X.refrescar(); }); });
      var f = filtrarRep();
      el.querySelectorAll('tr[data-fila]').forEach(function (tr) { tr.addEventListener('click', function () { var r = f[Number(tr.getAttribute('data-fila'))]; if (r && X.informe) X.informe.abrir(r.id); else if (r) detalleRepartidor(r.uid); }); });
      var bin = el.querySelector('#btnImpNit'); if (bin) bin.addEventListener('click', importarNits);
      var be = el.querySelector('#btnExpRep');
      if (be) be.addEventListener('click', function () {
        X.excel([{ nombre: 'Repartidores', filas: [['ID Yango', 'Nombre', 'Celular', 'Ciudad', 'Habilitado', 'Póliza', 'Cliente CONTAX', 'Semanas pendientes', 'Pendiente (Bs)', 'Pagos recibidos', 'Total cobrado (Bs)']].concat(f.map(function (r) {
          var re = r.resumen || {}; return [r.id, r.nombre, X.telVisible(r.celular), nombreCiudad(ciudadRep(r.id)), r.habilitado === false ? 'NO' : 'SÍ', r.poliza ? 'SÍ' : 'NO', X.clienteDe(r) ? 'SÍ' : '', (re.pendientes || {}).cantidad || 0, (re.pendientes || {}).total || 0, (re.pagados || {}).cantidad || 0, (re.pagados || {}).total || 0];
        })) }], 'Repartidores-' + X.hoyISO());
      });
    }
  });

  function detalleRepartidor(uid) {
    var r = D.repartidores && D.repartidores.get(uid); if (!r) return;
    var e = evaluar(r), cli = e.cliente, nota = (D.notas || {})[uid];
    var facts = (D.facturas || []).filter(function (f) { return f.uid === uid; });
    var html =
      '<div class="datos">' +
        '<div class="dato"><small>ID de Yango</small><b class="num">' + esc(r.id) + '</b></div>' +
        '<div class="dato"><small>Celular</small><b class="num">' + esc(X.telVisible(r.celular)) + '</b></div>' +
        '<div class="dato"><small>Situación</small><b>' + (r.habilitado === false ? X.chip('mal', 'No habilitado') : X.chip('ok', 'Habilitado')) + ' ' + (r.poliza ? X.chip('ok', 'Con póliza') : X.chip('pend', 'Sin póliza')) + '</b></div>' +
        '<div class="dato"><small>Pago</small><b>' + (e.semanas.length ? (e.listo ? X.chip('ok', 'Listo para pagar') : X.chip('mal', 'Retenido')) : X.chip('neutro', 'Sin pendientes')) + '</b></div>' +
      '</div>' +
      '<div class="fila-acc mb"><a class="btn sec chico" href="' + X.wa(r.celular, 'Hola ' + String(r.nombre || '').split(' ')[0] + ', te escribimos de CONTAX.') + '" target="_blank" rel="noopener">' + ic('whatsapp') + 'WhatsApp</a>' +
        '<button class="btn sec chico" data-copiar="' + esc(r.id) + '">' + ic('copiar') + 'Copiar ID</button>' +
        (X.puedeEditar() ? '<button class="btn sec chico" id="btnNota">' + ic('editar') + (nota ? 'Editar nota' : 'Nota interna') + '</button>' + X.botonHabilitar(r.id) + '<button class="btn sec chico" id="btnExc">' + ic('excepcion') + 'Excepción de pago</button>' : '') + '</div>' +
      (nota && nota.texto ? '<div class="nota-interna mb"><b>Nota interna:</b> ' + esc(nota.texto) + '<span class="sub">' + esc(nota.quien || '') + ' · ' + X.fechaHora(nota.cuando) + '</span></div>' : '') +
      (cli ? '<div class="card mb"><div class="h2">Cliente CONTAX ' + X.chip('contax', cli.estado || 'ACTIVO') + '</div>' + accesosCliente(cli) + '</div>' : '') +
      '<div class="card mb" id="perfilNit"><div class="h2">NIT para facturar</div><p class="muted">Trayendo…</p></div>' +
      '<div class="card mb"><div class="h2">Pendientes <small>' + bs(e.total) + '</small></div>' +
        (e.semanas.length ? X.tabla([
          { t: 'Semana', html: function (s) { return '<b class="num">' + esc(s.p.semana) + '</b><span class="sub">' + esc(s.p.rango || '') + '</span>'; } },
          { t: X.semanas && X.semanas.modoControl() ? 'Estado' : 'Estado en Sheets', html: function (s) { return esc(s.p.estado || ''); } },
          { t: 'Factura', html: function (s) { return chipSemana(s.estado) + (s.f && s.f.numero ? '<span class="sub">N.º ' + esc(s.f.numero) + '</span>' : '') + (s.ex ? '<span class="sub">' + esc(s.ex.motivo || '') + '</span>' : ''); } },
          { t: 'Importe', clase: 'monto', html: function (s) { return bs(s.p.importe); } },
          { t: '', html: function (s) { return X.semanas ? X.semanas.botonPagado(s) : ''; } }
        ], e.semanas, { tam: 100 }) : X.vacio('Sin pagos pendientes')) + '</div>' +
      '<div class="card mb"><div class="h2">Facturas subidas <small>' + facts.length + '</small></div>' +
        (facts.length ? X.tabla([
          { t: 'Subida', html: function (f) { return X.fechaHora(f.subidoF); } },
          { t: 'N.º', html: function (f) { return '<b class="num">' + esc(f.numero) + '</b>'; } },
          { t: 'Semanas', html: function (f) { return esc((f.semanas || []).join(', ')); } },
          { t: 'Estado', html: function (f) { return CTRL.chipFactura ? CTRL.chipFactura(f) : esc(f.estado); } },
          { t: 'Importe', clase: 'monto', html: function (f) { return bs(f.importe); } }
        ], facts, { tam: 100, clic: true }) : X.vacio('Aún no subió facturas por el portal')) + '</div>' +
      '<div class="card mb"><div class="h2">Historial de pagos <small>' + bs(((r.resumen || {}).pagados || {}).total) + '</small></div>' +
        ((r.historial || []).length ? X.tabla([
          { t: 'Fecha de pago', html: function (h) { return esc(h.fechaPago); } },
          { t: 'Semana', html: function (h) { return esc(h.semana) + '<span class="sub">' + esc(h.rango || '') + '</span>'; } },
          { t: 'Importe', clase: 'monto', html: function (h) { return bs(h.importe); } },
          { t: '', html: function (h) { return X.semanas ? X.semanas.accionesPago({ fecha: h.fechaISO, semana: h.semana, id: r.id, importe: h.importe }) : ''; } }
        ], r.historial, { tam: 20 }) : X.vacio('Todavía no recibió pagos')) + '</div>' +
      '<div class="card"><div class="h2">Trámites <small>' + (r.tramites || []).length + '</small></div>' +
        ((r.tramites || []).length ? X.tabla([
          { t: 'N.º', html: function (t) { return '<b class="num">' + esc(t.numero) + '</b><span class="sub">' + esc(t.tipo) + '</span>'; } },
          { t: 'Fecha', html: function (t) { return esc(t.fecha); } },
          { t: 'Estado', html: function (t) { return X.chip(tramiteAbierto(t) ? 'pend' : 'ok', t.estado || 'Sin estado'); } },
          { t: 'Detalle', html: function (t) { return esc([t.asunto, t.detalle, t.comentario].filter(Boolean).join(' · ')); } }
        ], r.tramites, { tam: 50 }) : X.vacio('Sin trámites')) + '</div>';
    X.cajon(esc(r.nombre), 'Portal CONTAX · datos al ' + X.fechaHora(r.actualizado), html, function (c, cerrar) {
      // NIT y razón social que registró el repartidor en el portal (solo el equipo los corrige)
      var cajaNit = c.querySelector('#perfilNit');
      var pintarNit = function (p) {
        cajaNit.innerHTML = '<div class="h2">NIT para facturar</div>' + (p
          ? '<div class="datos"><div class="dato"><small>NIT</small><b class="num">' + esc(p.nit) + '</b></div><div class="dato"><small>Razón social</small><b>' + esc(p.razonSocial) + '</b></div></div>' +
            (p.editadoPor ? '<p class="muted">Corregido por ' + esc(p.editadoPor) + ' · ' + X.fechaHora(p.editado) + '</p>' : '')
          : '<p class="muted">Todavía no lo registró en el portal. Se le pide al entrar.</p>') +
          (X.puedeEditar() ? '<button class="btn sec chico" id="btnNit" style="margin-top:8px">' + ic('editar') + (p ? 'Corregir NIT' : 'Registrar NIT') + '</button>' : '');
        var b = cajaNit.querySelector('#btnNit');
        if (b) b.addEventListener('click', function () {
          X.formulario(p ? 'Corregir NIT' : 'Registrar NIT', 'Con este NIT se revisan las facturas que sube el repartidor.', [
            { k: 'nit', t: 'NIT', max: 15, obligatorio: true }, { k: 'razonSocial', t: 'Nombre o razón social', max: 160, obligatorio: true }
          ], p || { razonSocial: r.nombre || '' }, function (v) {
            var nit = String(v.nit).replace(/\D/g, '');
            if (!/^\d{5,15}$/.test(nit)) throw new Error('El NIT debe tener solo números (5 a 15).');
            var d = { nit: nit, razonSocial: v.razonSocial, editadoPor: S.usuario.email, editado: X.servidor() };
            return X.dbP.collection('perfiles').doc(uid).set(d, { merge: true }).then(function () {
              X.bitacora(p ? 'Corrigió NIT de repartidor' : 'Registró NIT de repartidor', r.id + ' · ' + nit + (p ? ' (antes ' + p.nit + ')' : ''));
              pintarNit(Object.assign({}, p || {}, d, { editado: new Date() })); X.aviso('NIT guardado');
            });
          });
        });
      };
      X.dbP.collection('perfiles').doc(uid).get().then(function (d) { pintarNit(d.exists ? d.data() : null); }, function (e) { console.error(e); cajaNit.innerHTML = '<div class="h2">NIT para facturar</div><p class="muted">No se pudo traer (revisa las reglas del Portal).</p>'; });
      c.querySelectorAll('tr[data-fila]').forEach(function (tr) { tr.addEventListener('click', function () { var f = facts[Number(tr.getAttribute('data-fila'))]; if (f && CTRL.abrirFactura) { cerrar(); CTRL.abrirFactura(f._id); } }); });
      var bn = c.querySelector('#btnNota');
      if (bn) bn.addEventListener('click', function () {
        X.formulario('Nota interna', 'Solo la ve el equipo, nunca el repartidor.', [{ k: 'texto', t: 'Nota', tipo: 'textarea', filas: 4, max: 600 }], { texto: nota ? nota.texto : '' }, function (v) {
          return X.dbC.collection('notas').doc(uid).set({ texto: v.texto, quien: S.usuario.email, cuando: X.servidor(), id: String(r.id), nombre: r.nombre }).then(function () {
            D.notas[uid] = { texto: v.texto, quien: S.usuario.email, cuando: new Date() }; X.bitacora('Nota interna', r.id + ' · ' + r.nombre); cerrar(); detalleRepartidor(uid);
          });
        });
      });
      var bx = c.querySelector('#btnExc');
      if (bx) bx.addEventListener('click', function () { cerrar(); if (CTRL.nuevaExcepcion) CTRL.nuevaExcepcion({ idYango: String(r.id), nombre: r.nombre }); });
    });
  }
  function accesosCliente(c) {
    var sec = function (et, v) { return v ? '<div class="dato"><small>' + et + '</small><div class="secreto"><code>' + esc(v) + '</code><button class="icono-btn" data-copiar="' + esc(v) + '" aria-label="Copiar ' + et + '">' + ic('copiar') + '</button></div></div>' : ''; };
    return '<div class="datos">' + sec('NIT', c.nit) + sec('Usuario SIAT', c.usuarioSiat) + sec('Contraseña SIAT', c.claveSiat) + sec('Usuario portal', c.usuarioPortal) + sec('Contraseña portal', c.clavePortal) + '</div>' +
      (c.notas ? '<p class="muted" style="margin:0">' + esc(c.notas) + '</p>' : '');
  }

  /* ══════════ TRÁMITES ══════════ */
  var TR = { buscar: '', tipo: '', ciudad: '', estado: 'abiertos', pag: 0 };
  function todosTramites() {
    var l = [];
    lista().forEach(function (r) { (r.tramites || []).forEach(function (t) { l.push({ r: r, t: t, abierto: tramiteAbierto(t), o: X.aFecha(t.fecha) || 0 }); }); });
    return l.sort(function (a, b) { return b.o - a.o; });
  }
  X.pagina('tramites', {
    t: 'Trámites', i: 'tramites', orden: 6, sec: 'Operación',
    cuenta: function () { if (!D.repartidores) return 0; var n = 0; lista().forEach(function (r) { (r.tramites || []).forEach(function (t) { if (tramiteAbierto(t)) n++; }); }); return n; },
    render: function () {
      var cab = X.titulo('Trámites', 'Soporte, pólizas, devoluciones y pagos por desactivación. Hoy se responden en sus hojas de seguimiento; aquí se ven todos juntos.', '<button class="btn sec" id="btnExpTr">' + ic('descargar') + 'Excel</button>');
      if (!S.portalUsuario) return cab + '<div class="card">' + sinPortal() + '</div>';
      if (!D.repartidores) return cab + X.esqueleto(3);
      var todos = todosTramites(), tipos = {};
      todos.forEach(function (x) { tipos[x.t.tipo] = (tipos[x.t.tipo] || 0) + 1; });
      var f = filtrarTr(todos);
      return cab +
        '<div class="rejilla r4 mb">' + Object.keys(tipos).map(function (k) {
          var ab = todos.filter(function (x) { return x.t.tipo === k && x.abierto; }).length;
          return '<button class="kpi" data-tipo="' + esc(k) + '"><small>' + esc(k) + '</small><b class="num">' + entero(ab) + '</b><em>abiertos de ' + entero(tipos[k]) + '</em></button>';
        }).join('') + '</div>' +
        '<div class="card"><div class="pestanas">' + [['abiertos', 'Abiertos'], ['cerrados', 'Resueltos'], ['', 'Todos']].map(function (p) {
          return '<button aria-selected="' + (TR.estado === p[0]) + '" data-est="' + p[0] + '">' + p[1] + '</button>';
        }).join('') + '</div>' +
        '<div class="herr"><div class="buscar">' + ic('buscar') + '<input type="search" id="bTr" placeholder="Buscar por nombre, ID o número" value="' + esc(TR.buscar) + '"></div>' +
          '<select id="sTipo"><option value="">Todos los tipos</option>' + Object.keys(tipos).map(function (k) { return '<option' + (k === TR.tipo ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select>' + selCiudad('sTrCiu', TR.ciudad) + '</div>' +
        (f.length ? X.tabla([
          { t: 'N.º', html: function (x) { return '<b class="num">' + esc(x.t.numero) + '</b><span class="sub">' + esc(x.t.tipo) + '</span>'; } },
          { t: 'Repartidor', html: function (x) { return esc(x.r.nombre) + '<span class="sub num">ID ' + esc(x.r.id) + '</span>'; } },
          { t: 'Ciudad', html: function (x) { return celdaCiudad(x.r.id); } },
          { t: 'Fecha', html: function (x) { return esc(x.t.fecha); } },
          { t: 'Detalle', html: function (x) { return esc([x.t.asunto, x.t.detalle].filter(Boolean).join(' · ')); } },
          { t: 'Estado', html: function (x) { return X.chip(x.abierto ? 'pend' : 'ok', x.t.estado || 'Sin estado') + (x.t.resolucion ? '<span class="sub">' + esc(x.t.resolucion) + '</span>' : ''); } }
        ], f, { clic: true, pag: TR.pag }) : X.vacio('No hay trámites con ese filtro', '', 'marca/graficos/rel-aprobado-' + (S.oscuro ? 'oscuro' : 'claro') + '.png')) + '</div>';
    },
    despues: function (el) {
      if (!D.repartidores) return;
      var todos = todosTramites(), f = filtrarTr(todos);
      el.querySelectorAll('[data-est]').forEach(function (b) { b.addEventListener('click', function () { TR.estado = b.getAttribute('data-est'); TR.pag = 0; X.refrescar(); }); });
      el.querySelectorAll('[data-tipo]').forEach(function (b) { b.addEventListener('click', function () { TR.tipo = b.getAttribute('data-tipo'); TR.estado = 'abiertos'; TR.pag = 0; X.refrescar(); }); });
      var st = el.querySelector('#sTipo'); if (st) st.addEventListener('change', function () { TR.tipo = st.value; TR.pag = 0; X.refrescar(); });
      var stc = el.querySelector('#sTrCiu'); if (stc) stc.addEventListener('change', function () { TR.ciudad = stc.value; TR.pag = 0; X.refrescar(); });
      var bq = el.querySelector('#bTr'); if (bq) bq.addEventListener('input', debounce(function () { TR.buscar = bq.value; TR.pag = 0; X.refrescar(); setFoco('#bTr'); }, 300));
      el.querySelectorAll('[data-pag]').forEach(function (b) { b.addEventListener('click', function () { TR.pag = Number(b.getAttribute('data-pag')); X.refrescar(); }); });
      el.querySelectorAll('tr[data-fila]').forEach(function (tr) { tr.addEventListener('click', function () { var x = f[Number(tr.getAttribute('data-fila'))]; if (x) detalleRepartidor(x.r.uid); }); });
      var be = el.querySelector('#btnExpTr');
      if (be) be.addEventListener('click', function () {
        X.excel([{ nombre: 'Trámites', filas: [['N.º', 'Tipo', 'Fecha', 'ID Yango', 'Nombre', 'Ciudad', 'Asunto', 'Detalle', 'Estado', 'Resolución', 'Comentario', 'Fecha respuesta']].concat(f.map(function (x) {
          return [x.t.numero, x.t.tipo, x.t.fecha, x.r.id, x.r.nombre, nombreCiudad(ciudadRep(x.r.id)), x.t.asunto, x.t.detalle, x.t.estado, x.t.resolucion, x.t.comentario, x.t.fechaRespuesta];
        })) }], 'Tramites-' + X.hoyISO());
      });
    }
  });
  function filtrarTr(todos) {
    var b = X.normal(TR.buscar);
    return todos.filter(function (x) {
      if (!X.esFijo(x.r.id)) return false;
      if (TR.estado === 'abiertos' && !x.abierto) return false;
      if (TR.estado === 'cerrados' && x.abierto) return false;
      if (TR.tipo && x.t.tipo !== TR.tipo) return false;
      if (!deCiudad(x.r.id, TR.ciudad)) return false;
      if (b && (X.normal(x.r.nombre) + ' ' + x.r.id + ' ' + X.normal(x.t.numero)).indexOf(b) < 0) return false;
      return true;
    });
  }

  X.ciudadDe = ciudadDe; X.evaluar = evaluar; X.cubreGrupo = cubreGrupo; X.plazoLPZ = plazoLPZ; X.primerPago = primerPago; X.etiquetaExcepcion = etiquetaExcepcion; X.PLAZO_LPZ = PLAZO_LPZ; X.pagosSinFactura = pagosSinFactura; X.ordenSemana = ordenSemana; X.semanaCorta = semanaCorta; X.lista = lista;
  X.detalleRepartidor = detalleRepartidor; X.accesosCliente = accesosCliente; X.debounce = debounce; X.setFoco = setFoco; X.corte = corte; X.ultimoCorte = ultimoCorte; X.facturaTarde = facturaTarde; X.emitidaATiempo = emitidaATiempo; X.buscaRepartidor = buscaRepartidor; X.celularDe = celularDe; X.ciudadRep = ciudadRep; X.celdaCiudad = celdaCiudad; X.selCiudad = selCiudad; X.deCiudad = deCiudad; X.nombreCiudad = nombreCiudad;
})();
